/**
 * Boni's own records (conversations, extensions, pages) as somebody the owner keeps something from may read them
 * (docs/datos.md §6.6). He cannot limit these types himself, and they tell of what is hidden: a page's blocks name the
 * fields and the conditions of what they show, an extension's manifest the fields it reads, and an answer of Boni's says
 * what it read with the owner's levels, not theirs.
 */
import { searchText, withTitle } from "@boni/entities";
import {
  closedToAi,
  hidesSome,
  type StoredEntity,
  saysIt,
  type UserStore,
  wholeOf,
} from "@boni/store";

/** Not there at all: nobody can tell which of their words are of something hidden. */
const UNTOLD: ReadonlySet<string> = new Set(["conversation", "turn", "extension", "view"]);
const PAGE = "page";
const SPEC = "f_spec";

export interface OwnRecords {
  /** The record as it is told: itself, a page without what its blocks say of the hidden, or null. */
  told(s: StoredEntity): StoredEntity | null;
  /** Whether it has those words in what is told of it: for a search, whose index holds it whole. */
  says(s: StoredEntity, words: string): boolean;
}

/** Boni's own records in a store; what is hidden there is only looked at for one of them. */
export function ownRecords(store: UserStore): OwnRecords {
  let hides: boolean | undefined;
  let names: ReturnType<typeof namesHidden> | undefined;
  const told = (s: StoredEntity): StoredEntity | null => {
    const { type, values } = s.entity;
    if (type !== PAGE && !UNTOLD.has(type)) return s;
    hides ??= hidesSome(store);
    if (!hides) return s;
    if (type !== PAGE) return null;
    const json = values[SPEC];
    if (typeof json !== "string") return s;
    names ??= namesHidden(store);
    const spec = specWithout(json, names);
    if (spec === json) return s;
    return { ...s, entity: { ...s.entity, values: { ...values, [SPEC]: spec } } };
  };
  return {
    told,
    says(s, words) {
      const own = told(s);
      if (!own || own === s) return own !== null;
      const def = store.schema().types[PAGE];
      const whole = store.get(s.entity.id);
      if (!def || !whole) return false;
      const { values } = own.entity;
      const text = searchText(def, values, whole.entity.body);
      return saysIt(words, withTitle(String(values[def.titleField] ?? ""), text));
    },
  };
}

/** Whether a piece of a page's JSON names a collection, a field or a record that is not in the store. */
function namesHidden(store: UserStore): (piece: unknown) => boolean {
  const whole = wholeOf(store);
  const seen = store.schema().types;
  const floor = store.aiFloor();
  const types = Object.values(whole.schema().types).map((t) => ({
    id: t.id,
    closed: closedToAi(floor[t.id]),
    gone: t.fields.filter((f) => !seen[t.id]?.fields.some((x) => x.id === f.id)).map((f) => f.id),
  }));
  return (piece) => {
    const said = new Set(strings(piece));
    if (types.some((t) => said.has(t.id) && (t.closed || t.gone.some((f) => said.has(f)))))
      return true;
    const there = store.typesOf([...said]);
    return [...whole.typesOf([...said])].some(([id, t]) => !there.has(id) || closedToAi(floor[t]));
  };
}

/** Every text in a value read from JSON, the names it is kept under too. */
function strings(x: unknown): string[] {
  if (typeof x === "string") return [x];
  if (Array.isArray(x)) return x.flatMap(strings);
  return x && typeof x === "object"
    ? Object.entries(x).flatMap(([k, v]) => [k, ...strings(v)])
    : [];
}

/** A page's JSON with each block that names something hidden as its id and kind alone, and without the rest that does. */
function specWithout(json: string, names: (piece: unknown) => boolean): string {
  let spec: unknown;
  try {
    spec = JSON.parse(json);
  } catch {
    return "";
  }
  if (!names(spec) || !spec || typeof spec !== "object") return json;
  const out = Object.entries(spec).flatMap(([k, v]) => {
    if (k !== "blocks" || !Array.isArray(v)) return names(v) ? [] : [[k, v]];
    return [[k, v.map((b) => (names(b) ? { id: b?.id, type: b?.type } : b))]];
  });
  return JSON.stringify(Object.fromEntries(out));
}
