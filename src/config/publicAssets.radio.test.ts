import { expect, it } from "vitest";
import { ASSET_BASE_URL, getDefaultRadioTracks, getRadioTracks } from "./publicAssets";

it("omits unavailable original music from playback, keeping replacement URLs selectable", () => {
  const missing = {
    id: "002",
    title: "Track 2",
    active: true,
    filename: "002_Dock_List_Tomodachi_Life.webm",
    fileUrl: ASSET_BASE_URL + "/Audio/Music/002_Dock_List_Tomodachi_Life.webm",
  };
  const replacement = { ...missing, fileUrl: "/api/files/assets/replacement.mp3" };
  expect(getDefaultRadioTracks()).toHaveLength(37);
  expect(getRadioTracks([missing]).some((t) => t.fileUrl === missing.fileUrl)).toBe(false);
  expect(getRadioTracks([missing, replacement])).toEqual([replacement]);
});
