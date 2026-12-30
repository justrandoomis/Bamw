// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Game, GameVideo } from "@/hub/types";
import { GallerySection, VideosSection } from "./Media";
import { VideoPoster } from "./VideoPoster";
import { videoSource } from "./videoSource";

const openLightbox = vi.fn();
const openVideo = vi.fn();
let game: Pick<Game, "videos" | "images"> = {};

vi.mock("./hubContext", () => ({ useHub: () => ({ game, openLightbox, openVideo }) }));
vi.mock("@/hub/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key, intlLocale: "en-US" }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  game = {};
});

const trailer: GameVideo = {
  id: "main",
  title: "Official trailer",
  kind: "trailer",
  embedUrl: "https://www.youtube.com/embed/abcdefgh123",
  thumbnailUrl: "https://img.youtube.com/vi/abcdefgh123/hqdefault.jpg",
};

describe("game page media", () => {
  it("keeps the HD poster optional and falls back to the standard frame then game art", () => {
    game.images = [{ id: "shot", url: "/shot.jpg", alt: "Start" }];
    const { container } = render(<VideoPoster video={trailer} />);
    const poster = () => container.querySelector("img")!;
    expect(poster().src).toContain("maxresdefault");
    fireEvent.error(poster());
    expect(poster().src).toContain("hqdefault");
    fireEvent.error(poster());
    expect(poster().src).toContain("shot.jpg");
  });

  it("keeps editorial art and opens the chosen video only on demand", () => {
    const file = { ...trailer, id: "file", title: "Intro", embedUrl: "/intro.webm?t=3" };
    game.videos = [{ ...trailer, thumbnailUrl: "/custom.jpg" }, file];
    const { container } = render(<VideosSection />);
    expect(container.querySelector("img")?.src).toContain("custom.jpg");
    expect(container.querySelector("iframe,video")).toBeNull();
    fireEvent.click(screen.getByText("Intro"));
    expect(openVideo).toHaveBeenCalledWith(file);
    expect(videoSource(file).type).toBe("file");
    expect(videoSource(trailer).type).toBe("youtube");
    expect(videoSource({ ...trailer, embedUrl: "https://shop.example/product" }).type).toBe("link");
  });

  it("keeps the gallery compact and opens the selected full-size screenshot after expansion", () => {
    game.images = Array.from({ length: 9 }, (_, i) => ({
      id: "shot-" + i,
      url: "/shot-" + i + ".jpg",
      alt: "Scene " + i,
    }));
    const { container } = render(<GallerySection />);
    expect(container.querySelectorAll("img")).toHaveLength(6);
    fireEvent.click(screen.getByText("media.seeAll"));
    fireEvent.click(screen.getByAltText("Scene 8"));
    expect(openLightbox).toHaveBeenCalledWith("shot-8");
    fireEvent.click(screen.getByText("common.showLess"));
    expect(container.querySelectorAll("img")).toHaveLength(6);
  });

  it("keeps navigation in the selected group when opening the viewer", () => {
    game.images = [
      { id: "one", url: "/one.png", alt: "First shot", category: "screenshot" },
      { id: "art", url: "/art.png", alt: "Poster art", category: "art" },
      { id: "two", url: "/two.png", alt: "Second shot", category: "screenshot" },
    ];
    render(<GallerySection />);
    fireEvent.click(screen.getByText("media.categoryScreenshot"));
    expect(screen.queryByAltText("Poster art")).toBeNull();
    fireEvent.click(screen.getByAltText("First shot"));
    expect(openLightbox).toHaveBeenCalledWith("one", [game.images[0], game.images[2]]);
  });

  it("omits sections with no media", () => {
    const { container } = render(
      <>
        <VideosSection />
        <GallerySection />
      </>,
    );
    expect(container.children).toHaveLength(0);
  });
});
