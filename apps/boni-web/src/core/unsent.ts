/**
 * What was typed on a page or a note and has no answer from the server yet (task 100, D-65): the writes in flight, the
 * one waiting for its pause, and those the server could not take. As the window goes they are kept on the device at
 * once (the desktop's main process takes each out when its answer comes, even with the window gone); the next start
 * sends them again, and what the device shows meanwhile is them. Calendar's queue does the same (task 98).
 */
import { emptyPage, type PageLimitPassed, type PageSpec, pageLimits, textMark } from "@boni/views";
import type { DataRow, DataValue, Page } from "./agent.ts";
import { blocksSent } from "./noteMerge.ts";

export interface PagePatch {
  title?: string;
  icon?: string;
  spec?: PageSpec;
}

/**
 * The server's copy of a page that a kept write was made on (task 209): its version, which the save names, and what
 * it held, which a refusal for being stale is merged against. It travels with the write to the device, so a write
 * sent again at the next start merges with what changed meanwhile instead of writing over it.
 */
export interface PageBase {
  version: number;
  title: string;
  icon: string;
  spec: PageSpec;
}

/**
 * What a note's kept text was made on (task 245): the server's text then (`base`), which a refusal for having changed is
 * merged against, and the marks (`textMark`) of that one and of those sent from here since (`was`): the server writes
 * the text only over one of them. `own`: the marks of the blocks those had and `base` does not (`blocksSent`), so
 * that joined with what another device wrote on one of them, nothing of this one's is taken for the other's (task 248).
 */
export interface BodyMade {
  base: string;
  was: string[];
  own?: string[];
}
const OWN = 200;
const bothOwn = (a: readonly string[] = [], b: readonly string[] = []) => {
  const own = [...new Set([...a, ...b])].slice(-OWN);
  return own.length ? { own } : {};
};
/** `made` with one more text the server may have from here. */
export const alsoSent = (made: BodyMade, text: string): BodyMade => {
  const mark = textMark(text);
  if (made.was.includes(mark)) return made;
  return {
    base: made.base,
    was: [...made.was, mark].slice(-20),
    ...bothOwn(made.own, blocksSent(made.base, text)),
  };
};

/**
 * A page's copy as its base. One with no version (a device's copy of an app before task 209, a page this version
 * cannot read) has 0, which no page of the server has: a save made on it is refused as stale and merged, never taken
 * for one made on the page as it is now.
 */
export const baseOf = (p: {
  version?: number;
  title: string;
  icon: string;
  spec: PageSpec;
}): PageBase => ({ version: p.version ?? 0, title: p.title, icon: p.icon, spec: p.spec });

/** An empty page as a base: a page made here as the server makes it (version 1), or a copy this device never had (0). */
export const blankBase = (version: 0 | 1): PageBase => ({
  version,
  title: "",
  icon: "",
  spec: emptyPage(),
});

/**
 * `path` and `at` are what the desktop's main process reads (`apps/boni-desktop/unsent.cjs`). A page made here and
 * not yet on the server (task 109, D-70) is two entries: its `new-page` (that it exists, with the id this device gave
 * it, which the server keeps) first, and its `page` write (what was typed in it), sent only once the page exists.
 */
