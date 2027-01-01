/** The sections «Ajustes» has here, in its order: its tabs, and what «Buscar» finds of it (task 384). */
import { type ClientSettings, host } from "../host.ts";
import { configured } from "../store.ts";

export type Section =
  | "account"
  | "models"
  | "voice"
  | "ai"
  | "decisions"
  | "mail"
  | "banks"
  | "connections"
  | "notices"
  | "situations"
  | "data"
  | "server"
  | "appearance"
  | "desktop";

/** `knows`: what the server said that it has (`PageLinks`), for a section that not every server has. */
export function settingsSections(
  settings: ClientSettings,
  knows: readonly string[] = [],
): Section[] {
  const linked = configured(settings);
  const offline = !!(host.desktop || host.phone);
  return [
    "account",
    // What was the page «Modelos» (design audit, 2026-10-25): what configures Boni lives here.
    ...(linked ? (["models"] as const) : []),
    ...(linked && host.voice?.models ? (["voice"] as const) : []),
    ...(linked ? (["ai", "decisions", "mail", "banks"] as const) : []),
    ...(linked && knows.includes("web-keys") ? (["connections"] as const) : []),
    ...(linked ? (["notices"] as const) : []),
    ...(linked && knows.includes("situations") ? (["situations"] as const) : []),
    ...(linked && (host.saveExport || settings.backup || offline) ? (["data"] as const) : []),
    ...(linked ? (["server"] as const) : []),
    "appearance",
    ...(host.desktop ? (["desktop"] as const) : []),
  ];
}
