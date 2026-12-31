/**
 * The views the owner builds by talking to Boni (docs/vistas.md, D-170): how one row is drawn, from a closed list of
 * pieces, with slots («Portada», «Nota») each place fills with columns of its collection. Plain data: no code, no HTML, no
 * style, no address, and no collection's name. What it may hold, whether a column fits a slot, and which are filled alone.
 */
import type { FieldType } from "@boni/entities";
import { OPTION_COLORS, type OptionColor } from "@boni/entities/shared";

/** What a slot takes. */
export const SLOT_KINDS = ["any", "image", "number", "text", "date", "option", "check"] as const;
export type SlotKind = (typeof SLOT_KINDS)[number];
export interface OwnSlot {
  /** How its pieces and the places that use the view name it. */
  id: string;
  /** What he reads: «Portada». */
  name: string;
  kind: SlotKind;
}
export type OwnPiece =
  | { type: "title" }
  | { type: "image"; slot: string; height?: "s" | "m" | "l" }
  /** `named`: with its column's name before it. */
  | { type: "value"; slot: string; look?: "strong" | "small"; named?: boolean }
  | { type: "stars"; slot: string; of?: number }
  /** A number as part of another: a fixed one, or another slot's. */
  | { type: "bar"; slot: string; of: number | string; color?: OptionColor }
  | { type: "note"; text: string; look?: "strong" | "small" }
  | { type: "line" }
  | { type: "row"; pieces: OwnPiece[] };
export interface OwnViewSpec {
  version: 1;
  shape: "cards" | "rows";
  size?: "s" | "m" | "l";
  slots: OwnSlot[];
  pieces: OwnPiece[];
}
/** Where a view of a collection says which one draws its rows, and the column each slot takes there. */
export interface OwnUse {
  view: string;
  slots: Record<string, string>;
}

export const OWN_LIMITS = {
  views: 100,
  name: 60,
  slots: 12,
  pieces: 30,
  inRow: 4,
  slotName: 40,
  note: 80,
  stars: 10,
} as const;

