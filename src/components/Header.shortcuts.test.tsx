// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
  useI18n: () => ({ t: (value: string) => value, lang: "ar" }),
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
