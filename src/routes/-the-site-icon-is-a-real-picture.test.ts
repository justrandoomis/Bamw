/**
 * The tab icon is a picture a browser can open.
 *
 * Until 2026-12-05 public/favicon.png had been saved through a text encoder:
 * every byte above 0x7F was replaced by U+FFFD («EF BF BD»), so it began
 * `EF BF BD 50 4E 47` instead of the PNG signature, no browser could draw it,
 * and it was still downloaded at high priority on every page. Binary files
 * here must keep their bytes; this test reads them as bytes.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const publicFile = (name: string) => readFileSync(path.resolve(process.cwd(), "public", name));
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const REPLACEMENT_CHARACTER = Buffer.from([0xef, 0xbf, 0xbd]);

describe("the site icon", () => {
  it.each(["favicon.png", "apple-touch-icon.png"])("%s is a PNG, not text", (name) => {
    const bytes = publicFile(name);
    expect(bytes.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
    expect(bytes.includes(REPLACEMENT_CHARACTER)).toBe(false);
  });

  it("favicon.ico is an icon whose every image is a PNG", () => {
    const bytes = publicFile("favicon.ico");
    expect(bytes.readUInt16LE(0)).toBe(0);
    expect(bytes.readUInt16LE(2)).toBe(1);
    const count = bytes.readUInt16LE(4);
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i += 1) {
      const entry = 6 + 16 * i;
      const size = bytes.readUInt32LE(entry + 8);
      const offset = bytes.readUInt32LE(entry + 12);
      expect(offset + size).toBeLessThanOrEqual(bytes.length);
      expect(bytes.subarray(offset, offset + 8).equals(PNG_SIGNATURE)).toBe(true);
    }
  });

  it("favicon.svg is an SVG", () => {
    const text = publicFile("favicon.svg").toString("utf8");
    expect(text.trimStart().startsWith("<svg")).toBe(true);
    expect(text).toContain('viewBox="0 0 64 64"');
  });
});
