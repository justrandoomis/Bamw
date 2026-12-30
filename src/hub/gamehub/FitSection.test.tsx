// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { SimilarGame } from "@/hub/types";
import { FitSection } from "./Overview";

const pick: SimilarGame = {
  slug: "just-dance",
  title: "Just Dance: Decades of Hits - Nintendo Switch 2 Edition",
  coverUrl: "/cover.jpg",
  reasons: [{ kind: "genre", text: "نوع مشابه: الموسيقى والحفلات" }],
  matchScore: 0.81,
};

vi.mock("./hubContext", () => ({ useHub: () => ({ game: { similar: [pick] } }) }));
vi.mock("@/hub/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, ...props }: ComponentProps<"a"> & { to: string }) => <a href={to} {...props} />,
}));

afterEach(cleanup);

it("isolates mixed-direction recommendation text and keeps the percentage in the same link", () => {
  render(
    <div dir="rtl">
      <FitSection />
    </div>,
  );

  const link = screen.getByRole("link");
  expect(link.getAttribute("href")).toBe("/product/just-dance");
  expect(screen.getByText(pick.title).closest("bdi")).not.toBeNull();
  expect(screen.getByText(pick.reasons[0].text).closest("bdi")).not.toBeNull();
  const score = screen.getByText("81%");
  expect(score.dir).toBe("ltr");
  expect(score.closest("a")).toBe(link);
});
