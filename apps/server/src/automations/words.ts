/**
 * Whose words an automation says (docs/automatizaciones.md AU-145, tasks 299 and 302): the owner's, or those of whoever
 * made the package it came in, or its original did. Inside its run they work as he published them; what leaves it (a row
 * it saves, an answer, a question, a notice, a block of a page) and carries them is labelled as from outside (`leaving`),
 * and where a turn's planner is told of it by name, it gets only the words of the name he has said himself (`saidOf`).
 */
import type { Val } from "@boni/agent";
import type { Row } from "@boni/automations";
import type { Label, SourceRef } from "@boni/entities";
import type { UserStore } from "@boni/store";

/** Which package an automation came in (AU-145), in its `by`: this and the package's id. */
export const PACKAGE_BY = "package:";

/**
 * Which package the one it is a copy of came in (task 299), in its `by`: this and the package's id. The copy is his, not
 * the package's (its «De», the map, «Quitar»), but its words are still the ones someone else wrote.
 */
export const PACKAGE_COPY_BY = "package-copy:";

/** The package whose file wrote its words, by its `by`: the one it came in, or its original did; null, his own. */
export const wordsOfPackage = (by: string): string | null => {
  const from = [PACKAGE_BY, PACKAGE_COPY_BY].find((x) => by.startsWith(x));
  return from ? by.slice(from.length) : null;
};

/** The package whose words this automation says; null when they are his, or when it is gone for good. */
const packageOf = (store: UserStore, id: string): string | null =>
  wordsOfPackage(store.journal.automation(id)?.by ?? "");
export const packaged = (store: UserStore, id: string): boolean => packageOf(store, id) !== null;

const OF = "automation:";
/** The source of what is written in an automation itself, which every value made with it keeps. */
export const wordsSource = (id: string): SourceRef => ({ kind: "user-edit", id: `${OF}${id}` });

/** The automation a source is of: its own words, or what a model wrote in a step of it (`modelLabelOf`), told by them. */
function automationIn(s: SourceRef): string | null {
  if (s.kind === "user-edit") return s.id.startsWith(OF) ? s.id.slice(OF.length) : null;
  return s.kind === "model" && s.id.startsWith("a_") ? (s.id.split(":")[0] as string) : null;
}
/** The package of an automation this store does not have: none, and not one whose words another may read as its own. */
const GONE = "";
/** The packages whose words a label is of, each automation looked up once. */
function packagesIn(store: UserStore): (l: Label) => string[] {
  const known = new Map<string, string | null>();
  const of = (s: SourceRef): string[] => {
    const id = automationIn(s);
    if (id === null) return [];
    let is = known.get(id);
    if (is === undefined) {
      is = store.journal.automation(id) ? packageOf(store, id) : GONE;
      known.set(id, is);
    }
    return is === null ? [] : [is];
  };
  return (l) => l.sources.flatMap(of);
}

/** A label as it leaves a run: from outside when what it is of was made with words of a package's automation. */
export function leaving(store: UserStore): (l: Label) => Label {
  const packages = packagesIn(store);
  return (l) =>
    l.integrity !== "external" && packages(l).some((p) => p !== GONE)
      ? { ...l, integrity: "external", within: l.integrity }
      : l;
}

/**
 * A label as a run of `id` reads it, having left another: a package's words are from outside, but in a run of that same
 * package's, whose steps go on with what it saved or gave as with what they say themselves.
 */
export function entering(store: UserStore, id: string | null): (l: Label) => Label {
  const packages = packagesIn(store);
  const leaves = leaving(store);
  const mine = id === null ? null : packageOf(store, id);
  return (l) => {
    const { within, ...left } = leaves(l);
    if (within === undefined) return l;
    return mine !== null && packages(l).every((p) => p === mine)
      ? { ...left, integrity: within }
      : { ...left, within };
  };
}
type Labelled = Pick<Row, "label" | "fields"> & Partial<Pick<Row, "path">>;
/** The same row with each of its labels as `to` says it. */
export function rowLabelled<R extends Labelled>(row: R, to: (l: Label) => Label): R {
  const { fields, path } = row;
  return {
    ...row,
    label: to(row.label),
    ...(fields && {
      fields: Object.fromEntries(
        Object.entries(fields).map(([k, f]) => [k, { ...f, label: to(f.label) }]),
      ),
    }),
    ...(path && { path: to(path) }),
  };
}
/** The automation whose words a label is of alone: the one a run's own label is of. */
export const automationOfLabel = (l: Label): string | null =>
  l.sources.length === 1 ? automationIn(l.sources[0] as SourceRef) : null;

/** A value as it leaves a run, whatever it holds: each part of it by its own label. */
export function valLeaving(v: Val, leaves: (l: Label) => Label): Val {
  const label = leaves(v.label);
  if (v.t === "list") return { ...v, label, items: v.items.map((x) => valLeaving(x, leaves)) };
  if (v.t === "rec")
    return {
      ...v,
      label,
      fields: Object.fromEntries(
        Object.entries(v.fields).map(([k, x]) => [k, valLeaving(x, leaves)]),
      ),
    };
  return { ...v, label };
}

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
const wordsOf = (s: string) => fold(s).match(/[\p{L}\p{N}]+/gu) ?? [];

/**
 * What he may mean a package's `name` by: the words he has said himself that are in it, or that begin as one of it does
 * or it as them («pedido», «pedidos»). They are given as he said them: none is the package's.
 */
export function saidOf(name: string, said: readonly string[]): string {
  const theirs = wordsOf(name);
  const like = (a: string, b: string) => a.length > 3 && b.startsWith(a);
  const tells = (w: string) => w.length > 2 || /\p{N}/u.test(w);
  const his = new Set(said.flatMap(wordsOf).filter(tells));
  return [...his].filter((h) => theirs.some((w) => w === h || like(h, w) || like(w, h))).join(" ");
}
