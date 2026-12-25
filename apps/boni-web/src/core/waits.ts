/**
 * What waits on the device to be sent (docs/datos.md §11.2), as the bar counts it and its list says it: each page or
 * row once, with what changed in it.
 */
import type { DataValue } from "./agent.ts";
import type { DropRow, MadeEntry, NewRow, Refused } from "./made.ts";
import type { PageWrite, RowWrite, UnsentWrite } from "./unsent.ts";

export interface Waits {
  unsent: readonly UnsentWrite[];
  made: readonly MadeEntry[];
}
/** Something that waits: the page or row, and each thing of it that does. */
export interface Waiting {
  id: string;
  kind: "page" | "row";
  /** When it last changed here (epoch ms). */
  at: number;
  /** Made here, or deleted here. */
  made?: NewRow;
  drop?: DropRow;
  page?: PageWrite;
  row?: RowWrite;
  /** It is in the trash, or gone for good: it is not sent by itself. */
  gone?: "trash" | "purged";
  why?: Refused;
}

export function waitingIn({ unsent, made }: Waits): Waiting[] {
  const by = new Map<string, Waiting>();
  const of = (id: string, kind: Waiting["kind"], at: number) => {
    const w = by.get(id) ?? { id, kind, at };
    w.at = Math.max(w.at, at);
    by.set(id, w);
    return w;
  };
  for (const e of made) {
    const w = of(e.id, "row", e.at);
    if (e.kind === "new-row") w.made = e;
    else w.drop = e;
    if (e.why) w.why = e.why;
  }
  for (const u of unsent) {
    const w = of(u.id, u.kind === "row" ? "row" : "page", u.at);
    if (u.kind === "row") w.row = u;
    else if (u.kind === "page") w.page = u;
    if (u.gone) w.gone = u.purged ? "purged" : "trash";
  }
  return [...by.values()].sort((a, b) => b.at - a.at);
}

/** What was written in it, for the list and to be copied. */
export const typedIn = (w: Waiting): { values: Record<string, DataValue>; body?: string } => ({
  values: { ...w.made?.values, ...w.row?.values },
  ...(w.row?.body !== undefined ? { body: w.row.body } : w.made?.body ? { body: w.made.body } : {}),
});

/** What does not go by itself with the server there: what it refused, and with one of before (`old`), all of it. */
export const stuckIn = ({ made }: Waits, old: boolean): Waits => ({
  unsent: [],
  made: made.filter((e) => old || e.why),
});
