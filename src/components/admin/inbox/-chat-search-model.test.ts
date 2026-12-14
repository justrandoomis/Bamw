/**
 * @vitest-environment jsdom
 *
 * The inbox's search across every chat, on the admin's device: the matched
 * words are marked exactly where the server said, recent searches stay few
 * and unrepeated, and the command palette's request opens the search once.
 */
import { beforeEach, describe, expect, it } from "vitest";

import {
  baghdadDay,
  dateFilter,
  forgetSearch,
  readRecentSearches,
  rememberSearch,
  requestChatSearch,
  snippetPieces,
  takeChatSearchRequest,
} from "./chatSearchModel";

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe("snippetPieces", () => {
  it("marks the matched ranges and keeps the rest as text", () => {
    expect(
      snippetPieces("gamer.ali77@outlook.com", [
        [6, 11],
        [12, 19],
      ]),
    ).toEqual([
      { text: "gamer.", mark: false },
      { text: "ali77", mark: true },
      { text: "@", mark: false },
      { text: "outlook", mark: true },
      { text: ".com", mark: false },
    ]);
  });

  it("ignores ranges that overlap or fall outside the text", () => {
    expect(
      snippetPieces("abc", [
        [0, 2],
        [1, 3],
        [9, 12],
      ]),
    ).toEqual([
      { text: "ab", mark: true },
      { text: "c", mark: false },
    ]);
  });
});

describe("recent searches", () => {
  it("keeps the newest first, without repeats, at most eight", () => {
    for (let i = 0; i < 10; i++) rememberSearch(`q${i}`);
    rememberSearch("q5");
    const recent = readRecentSearches();
    expect(recent[0]).toBe("q5");
    expect(recent.length).toBe(8);
    expect(new Set(recent).size).toBe(8);
  });

  it("forgets one, or all", () => {
    rememberSearch("a");
    rememberSearch("b");
    expect(forgetSearch("a")).toEqual(["b"]);
    expect(forgetSearch(null)).toEqual([]);
    expect(window.localStorage.length).toBe(0);
  });
});

describe("opening the search from the command palette", () => {
  it("is taken once, whether the inbox was mounted or not", () => {
    requestChatSearch();
    expect(takeChatSearchRequest()).toBe(true);
    expect(takeChatSearchRequest()).toBe(false);
  });
});

describe("date filter", () => {
  const noon = Date.parse("2026-12-15T09:00:00Z"); // 12:00 in Baghdad
  it("counts days in Baghdad", () => {
    expect(baghdadDay(0, noon)).toBe("2026-12-15");
    expect(dateFilter("7", { from: "", to: "" }, noon)).toEqual({ from: "2026-12-09" });
    expect(dateFilter("any", { from: "", to: "" }, noon)).toEqual({});
    expect(dateFilter("custom", { from: "2026-11-01", to: "" }, noon)).toEqual({
      from: "2026-11-01",
    });
  });
});
