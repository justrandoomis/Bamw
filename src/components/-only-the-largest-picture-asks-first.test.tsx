/**
 * @vitest-environment jsdom
 *
 * On a phone's first screen only the picture the page is timed by is asked
 * for at high priority; the pictures beside it ask at low.
 *
 * The browser raises every picture it finds on the first screen to «high».
 * The home page's six service tiles, the product page's four little stills
 * and the category page's first ten cards then shared the line with the
 * page's largest picture (the services sign, the header wash, the header
 * picture), and Google's phone estimate, which counts every «high» picture
 * that lands before the largest paint, put that paint at 3.2-3.8 s. A low
 * picture is left out of that count, and still loads on the first screen.
 */
import React from "react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, ...props }: { children?: React.ReactNode; to?: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/context/CurrencyContext", () => ({
  useCurrency: () => ({ formatIQDPrice: (value: number) => `${value} IQD` }),
}));
vi.mock("@/components/NintendoCover", () => ({
  default: ({ fetchPriority, loading }: { fetchPriority?: string; loading?: string }) => (
    <img data-testid="cover" alt="" data-priority={fetchPriority} data-loading={loading} />
  ),
}));

const { StoreServices } = await import("./StoreServices");
const { NintendoGameCard } = await import("./NintendoGameCard");
const { SmartImage } = await import("@/hub/ui/Bits");

afterEach(cleanup);

const GAME = { id: "mk8", titleEn: "Mario Kart 8 Deluxe", price: 50000 };

describe("the home page's services", () => {
  it("asks for the sign first and for the tiles under it at low priority", () => {
    const { container } = render(<StoreServices />);
    const sign = container.querySelector('img[alt="خدمات وإرشادات المتجر"]');
    expect(sign?.getAttribute("fetchpriority")).toBe("high");
    const tiles = [...container.querySelectorAll("img")].filter((img) => img !== sign);
    expect(tiles.length).toBeGreaterThan(0);
    for (const tile of tiles) {
      expect(tile.getAttribute("fetchpriority")).toBe("low");
      expect(tile.getAttribute("loading")).toBe("lazy");
    }
  });
});

describe("a game card", () => {
  it("asks at low priority when something else leads the page, and still loads at once", () => {
    const { getByTestId } = render(<NintendoGameCard product={GAME} eager quiet />);
    expect(getByTestId("cover").dataset.priority).toBe("low");
    expect(getByTestId("cover").dataset.loading).toBe("eager");
  });

  it("keeps the first row first when nothing else leads", () => {
    const { getByTestId } = render(<NintendoGameCard product={GAME} priority />);
    expect(getByTestId("cover").dataset.priority).toBe("high");
  });

  it("leaves the browser to decide everywhere else", () => {
    const { getByTestId } = render(<NintendoGameCard product={GAME} />);
    expect(getByTestId("cover").dataset.priority).toBe("auto");
  });
});

describe("a gallery still", () => {
  it("can be asked for at low priority", () => {
    const { container } = render(
      <SmartImage src="/api/files/products/p/shot.jpg" alt="" sizes="48px" fetchPriority="low" />,
    );
    expect(container.querySelector("img")?.getAttribute("fetchpriority")).toBe("low");
  });

  it("says nothing about priority unless asked", () => {
    const { container } = render(<SmartImage src="/api/files/products/p/shot.jpg" alt="" />);
    expect(container.querySelector("img")?.hasAttribute("fetchpriority")).toBe(false);
  });
});
