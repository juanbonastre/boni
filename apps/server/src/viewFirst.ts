// The first rows of a view the user saved, for a widget of his (task 336): the rows and the order its table has, picked here so that nothing of the rest of the collection is sent.
import { createHash } from "node:crypto";
import { branch, rolesOf, type TypeDef } from "@boni/entities";
import type { UserStore } from "@boni/store";
import {
  boxOfView,
  boxRules,
  filtersBox,
  groupable,
  groupRows,
  listSections,
  liveRules,
  matchesFilters,
  opensOn,
  type RecordSays,
  recordSays,
  type SavedView,
  type ShownRow,
  shownRows,
  sortRows,
  sortsOf,
} from "@boni/views";
import { recordUserRead } from "./audit.ts";
import { doneLookOf, onlyTasks, taskDoneField } from "./calendarStore.ts";
import { rowUiOf, userTypes } from "./data.ts";

/** At most this many lines: what a widget on the desktop has room for at its tallest. */
export const VIEW_ROWS = 30;
/** More operations than this since it was last asked: it is made again without looking whether they touch it. */
const SAME_LIMIT = 2000;

export interface ViewLine {
  id: string;
  title: string;
  says: RecordSays;
  /** Its box ticked, where the collection keeps tasks and the view shows it; `look` (the view's) says how it is painted. */
  done?: true;
  /** The group it is in, in a view that has them: `key` as `groupRows` makes it, `name` an option's or a record's. */
  group?: { key: string; name?: string };
}
export interface ViewFirst {
  /** What tells this answer from the next: sent back as `had`, the answer is `same` while nothing it is made of changed. */
  mark: string;
  name: string;
  collection: string;
  /** Its titles are names of files. */
  files?: true;
  /** How a done one looks, when it is not struck through (D-173). */
  look?: "dim" | "plain";
  /** The column its rows are grouped by: a table's groups, or a board's columns. */
  by?: { name: string; type: string };
  rows: ViewLine[];
  /** How many rows the view has. */
  total: number;
}

/** A view the user saved, and its collection; null when either is gone. */
export function savedView(store: UserStore, type: string, id: string) {
  const def = userTypes(store).find((t) => t.id === type);
  const view = def && rowUiOf(store, type).views.find((v) => v.id === id);
  return view ? { def, view } : null;
}