export type UnsentWrite = {
  /**
   * Where it goes, with PUT: `api/pages/<id>` or `api/data/rows/<id>`. A `new-page` goes with POST to `api/pages`; its
   * path is that and its id after a `#`, one per page.
   */
  path: string;
  /** When it last changed here (epoch ms): an answer to a request that left after it means it arrived. */
  at: number;
  id: string;
  /**
   * The server answered that it is in the trash (task 211, problem 10): what was typed stays kept and is not sent
   * again by itself, until «Restaurar» or something else typed in it.
   */
  gone?: true;
  /** With `gone`: it was deleted for good (task 244), so no «Restaurar» brings it back; this is the only copy. */
  purged?: true;
} & (
  | {
      kind: "page";
      patch: PagePatch;
      /** What it was made on (none: only a name or an icon, which replaces itself alone). */
      base?: PageBase;
      /** The marks of its saves sent on `base` with no answer yet (core/pageMerge.ts `pageMark`). */
      sent?: string[];
    }
  | {
      kind: "row";
      values: Record<string, DataValue>;
      body?: string;
      /** What its text was made on; with none it is written over whatever there is. */
      bodyMade?: BodyMade;
      /**
       * Each field's values this device knows it had (task 211, problem 22): the one it was changed from and those
       * written here since. The server writes the field only over one of them. None for a field: written as it is.
       */
      was?: Record<string, DataValue[]>;
      /**
       * Each field's column as it was seen when it was written: the collection it was shown in and the change of the
       * server's log its columns were of («t_x~4210»). An id says nothing by itself: another change of the collection,
       * or of the row's, may have made it another column's or another option's (D-12).
       */
      seen?: Record<string, string>;
      /**
       * It did not get to the server as it was written (docs/datos.md DT-48): it goes to be joined with what the row
       * is by then, what clashes to the Bandeja, and not to be refused for having changed.
       */
      late?: true;
      /** Which write it is to the server, sent more than once: the same while anything of it waits. */
      entry?: string;
      /**
       * Of each field (`body`, its text), the names of its writes, the last first: the one that goes, then those it
       * takes the place of, which may still be on their way (D-119, `named`).
       */
      ids?: Record<string, string[]>;
      /** Refused, none of it is made: it is not sent again a field at a time (a button's values, D-170). */
      whole?: true;
    }
  | { kind: "new-page"; parent: string | null }
);
export type PageWrite = Extract<UnsentWrite, { kind: "page" }>;

/** A page made here, to be made on the server with this `id` (the server answers the same page if it already is). */
export const newPageWrite = (id: string, parent: string | null, at: number): UnsentWrite => ({
  path: `api/pages#${id}`,
  at,
  id,
  kind: "new-page",
  parent,
});

/** The page `id` is made here and not yet on the server: its writes wait for it. */
export const creating = (list: readonly UnsentWrite[], id: string) =>
  list.some((x) => x.kind === "new-page" && x.id === id);

/** The list once the server has made page `id`: its `new-page` entry leaves, and its writes may go. */
export const made = (list: readonly UnsentWrite[], id: string): UnsentWrite[] =>
  list.filter((x) => !(x.kind === "new-page" && x.id === id));

/**
 * The list once page `from` turned out to be `to` on the server (a server before task 109 gives a page its own id):
 * what was typed in it goes to `to`, the later fields over the earlier ones if `to` has a write already.
 */
export function renamed(list: readonly UnsentWrite[], from: string, to: string): UnsentWrite[] {
  const mine = list.find((x) => x.kind === "page" && x.id === from);
  if (mine?.kind !== "page" || from === to) return [...list];
  const moved = pageWrite(to, mine.patch, mine.at);
  const rest = list.filter((x) => x !== mine);
  const there = rest.find((x) => x.kind === "page" && x.id === to);
  if (there?.kind !== "page") return [...rest, moved];
  const late = there.at > mine.at ? there : moved;
  const early = late === there ? moved : there;
  if (late.kind !== "page" || early.kind !== "page") return rest;
  return rest.map((x) => (x === there ? { ...late, patch: { ...early.patch, ...late.patch } } : x));
}

export const pageWrite = (id: string, patch: PagePatch, at: number): PageWrite => ({
  path: `api/pages/${encodeURIComponent(id)}`,
  at,
  id,
  kind: "page",
  patch,
});

export const rowWrite = (
  id: string,
  values: Record<string, DataValue>,
  body: string | undefined,
  at: number,
  was?: Record<string, DataValue[]>,
  made?: BodyMade,
): RowWrite => ({
  path: `api/data/rows/${encodeURIComponent(id)}`,
  at,
  id,
  kind: "row",
  values,
  ...(body !== undefined ? { body, ...(made ? { bodyMade: made } : {}) } : {}),
  ...(was && Object.keys(was).length ? { was } : {}),
});

