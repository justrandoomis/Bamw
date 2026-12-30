// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Game } from "@/hub/types";
import { GlanceSection } from "./Overview";
import { GameplaySection, StorySection } from "./Narrative";
import { DlcSection, GuidesSection } from "./Extras";
import { PatchNotesSection, TimelineSection } from "./History";
import { FaqSection, PurchaseSection } from "./Closing";

let game: Partial<Game> = {};
const openVideo = vi.fn();
vi.mock("./hubContext", () => ({
  useHub: () => ({
    game,
    imagesById: new Map(),
    videosById: new Map([["clip", { id: "clip", title: "Watch gameplay" }]]),
    openVideo,
  }),
}));
vi.mock("@/hub/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key, intlLocale: "en-US" }),
}));
vi.mock("@/hub/context/CurrencyContext", () => ({
  useCurrency: () => ({ formatConverted: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  game = {};
  openVideo.mockReset();
});

describe("game detail reading sections", () => {
  it("skips sections with nothing to show", () => {
    game = {
      description: "  ",
      faq: [{ id: "a", question: "Unanswered?", answer: " " }],
      purchase: {},
    };
    const { container } = render(
      <>
        <GlanceSection />
        <FaqSection />
        <PurchaseSection />
        <TimelineSection />
      </>,
    );
    expect(container.querySelector("section")).toBeNull();
  });

  it("keeps independent paragraph direction and toggles a long overview", () => {
    game = { description: "الفصل الأول\n\nSecond paragraph\n\n" + "More words ".repeat(60) };
    render(
      <div dir="rtl">
        <GlanceSection />
      </div>,
    );
    expect(screen.getByText("الفصل الأول").dir).toBe("auto");
    expect(screen.getByText("Second paragraph").dir).toBe("auto");
    const button = screen.getByRole("button", { name: "common.readMore" });
    const text = document.getElementById(button.getAttribute("aria-controls")!);
    expect(text?.classList.contains("line-clamp-6")).toBe(true);
    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(text?.classList.contains("line-clamp-6")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "common.showLess" }));
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it("keeps both text and chapter artwork private until revealed", () => {
    game = {
      story: [
        {
          id: "end",
          title: "Finale",
          body: "Secret ending",
          imageId: "https://example.com/finale.jpg",
          spoiler: true,
        },
      ],
    };
    render(<StorySection />);
    expect(screen.queryByText("Secret ending")).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "story.reveal" }));
    expect(screen.getByText("Secret ending")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Finale" }).getAttribute("src")).toContain("finale.jpg");
    fireEvent.click(screen.getByRole("button", { name: "story.hide" }));
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("allows playback without a screenshot and displays DLC copy without a cover", () => {
    game = {
      gameplayPillars: [
        { id: "combat", title: "Combat", description: "Practice", videoId: "clip" },
      ],
      dlc: [{ id: "pack", name: "Expansion", description: "Adds new areas" }],
    };
    const { container } = render(
      <>
        <GameplaySection />
        <DlcSection />
      </>,
    );
    expect(container.querySelector("img, [role=img]")).toBeNull();
    expect(screen.getByText("Adds new areas")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Watch gameplay" }));
    expect(openVideo).toHaveBeenCalledWith(expect.objectContaining({ id: "clip" }));
  });

  it("opens a sourced guide directly and keeps inline instructions on the page", () => {
    game = {
      guides: [
        {
          slug: "link",
          title: "Resource",
          category: "tips",
          summary: "",
          sections: [{ body: "https://example.com/guide" }],
        },
        {
          slug: "inline",
          title: "Steps",
          category: "beginner",
          summary: "",
          sections: [{ steps: ["Press start"] }],
        },
        {
          slug: "unsafe",
          title: "Unsafe",
          category: "tips",
          summary: "",
          sections: [{ body: "javascript:alert(1)" }],
        },
      ],
    };
    const { container } = render(<GuidesSection />);
    expect(screen.getByRole("link").getAttribute("href")).toBe("https://example.com/guide");
    fireEvent.click(container.querySelector("summary")!);
    expect(screen.getByText("Press start").closest("details")?.open).toBe(true);
  });

  it("limits the initial timeline to four newest events while retaining the rest", () => {
    game = {
      timeline: Array.from({ length: 5 }, (_, i) => ({
        id: String(i),
        date: `202${i}-01-01`,
        kind: "announcement",
        title: `Event ${i}`,
      })),
    };
    render(<TimelineSection />);
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
    expect(screen.queryByText("Event 0")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "common.viewAll (5)" }));
    expect(screen.getByText("Event 0")).toBeTruthy();
  });

  it("keeps different notes with missing version numbers independently expandable", () => {
    game = {
      patchNotes: [
        { version: "", date: "2025-01-01", added: ["New area"] },
        { version: "", date: "2024-01-01", fixed: ["Camera bug"] },
      ],
    };
    render(<PatchNotesSection />);
    expect(screen.getByText("New area")).toBeTruthy();
    expect(screen.queryByText("Camera bug")).toBeNull();
    fireEvent.click(screen.getAllByRole("button")[1]!);
    expect(screen.getByText("Camera bug")).toBeTruthy();
    expect(screen.queryByText("New area")).toBeNull();
  });

  it("associates the FAQ button with its answer and hides it when collapsed", () => {
    game = { faq: [{ id: "first", question: "عدد اللاعبين؟", answer: "Two players" }] };
    render(<FaqSection />);
    const button = screen.getByRole("button", { name: "عدد اللاعبين؟" });
    const answer = screen.getByText("Two players");
    expect(button.getAttribute("aria-controls")).toBe(answer.id);
    expect(answer.hidden).toBe(true);
    fireEvent.click(button);
    expect(answer.hidden).toBe(false);
    expect(answer.dir).toBe("auto");
  });
});