const SLOT_ID = /^[a-z][a-z0-9_]{0,23}$/;
const RECORD = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const SIZES = ["s", "m", "l"] as const;
const LOOKS = ["strong", "small"] as const;
/** The settings of each piece, besides its type. */
const PIECE_KEYS: Readonly<Record<OwnPiece["type"], readonly string[]>> = {
  title: [],
  image: ["slot", "height"],
  value: ["slot", "look", "named"],
  stars: ["slot", "of"],
  bar: ["slot", "of", "color"],
  note: ["text", "look"],
  line: [],
  row: ["pieces"],
};
export const OWN_PIECES = Object.keys(PIECE_KEYS) as OwnPiece["type"][];
/** What a piece asks of its slot: a kind that is surely one of these. */
const NEEDS: Partial<Record<OwnPiece["type"], SlotKind>> = {
  image: "image",
  stars: "number",
  bar: "number",
};

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const among = (list: readonly unknown[], v: unknown) => v === undefined || list.includes(v);
const words = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.trim() !== "" && v.length <= max && !/[\r\n]/.test(v);
/** The names an object has that it does not take. */
const odd = (o: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(o).filter((k) => !keys.includes(k));

/** What is wrong with a view, in words a model can put right; none, it is one. */
export function ownViewErrors(raw: unknown): string[] {
  if (!isObj(raw)) return ["a view is an object: {version: 1, shape, slots, pieces}"];
  const errors: string[] = [];
  const left = odd(raw, ["version", "shape", "size", "slots", "pieces"]);
  if (left.length)
    errors.push(`a view has no ${left.map((k) => `"${k.slice(0, 40)}"`).join(", ")}`);
  if (raw.version !== 1) errors.push("version is 1");
  if (raw.shape !== "cards" && raw.shape !== "rows") errors.push('shape is "cards" or "rows"');
  if (!among(SIZES, raw.size)) errors.push('size is "s", "m" or "l"');
  const kinds = new Map<string, SlotKind>();
  const slots = Array.isArray(raw.slots) ? raw.slots : null;
  if (!slots || slots.length > OWN_LIMITS.slots)
    errors.push(`slots is a list of at most ${OWN_LIMITS.slots}`);
  for (const s of (slots ?? []).slice(0, OWN_LIMITS.slots)) {
    if (
      !isObj(s) ||
      odd(s, ["id", "name", "kind"]).length ||
      typeof s.id !== "string" ||
      !SLOT_ID.test(s.id) ||
      !words(s.name, OWN_LIMITS.slotName) ||
      !(SLOT_KINDS as readonly unknown[]).includes(s.kind)
    )
      errors.push(
        `a slot is {id: small letters, name: at most ${OWN_LIMITS.slotName} letters, kind: ${SLOT_KINDS.join(" | ")}}`,
      );
    else if (kinds.has(s.id)) errors.push(`two slots are "${s.id}"`);
    else kinds.set(s.id, s.kind as SlotKind);
  }
  let count = 0;
  let titles = 0;
  const used = new Set<string>();
  const slotOk = (id: unknown, need: SlotKind | undefined, what: string) => {
    const kind = typeof id === "string" ? kinds.get(id) : undefined;
    if (!kind) return errors.push(`${what} names no slot`);
    used.add(id as string);
    if (need && kind !== need) errors.push(`${what} takes a slot of kind "${need}"`);
  };
  const piece = (p: unknown, inRow: boolean) => {
    count++;
    if (!isObj(p) || typeof p.type !== "string" || !Object.hasOwn(PIECE_KEYS, p.type))
      return void errors.push(
        `there is no piece "${isObj(p) && typeof p.type === "string" ? p.type.slice(0, 40) : "?"}": they are ${OWN_PIECES.join(", ")}`,
      );
    const type = p.type as OwnPiece["type"];
    if (type === "title") titles++;
    const not = odd(p, ["type", ...PIECE_KEYS[type]]);
    if (not.length)
      errors.push(`"${type}" has no ${not.map((k) => `"${k.slice(0, 40)}"`).join(", ")}`);
    if (PIECE_KEYS[type].includes("slot")) slotOk(p.slot, NEEDS[type], `"${type}"`);
    if (PIECE_KEYS[type].includes("look") && !among(LOOKS, p.look))
      errors.push('look is "strong" or "small"');
    if (type === "image" && !among(SIZES, p.height)) errors.push('height is "s", "m" or "l"');
    if (type === "value" && !among([true, false], p.named)) errors.push("named is true or false");
    if (
      type === "stars" &&
      p.of !== undefined &&
      !(Number.isInteger(p.of) && (p.of as number) >= 3 && (p.of as number) <= OWN_LIMITS.stars)
    )
      errors.push(`stars are 3 to ${OWN_LIMITS.stars}`);
    if (type === "bar") {
      if (typeof p.of === "string") slotOk(p.of, "number", '"bar" of');
      else if (!(typeof p.of === "number" && Number.isFinite(p.of) && p.of > 0))
        errors.push('"bar" of is a number over 0 or a slot\'s id');
      if (!among(OPTION_COLORS, p.color))
        errors.push(`color is one of ${OPTION_COLORS.join(", ")}`);
    }
    if (type === "note" && !words(p.text, OWN_LIMITS.note))
      errors.push(`a note is a line of at most ${OWN_LIMITS.note} letters`);
    if (type !== "row") return;
    if (inRow) return void errors.push("a row holds no other row");
    if (!Array.isArray(p.pieces) || !p.pieces.length || p.pieces.length > OWN_LIMITS.inRow)
      return void errors.push(`a row holds 1 to ${OWN_LIMITS.inRow} pieces`);
    for (const x of p.pieces) piece(x, true);
  };
  if (!Array.isArray(raw.pieces) || !raw.pieces.length)
    errors.push("pieces is a list with one or more");
  else if (raw.pieces.length <= OWN_LIMITS.pieces) for (const p of raw.pieces) piece(p, false);
  else count = raw.pieces.length;
  if (count > OWN_LIMITS.pieces) errors.push(`a view has at most ${OWN_LIMITS.pieces} pieces`);
  // What opens the row: without it, there would be no way to.
  else if (count && titles !== 1) errors.push('a view has one piece "title", and only one');
  for (const id of kinds.keys()) if (!used.has(id)) errors.push(`no piece uses the slot "${id}"`);
  return errors;
}

/** The view a record keeps; null when it is not one this version reads (a newer Boni's, a broken one). */
export function ownViewOf(json: unknown): OwnViewSpec | null {
  try {
    const v = JSON.parse(String(json));
    return ownViewErrors(v).length ? null : (v as OwnViewSpec);
  } catch {
    return null;
  }
}

/** Whether a value is a use of one, as a view of a collection keeps it. */
export function ownUseOk(v: unknown): v is OwnUse {
  return (
    isObj(v) &&
    !odd(v, ["view", "slots"]).length &&
    typeof v.view === "string" &&
    RECORD.test(v.view) &&
    isObj(v.slots) &&
    Object.keys(v.slots).length <= OWN_LIMITS.slots &&
    Object.entries(v.slots).every(
      ([k, f]) => SLOT_ID.test(k) && typeof f === "string" && RECORD.test(f),
    )
  );
}

const TYPES: Readonly<Record<Exclude<SlotKind, "any">, readonly FieldType[]>> = {
  image: ["file"],
  number: ["number", "money", "duration"],
  text: ["text", "longtext", "url", "email", "phone"],
  date: ["date", "time", "datetime", "dates"],
  option: ["select", "multiselect", "relation"],
  check: ["checkbox"],
};
/** A column as a slot looks at it (`ownColumns`). */
export interface OwnColumn {
  id: string;
  name: string;
  type: string;
  /** A relation to a collection whose records are files: its first one is an image as a file of its own is. */
  files?: boolean;
  /** The record's title, that the piece `title` already shows: a slot takes it only when it is told. */
  title?: boolean;
}
/** Whether a column fills a slot of this kind. */
export const slotTakes = (kind: SlotKind, c: Pick<OwnColumn, "type" | "files">): boolean =>
  kind === "any" ||
  (kind === "image" && c.files === true) ||
  (TYPES[kind] as readonly string[]).includes(c.type);

type FieldLike = {
  id: string;
  name: string;
  type: string;
  archived?: boolean;
  relation?: { target: string };
};
/** A collection's columns for the slots; `fieldsOf` gives another collection's. */
export const ownColumns = (
  of: { fields: readonly FieldLike[]; titleField: string },
  fieldsOf: (type: string) => readonly { type: string; archived?: boolean }[] | undefined,
): OwnColumn[] =>
  of.fields
    .filter((f) => !f.archived)
    .map(({ id, name, type, relation }) => ({
      id,
      name,
      type,
      ...(relation && fieldsOf(relation.target)?.some((f) => f.type === "file" && !f.archived)
        ? { files: true }
        : {}),
      ...(id === of.titleField ? { title: true } : {}),
    }));
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();

/**
 * The slots of a view filled with a collection's columns: as `had` says where it fits, else the column of the same name,
 * else the only one of its kind that no other slot took. What is left empty shows nothing.
 */
export function fillSlots(
  slots: readonly OwnSlot[],
  columns: readonly OwnColumn[],
  had: Readonly<Record<string, string>> = {},
): Record<string, string> {
  const out: Record<string, string> = {};
  const taken = new Set<string>();
  const put = (s: OwnSlot, c: OwnColumn | undefined) => {
    if (!c || Object.hasOwn(out, s.id)) return;
    out[s.id] = c.id;
    taken.add(c.id);
  };
  const fits = (s: OwnSlot) => columns.filter((c) => slotTakes(s.kind, c));
  for (const s of slots)
    put(
      s,
      fits(s).find((c) => Object.hasOwn(had, s.id) && c.id === had[s.id]),
    );
  const free = (s: OwnSlot) => fits(s).filter((c) => !c.title && !taken.has(c.id));
  for (const s of slots)
    put(
      s,
      free(s).find((c) => plain(c.name) === plain(s.name)),
    );
  for (const s of slots) {
    const left = s.kind === "any" ? [] : free(s);
    if (left.length === 1) put(s, left[0]);
  }
  return out;
}

/** What does not fit of a use: a slot the view has not, a column the collection has not, or one of another kind. */
export function useErrors(
  spec: OwnViewSpec,
  slots: Readonly<Record<string, string>>,
  columns: readonly OwnColumn[],
): string[] {
  return Object.entries(slots).flatMap(([id, f]) => {
    const slot = spec.slots.find((s) => s.id === id);
    if (!slot) return [`the view has no slot "${id.slice(0, 40)}"`];
    const c = columns.find((x) => x.id === f);
    if (!c) return [`"${slot.name}" names no column of the collection`];
    return slotTakes(slot.kind, c)
      ? []
      : [`"${c.name}" does not fit "${slot.name}": it takes ${slot.kind}`];
  });
}

/**
 * What a place keeps once `given` fills the slots of `spec`: these, and the columns it had for slots the drawing has no
 * more, which wait for one with them to come back (docs/vistas.md §3.2), as many as a place may keep.
 */
export function keepSlots(
  spec: OwnViewSpec,
  had: Readonly<Record<string, string>> | undefined,
  given: Readonly<Record<string, string>>,
): Record<string, string> {
  const old = Object.entries(had ?? {}).filter(([k]) => !spec.slots.some((s) => s.id === k));
  const room = Math.max(0, OWN_LIMITS.slots - Object.keys(given).length);
  return { ...Object.fromEntries(old.slice(0, room)), ...given };
}

/** How full a bar is, 0 to 1; null when either number is missing or there is nothing to be part of. */
export function barPart(value: unknown, of: unknown): number | null {
  const n = amountOf(value);
  const all = amountOf(of);
  if (n === null || all === null || all <= 0) return null;
  return Math.min(1, Math.max(0, n / all));
}
/** A number, or an amount's; null for anything else. */
export function amountOf(v: unknown): number | null {
  const n = isObj(v) ? v.amount : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

/** The list of pieces as a model reads it, from the same rules that check them. */
export const OWN_VIEW_FOR_AI = `{"version": 1, "shape": "cards" | "rows", "size": "s" | "m" | "l", "slots": [{"id", "name", "kind": ${SLOT_KINDS.map((k) => `"${k}"`).join(" | ")}}], "pieces": [...]}; pieces, top to bottom: {"type": "title"} (the row's own, no slot; always one), {"type": "image", "slot", "height": "s" | "m" | "l"}, {"type": "value", "slot", "look": "strong" | "small", "named": true}, {"type": "stars", "slot", "of": 5}, {"type": "bar", "slot", "of": a number or a slot's id, "color": ${OPTION_COLORS.map((c) => `"${c}"`).join(" | ")}}, {"type": "note", "text"}, {"type": "line"}, {"type": "row", "pieces": [at most ${OWN_LIMITS.inRow}, side by side]}. A slot is named by what it is («Portada»), never by a collection: image takes a file or a relation to a collection of files, stars and bar a number, any whatever there is. At most ${OWN_LIMITS.slots} slots and ${OWN_LIMITS.pieces} pieces, each slot used. In "rows" the image pieces, listed as the others are, are drawn on the left and the rest beside them`;