/** What a row's write has beside what it writes, for what is left of it or takes its place: of several, in order. */
export const lateOf = (...of: RowWrite[]): Pick<RowWrite, "late" | "entry" | "seen" | "ids"> => {
  const entry = of.find((w) => w.entry)?.entry;
  let seen: Record<string, string> = {};
  // A field written again is as it was seen the last time.
  for (const w of of)
    seen = {
      ...Object.fromEntries(Object.entries(seen).filter(([f]) => !(f in w.values))),
      ...w.seen,
    };
  let ids: Record<string, string[]> = {};
  // Those of what it writes: a field that is out of it was answered, and written again it is another write.
  for (const w of of)
    ids = idsOf(
      ids,
      Object.fromEntries(
        Object.entries(w.ids ?? {}).filter(([f]) =>
          f === "body" ? w.body !== undefined : f in w.values,
        ),
      ),
    );
  return {
    ...(of.some((w) => w.late) ? { late: true } : {}),
    ...(entry ? { entry } : {}),
    ...(Object.keys(seen).length ? { seen } : {}),
    ...(Object.keys(ids).length ? { ids } : {}),
  };
};
/** More names of a field's writes than these are not kept: the oldest go. */
const MOST_IDS = 100;
/** The names of an earlier write and of a later one, joined: the later's first. */
function idsOf(a: Record<string, string[]>, b: Record<string, string[]>): Record<string, string[]> {
  const out = { ...a };
  for (const [f, l] of Object.entries(b))
    out[f] = [...new Set([...l, ...(a[f] ?? [])])].slice(0, MOST_IDS);
  return out;
}
/**
 * A row's write with the name of what goes of each field (`ids`): given as he writes it, and as it is sent if it had
 * none. A name ends in the mark of what it was given to: the
 * same thing sent again keeps its own, and what says something else gets another, in front of those it takes the place
 * of. The server looks at the mark too, so a write is never taken for one that said another thing. Of the user's own
 * rows alone.
 */
export function named(w: RowWrite, newName: () => string): RowWrite {
  if (!/^e_/.test(w.id)) return w;
  const ids = { ...w.ids };
  const all = [
    ...Object.entries(w.values).map(([f, v]) => [f, JSON.stringify(v ?? null)] as const),
    ...(w.body === undefined ? [] : [["body", w.body] as const]),
  ];
  let name = "";
  for (const [f, said] of all) {
    const mark = `.${textMark(said)}`;
    const had = ids[f] ?? [];
    if (had[0]?.endsWith(mark)) continue;
    name ||= newName();
    ids[f] = [`${name}${mark}`, ...had].slice(0, MOST_IDS);
  }
  return name ? { ...w, ids } : w;
}
/** A row's write with how the columns of `type` were as it was written; as it is where the server did not say it. */
export const seenAs = (w: RowWrite, type: { id: string; seq?: number } | undefined): RowWrite =>
  type?.seq === undefined || !/^e_/.test(w.id)
    ? w
    : {
        ...w,
        seen: Object.fromEntries(Object.keys(w.values).map((f) => [f, `${type.id}~${type.seq}`])),
      };
/**
 * A write kept for later, or that the device had from before. Of the user's own rows alone: Boni's, which stand for
 * something else, are not in its copy nor joined.
 */
export const lateWrite = <W extends UnsentWrite>(w: W): W =>
  w.kind === "row" && /^e_/.test(w.id)
    ? { ...w, late: true, entry: w.entry ?? `${w.id}@${w.at}` }
    : w;

/**
 * An answer that says no to the write itself: sent again it would be refused again. The session gone, a forbidden or
 * timed-out request, too many requests, a server failing: not taken, so what was typed stays kept and goes later.
 */
export const refused = (status: number) =>
  status >= 400 && status < 500 && ![401, 403, 408, 429].includes(status);

/**
 * The device's list as `user` sees it: `mine`, and `others`, which another account of this device typed (`by`) and
 * waits, never shown nor sent, until that account is back. One with no `by` is of whoever is here.
 */
export function ofAccount(
  list: readonly KeptWrite[],
  user: string,
): { mine: UnsentWrite[]; others: KeptWrite[] } {
  const foreign = (w: KeptWrite) => w.by !== undefined && w.by !== user;
  return {
    mine: list.filter((w) => !foreign(w)).map(({ by: _, ...w }) => w as UnsentWrite),
    others: list.filter(foreign),
  };
}
/** A write as the device keeps it: `by`, the account it was typed in. */
export type KeptWrite = UnsentWrite & { by?: string };