export function viewFirst(
  store: UserStore,
  type: string,
  id: string,
  o: { today: string; zone: string; device: string; now: number; had?: string | null },
): ViewFirst | { mark: string; same: true } | null {
  const found = savedView(store, type, id);
  if (!found) return null;
  const { view } = found;
  const schema = store.schema();
  const fields = found.def.fields.filter((f) => !f.archived && !f.hidden);
  const def: TypeDef = { ...found.def, fields };
  const roles = rolesOf(schema, type);
  const done = taskDoneField(store, type)?.id;
  // A list goes by the box it says (D-168), or by none, and its first rows are the ones it opens on.
  const said = boxOfView(view, done);
  const own = fields.find((f) => f.id === said && f.type === "checkbox")?.id;
  // One that does not say marks its collection's, unless it hides it.
  const box = said === undefined ? (done && view.hide?.includes(done) ? undefined : done) : own;
  const events = !!own && own === done && !onlyTasks(store, type);
  const opens = own && !filtersBox(view.filter, own) ? boxRules(own, opensOn(events), events) : [];
  // The look is of the box that means done (D-173): a list by another box of its own strikes through.
  const look = box && box === done && doneLookOf(schema, type);

  const version = store.version();
  const reads = new Set(
    [type, ...fields.flatMap((f) => (f.relation ? [f.relation.target] : []))].flatMap((t) =>
      schema.types[t] ? branch(schema, t) : [],
    ),
  );
  // What is not a record: the day, the view itself, and how the collections it reads are made.
  const made = [
    ...[o.today, o.zone, view, roles, box, look, events],
    [...reads].map((t) => schema.types[t]),
  ];
  const shape = createHash("sha256").update(JSON.stringify(made)).digest("base64url").slice(0, 16);
  // A record that a row names and that was moved out of the collection its relation is to (task 334): its title is said.
  const named = (from: number) =>
    fields.some((f) => f.relation) &&
    store
      .changesSince(from)
      .entities.some(({ entity: e }) => store.linksTo(e.id).some((l) => reads.has(l.type)));
  const mark = `${version}.${shape}`;
  const [was, wasShape] = (o.had ?? "").split(".");
  const since = Number(was || Number.NaN);
  if (
    wasShape === shape &&
    since <= version &&
    version - since <= SAME_LIMIT &&
    (since === version ||
      !(Object.keys(store.touchedSince(since)).some((t) => reads.has(t)) || named(since)))
  )
    return { mark, same: true };

  const find = (x: string) => store.get(x)?.entity ?? null;
  const all = store
    .entities(type, { deep: true, body: false })
    .sort((a, b) => b.updated - a.updated);
  // As the app does it: the rows as the table has them, and of the titles they point to those its order goes by.
  const board = view.layout === "board";
  const by = board
    ? (fields.find((f) => f.id === view.group && f.type === "select") ??
      fields.find((f) => f.type === "select"))
    : view.layout === "table"
      ? fields.find((f) => f.id === view.group && f.id !== def.titleField && groupable(f))
      : undefined;
  const ordered = new Set([...sortsOf(view).map((s) => s.field), by?.id]);
  const shown = shownRows(
    schema.types,
    { ...def, fields: fields.filter((f) => ordered.has(f.id)) },
    all,
    find,
  );
  const rules = liveRules([...(view.filter ?? []), ...opens]);
  const typeOf = (f: string) => fields.find((x) => x.id === f)?.type;
  const picked = shown.rows.filter((r) => matchesFilters(r.values, typeOf, rules, o));
  // With no order of its own, a list that goes by a box has the one it has on the screen.
  const sorted =
    own && !view.sort
      ? listSections({ titleField: def.titleField, roles }, picked, {
          todo: opens.length > 0,
          now: o.today,
          zone: o.zone,
        }).flatMap((s) => s.rows)
      : sortRows(picked, def, view, shown.titles);
  const groups = by ? groupRows(sorted, by, shown.titles, o.zone, view.groupSpan) : [];
  // A board's columns: the rows with no value are its first one, where a table has them last.
  if (board) groups.sort((a, b) => Number(!!a.key) - Number(!!b.key));
  const lines: { row: ShownRow; key?: string }[] = by
    ? groups.flatMap((g) => g.rows.map((row) => ({ row, key: g.key })))
    : sorted.map((row) => ({ row }));

  const titleOf = (x: string) => {
    const e = find(x);
    const v = e && e.deleted === undefined && e.values[schema.types[e.type]?.titleField ?? ""];
    return typeof v === "string" ? v : undefined;
  };
  const says = saysOf(def, view, roles);
  const first = lines.slice(0, VIEW_ROWS).map(({ row, key }): ViewLine => {
    const title = row.values[def.titleField];
    // A record with no name says so ("" is not the same as not knowing it).
    const name = key
      ? (by?.options?.find((x) => x.id === key)?.name ?? shown.titles[key])
      : undefined;
    return {
      id: row.id,
      title: typeof title === "string" ? title : "",
      says: recordSays(says, row.values, titleOf),
      ...(box && row.values[box] === true ? { done: true } : {}),
      ...(key === undefined ? {} : { group: { key, ...(name === undefined ? {} : { name }) } }),
    };
  });
  const ids = [...new Set(first.map((r) => r.id))];
  const read = fields.filter((f) => f.id === own || !view.hide?.includes(f.id)).map((f) => f.id);
  recordUserRead(store, o.device, "data.rows", type, ids, false, o.now, read);
  return {
    mark,
    name: view.name,
    collection: def.name,
    ...(fields.some((f) => f.type === "file") ? { files: true } : {}),
    ...(look ? { look } : {}),
    ...(by ? { by: { name: by.name, type: by.type } } : {}),
    rows: first,
    total: picked.length,
  };
}

/**
 * What a line of the view says besides its name (`recordSays`): of the columns the view shows, and of several days or
 * amounts, the one the view is ordered by, which is the one he looks at there.
 */
function saysOf(def: TypeDef, view: SavedView, roles: Partial<Record<string, string>>) {
  const fields = def.fields.map((f) => (view.hide?.includes(f.id) ? { ...f, hidden: true } : f));
  const orderedBy = (...types: string[]) =>
    sortsOf(view)
      .map((s) => fields.find((f) => f.id === s.field && !f.hidden))
      .find((f) => f && types.includes(f.type))?.id;
  const day = orderedBy("date", "datetime");
  const amount = orderedBy("money");
  return {
    titleField: def.titleField,
    fields,
    roles: { ...roles, ...(day ? { date: day } : {}), ...(amount ? { amount } : {}) },
  };
}
