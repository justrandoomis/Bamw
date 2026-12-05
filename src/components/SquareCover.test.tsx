/**
 * @vitest-environment jsdom
 */
/**
 * The square frame as a customer sees it: the real component, a real `<img>`,
 * and the picture's decoded size set the way a browser sets it.
 *
 * jsdom decodes nothing, so `naturalWidth` / `naturalHeight` / `complete` are
 * defined on the element before its `load` fires — which is exactly what the
 * frame reads.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import NintendoCover from "./NintendoCover";
import { NOT_SQUARE_LABEL, SquareImage } from "./SquareCover";

vi.mock("@/hooks/useImageTrim", () => ({
  useImageTrim: () => ({ trim: null, naturalAspect: null }),
}));

afterEach(cleanup);

function decode(img: HTMLImageElement, width: number, height: number) {
  Object.defineProperty(img, "naturalWidth", { configurable: true, value: width });
  Object.defineProperty(img, "naturalHeight", { configurable: true, value: height });
  Object.defineProperty(img, "complete", { configurable: true, value: true });
  fireEvent.load(img);
}

const backdrop = (root: HTMLElement) => root.querySelector("[data-square-backdrop]");

describe("SquareImage", () => {
  it("is square before the picture arrives, and fits it whole meanwhile", () => {
    const { container } = render(<SquareImage src="/a.webp" alt="a" />);
    const frame = container.firstElementChild as HTMLElement;
    expect(frame.className).toContain("aspect-square");
    expect(frame.dataset["squareFrame"]).toBe("pending");
    expect(screen.getByRole("img").className).toContain("object-contain");
    expect(backdrop(container)).toBeNull();
  });

  it("a square picture fills the square, with no backdrop", () => {
    const { container } = render(<SquareImage src="/square.webp" alt="a" />);
    decode(screen.getByRole("img") as HTMLImageElement, 512, 512);
    expect(screen.getByRole("img").className).toContain("object-cover");
    expect(backdrop(container)).toBeNull();
  });

  it("a 16:9 picture is shown whole over a blurred copy of itself", () => {
    const { container } = render(<SquareImage src="/banner.webp" alt="a" />);
    decode(screen.getByRole("img") as HTMLImageElement, 1920, 1080);
    expect(screen.getByRole("img").className).toContain("object-contain");
    const blur = backdrop(container) as HTMLElement;
    expect(blur).not.toBeNull();
    expect(blur.style.backgroundImage).toContain("/banner.webp");
    expect(blur.getAttribute("aria-hidden")).toBe("true");
  });

  it("tells the admin, and only for a picture that is not square", () => {
    const seen: Array<string | null> = [];
    const { container, rerender } = render(
      <SquareImage src="/banner.webp" notSquareBadge onFramingChange={(f) => seen.push(f)} />,
    );
    decode(container.querySelector("img") as HTMLImageElement, 1280, 720);
    expect(screen.getByText(NOT_SQUARE_LABEL)).toBeTruthy();
    expect(seen.at(-1)).toBe("fit");

    rerender(
      <SquareImage src="/square.webp" notSquareBadge onFramingChange={(f) => seen.push(f)} />,
    );
    expect(seen.at(-1)).toBeNull();
    decode(container.querySelector("img") as HTMLImageElement, 600, 600);
    expect(screen.queryByText(NOT_SQUARE_LABEL)).toBeNull();
    expect(seen.at(-1)).toBe("fill");
  });
});

describe("NintendoCover squareFrame", () => {
  const game = { id: "g", nintendoCardImage: "https://cdn.example/card.webp" };

  it("a wide card picture is contained over its blur even where the card asks for cover", () => {
    const { container } = render(
      <NintendoCover product={game} usage="square-card" ratio={null} fit="cover" squareFrame />,
    );
    const img = container.querySelector("img") as HTMLImageElement;
    expect(img.style.objectFit).toBe("contain");
    decode(img, 1600, 900);
    expect(img.style.objectFit).toBe("contain");
    expect(backdrop(container)).not.toBeNull();
    expect(container.querySelector("[data-square-frame]")?.getAttribute("data-square-frame")).toBe(
      "fit",
    );
  });

  it("a square card picture still fills its window", () => {
    const { container } = render(
      <NintendoCover product={game} usage="square-card" ratio={null} fit="cover" squareFrame />,
    );
    const img = container.querySelector("img") as HTMLImageElement;
    decode(img, 800, 800);
    expect(img.style.objectFit).toBe("cover");
    expect(backdrop(container)).toBeNull();
  });

  it("without squareFrame nothing changes: the caller's fit stands", () => {
    const { container } = render(
      <NintendoCover product={game} usage="square-card" ratio={null} fit="cover" />,
    );
    const img = container.querySelector("img") as HTMLImageElement;
    decode(img, 1600, 900);
    expect(img.style.objectFit).toBe("cover");
    expect(backdrop(container)).toBeNull();
    expect(container.querySelector("[data-square-frame]")).toBeNull();
  });
});