/** Each field of a write as a write of its own: what is sent when the server refuses it whole. */
export function partsOf(w: UnsentWrite): UnsentWrite[] {
  if (w.kind === "page")
    return Object.entries(w.patch).map(([k, v]) => pageWrite(w.id, { [k]: v }, w.at));
  if (w.kind !== "row" || w.whole) return [w];
  return [
    ...Object.entries(w.values).map(([f, v]) =>
      rowWrite(w.id, { [f]: v }, undefined, w.at, wasFor(w.was, { [f]: v })),
    ),
    ...(w.body !== undefined ? [rowWrite(w.id, {}, w.body, w.at, undefined, w.bodyMade)] : []),
  ].map((x) => ({ ...x, ...lateOf(w) }));
}

/** Whether `w` writes something of what `part` does. */
export const carries = (w: UnsentWrite, part: UnsentWrite) =>
  JSON.stringify(without(part, w)) !== JSON.stringify(part);

export type RowWrite = Extract<UnsentWrite, { kind: "row" }>;

/**
 * What each field of `a` then `b` is known to have had: what `a` knew, what `a` wrote (its request may have reached the
 * server) and what `b` knew. A field `a` writes over anything stays so.
 */
function wasOf(a: RowWrite, b: RowWrite): Record<string, DataValue[]> {
  const out: Record<string, DataValue[]> = {};
  for (const f of Object.keys({ ...a.values, ...b.values })) {
    const inA = f in a.values;
    const x = inA ? a.was?.[f] : [];
    const y = f in b.values ? b.was?.[f] : [];
    if (!x || !y) continue;
    const all = [...x, ...(inA && f in b.values ? [a.values[f] as DataValue] : []), ...y];
    const said = all.map((v) => JSON.stringify(v));
    out[f] = all.filter((_, i) => said.indexOf(said[i] as string) === i).slice(-20);
  }
  return out;
}

/** What the text of `a` then `b` was made on: what `a`'s was, which may have reached the server. */
function madeOf(a: RowWrite, b: RowWrite): BodyMade | undefined {
  if (b.body === undefined) return a.bodyMade;
  if (a.body === undefined) return b.bodyMade;
  if (!a.bodyMade || !b.bodyMade) return undefined;
  const { base, was, own } = alsoSent(a.bodyMade, a.body);
  return {
    base,
    was: [...new Set([...was, ...b.bodyMade.was])].slice(-20),
    ...bothOwn(own, b.bodyMade.own),
  };
}

/** `was` for the fields `values` still has. */
const wasFor = (was: RowWrite["was"], values: Record<string, DataValue>) =>
  was && Object.fromEntries(Object.entries(was).filter(([f]) => f in values));

/** A row's write without some fields (the server refused them); null when nothing of it is left. */
export function withoutFields(w: UnsentWrite, fields: readonly string[]): UnsentWrite | null {
  if (w.kind !== "row") return w;
  const values = Object.fromEntries(Object.entries(w.values).filter(([f]) => !fields.includes(f)));
  if (!Object.keys(values).length && w.body === undefined) return null;
  const left = rowWrite(w.id, values, w.body, w.at, wasFor(w.was, values), w.bodyMade);
  return { ...left, ...lateOf(w) };
}

/** A page's write as one of a page that is not in the trash. */
const inPlace = ({ gone: _, purged: _p, ...w }: PageWrite) => w;

/** The marks of a write to something that is not there, for what replaces it. */
export const goneMarks = (w: UnsentWrite | undefined): Pick<UnsentWrite, "gone" | "purged"> => ({
  ...(w?.gone ? { gone: true } : {}),
  ...(w?.purged ? { purged: true } : {}),
});

/** The list with `w` in it: a page's or a row's earlier write takes the later one's fields over its own. */
export function merged(list: readonly UnsentWrite[], w: UnsentWrite): UnsentWrite[] {
  const i = list.findIndex((x) => x.path === w.path && x.kind === w.kind);
  if (i < 0) return [...list, w];
  const a = list[i] as UnsentWrite;
  const next: UnsentWrite =
    a.kind === "page" && w.kind === "page"
      ? // What it was made on, and its saves in flight, stay the earlier's unless the later says its own; in the
        // trash (`gone`), only if the later one says so.
        { ...inPlace(a), ...w, patch: { ...a.patch, ...w.patch } }
      : a.kind === "row" && w.kind === "row"
        ? {
            ...rowWrite(
              w.id,
              { ...a.values, ...w.values },
              w.body ?? a.body,
              w.at,
              wasOf(a, w),
              madeOf(a, w),
            ),
            ...lateOf(a, w),
          }
        : w;
  return list.map((x, j) => (j === i ? next : x));
}

