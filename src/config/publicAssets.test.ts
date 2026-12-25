import { describe, expect, it } from "vitest";
import { PUBLIC_SERVICES_IMAGES, originalServiceTile } from "./publicAssets";

describe("homepage connection reuse", () => {
  it.each(Object.entries(PUBLIC_SERVICES_IMAGES))("loads %s on the storefront connection", (name, src) => {
    const url = new URL(src);
    expect(url.origin).toBe("https://banan.to");
    expect(url.pathname).toMatch(/^\/cdn-cgi\/image\//);
    if (name !== "hangBanner") {
      const original = originalServiceTile(src);
      expect(original).toBe("https://assets.banan.to/Images/Services/" + src.split("/").at(-1));
      expect(originalServiceTile(original!)).toBeNull();
    }
  });

  it("never retries an arbitrary URL as a service tile", () => {
    const tile = PUBLIC_SERVICES_IMAGES.addGame;
    expect(originalServiceTile(tile.replace("banan.to/", "example.invalid/"))).toBeNull();
    expect(originalServiceTile(tile + "?redirect=1")).toBeNull();
    expect(originalServiceTile(tile.replace("Add_game", "../other"))).toBeNull();
  });
});
