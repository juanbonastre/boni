/**
 * Where an invitation is held (task 306, D-101, D-102): its place and its video-call link, kept in his event's column for
 * the place, where his calendar has one, and the rest in what the calendar shows as its description or, without one, in
 * the record's own text. What he wrote there himself stays as he wrote it.
 */
import { BODY, type UserStore } from "@boni/store";
import { placeColumns } from "./calendarStore.ts";

type Values = Readonly<Record<string, unknown>>;
interface Kept {
  entity: { type: string; values: Values; body?: string };
}
const text = (v: unknown) => (typeof v === "string" ? v : "");

/** The place and the link an invitation says; "" for what it does not. */
export interface Place {
  place: string;
  /** Empty too when the place itself says it. */
  link: string;
}
/** As the mail's hidden fields keep it. Both come from outside: nothing in them may read as a named link or a mention in a note. */
export function placeSaid(v: Values): Place {
  const plain = (x: unknown) =>
    text(x)
      .replace(/\]\s*\(/g, () => "] (")
      .replace(/\[(?=\[)/g, () => "[ ");
  const [place, link] = [plain(v.f_evento_lugar), plain(v.f_evento_enlace)];
  return { place, link: place.includes(link) ? "" : link };
}
export const samePlace = (a: Values, b: Values): boolean =>
  JSON.stringify(placeSaid(a)) === JSON.stringify(placeSaid(b));

/** A line of a note as its words alone: with no escapes nor the marks round a link. */
const words = (line: string) =>
  line
    .replace(/\\(?=[!-/:-@[-`{-~]|$)/g, () => "")
    .replace(/^\s*<(\S+)>\s*$/, (_, url: string) => url)
    .replace(/^\s*\[([^\]]+)\]\(([^)]+)\)\s*$/, (all, said: string, url: string) =>
      said === url ? url : all,
    )
    .trim();

/** A text whose lines `was` are now the lines `now`: each in its place, or at the end where it has none. */
function relined(body: string, pairs: readonly { was: string; now: string }[]): string {
  let lines = body.split("\n");
  let added = false;
  for (const { was, now } of pairs) {
    if (was === now) continue;
    const said = (x: string) => !!x && lines.some((l) => words(l) === x);
    const add = now && !said(now) ? [now] : [];
    if (said(was)) {
      let first = true;
      lines = lines.flatMap((l) => {
        if (words(l) !== was) return [l];
        const here = first ? add : [];
        first = false;
        return here;
      });
    } else if (add.length) {
      const end = lines.join("\n").trimEnd();
      lines = end ? [...end.split("\n"), ...(added ? [] : [""]), ...add] : add;
      added = true;
    }
  }
  return lines.join("\n");
}

/** Where a collection keeps what an invitation says: its place in a column, and the rest among the lines of a text. */
function keptOf(store: UserStore, e: Kept) {
  const { type, values, body } = e.entity;
  const { place, note } = placeColumns(store, type);
  // The link has to be where Boni Calendar looks for it, to offer the call: with the place, if it shows no description.
  const alone = !!place && note === null;
  const field = note ?? BODY;
  return {
    place,
    field,
    has: text(place && values[place]).trim(),
    lines: field === BODY ? (body ?? "") : text(values[field]),
    alone,
    as: (p: Place): Place => (alone ? { place: whereText(p), link: "" } : p),
  };
}
/** «Sala 2.3 · https://…». */
export const whereText = (p: Place): string => [p.place, p.link].filter(Boolean).join(" · ");

/**
 * What his event `e` gets of the invitation `now`, which said `was` before (null: he has nothing of it yet): the fields
 * whose value changes, the record's text under `BODY`. Three ways, as its hours: only what the invitation changed
 * changes, and a place he wrote himself stays.
 */
export function placeWrites(
  store: UserStore,
  e: Kept,
  was: Place | null,
  now: Place,
): Record<string, string | null> {
  const k = keptOf(store, e);
  const before = was ?? { place: "", link: "" };
  const [old, next] = [k.as(before), k.as(now)];
  const out: Record<string, string | null> = {};
  const his = !!k.has && ![old.place, before.place, next.place].includes(k.has);
  if (k.place && old.place !== next.place && k.has !== next.place && !his)
    out[k.place] = next.place || null;
  const lines = relined(k.lines, [
    ...(k.place ? [] : [{ was: old.place, now: next.place }]),
    // A place of his own has no room for the link: it goes to the record's text.
    k.alone && his ? { was: before.link, now: now.link } : { was: old.link, now: next.link },
  ]);
  if (lines !== k.lines) out[k.field] = lines || null;
  return out;
}

/** The record as those writes leave it. */
export function withWrites<E extends Kept>(e: E, writes: Record<string, unknown>): E {
  const { [BODY]: body, ...values } = writes;
  const entity = { ...e.entity, values: { ...e.entity.values, ...values } };
  if (body !== undefined) entity.body = text(body);
  return { ...e, entity };
}

/** Where his event says it is, in one line: its place, and what it has of what the invitations `known` say. */
export function placeIn(store: UserStore, e: Kept, known: readonly Place[]): string {
  const k = keptOf(store, e);
  const lines = k.lines.split("\n").map(words);
  const find = (all: readonly string[]) => all.find((x) => !!x && lines.includes(x)) ?? "";
  const link = find(known.map((p) => p.link));
  return whereText({
    place: k.place ? k.has : find(known.map((p) => p.place)),
    link: k.has.includes(link) ? "" : link,
  });
}
