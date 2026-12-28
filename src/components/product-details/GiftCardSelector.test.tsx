// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { ProductDetails } from "./ProductDetails";
import { SearchOfferContext } from "./searchOfferContext";
import { findSearchOffer } from "@/lib/search/offers";

const add = vi.fn();
vi.mock("@/store/useCartStore", () => ({
  useCartStore: (select: (state: { add: typeof add }) => unknown) => select({ add }),
}));
vi.mock("@/context/CurrencyContext", () => ({
  useCurrency: () => ({
    formatIQDPrice: (amount: number) => amount.toLocaleString("en-US") + " IQD",
  }),
}));
vi.mock("@/i18n", () => ({
  tr: (key: string) => key,
  trOptionName: (key: string) => key,
  useTranslation: () => ({ locale: "ar", dir: "rtl", t: (key: string) => key }),
}));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@/utils/cart-toast", () => ({ showAddToCartToast: vi.fn() }));
vi.mock("@/components/ReleaseAlertPanel", () => ({ ReleaseAlertPanel: () => null }));
vi.mock("@/components/referral/ShareAndEarnButton", () => ({
  ShareAndEarnButton: () => null,
  ShareTermsNote: () => null,
}));
vi.mock("./HardwareProductDetails", () => ({ HardwareProductDetails: () => null }));
vi.mock("./ProductGallery", () => ({ ProductGallery: () => null }));
vi.mock("./SectionNav", () => ({ SectionNav: () => null }));

const japan = {
  id: "eshop-jp",
  title: "Nintendo eShop",
  kind: "digital_code",
  schemaId: "gift_card",
  isInfiniteStock: true,
  cardCurrency: "JPY",
  cardRegion: "JP",
  price: 7250,
  options: [
    { id: "region-jp", name: "🇯🇵 japan", description: "Nintendo eShop Japan balance: ¥500" },
  ],
  types: Array.from({ length: 40 }, (_, index) => {
    const amount = (index + 1) * 500;
    const name = "¥" + amount.toLocaleString("en-US");
    return {
      id: "jp-" + amount,
      optionId: "region-jp",
      name,
      price: amount * 14.5,
      description: "Japan Nintendo eShop balance " + name,
    };
  }),
};

afterEach(() => {
  cleanup();
  add.mockClear();
});

it("opens a searched denomination below the fold with the matching price and no automatic action", () => {
  const offer = findSearchOffer(japan, {
    purchase: "card",
    region: "JP",
    currency: "JPY",
    value: 5000,
  });
  expect(offer).toMatchObject({ optionId: "region-jp", typeId: "jp-5000", price: 72500 });
  render(
    <SearchOfferContext.Provider value={offer!}>
      <ProductDetails product={japan} />
    </SearchOfferContext.Provider>,
  );
  expect(screen.getByRole("radio", { checked: true }).getAttribute("value")).toBe("jp-5000");
  expect(screen.getAllByText("72,500 IQD").length).toBeGreaterThan(0);
  expect(add).not.toHaveBeenCalled();
});

it("offers six amounts initially and keeps a later choice, its price and both IDs through checkout", () => {
  render(<ProductDetails product={japan} />);
  const group = screen.getByRole("radiogroup", { name: "اختر فئة البطاقة" });
  expect(within(group).getAllByRole("radio")).toHaveLength(6);
  expect(screen.getByRole("radio", { checked: true }).getAttribute("value")).toBe("jp-500");
  expect(screen.queryByText(/balance/i)).toBeNull();
  expect(screen.getByText("اليابان")).toBeTruthy();
  expect(screen.queryByText("product.selectOption")).toBeNull();
  const toggle = screen.getByRole("button", { name: /عرض كل الفئات/ });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(toggle);
  expect(within(group).getAllByRole("radio")).toHaveLength(40);
  const last = screen.getByRole("radio", { name: /¥20,000.*290,000 IQD/ });
  fireEvent.click(last);
  fireEvent.click(last);
  fireEvent.click(screen.getByRole("button", { name: "common.showLess" }));
  expect(within(group).getAllByRole("radio")).toHaveLength(6);
  expect(screen.getByRole("radio", { checked: true }).getAttribute("value")).toBe("jp-20000");
  fireEvent.click(screen.getByRole("button", { name: "product.addToCart" }));
  expect(add).toHaveBeenCalledWith(
    expect.objectContaining({
      productId: "eshop-jp",
      optionId: "region-jp",
      typeId: "jp-20000",
      typeName: "¥20,000",
      price: 290000,
      meta: expect.objectContaining({ optionId: "region-jp", typeId: "jp-20000" }),
    }),
    1,
  );
});

it("shows a small US range without a toggle, preserving meaningful terms and compare-at prices", () => {
  const terms = "US accounts only";
  render(
    <ProductDetails
      product={{
        ...japan,
        cardCurrency: "USD",
        cardRegion: "US",
        options: [],
        price: 8000,
        types: [
          { id: "us-5", name: "$5", price: 8000, description: "USA Nintendo eShop balance $5" },
          { id: "us-10", name: "$10", price: 16000, originalPrice: 17000, description: terms },
        ],
      }}
    />,
  );
  expect(screen.queryByRole("button", { name: /عرض كل الفئات/ })).toBeNull();
  expect(screen.queryByText(terms)).toBeNull();
  const option = screen.getByRole("radio", { name: /\$10.*17,000 IQD.*16,000 IQD/ });
  fireEvent.click(option);
  expect(screen.getByText(terms)).toBeTruthy();
  expect(screen.queryByText(/balance/i)).toBeNull();
});

it("retains independent region choices and filters denominations by region", () => {
  render(
    <ProductDetails
      product={{
        ...japan,
        options: [...japan.options, { id: "region-us", name: "USA" }],
        types: [...japan.types, { id: "us-5", optionId: "region-us", name: "$5", price: 8000 }],
      }}
    />,
  );
  fireEvent.click(screen.getByRole("radio", { name: "USA" }));
  expect(screen.queryByText("¥500")).toBeNull();
  expect(screen.getByRole("radio", { name: /\$5.*8,000 IQD/, checked: true })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "product.addToCart" }));
  expect(add).toHaveBeenCalledWith(
    expect.objectContaining({
      optionId: "region-us",
      typeId: "us-5",
      price: 8000,
    }),
    1,
  );
  fireEvent.click(screen.getByRole("radio", { name: /🇯🇵 japan/ }));
  expect(screen.getByRole("radio", { name: /¥500.*7,250 IQD/, checked: true })).toBeTruthy();
});
