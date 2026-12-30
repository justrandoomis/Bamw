// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { Game } from "@/hub/types";
import {
  LanguagesSection,
  MultiplayerSection,
  NintendoSection,
  PerformanceSection,
  SourcesSection,
  StorageSection,
  Switch2Section,
} from "./Nintendo";

let game: Partial<Game>;
vi.mock("./hubContext", () => ({ useHub: () => ({ game }) }));
vi.mock("@/hub/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key, intlLocale: "en-US" }),
}));
vi.mock("@/hub/context/CurrencyContext", () => ({
  useCurrency: () => ({ formatConverted: () => "1 USD" }),
}));

afterEach(cleanup);

describe("game detail sections", () => {
  it("omits empty sections and missing flags rather than treating them as negative answers", () => {
    game = {
      nintendo: { runsOn: [] },
      storage: {},
      languages: [],
      multiplayer: { notes: " " },
    };
    const { container } = render(
      <>
        <NintendoSection />
        <Switch2Section />
        <PerformanceSection />
        <StorageSection />
        <LanguagesSection />
        <MultiplayerSection />
        <SourcesSection />
      </>,
    );
    expect(container.querySelector("section")).toBeNull();
  });

  it("shows explicit negatives, player counts and notes without inventing missing channels", () => {
    game = {
      gameIsOnline: false,
      gameIsOffline: true,
      multiplayer: { players: { min: 1, max: 4 }, sharedScreen: false, notes: "Local only" },
    };
    render(
      <>
        <NintendoSection />
        <MultiplayerSection />
      </>,
    );
    expect(screen.getByText("nintendo.onlineSupport").parentElement?.textContent).toContain(
      "common.no",
    );
    expect(screen.getByText("nintendo.offlineSupport").parentElement?.textContent).toContain(
      "common.yes",
    );
    expect(screen.queryByText("nintendo.regionLocked")).toBeNull();
    expect(screen.getByText("1–4")).toBeTruthy();
    expect(screen.getByText("Local only")).toBeTruthy();
    expect(screen.getByText("multiplayer.sharedScreen").parentElement?.textContent).toContain(
      "common.no",
    );
    expect(screen.queryByText("multiplayer.onlinePlayers")).toBeNull();
  });

  it("retains physical media requirements without a file size and hides unconfirmed sizes", () => {
    game = { nintendo: { runsOn: ["switch2"], gameKeyCard: { value: true, status: "confirmed" } } };
    const { rerender } = render(<StorageSection />);
    expect(screen.getByText("nintendo.gameKeyCardNote")).toBeTruthy();
    game.storage = { downloadSizeBytes: { value: 7 * 1024 ** 3, status: "unconfirmed" } };
    rerender(<StorageSection />);
    expect(screen.queryByText("7 GB")).toBeNull();
    expect(screen.getByText("common.notConfirmed")).toBeTruthy();
  });

  it("shows only documented performance values and real verified dates", () => {
    game = {
      performance: [
        {
          platform: "switch",
          verificationStatus: "unverified",
          verifiedAt: "2024-12-24",
          modes: [{ mode: "tv", frameRate: { value: "99", status: "confirmed" } }],
        },
        {
          platform: "switch2",
          verificationStatus: "official",
          verifiedAt: "2026-01",
          modes: [
            {
              mode: "tv",
              frameRate: { value: "60 FPS", status: "confirmed" },
              frameRateMin: { value: "30", status: "confirmed" },
              resolution: { value: "8K", status: "unconfirmed" },
            },
          ],
        },
      ],
    };
    const { container } = render(<PerformanceSection />);
    expect(screen.queryByText(/99|8K/)).toBeNull();
    expect(screen.getByText("60 FPS")).toBeTruthy();
    expect(screen.getByText("30 FPS")).toBeTruthy();
    expect(container.querySelectorAll("time")).toHaveLength(1);
    expect(container.querySelector("time")?.textContent).toContain("Jan 2026");
  });

  it("filters the language table by documented channel without losing native names", () => {
    game = {
      languages: [
        { name: "Arabic", code: "ar", nativeName: "العربية", channels: ["interface"] },
        { name: "English", code: "en", channels: ["audio", "interface"] },
      ],
    };
    render(<LanguagesSection />);
    const table = within(screen.getByRole("table"));
    expect(table.getByText("العربية")).toBeTruthy();
    expect(table.queryByText("languages.subtitles")).toBeNull();
    const audio = screen.getByRole("button", { name: /languages.audio/ });
    fireEvent.click(audio);
    expect(audio.getAttribute("aria-pressed")).toBe("true");
    expect(table.queryByText("Arabic")).toBeNull();
    expect(table.getByText("English")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /common.all/ }));
    expect(table.getByText("العربية")).toBeTruthy();
  });

  it("retains text citations, uses safe web links, and omits impossible source dates", () => {
    game = {
      dataSources: [
        { label: "Listing", url: "https://www.example.org/game", updatedAt: "2026-07-01" },
        { label: "Notes", updatedAt: "2026-02-30" },
        { label: "Unsafe", url: "javascript:alert(0)" },
      ],
    };
    const { container } = render(<SourcesSection />);
    expect(screen.getByRole("link").getAttribute("href")).toBe("https://www.example.org/game");
    expect(screen.getByText("example.org")).toBeTruthy();
    expect(screen.getByText("Notes")).toBeTruthy();
    expect(screen.getByText("Unsafe").closest("a")).toBeNull();
    expect(container.querySelectorAll("time")).toHaveLength(1);
    expect(container.querySelector("time")?.getAttribute("datetime")).toBe("2026-07-01");
  });
});