/**
 * The list once the server answered a write of `path` that left at `sent`: what changed after it stays. `carried`:
 * what that request held when it was not the page's or row's whole kept write (another part of the app writing the
 * same note, a task ticked: task 106); then only its fields are taken out.
 */
export const answered = (
  list: readonly UnsentWrite[],
  path: string,
  sent: number,
  carried?: UnsentWrite,
): UnsentWrite[] =>
  list.flatMap((x) => {
    if (x.path !== path || x.at > sent) return [x];
    const left = carried ? without(x, carried) : null;
    return left ? [left] : [];
  });

/**
 * The page's list once it is back on a phone (task 109): with the page hidden, Boni Android's worker sends what was
 * kept (`keptAt`: when the page last kept its list) and takes out of the device's list (`kept`) what the server
 * answered. What was kept and the device no longer holds was answered, so it goes here too, field by field: sent again
 * it could write over what another device changed since. What changed here after `keptAt` stays as it is.
 */
export const stillKept = (
  list: readonly UnsentWrite[],
  kept: readonly UnsentWrite[],
  keptAt: number,
): UnsentWrite[] =>
  list.flatMap((x) => {
    if (x.at > keptAt) return [x];
    const there = kept.find((k) => k.path === x.path && k.kind === x.kind);
    if (!there) return [];
    const left = only(x, there);
    return left ? [{ ...left, ...goneMarks(x) }] : [];
  });

/** `w` with only the fields `k` still holds; null when none is left. */
function only(w: UnsentWrite, k: UnsentWrite): UnsentWrite | null {
  if (w.kind === "page" && k.kind === "page") {
    const patch = Object.fromEntries(
      Object.entries(w.patch).filter(([f]) => f in k.patch),
    ) as PagePatch;
    return Object.keys(patch).length ? { ...w, patch } : null;
  }
  if (w.kind === "row" && k.kind === "row") {
    const values = Object.fromEntries(Object.entries(w.values).filter(([f]) => f in k.values));
    const body = k.body === undefined ? undefined : w.body;
    if (!Object.keys(values).length && body === undefined) return null;
    const left = rowWrite(w.id, values, body, w.at, wasFor(w.was, values), w.bodyMade);
    return { ...left, ...lateOf(w) };
  }
  return w;
}

/** `w` without the fields `c` carries; null when nothing of it is left. */
function without(w: UnsentWrite, c: UnsentWrite): UnsentWrite | null {
  if (w.kind === "page" && c.kind === "page") {
    const patch = Object.fromEntries(
      Object.entries(w.patch).filter(([k]) => !(k in c.patch)),
    ) as PagePatch;
    return Object.keys(patch).length ? { ...w, patch } : null;
  }
  if (w.kind === "row" && c.kind === "row") {
    const values = Object.fromEntries(Object.entries(w.values).filter(([k]) => !(k in c.values)));
    const body = c.body === undefined ? w.body : undefined;
    if (!Object.keys(values).length && body === undefined) return null;
    const left = rowWrite(w.id, values, body, w.at, wasFor(w.was, values), w.bodyMade);
    return { ...left, ...lateOf(w) };
  }
  return w;
}

/**
 * The limits of PAGE_LIMITS a page's write passes (task 209): one that passes any is not sent (the server would refuse
 * it), and waits, kept, for a change that brings it within them.
 */
export const pageOver = (w: UnsentWrite): PageLimitPassed[] =>
  w.kind === "page" ? pageLimits({ blocks: w.patch.spec?.blocks ?? [] }, w.patch.title) : [];

/**
 * What a page's refused save does with what is on the screen (task 209): only a page gone from the server ("gone") is
 * read again from it; any other refusal ("held") leaves the text where it is, said not saved, for the next change to
 * send (the server's copy replacing it lost what was written).
 */
export const refusedPage = (status: number): "gone" | "held" => (status === 404 ? "gone" : "held");

