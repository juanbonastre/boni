import { branch, type Entity, type FieldDef, label, type TypeDef } from "@boni/entities";
import { type By, closedToAi, type StoredEntity, type UserStore } from "@boni/store";
import { type CategoryKind, kindByName } from "@boni/views";
import { createByName, fieldNamed, propWrites } from "../byName.ts";
import type { Book, MoneyNote, NewMovement, PropValue } from "./reconcile.ts";

/**
 * The reconciliation's book over Boni's own movements and debts: each record with its properties by name (an
 * option by its name, a category by its name, any other relation by the ids it points to), a new movement made
 * from its properties, a change by property name. Records are known by their id, never by a path (D-17). What
 * comes from a statement is `imported` with the statement as its source; the close's marks are the code's.
 */
const MOVEMENTS = "t_movimiento";
const DEBTS = "t_deuda";
/** What the reconciliation writes in; it reads the categories, the rules and the statements too. */
export const BOOK = [MOVEMENTS, DEBTS] as const;
/** The account's "Categorías" (collections.ts): a movement's category is read as the row's name. */
export const CATEGORIES = "t_categoria";
const EXTRACTS = "extractos";

/**
 * What the money reads of a store: its schema and its records. The whole store, or what the models may see of it
 * (a chart pointed at on the screen, apps/server/src/screen.ts): the same code gives both.
 */
export type MoneyReads = Pick<UserStore, "schema" | "get" | "list" | "entities">;

/** The kinds of Categorías, each an option of its `f_tipo`. */
const KINDS: CategoryKind[] = ["gasto", "ingreso", "otro"];
const kindOption = (k: CategoryKind) => `o_${k}`;

/** A category as the money counts it: its name and its kind (by its name, when it says none). */
export function categoryOf(e: Entity): { name: string; kind: CategoryKind } {
  const name = String(e.values.f_nombre ?? "").trim();
  const kind = KINDS.find((k) => kindOption(k) === e.values.f_tipo) ?? kindByName(name);
  return { name, kind };
}

/**
 * What a deleted category is called to the models, to whom its name is not said: a name of its kind alone, so its
 * movements count as what they are and a total is the owner's.
 */
const UNSAID: Record<CategoryKind, string | null> = {
  gasto: null,
  ingreso: "ingreso/",
  otro: "transferencia/",
};

/** A record's title, or "" (deleted or gone). */
export function titleOf(store: MoneyReads, id: unknown): string {
  // Its values alone: a title needs no text (task 173, A-49).
  const e = typeof id === "string" ? store.get(id, { body: false })?.entity : undefined;
  const t = e ? store.schema().types[e.type] : undefined;
  return e && t && e.deleted === undefined ? String(e.values[t.titleField] ?? "") : "";
}

/**
 * The names a column is read by: its own and, renamed by the owner, the one the money's code knows it by (`my_share`
 * keeps the key `my-share`). Without it «amount» called «Importe» made every total 0 without a word (task 257).
 */
function namesOf(t: TypeDef, f: FieldDef): string[] {
  const known = f.key.replace(/-/g, "_");
  return known !== f.name && fieldNamed(t.fields, known) === f ? [f.name, known] : [f.name];
}

/**
 * Boni's records of a type with their properties by name (an option by its name, a category by its name, any
 * other relation by the ids it points to). What the reconciliation and the charts read.
 */
