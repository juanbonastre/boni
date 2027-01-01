/**
 * «Recientes»: what was opened last on this device.
 */

import { keep } from "./lists.ts";
import { FILES, get, RECENT_MAX, type Recent, type State, set } from "./state.ts";

/** Something gone out of «Recientes». */
export function forgetRecent(...ids: string[]) {
  const recent = get().recent.filter((r) => !ids.includes(r.id));
  if (recent.length === get().recent.length) return;
  set({ recent });
  void keep(FILES.recent, { items: recent });
}
/** What «Recientes» had before something was deleted, back once it is undone; what was opened since stays first. */
export function recentBack(before: readonly Recent[]) {
  const now = get().recent;
  const back = before.filter((r) => !now.some((n) => n.kind === r.kind && n.id === r.id));
  if (!back.length) return;
  const recent = [...now, ...back].slice(0, RECENT_MAX);
  set({ recent });
  void keep(FILES.recent, { items: recent });
}

/** Something opened: first in «Recientes» (on this device). */
export function noteRecent(item: Recent) {
  const recent = [
    item,
    ...get().recent.filter((r) => !(r.kind === item.kind && r.id === item.id)),
  ].slice(0, RECENT_MAX);
  set({ recent });
  void keep(FILES.recent, { items: recent });
}
/** The title a row of «Recientes» has in `s`, where this device holds the row: open, in its table or in the tree. */
export function rowTitleIn(
  s: State,
  r: Extract<Recent, { kind: "row" }>,
  where: "row" | "rows" | "tree",
) {
  const field = s.dataTypes?.find((x) => x.id === r.type)?.titleField ?? "";
  const v =
    where === "tree"
      ? s.tree?.notes.find((n) => n.id === r.id)?.title
      : (where === "row"
          ? s.row?.id === r.id && s.row
          : s.rows[r.type]?.rows.find((x) => x.id === r.id)) || undefined;
  return typeof v === "object" ? v.values[field] : v;
}
