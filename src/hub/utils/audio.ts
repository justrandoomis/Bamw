/** Game details use the same sound switch and player as the storefront. */
import { playSound as playCentralSound } from "@/utils/audio";
import { useSettingsStore } from "@/store/useSettingsStore";

export type SoundName = "hover" | "select" | "confirm" | "toggle_on" | "toggle_off" | "alert";

const SOUND_NAME_BRIDGE: Record<SoundName, string> = {
  hover: "hover_s",
  select: "klick",
  confirm: "bumper_end",
  toggle_on: "turn_on",
  toggle_off: "turn_off",
  alert: "error",
};

export function isSoundEnabled(): boolean {
  return useSettingsStore.getState().soundEnabled;
}

export function setSoundEnabled(next: boolean): void {
  useSettingsStore.getState().setSoundEnabled(next);
}

export function playSound(name: SoundName): void {
  playCentralSound(SOUND_NAME_BRIDGE[name], 0.6);
}
