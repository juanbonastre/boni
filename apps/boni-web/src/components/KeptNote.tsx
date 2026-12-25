/**
 * What is open comes from this device's copy, the server not answering (docs/datos.md §11.5): of when it is, under the
 * top bar, and «Reintentar». It goes by itself once the server gives it again.
 */
import { HardDriveDownload } from "lucide-react";
import { whenWords } from "../automations/runWords.ts";
import { deviceZone } from "../core/clock.ts";
import { askAgain, useStore } from "../store.ts";

const ofRow = (key: string, id: string) => key === `row:${id}` || key === `related:${id}`;

/** Of when the oldest of what is on the screen is, among what was shown from the copy; null with none. */
function shownFrom(s: ReturnType<typeof useStore.getState>): number | null {
  const { view: v, side } = s;
  const on = (key: string) =>
    v.kind === "page"
      ? key === `page:${v.id}` || key.startsWith(`table:${v.id}/`) || key.startsWith("blocks:")
      : v.kind === "collection"
        ? key === `rows:${v.type}`
        : v.kind === "row" && ofRow(key, v.id);
  const at = Object.entries(s.fromCopy)
    .filter(([key]) => on(key) || (side && ofRow(key, side.id)))
    .map(([, ms]) => ms);
  return at.length ? Math.min(...at) : null;
}

export const useKeptWords = (at: number | null): string => {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language) === "en" ? "en" : "es";
  return at === null
    ? ""
    : t("offline.kept", { when: whenWords(t, lang, deviceZone(), at, Date.now()) });
};

export function KeptNote() {
  const t = useStore((s) => s.t);
  const at = useStore(shownFrom);
  const words = useKeptWords(at);
  if (at === null) return null;
  return (
    <div className="kept-note" role="status">
      <HardDriveDownload size={14} strokeWidth={1.8} aria-hidden="true" />
      <span>{words}</span>
      <button type="button" className="btn ghost small" onClick={askAgain}>
        {t("load.again")}
      </button>
    </div>
  );
}
