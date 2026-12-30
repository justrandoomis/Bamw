import { describe, expect, it } from "vitest";
import { gameFromProduct } from "./fromProduct";

describe("Nintendo release details", () => {
  it("distinguishes explicit hardware compatibility from the device named in a listing", () => {
    const original = gameFromProduct({ platform: "switch1", switch2Enhanced: "False" });
    expect(original.nintendo?.runsOn).toEqual(["switch"]);
    expect(original.platforms).toEqual(["switch"]);
    const compatible = gameFromProduct(
      {
        platform: "switch1",
        switch2Compatible: "True",
        nintendoNotes: "يدعم الجهازين",
        nintendoNotesEn: "Runs on both",
      },
      "en",
    );
    expect(compatible.nintendo?.runsOn).toEqual(["switch", "switch2"]);
    expect(compatible.nintendo?.notes).toBe("Runs on both");
    expect(compatible.nintendo?.switch2Enhanced).toBeUndefined();
    const upgraded = gameFromProduct({
      platform: "switch1",
      switch2Enhanced: "True",
      switch2Features: "HDR\nImproved loading",
    });
    expect(upgraded.platforms).toEqual(["switch", "switch2"]);
    expect(upgraded.nintendo?.switch2Enhanced?.enhancements?.map((f) => f.label)).toEqual([
      "HDR",
      "Improved loading",
    ]);
    expect(gameFromProduct({ platform: "both" }).nintendo?.runsOn).toEqual(["switch", "switch2"]);
    expect(gameFromProduct({ platform: "Nintendo Switch 2" }).nintendo?.runsOn).toEqual([
      "switch2",
    ]);
    expect(gameFromProduct({ platform: "switch1", switch2Exclusive: "True" }).platforms).toEqual([
      "switch2",
    ]);
  });

  it("handles legacy flags without turning blanks into false", () => {
    const game = gameFromProduct({
      nintendoPlayModes: ["TV mode", "Tabletop mode"],
      handheldMode: "True",
      tvMode: "False",
      nintendoGameKeyCard: "",
      nintendoCloudSaves: "True",
      nintendoPhysicalNeedsDownload: "False",
      nintendoNotes: "Controller required",
      gameIsOnline: "True",
      gameLanguageLocked: "False",
      mpCoop: "True",
      mpCompetitive: "False",
      mpSharedScreen: "",
      mpLocalPlayers: "1-4",
      mpOnlinePlayers: "False",
    });
    expect(game.nintendo?.playModes).toEqual(["handheld", "tabletop"]);
    expect(game.nintendo?.features).toEqual([{ id: "cloud-saves", supported: true }]);
    expect(game.nintendo?.gameKeyCard).toBeUndefined();
    expect(game.nintendo?.physicalRequiresDownload?.value).toBe(false);
    expect(game.nintendo?.notes).toBe("Controller required");
    expect(game.gameIsOnline).toBe(true);
    expect(game.gameIsOffline).toBeUndefined();
    expect(game.gameLanguageLocked).toBe(false);
    expect(game.multiplayer).toEqual({
      coop: true,
      competitive: false,
      localPlayers: { min: 1, max: 4 },
      onlineMultiplayer: false,
    });
    expect(gameFromProduct({ mpCoop: "", mpSplitScreen: "unknown" }).multiplayer).toBeUndefined();
  });

  it("keeps supported languages even if only some have documented channels", () => {
    const game = gameFromProduct({
      supportedLanguages: "Japanese, English, French",
      languagesAudio: "English",
      languagesInterface: "Japanese",
    });
    expect(game.languages?.find((l) => l.name === "Japanese")?.channels).toEqual(["interface"]);
    expect(game.languages?.find((l) => l.name === "English")?.channels).toEqual(["audio"]);
    expect(game.languages?.find((l) => l.name === "French")?.channels).toEqual([]);
  });

  it("reads Nintendo file sizes in MB and GB and keeps the download and free space distinct", () => {
    const game = gameFromProduct({
      size: "659.0 MB",
      requiredSpaceGb: "1.2",
      storageNotes: "Allow space for updates",
    });
    expect(game.storage?.downloadSizeBytes?.value).toBe(659 * 1024 ** 2);
    expect(game.storage?.requiredSpaceBytes?.value).toBe(Math.round(1.2 * 1024 ** 3));
    expect(game.storage?.notes).toBe("Allow space for updates");
    expect(gameFromProduct({ size: "1 GB / 2 GB" }).storage).toBeUndefined();
  });

  it("keeps output and game resolutions distinct and declines to confirm unknown measurements", () => {
    const game = gameFromProduct({
      devicePerformance: [
        {
          device: "Nintendo Switch",
          tv: { resolution: "720p", outputResolution: "1080p", fps: "60" },
        },
        { device: "Nintendo Switch 2", verificationStatus: "official", tv: { fps: "60" } },
      ],
    });
    const original = game.performance?.find((p) => p.platform === "switch")?.modes?.[0];
    expect(original?.resolution?.value).toBe("720p");
    expect(original?.outputResolution?.value).toBe("1080p");
    expect(original?.frameRate?.status).toBe("unconfirmed");
    expect(
      game.performance?.find((p) => p.platform === "switch2")?.modes?.[0].frameRate?.status,
    ).toBe("confirmed");
  });
});