export function storeNotes(
  store: MoneyReads,
  o: {
    /** Of the collections inside, the ones to read (all of them when it is not said). */
    inner?: (id: string) => boolean;
    /** Whether a category in the trash goes on naming its movements. */
    deleted?: boolean;
  } = {},
): (typeId: string) => MoneyNote[] {
  const types = () => store.schema().types;
  // A category's name read once per reading of the notes, not once per movement (task 173, A-49: a chart read a
  // category for each of the owner's movements, 10.7 s).
  // One in the trash goes on naming its movements, as their table does: without it, deleting «transferencia/ahorro»
  // made every transfer of it spending (task 257).
  let names = new Map<string, string | null>();
  const categoryName = (id: string): string | null => {
    if (!names.has(id)) {
      const e = store.get(id, { body: false })?.entity;
      const cat = e && categoryOf(e);
      const gone = e?.deleted !== undefined;
      if (!cat || (gone && o.deleted === false)) names.set(id, null);
      else names.set(id, !gone || "stamp" in store ? cat.name || null : UNSAID[cat.kind]);
    }
    return names.get(id) ?? null;
  };
  const prop = (f: FieldDef, v: unknown): unknown => {
    if (v === undefined || v === null) return null;
    switch (f.type) {
      case "select":
        return f.options?.find((o) => o.id === v)?.name ?? v;
      case "multiselect":
        return (Array.isArray(v) ? v : [v]).map(
          (x) => f.options?.find((o) => o.id === x)?.name ?? x,
        );
      case "relation": {
        if (f.relation?.target === CATEGORIES) {
          const one = Array.isArray(v) ? v[0] : v;
          return typeof one === "string" ? categoryName(one) : null;
        }
        return f.relation?.many ? (Array.isArray(v) ? v : [v]) : Array.isArray(v) ? v[0] : v;
      }
      default:
        return v;
    }
  };
  /** Its columns, each with the names it is read by. */
  const columns = (t: TypeDef) =>
    t.fields
      .filter((f) => !f.archived && !f.hidden && f.id !== t.titleField)
      .map((f) => ({ f, names: namesOf(t, f) }));
  const asNote = (s: StoredEntity, t: TypeDef, cols: ReturnType<typeof columns>): MoneyNote => {
    const fm: Record<string, unknown> = {};
    for (const { f, names } of cols) {
      const v = prop(f, s.entity.values[f.id]);
      for (const n of names) fm[n] = v;
    }
    return { id: s.entity.id, title: String(s.entity.values[t.titleField] ?? ""), fm };
  };
  return (typeId: string) => {
    names = new Map();
    // Those of the collections inside it too, as its table shows them (D-18): a movement moved to one is still money.
    return branch(store.schema(), typeId).flatMap((id) => {
      const t = types()[id];
      if (!t || (id !== typeId && (t.archived || o.inner?.(id) === false))) return [];
      const cols = columns(t);
      // Their values alone: a movement's text is not read (task 173, A-49).
      return store.list(id, { body: false }).map((s) => asNote(s, t, cols));
    });
  };
}

export function storeBook(
  store: UserStore,
  o: { device?: string; run?: string; by?: By } = {},
): Book {
  const device = o.device ?? "conciliacion";
  const run = { ...(o.run ? { run: o.run } : {}), ...(o.by ? { by: o.by } : {}) };
  const types = () => store.schema().types;
  // An assistant starts the reconciliation and reads its report: what the owner keeps from them inside Movimientos is
  // neither told nor changed, and a movement whose category is in the trash has none to say (task 257).
  const levels = store.aiAccess();
  const notes = storeNotes(store, {
    inner: (id) => !closedToAi(levels[id]) && levels[id] !== "opaque",
    deleted: false,
  });
  const from = (statement: string) => ({
    integrity: "imported" as const,
    source: { kind: "file" as const, id: `${EXTRACTS}/${statement}` },
  });
  return {
    movements: () => notes(MOVEMENTS),
    debts: () => notes(DEBTS),
    title: (id) => titleOf(store, id),
    create(m: NewMovement, statement: string) {
      return createByName(store, MOVEMENTS, m, device, { from: from(statement), ...run });
    },
    update(id, props, statement) {
      const t = types()[MOVEMENTS] as TypeDef;
      const l = (f: FieldDef | null) =>
        label(statement ? "imported" : "own", f?.sensitivity ?? t.sensitivity, [
          statement ? from(statement).source : { kind: "code", id: "conciliacion" },
        ]);
      const meta = { actor: statement ? ("import" as const) : ("agent" as const), device, ...run };
      const writes = propWrites(store, MOVEMENTS, props as Record<string, PropValue>, l, meta);
      if (Object.keys(writes).length) store.update(id, writes, meta);
    },
  };
}
