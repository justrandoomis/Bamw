import type { Game } from "@/hub/types";

export function hasNintendoDetails(game: Game) {
  const nin = game.nintendo;
  return Boolean(
    nin?.runsOn.length ||
    nin?.notes ||
    nin?.switch2Only ||
    nin?.switch2Edition?.available ||
    (nin?.switch2Enhanced?.available && !hasSwitch2Details(game)) ||
    nin?.playModes?.length ||
    nin?.formats?.length ||
    nin?.features?.length ||
    nin?.switchOnline?.note ||
    nin?.switchOnline?.requiredForOnlinePlay ||
    nin?.switchOnline?.requiredForCoreGame ||
    (game.gameIsOnline ?? game.nintendo?.gameIsOnline) !== undefined ||
    (game.gameIsOffline ?? game.nintendo?.gameIsOffline) !== undefined ||
    (game.gameLanguageLocked ?? game.nintendo?.gameLanguageLocked) !== undefined,
  );
}

export function hasSwitch2Details(game: Game) {
  const enhanced = game.nintendo?.switch2Enhanced;
  return Boolean(enhanced?.available && enhanced.enhancements?.length);
}

export function hasStorageDetails(game: Game) {
  const storage = game.storage;
  return Boolean(
    storage?.downloadSizeBytes ||
    storage?.requiredSpaceBytes ||
    storage?.latestUpdateSizeBytes ||
    storage?.additionalDownloadBytes ||
    storage?.microSdRecommended ||
    storage?.notes ||
    game.nintendo?.gameKeyCard ||
    game.nintendo?.physicalRequiresDownload,
  );
}

export function hasMultiplayerDetails(game: Game) {
  return Object.values(game.multiplayer ?? {}).some((value) =>
    typeof value === "string" ? value.trim() !== "" : value != null,
  );
}
