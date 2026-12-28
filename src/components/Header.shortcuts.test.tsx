// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import Header from "./Header";
import { useSettingsStore } from "../store/useSettingsStore";

const navigate = vi.fn();
const changeView = vi.fn();
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => navigate }));
vi.mock("../utils/audio", () => ({ playSound: vi.fn() }));
vi.mock("../hooks/useAuth", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("./LanguageCurrencyModal", () => ({ default: () => null }));
vi.mock("@/components/NintendoCover", () => ({ default: () => null }));
vi.mock("../i18n", () => ({
  trOptionName: (s: string) => s,
  useI18n: () => ({ t: (value: string) => value, lang: "ar" }),
}));

vi.mock("@/context/CurrencyContext", () => ({
  useCurrency: () => ({ formatIQDPrice: (n: number) => n.toLocaleString("en-US") + " IQD" }),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderHeader() {
  render(<Header currentView="home" onBack={vi.fn()} onNavigate={changeView} />);
}

it("opens the wallet directly beside the avatar", () => {
  renderHeader();
  const wallet = screen.getByRole("button", { name: "المحفظة" });
  expect(wallet.nextElementSibling?.tagName).toBe("NAV");
  fireEvent.click(wallet);
  expect(changeView).toHaveBeenCalledWith("wallet");
});

it("opens address creation from the address submenu even without a saved address", () => {
  renderHeader();
  fireEvent.click(screen.getByRole("button", { name: "Open settings" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "العنوان" }));
  const add = screen.getByRole("menuitem", { name: "اضافة عنوان" });
  expect(add.closest("[inert]")).toBeNull();
  fireEvent.click(add);
  expect(navigate).toHaveBeenCalledWith({ to: "/profile", search: { address: "add" } });
});

it("lets the two audio controls work independently", () => {
  renderHeader();
  function openAppearance() {
    fireEvent.click(screen.getByRole("button", { name: "Open settings" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "لون الخلفية والتخصيص" }));
  }
  openAppearance();
  fireEvent.click(screen.getByRole("menuitem", { name: "تشغيل الموسيقى" }));
  openAppearance();
  fireEvent.click(screen.getByRole("menuitem", { name: "إيقاف أصوات النظام" }));
  expect(useSettingsStore.getState()).toMatchObject({ musicEnabled: true, soundEnabled: false });
});
const items = Array.from({ length: 9 }, (_, i) => ({
  id: "m" + i,
  title: "Mario Kart " + (i + 1),
  price: 7000,
  stock: 5,
  kind: "game",
  platform: "switch2",
  categoryId: "cat_nintendo",
  sales: 10 - i,
  types: [
    { id: "off", name: "Offline", price: 7000 },
    { id: "on", name: "Online", price: 18000 },
  ],
}));
it("shows the first six full matches and carries the chosen tier through Enter", async () => {
  const { searchStorefront } = await import("@/lib/search/storefront");
  const query = "ماريو حساب أونلاين لحد ٢٠ ألف";
  render(<Header currentView="home" onBack={vi.fn()} onNavigate={changeView} products={items} />);
  const box = screen.getByRole("combobox");
  fireEvent.focus(box);
  fireEvent.change(box, { target: { value: query } });
  const rows = await screen.findAllByRole("option", {}, { timeout: 10000 });
  const expected = searchStorefront(items, query).matches.slice(0, 6);
  expect(rows).toHaveLength(6);
  rows.forEach((row, i) => {
    expect(row.textContent).toContain(expected[i].product.title);
    expect(row.textContent).toContain("18,000");
    expect(row.textContent).not.toContain("7,000");
    expect(row.textContent).toContain("Switch 2");
  });
  fireEvent.keyDown(box, { key: "ArrowDown" });
  fireEvent.keyDown(box, { key: "Enter" });
  expect(navigate).toHaveBeenCalledWith(
    expect.objectContaining({
      to: "/product/$productId",
      search: { offer: expect.stringContaining("18000") },
    }),
  );
});
it("never opens an old highlighted product after editing or Escape", async () => {
  render(<Header currentView="home" onBack={vi.fn()} onNavigate={changeView} products={items} />);
  const box = screen.getByRole("combobox");
  fireEvent.focus(box);
  fireEvent.change(box, { target: { value: "Mario" } });
  await screen.findAllByRole("option", {}, { timeout: 10000 });
  fireEvent.keyDown(box, { key: "ArrowDown" });
  fireEvent.change(box, { target: { value: "Zelda" } });
  fireEvent.keyDown(box, { key: "Enter" });
  expect(changeView).not.toHaveBeenCalled();
  expect(navigate).toHaveBeenCalledWith({ to: "/search", search: { q: "Zelda" } });
  fireEvent.keyDown(box, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
});
