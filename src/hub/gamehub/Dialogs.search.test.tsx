// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SearchOfferContext } from "@/components/product-details/searchOfferContext";
import { findSearchOffer } from "@/lib/search/offers";
import { gameFromProduct } from "@/hub/data/fromProduct";
import { BuySheet } from "./Dialogs";

const add = vi.fn();
vi.mock("@/store/useCartStore", () => ({
  useCartStore: (select: (state: { add: typeof add }) => unknown) => select({ add }),
}));
vi.mock("@/hub/ui/Modal", () => ({
  Modal: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/hub/context/CurrencyContext", () => ({
  useCurrency: () => ({
    formatConverted: ({ amount }: { amount: number }) => String(amount),
    convert: (amount: number) => amount,
    currency: "IQD",
  }),
}));
vi.mock("@/hub/context/NotificationContext", () => ({ useNotifications: () => ({}) }));
vi.mock("@/hub/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key, locale: "ar", intlLocale: "en" }),
}));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@/utils/cart-toast", () => ({ showAddToCartToast: vi.fn() }));
let game: ReturnType<typeof gameFromProduct>;
vi.mock("./hubContext", () => ({ useHub: () => ({ game, ranked: [] }) }));
afterEach(() => {
  cleanup();
  add.mockClear();
});
describe("opening a matching account", () => {
  it.each(["types", "variants"])(
    "preselects a %s tier at its effective price without choosing a fallback offline option",
    (key) => {
      const product = {
        id: "mk8",
        kind: "game",
        title: "Mario Kart 8 Deluxe",
        price: 7000,
        stock: 3,
        [key]: [
          { id: "t-off", name: "حساب أوفلاين", price: 7000 },
          { id: "t-on", name: "حساب أونلاين", price: 18000 },
        ],
      };
      game = gameFromProduct(product);
      const choice = findSearchOffer(product, { purchase: "online" });
      expect(choice).toMatchObject({ typeId: "t-on", price: 18000 });
      render(
        <SearchOfferContext.Provider value={choice!}>
          <BuySheet open onClose={vi.fn()} />
        </SearchOfferContext.Provider>,
      );
      expect(screen.getByRole("button", { pressed: true }).textContent).toContain("18000");
      expect(screen.getByRole("button", { pressed: false }).textContent).toContain("7000");
      expect(add).not.toHaveBeenCalled();
    },
  );
});