/**
 * A kept write the server fails (5xx) this many times in a row when it is resent (at the start and every minute: the
 * saves made while typing do not count, so a server restarting under a burst of saves is not taken for a broken one)
 * is said once, by its name, and the minute's resend tries it once an hour from then on (task 106); it stays kept, on
 * the screen and on the device, and goes at every start.
 */
export const FAILING_AFTER = 5;
export const FAILING_RETRY_MS = 60 * 60_000;

/** A kept write's 5xx answers in a row in this run, and when the minute's resend may try it again (0: any minute). */
export interface Failing {
  times: number;
  next: number;
  said: boolean;
}

/** One more 5xx for a write at `now`: how it stands, and whether to say it now (once, when it reaches the bound). */
export function failedAgain(
  f: Failing | undefined,
  now: number,
): { failing: Failing; say: boolean } {
  const times = (f?.times ?? 0) + 1;
  const bound = times >= FAILING_AFTER;
  const say = bound && !f?.said;
  return {
    failing: { times, next: bound ? now + FAILING_RETRY_MS : 0, said: Boolean(f?.said) || say },
    say,
  };
}

/**
 * What a kept write was made on (a page's base and marks, a note's text) as the device gave it: dropped when not of its
 * shape. A text with no base
 * (kept by an app before task 209) has an empty one, so it is joined with what the server has, never written over it.
 */
function checked(w: KeptWrite, made: boolean): KeptWrite {
  if (w.kind === "row" && w.ids !== undefined) {
    const { ids, ...rest } = w;
    const its = ids && typeof ids === "object" ? Object.values(ids) : [null];
    if (!its.every((l) => Array.isArray(l) && l.every((x) => typeof x === "string"))) w = rest;
  }
  if (w.kind === "row" && w.bodyMade !== undefined) {
    const { bodyMade: m, ...rest } = w;
    const ok =
      m &&
      typeof m === "object" &&
      typeof m.base === "string" &&
      Array.isArray(m.was) &&
      m.was.every((x) => typeof x === "string");
    if (!ok) return rest;
    if (m.own === undefined || (Array.isArray(m.own) && m.own.every((x) => typeof x === "string")))
      return w;
    return { ...rest, bodyMade: { base: m.base, was: m.was } };
  }
  if (w.kind !== "page") return w;
  const { base, sent, ...rest } = w;
  const okBase =
    base &&
    typeof base === "object" &&
    Number.isInteger(base.version) &&
    typeof base.title === "string" &&
    typeof base.icon === "string" &&
    base.spec &&
    Array.isArray(base.spec.blocks);
  const from = okBase ? base : w.patch.spec ? blankBase(made ? 1 : 0) : undefined;
  const okSent = Array.isArray(sent) && sent.every((m) => typeof m === "string");
  return { ...rest, ...(from ? { base: from } : {}), ...(okSent ? { sent } : {}) };
}

export function parseUnsent(text: string | null): KeptWrite[] {
  if (!text) return [];
  try {
    const list: unknown = JSON.parse(text);
    if (!Array.isArray(list)) return [];
    const writes = list.filter(
      (w): w is KeptWrite =>
        Boolean(w) &&
        typeof w === "object" &&
        typeof w.path === "string" &&
        typeof w.at === "number" &&
        typeof w.id === "string" &&
        ((w.kind === "page" && w.patch && typeof w.patch === "object") ||
          (w.kind === "row" && w.values && typeof w.values === "object") ||
          (w.kind === "new-page" && (w.parent === null || typeof w.parent === "string"))),
    );
    return writes.map((w) => checked(w, creating(writes, w.id)));
  } catch {
    return [];
  }
}

/** A page as the server or the device gave it, with what was typed here and has not reached the server. */
export function overPage(page: Page, list: readonly UnsentWrite[]): Page {
  const w = list.find((x) => x.kind === "page" && x.id === page.id);
  return w?.kind === "page" ? { ...page, ...w.patch } : page;
}

/** The same for a note: its properties and its text. */
export function overRow(row: DataRow, list: readonly UnsentWrite[]): DataRow {
  const w = list.find((x) => x.kind === "row" && x.id === row.id);
  if (w?.kind !== "row") return row;
  return {
    ...row,
    values: { ...row.values, ...w.values },
    ...(w.body !== undefined ? { body: w.body } : {}),
  };
}
