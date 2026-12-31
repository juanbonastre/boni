/**
 * A row made or deleted without network (docs/datos.md §11.6, DT-47 to DT-49), as it waits on the device: in
 * `made-offline.json`, which the app's own process keeps and changes as it is asked (`MadeOp`; the rules, in
 * apps/boni-desktop/made.cjs and Android's MadeLogic.kt). A row made here is one entry with all of it inside.
 */
import type { DataRow, DataValue } from "./agent.ts";

/** Why the server did not take it, as it said it: it waits, said, until he decides (DT-49). */
export interface Refused {
  code: string;
  /** The collection that is in the trash, for «Restaurar». */
  type?: string;
  collection?: string;
}
interface Waits {
  id: string;
  type: string;
  /** When it last changed here (epoch ms): it names what was sent, and orders; it decides nothing else. */
  at: number;
  /** It was sent, whether or not an answer came: the server may have it. */
  tried?: true;
  why?: Refused;
}
export interface NewRow extends Waits {
  kind: "new-row";
  values: Record<string, DataValue>;
  body: string;
  /** As it was each time it was sent with no answer yet: the server may have any of them, and they are this device's. */
  sent?: (Version & { at: number })[];
}
interface Version {
  values: Record<string, DataValue>;
  body: string;
}
export interface DropRow extends Waits {
  kind: "drop-row";
  title: string;
  /** Until which change of the server's log this device had everything as it deleted it, and that change's print. */
  seen: number;
  mark: string;
  /** The changes after that one which are this device's own: they are not somebody else's to ask about. */
  own: number[];
  /** Which deletion it is: sent twice, it asks once. */
  entry: string;
  /** The row it was, when it was made here. */
  row?: NewRow;
}
export type MadeEntry = NewRow | DropRow;

type Of = { by: string; id: string };
export type MadeOp =
  | (Of & { do: "new" } & Pick<NewRow, "type" | "values" | "body" | "at" | "tried" | "sent">)
  | (Of & { do: "edit"; values: Record<string, DataValue>; body?: string; at: number })
  | (Of & { do: "drop" } & Omit<DropRow, "kind" | "row" | "tried" | "why">)
  | (Of & { do: "made"; at: number })
  | (Of & { do: "why"; why: Refused })
  | (Of & { do: "own"; own: number[] })
  | (Of & { do: "try" | "undrop" | "out" })
  | { do: "took"; sent: { path: string; seq: number }[] }
  | { do: "forget" };

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const ok = (x: unknown): x is MadeEntry =>
  isObj(x) &&
  [x.id, x.type].every((v) => typeof v === "string") &&
  typeof x.at === "number" &&
  ((x.kind === "new-row" && isObj(x.values) && typeof x.body === "string") ||
    (x.kind === "drop-row" && typeof x.seen === "number" && Array.isArray(x.own)));

/** What waits of `user`'s in the list the app gave: another account's waits unseen until that one is back. */
export const madeBy = (list: readonly unknown[], user: string): MadeEntry[] =>
  list.filter((x) => isObj(x) && x.by === user).filter(ok);

export const rowOfMade = (e: NewRow): DataRow => ({
  id: e.id,
  type: e.type,
  values: e.values,
  updated: e.at,
  body: e.body,
});

/** What of it was sent before as something else, for the server to know those as this device's own. */
export const sentBefore = (e: Pick<NewRow, "at" | "sent">): Version[] =>
  (e.sent ?? []).filter((x) => x.at !== e.at).map(({ values, body }) => ({ values, body }));

/** The names of what goes of a row made here and of what went of it before, the last first (D-119). */
export const versionNames = (e: Pick<NewRow, "id" | "at" | "sent">): string[] =>
  [e.at, ...(e.sent ?? []).map((x) => x.at).reverse()]
    .filter((at, i, all) => all.indexOf(at) === i)
    .map((at) => `${e.id}@${at}`);

/** The order they go in: what was made, as it was made (its id says when), and at the end what was deleted. */
export const madeFirst = (list: readonly MadeEntry[]) => ({
  rows: list
    .filter((e): e is NewRow => e.kind === "new-row")
    .sort((a, b) => (a.id < b.id ? -1 : 1)),
  drops: list.filter((e): e is DropRow => e.kind === "drop-row"),
});

/** `v` with the record `was` called `now`. */
export const renamedIn = (v: DataValue, was: string, now: string): DataValue =>
  Array.isArray(v) ? (v.map((x) => (x === was ? now : x)) as DataValue) : v === was ? now : v;

/** Whether a value names one of these records: a relation to it. */
export const names = (v: DataValue, ids: ReadonlySet<string>) =>
  (Array.isArray(v) ? v : [v]).some((x) => typeof x === "string" && ids.has(x));
