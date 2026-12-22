import {
  type CalendarView,
  type Collection,
  type PropertyDef,
  propertyToColumn,
} from "@boni/calendar";

/**
 * What «Propiedades del calendario» changes of a calendar's definition, as it is sent to the server
 * (`POST /api/collections/definition`, task 210). While one is on its way only that screen shows it, on top of the
 * server's definitions; the rest of the app uses the ones a snapshot brought, so nobody writes a value in a property the
 * server does not have.
 */
export interface DefinitionEdit {
  name?: string;
  /** Properties added (all of each) or changed (only what changed), by id. */
  set?: (Partial<PropertyDef> & { id: string })[];
  remove?: string[];
  /** The column that links a record to an external calendar's event (null: none). */
  external?: string | null;
  /** The calendar's own colour: sent by its own route. */
  color?: string;
}

/** An edit on its way: kept until a snapshot has it, or it is refused. */
export interface PendingEdit {
  calendar: string;
  edit: DefinitionEdit;
}

export interface Definitions {
  collections: Collection[];
  views: CalendarView[];
}

/** One text for two equal values, whatever the order of their keys. */
const textOf = (x: unknown) =>
  JSON.stringify(x ?? null, (_, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort())
      : v,
  );

/**
 * What changed between two lists of a calendar's properties, only that: a column the editor shows as another type (a
 * time, as a text) is never sent as if the user had changed it.
 */
export function schemaEdit(
  before: readonly PropertyDef[],
  after: readonly PropertyDef[],
): Pick<DefinitionEdit, "set" | "remove"> {
  const set: NonNullable<DefinitionEdit["set"]> = [];
  for (const p of after) {
    const was = before.find((x) => x.id === p.id);
    if (!was) {
      set.push(p);
      continue;
    }
    const d = {
      ...(p.name !== was.name ? { name: p.name } : {}),
      ...(p.type !== was.type ? { type: p.type } : {}),
      ...(p.options && textOf(p.options) !== textOf(was.options) ? { options: p.options } : {}),
    };
    if (Object.keys(d).length) set.push({ id: p.id, ...d });
  }
  const remove = before.filter((x) => !after.some((p) => p.id === x.id)).map((x) => x.id);
  return { ...(set.length ? { set } : {}), ...(remove.length ? { remove } : {}) };
}

/** The definitions with an edit of one calendar; the calendars of a split share their definition's properties. */
function withEdit(src: Definitions, { calendar, edit }: PendingEdit): Definitions {
  const view = src.views.find((v) => v.id === calendar);
  if (!view) return src;
  const root = view.path?.[0]?.id;
  const family = src.views.filter((v) => v === view || (!!root && v.path?.[0]?.id === root));
  const collections = src.collections.map((c) => {
    if (!family.some((v) => v.collectionId === c.id)) return c;
    const columns = c.columns.filter((x) => !edit.remove?.includes(x.id));
    for (const p of edit.set ?? []) {
      const i = columns.findIndex((x) => x.id === p.id);
      const { options, ...next } = { name: "", type: "text" as const, ...columns[i], ...p };
      const list = next.type === "select" || next.type === "multiselect";
      const column = propertyToColumn({
        ...next,
        ...(list ? { options: options ?? [] } : {}),
      } as PropertyDef);
      columns.splice(i < 0 ? columns.length : i, 1, column);
    }
    return { ...c, name: (c.id === view.collectionId && edit.name) || c.name, columns };
  });
  const views = src.views.map((v) => {
    if (!family.includes(v)) return v;
    const { external, ...mapping } = v.mapping;
    const link = edit.external === undefined ? external : edit.external;
    return {
      ...v,
      color: (v === view && edit.color) || v.color,
      mapping: { ...mapping, ...(link ? { external: link } : {}) },
    };
  });
  return { collections, views };
}

/** The server's definitions with the edits on their way, for the properties screen. */
export const withEdits = (src: Definitions, edits: readonly PendingEdit[]): Definitions =>
  edits.reduce(withEdit, src);

/**
 * Whether the rows have the same form in both: the same definitions, with the same columns and mapping in each. The undo
 * history keeps values of the rows, so it holds only while this does (a name, a colour, a field made in the collection
 * or one more value of a split change none).
 */
export function sameForms(a: Definitions, b: Definitions): boolean {
  const forms = ({ collections, views }: Definitions) => {
    const columns = new Map(collections.map((c) => [c.id, c.columns]));
    return textOf(
      Object.fromEntries(
        views.map((v) => [
          `${v.path?.[0]?.id ?? v.id}${v.path ? " split" : ""}`,
          {
            mapping: v.mapping,
            columns: (columns.get(v.collectionId) ?? [])
              .map(({ field: _, ...c }) => textOf(c))
              .sort(),
          },
        ]),
      ),
    );
  };
  return forms(a) === forms(b);
}

/** `base`, or with a number when it is taken («Sin título 2»): two properties with one name are one to the server. */
export function freeName(base: string, taken: readonly string[]): string {
  const has = (n: string) => taken.some((x) => x.toLowerCase() === n.toLowerCase());
  let name = base;
  for (let n = 2; has(name); n++) name = `${base} ${n}`;
  return name;
}
