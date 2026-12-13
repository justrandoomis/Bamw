import { describe, expect, it } from "vitest";

import mascot from "./bananto_logo.webp.asset.json";

/*
  The manifest pointed at `/__l5e/assets-v1/…`, a path only the Lovable editor
  serves. On banan.to it answered nothing, so the mascot above the reset
  screens, the Telegram pages and the admin frame was a broken-image icon. It
  now names the copy the sign-in card already draws.
*/
describe("the bundled logo manifest", () => {
  it("names a URL the live shop serves, not an editor-only path", () => {
    expect(mascot.url).not.toMatch(/^\/__l5e\//);
    expect(mascot.url).toBe("https://assets.banan.to/Images/Ui/Logo.webp");
  });
});
