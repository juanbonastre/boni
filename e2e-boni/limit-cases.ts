/**
 * What the server takes and what it refuses, request by request (T-28). The same table is asked of the real server
 * (`apps/server/src/standIn.test.ts`) and of the stand-in of these specs (`server-limits.spec.ts`): a limit changed
 * in only one of them fails there. The limits themselves come from the packages, so a case follows them.
 */

import { LABEL_MAX } from "../apps/server/src/bankLimits.ts";
import { CHAT_LIMITS } from "../packages/agent/src/chat.ts";
import { CHAT_SETTINGS } from "../packages/agent/src/chatChange.ts";
import { TAG_NAME_MAX } from "../packages/agent/src/models.ts";
import { GUIDE_LIMITS } from "../packages/agent/src/reading.ts";
import { REPLY_LIMITS } from "../packages/agent/src/replyLimits.ts";
import { DRAFT_MAX } from "../packages/automations/src/format.ts";
import { PACKAGE_LIMITS } from "../packages/automations/src/packages.ts";
import { FUNCTION_LIMITS } from "../packages/automations/src/savedFunctions.ts";
import { MAX_NAME, MAX_OPTIONS } from "../packages/entities/src/names.ts";
import { MAX_NEW_COLUMNS } from "../packages/entities/src/newCollection.ts";
import { MAX_LONGTEXT, MAX_TEXT } from "../packages/entities/src/values.ts";
import { WEB_KEYS } from "../packages/entities/src/webKey.ts";
import { MAX_DATA_BLOCKS, MAX_VIEWS, PAGE_LIMITS } from "../packages/views/src/page.ts";

export interface LimitCase {
  name: string;
  method: "POST" | "PUT" | "DELETE";
  path: string;
  body?: unknown;
  /** The refusal: its status and what its answer says. None: the server takes it. */
  refused?: [status: number, says: Record<string, unknown>];
}

/** What both servers have before the first case: `seed` of the real one's test, and `openApp`'s own with these. */
export const PAGE = `e_${"0".repeat(22)}pag1`;
export const CHILD = `e_${"0".repeat(22)}pag2`;
/** One a newer Boni wrote, which this one cannot read: what it keeps is `FUTURE_SPEC`. */
export const FUTURE = `e_${"0".repeat(22)}pag3`;
export const FUTURE_SPEC = { version: 1, blocks: [{ id: "a", type: "de-otra-version" }] };
/** An account of a bank he let Boni read. */
export const BANK_ACCOUNT = "cuenta-de-ejemplo";
/** What another account, the second one, shares with this one, with its row «s1». */
export const SHARED = "t_compras";
/** Something remembered, just made. */
export const MEMORY = `e_${"0".repeat(22)}mem1`;
export const AUTOMATION_NAME = "Aviso de ejemplo";
export const automationDoc = (id: string, name = AUTOMATION_NAME) => ({
  format: 1,
  id,
  version: 0,
  name,
  settings: {},
  steps: [],
  arrows: [],
});

const x = (n: number) => "x".repeat(n);
const text = (id: string, more: object = {}) => ({ id, type: "text", text: "", ...more });
const spec = (...blocks: object[]) => ({ version: 1, blocks });
const texts = (n: number) => Array.from({ length: n }, (_, i) => text(`b${i}`));
const views = (n: number, from = 0) =>
  Array.from({ length: n }, (_, i) => ({
    id: `v_${from + i}`,
    name: `Vista ${i}`,
    layout: "table",
  }));
const options = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `Opción ${i}` }));
const numbers = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `n${i}`,
    type: "number",
    title: "",
    collection: "t_libro",
    measure: "count",
  }));

/** A key of a web, whose id the app makes. */
const WEB_KEY = "k_01jcontador000000000001";

/** The model the cases of «Modelos» add. */
export const MODEL_ADDED = "openrouter:ejemplo/uno";
/** The name of «Otra», the label both servers are asked to give to another one. */
export const SAME_LABEL = { name: "OTRA" };

/** The cases, in order; `automation` is the id of the one there is (the real server gives its own). */
export function limitCases(automation: string): LimitCase[] {
  const cases: LimitCase[] = [];
  const add = (method: LimitCase["method"], path: string) => {
    const one = (name: string, body: unknown, refused?: LimitCase["refused"]) => {
      cases.push({ name, method, path, body, ...(refused ? { refused } : {}) });
      return one;
    };
    return one;
  };
  const no = (error: string, status = 400, more: Record<string, unknown> = {}) =>
    [status, { error, ...more }] as [number, Record<string, unknown>];

  // Before the cases below give it more columns than its title.
  add("PUT", "data/types/t_private_documentos/quick")(
    "a quick form that asks for nothing",
    { skip: ["f_title"] },
    no("bad-hidden"),
  );

  // ------------------------------------------------------------------ pages
  add("PUT", `pages/${PAGE}`)("a page's name as long as it may be", {
    title: x(PAGE_LIMITS.title),
  })(
    "a page's name over its limit",
    { title: x(PAGE_LIMITS.title + 1) },
    no("bad-title"),
  )("a paragraph as long as it may be", { spec: spec(text("a", { text: x(PAGE_LIMITS.text) })) })(
    "a paragraph over its limit",
    { spec: spec(text("a", { text: x(PAGE_LIMITS.text + 1) })) },
    no("bad-spec"),
  )(
    "a heading over its limit",
    { spec: spec({ id: "a", type: "heading", level: 1, text: x(PAGE_LIMITS.heading + 1) }) },
    no("bad-spec"),
  )(
    "a code over its limit",
    { spec: spec({ id: "a", type: "code", lang: "", text: x(PAGE_LIMITS.code + 1) }) },
    no("bad-spec"),
  )("as many blocks as a page takes", { spec: spec(...texts(PAGE_LIMITS.blocks)) })(
    "a block more than a page takes",
    { spec: spec(...texts(PAGE_LIMITS.blocks + 1)) },
    no("bad-spec"),
  )(
    "a block of a kind there is not",
    { spec: spec({ id: "a", type: "marquee", text: "" }) },
    no("bad-spec"),
  )("two blocks with one id", { spec: spec(text("a"), text("a")) }, no("bad-spec"))(
    "a block with a key it does not have",
    { spec: spec(text("a", { colour: "red" })) },
    no("bad-spec"),
  )("a page with no blocks list", { spec: { version: 1 } }, no("bad-spec"))(
    "an icon over its limit",
    { icon: x(9) },
    no("bad-icon"),
  )("an icon as long as it may be", { icon: x(8) })(
    "an icon with a sign of HTML",
    { icon: "<b>" },
    no("bad-icon"),
  )("a page inside itself", { parent: PAGE }, no("bad-parent"))(
    "a page inside one of its own",
    { parent: CHILD },
    no("bad-parent"),
  )("a page inside one there is not", { parent: "p_nada" }, no("bad-parent"))(
    "a place that is no number",
    { position: "2" },
    no("bad-position"),
  )("a version that is no number", { title: "Otra", base: "1" }, no("bad-base"))(
    "a change made on an older version",
    { title: "Otra", base: 999 },
    no("stale", 409),
  )(
    "a page over its limit, on an older version",
    { spec: spec(...texts(PAGE_LIMITS.blocks + 1)), base: 999 },
    no("bad-spec"),
  )(
    "a request longer than any may be",
    { title: "Otra", junk: x(PAGE_LIMITS.size) },
    no("too-large", 413, { max: PAGE_LIMITS.size }),
  );
  add("PUT", `pages/${FUTURE}`)("a page it cannot read, renamed", { title: "De mañana" })(
    "a page it cannot read, written over",
    { spec: spec(text("a")) },
    no("unreadable", 409),
  );
  add("POST", `pages/${FUTURE}/copy`)("a copy of a page it cannot read", {}, no("unreadable", 409));
  add("PUT", `pages/${CHILD}`)("a page with a control and a button", {
    spec: spec(
      { id: "b_mes", type: "control", name: "Mes", kind: "month", value: "2026-11" },
      { id: "b_ir", type: "action", label: "Ir", does: "flow", flow: automation },
    ),
  });
  add("POST", "agent/press")(
    "a button pressed on a page that changed since",
    { page: CHILD, block: "b_ir", as: "otra cosa" },
    no("page-changed", 409),
  );
  add("PUT", "pages/p_nada")("a page there is not", { title: "Otra" }, no("not-found", 404));
  add("POST", "pages")("a new page", { title: "Nueva" })(
    "a new page with a name over its limit",
    { title: x(PAGE_LIMITS.title + 1) },
    no("bad-title"),
  )("a new page with an id that is not one", { title: "Nueva", id: "p1" }, no("bad-id"))(
    "a new page with a text over its limit",
    { title: "Nueva", spec: spec(text("a", { text: x(PAGE_LIMITS.text + 1) })) },
    no("bad-spec"),
  );

  add("DELETE", "pages-trash")(
    "the trash emptied without saying up to when",
    undefined,
    no("bad-request"),
  );
  add("DELETE", "pages-trash?until=ayer")(
    "the trash emptied up to no moment",
    undefined,
    no("bad-request"),
  );

  // ------------------------------------------------------------------ rows
  const value = (field: string, v: unknown) => ({ values: { [field]: v } });
  const wrong = (kind: string) => no("bad-values", 400, { kind });
  add("PUT", "data/rows/r1")("a title as long as it may be", value("f_titulo", x(MAX_TEXT)))(
    "a title over its limit",
    value("f_titulo", x(MAX_TEXT + 1)),
    no("too-long", 400, { max: MAX_TEXT }),
  )("a number written as text", value("f_paginas", "600"), wrong("number"))(
    "a day that is not one",
    value("f_fin", "2026-02-30"),
    wrong("date"),
  )("an option the list does not have", value("f_estado", "o_nada"), wrong("select"))(
    "a box that is neither on nor off",
    value("f_fav", "sí"),
    wrong("checkbox"),
  )("a relation that is no list", value("f_relacionado", "r2"), wrong("relation"))(
    "a relation to a record there is not",
    value("f_relacionado", ["e_nada"]),
    no("bad-values"),
  )("a column there is not", value("f_nada", 1), no("bad-field"))(
    "values that are no values",
    { values: [] },
    no("bad-values"),
  )("a cell left empty", value("f_fin", null))("a note as long as it may be", {
    body: x(MAX_LONGTEXT),
  })(
    "a note over its limit",
    { body: x(MAX_LONGTEXT + 1) },
    no("too-long", 400, { max: MAX_LONGTEXT }),
  )("a note that is no text", { body: 7 }, no("bad-body"))(
    "a cell changed since it was read",
    { ...value("f_paginas", 1), was: { f_paginas: [2] } },
    no("changed", 409),
  )(
    "a note's text written on one the server no longer has",
    { body: "Otra nota.", bodyWas: ["0-0-0"] },
    no("text-changed", 409),
  );
  // ------------------------------------------------------------------ shared with another account (D-139)
  const asShown = (fields: unknown, level: unknown = "read") => ({ level, fields });
  add("PUT", "shares/t_libro/2")("a collection shared", asShown(["f_titulo", "f_paginas"]))(
    "a level there is not",
    asShown(["f_titulo"], "admin"),
    no("bad-level"),
  )("columns that are no list", asShown("f_titulo"), no("bad-field"))(
    "a column there is not, shown",
    asShown(["f_nada"]),
    no("bad-field"),
  )("a link to other records, shown", asShown(["f_relacionado"]), no("bad-field"))(
    "what is shared chosen over an old look at it",
    { ...asShown(["f_titulo"]), was: "otra" },
    no("changed", 409),
  );
  add("PUT", "shares/t_libro/9")(
    "shared with nobody there is",
    asShown(["f_titulo"]),
    no("not-found", 404),
  );
  add("DELETE", "shares/t_libro/2")("a collection no longer shared", undefined)(
    "one that was not shared",
    undefined,
    no("not-found", 404),
  );
  const theirs = `shared/2/${SHARED}/rows`;
  add("POST", theirs)("a row in what is shared", value("f_que", "Leche"))(
    "one with a number written as text",
    value("f_cuantos", "2"),
    wrong("number"),
  )("one with a column that is not shown", value("f_precio", 3), no("bad-field"))(
    "one with a name over its limit",
    value("f_que", x(MAX_TEXT + 1)),
    no("too-long", 400, { max: MAX_TEXT }),
  )("a text where it is not shown", { ...value("f_que", "Pan"), body: "Hola" }, no("bad-field"));
  add("PUT", `${theirs}/s1`)(
    "a shared row changed since it was read",
    { ...value("f_cuantos", 1), was: { f_cuantos: [2] } },
    no("changed", 409),
  )("a shared row as it was read", { ...value("f_cuantos", 1), was: { f_cuantos: [7] } });
  add("DELETE", `${theirs}/s1`)(
    "a shared row deleted, changed since it was read",
    { was: { f_cuantos: [2] } },
    no("changed", 409),
  );
  add("PUT", `${theirs}/e_nada`)(
    "a shared row there is not",
    value("f_cuantos", 1),
    no("not-found", 404),
  );
  add("POST", "shared/3/t_compras/rows")(
    "a collection nobody shared",
    value("f_que", "Leche"),
    no("not-found", 404),
  );
  add("PUT", "data/rows/e_nada")("a row there is not", value("f_paginas", 1), no("not-found", 404));
  add("POST", "data/types/t_libro/rows")("a new row", value("f_titulo", "Nuevo"))(
    "a new row with a number written as text",
    value("f_paginas", "600"),
    wrong("number"),
  )("a new row with a column there is not", value("f_nada", 1), no("bad-field"));
  add("PUT", "data/rows/r1")(
    "a relation to a record of another collection",
    value("f_relacionado", ["d1"]),
    no("bad-values"),
  );
  add("POST", "data/types/t_libro/rows")(
    "a new row whose values are none",
    { values: 3 },
    no("bad-values"),
  );
  add("PUT", "data/rows/r1/type")(
    "a row moved to a collection there is not",
    { type: "t_nada" },
    no("bad-body"),
  );

  // ------------------------------------------------------------------ columns
  const column = (name: string, more: object = {}) => ({ name, type: "text", ...more });
  add("POST", "data/types/t_libro/fields")(
    "a column's name as long as it may be",
    column(x(MAX_NAME)),
  )("a column's name over its limit", column(x(MAX_NAME + 1)), no("too-long"))(
    "a column with no name",
    column("  "),
    no("bad-body"),
  )("a column's name taken, without its accent", column("paginas"), no("taken", 409))(
    "a column of a kind there is not",
    column("Otra", { type: "formula" }),
    no("bad-body"),
  )("a list with as many options as it takes", {
    name: "Muchas",
    type: "select",
    options: options(MAX_OPTIONS),
  })(
    "a list with an option too many",
    { name: "Demasiadas", type: "select", options: options(MAX_OPTIONS + 1) },
    no("too-many", 400, { max: MAX_OPTIONS }),
  )("a copy of a column whose name is taken", { name: "Páginas", copy: "f_paginas" })(
    "a copy of the title",
    { name: "Título", copy: "f_titulo" },
    no("bad-body"),
  )(
    "a column beside one there is not",
    column("Al lado", { beside: { field: "f_nada", side: "left" } }),
    no("not-found", 404),
  );
  // Only some kinds are made from a table; a relation, only to a collection there is.
  for (const type of ["duration", "time", "file", "money", "relation"])
    add("POST", "data/types/t_libro/fields")(
      `a column of the kind «${type}»`,
      column(`De ${type}`, { type }),
      no("bad-body"),
    );
  add("POST", "data/types/t_libro/fields")(
    "a copy of a column there is not",
    { name: "Copia", copy: "f_nada" },
    no("not-found", 404),
  )(
    "a column neither left nor right of one",
    column("Al lado", { beside: { field: "f_fin", side: "encima" } }),
    no("bad-body"),
  )(
    "a list whose options are no list",
    { name: "Rara", type: "select", options: "uno" },
    no("bad-body"),
  );
  add("PUT", "data/rows/r1")("a day for a book", value("f_fin", "2026-01-02"));
  add("PUT", "data/types/t_libro/roles")("which column is the day", { roles: { date: "f_fin" } });
  add("PUT", "data/types/t_libro/fields/f_fin")(
    "the kind of the column that is the day",
    { type: "number" },
    no("plays-role", 409),
  );
  const estado = [
    { id: "o_pendiente", name: "Pendiente" },
    { id: "o_leyendo", name: "Leyendo" },
    { id: "o_leido", name: "Leído" },
  ];
  add("PUT", "data/types/t_libro/fields/f_estado")(
    "an option's name taken, without its accent",
    { options: [...estado, { name: "leido" }] },
    no("option-taken", 409),
  )(
    "an option's name over its limit",
    { options: [...estado, { name: x(MAX_NAME + 1) }] },
    no("too-long"),
  )(
    "an option with no name",
    { options: [...estado, { name: " " }] },
    no("bad-body"),
  )("one option more", { options: [...estado, { name: "Abandonado" }] })(
    "a column renamed to one there is",
    { name: "TITULO" },
    no("taken", 409),
  )("a column renamed over the limit", { name: x(MAX_NAME + 1) }, no("too-long"));
  add("PUT", "data/types/t_libro/fields/f_paginas")(
    "options of a number",
    { options: estado },
    no("bad-body"),
  );
  add("PUT", "data/types/t_libro/fields/f_titulo")(
    "the title's kind",
    { type: "number" },
    no("bad-body"),
  );
  add("PUT", "data/types/t_libro/fields/f_relacionado")(
    "the kind of a relation in use",
    { type: "text" },
    no("in-use", 409),
  );
  add("PUT", "data/types/t_libro/fields/f_nada")(
    "a column there is not, renamed",
    { name: "Otra" },
    no("not-found", 404),
  );
  add("DELETE", "data/types/t_libro/fields/f_titulo")(
    "the title taken out",
    undefined,
    no("bad-body"),
  );

  // ------------------------------------------------------------------ collections
  add("POST", "data/types")("a collection's name as long as it may be", { name: x(MAX_NAME) })(
    "a collection's name over its limit",
    { name: x(MAX_NAME + 1) },
    no("too-long"),
  )("a collection with no name", { name: "" }, no("bad-body"))(
    "a collection's name taken, in capitals",
    { name: "LIBROS" },
    no("taken", 409),
  )(
    "a collection inside one there is not",
    { name: "Dentro", parent: "t_nada" },
    no("not-found", 404),
  )("a sample table there is not", { sample: "nada" }, no("bad-body"))(
    "a sample table called as one he has",
    { sample: "books" },
    no("taken", 409),
  )("a sample table", { sample: "expenses" })("a collection with its columns", {
    name: "Lecturas",
    title: "Tarifa",
    columns: [{ name: "kWh", type: "number" }],
  })(
    "a collection with more columns than one may bring",
    {
      name: "Muchas",
      columns: Array.from({ length: MAX_NEW_COLUMNS + 1 }, (_, i) => ({
        name: `Columna ${i}`,
        type: "text",
      })),
    },
    no("bad-body"),
  )(
    "a collection with two columns of one name",
    {
      name: "Dos",
      columns: [
        { name: "Día", type: "date" },
        { name: "día", type: "text" },
      ],
    },
    no("column-taken", 400, { name: "día" }),
  )(
    "a collection with a column called as its title",
    { name: "Dos", title: "Tarifa", columns: [{ name: "Tarifa", type: "text" }] },
    no("column-taken"),
  )(
    "a collection with a column of a kind it may not bring",
    { name: "Dos", columns: [{ name: "Casa", type: "relation" }] },
    no("column-type", 400, { name: "Casa" }),
  );
  add("PUT", "data/types/t_libro/name")(
    "a collection renamed to one there is",
    { name: "documentos" },
    no("taken", 409),
  )("a collection renamed over the limit", { name: x(MAX_NAME + 1) }, no("too-long"));
  add("PUT", "data/types/t_libro/parent")(
    "a collection inside itself",
    { parent: "t_libro" },
    no("bad-body"),
  )(
    "a collection moved into one there is not",
    { parent: "t_nada" },
    no("bad-body"),
  )("a collection at the top", { parent: null });
  add("PUT", "data/types/t_private_documentos/parent")("a collection inside another", {
    parent: "t_libro",
  });
  add("PUT", "data/types/t_libro/parent")(
    "a collection inside its daughter",
    { parent: "t_private_documentos" },
    no("bad-body"),
  );
  add("PUT", "data/types/t_private_documentos/parent")("a collection back at the top", {
    parent: null,
  });
  add("POST", "data/types/t_private_documentos/fields")(
    "a column of the name of another collection's, of another kind",
    column("Páginas"),
  );
  add("PUT", "data/types/t_private_documentos/parent")(
    "a collection inside another whose column of that name is of another kind",
    { parent: "t_libro" },
    no("columns-differ", 409, {
      why: "kind",
      column: "Páginas",
      at: "Documentos",
      other: "Páginas",
      into: "Libros",
    }),
  );
  add("DELETE", "data/types/t_libro")("a collection with rows", undefined, no("not-empty", 409));
  add("PUT", "data/types/t_libro/tree")(
    "whether its notes show, neither yes nor no",
    { notes: "sí" },
    no("bad-request"),
  );
  add("PUT", "data/types/t_libro/protection")(
    "a level there is not",
    { level: "secreto" },
    no("bad-level"),
  )("no level of its own", { level: null });
  const long = [{ field: "f_paginas", op: "gt", value: 300 }];
  add("POST", "data/types/t_libro/rules")("a part with a level of its own", {
    filter: long,
    level: "restricted",
  })("a part at a level there is not", { filter: long, level: "secreto" }, no("bad-level"))(
    "a part with no condition",
    { filter: [], level: "restricted" },
    no("bad-filter"),
  )(
    "a part by a column there is not",
    { filter: [{ field: "f_nada", op: "not_empty" }], level: "restricted" },
    no("bad-filter"),
  )(
    "a part with more conditions than a filter has",
    { filter: Array(21).fill(long[0]), level: "restricted" },
    no("bad-filter"),
  );
  add("POST", "data/types/t_private_documentos/rules")(
    "a part of a private one opened",
    {
      filter: [{ field: "f_title", op: "not_empty" }],
      level: "visible",
    },
    no("locked", 409),
  );
  add("PUT", "data/types/t_libro/roles")("roles that are none", { roles: [] }, no("bad-request"))(
    "a role there is not",
    { roles: { sabor: "f_fin" } },
    no("bad-role"),
  )("a day kept in a number", { roles: { date: "f_paginas" } }, no("bad-roles"))(
    "a time with no day",
    { roles: { endDate: "f_fin" } },
    no("bad-roles"),
  )("a role of a column there is not", { roles: { date: "f_nada" } }, no("unknown-field"))(
    "no role at all",
    { roles: {} },
    no("bad-argument"),
  )("a look there is not (D-173)", { ticks: { look: "rojo" } }, no("bad-ticks"))(
    "which are tasks, neither all nor some",
    { ticks: { all: "sí" } },
    no("bad-ticks"),
  )("nothing chosen of its box", { ticks: {} }, no("bad-argument"))(
    "a box made with no name",
    { roles: { done: { new: " " } } },
    no("bad-request"),
  )(
    "a box made with a name over its limit",
    { roles: { done: { new: x(MAX_NAME + 1) } } },
    no("too-long"),
  );
  add("PUT", "data/types/t_libro/quick")("a quick form's name as long as it may be", {
    on: true,
    label: x(60),
  })("a quick form's name over its limit", { label: x(61) }, no("too-long", 400, { max: 60 }))(
    "a quick form that skips a column there is not",
    { skip: ["f_nada"] },
    no("unknown-field"),
  )("a quick form neither on nor off", { on: 1 }, no("bad-request"))(
    "a quick form that skips what is no list",
    { skip: "f_fin" },
    no("bad-request"),
  )("a quick form as it was", { on: false, label: "", skip: null });
  add("PUT", "data/types/t_nada/quick")(
    "the quick form of a collection there is not",
    { on: true },
    no("not-found", 404),
  );
  add("PUT", "data/types/t_libro/row-ui")("as many views as it takes", { views: views(MAX_VIEWS) })(
    "a view too many",
    { views: views(MAX_VIEWS + 1) },
    no("bad-views"),
  )(
    "a view too many, with those of another tab",
    { views: views(1, MAX_VIEWS), was: [] },
    no("too-many-views", 409),
  )("a view that is not one", { views: [{ nombre: "Vista" }] }, no("bad-views"))(
    "a column hidden that there is not",
    { hidden: ["f_nada"] },
    no("bad-hidden"),
  )("folded that is neither", { open: 1 }, no("bad-open"))(
    "a group folded that is not one",
    { folded: ["nada"] },
    no("bad-folded"),
  )("a column as narrow as it may be", { widths: { f_titulo: 40 } })(
    "a column narrower than it may be",
    { widths: { f_titulo: 39 } },
    no("bad-widths"),
  )("a column wider than it may be", { widths: { f_titulo: 1601 } }, no("bad-widths"));
  const many = <T>(v: (i: number) => T) => Array.from({ length: 201 }, (_, i) => v(i));
  add("PUT", "data/types/t_libro/row-ui")(
    "what is related, neither yes nor no",
    { related: 1 },
    no("bad-related"),
  )("too many groups folded", { folded: many((i) => `f_estado:o_${i}`) }, no("bad-folded"))(
    "too many columns with a width",
    { widths: Object.fromEntries(many((i) => [`f_${i}`, 100])) },
    no("bad-widths"),
  );
  add("PUT", "data/types/t_sys_datos/row-ui")(
    "how a collection of Boni's opens",
    { open: true },
    no("bad-body"),
  );
  add("PUT", "data/types/t_nada/row-ui")(
    "how a collection there is not opens",
    { open: true },
    no("not-found", 404),
  );

  // ------------------------------------------------------------------ files, and a page's numbers
  const file = (name: string, data = "AAAA") => ({ name, data });
  add("POST", "data/files")("a file with no name", file(""), no("bad-name"))(
    "a file's name over its limit",
    file(`${x(200)}.png`),
    no("bad-name"),
  )("a hidden file's name", file(".foto.png"), no("bad-name"))(
    "a file's name with a folder",
    file("../foto.png"),
    no("bad-name"),
  )("a file with nothing in it", file("foto.png", ""), no("bad-data"))(
    "a file that is not in base64",
    file("foto.png", "¡no!"),
    no("bad-data"),
  )(
    "a file over its limit",
    // A little over 5 MB once decoded.
    file("foto.png", "A".repeat(6_990_512)),
    no("too-big", 413),
  )(
    "a file into a collection that holds none",
    { ...file("foto.png"), into: "t_libro" },
    no("bad-into"),
  )("a file with an id that is not one", { ...file("foto.png"), id: "p1" }, no("bad-id"));
  add("POST", "data/blocks")("as many numbers as a page asks", {
    blocks: numbers(MAX_DATA_BLOCKS),
  })("a number too many", { blocks: numbers(MAX_DATA_BLOCKS + 1) }, no("bad-blocks"))(
    "numbers that are no list",
    { blocks: {} },
    no("bad-blocks"),
  )("a number with no id", { blocks: [{ type: "number" }] }, no("bad-blocks"))(
    "a block that counts nothing",
    { blocks: [{ id: "a", type: "text" }] },
    no("bad-blocks"),
  )(
    "a control that is not one",
    { blocks: numbers(1), controls: [{ id: "c", type: "control" }] },
    no("bad-blocks"),
  );
  add("POST", "data/blocks/rows")("what no block counts", { block: 3 }, no("bad-block"))(
    "the rows of a table of no collection",
    { block: { id: "a", type: "database", source: "t_nada" } },
    no("bad-block"),
  );
  add("POST", "data/files/uses")(
    "too many files",
    { ids: Array.from({ length: 2001 }, (_, i) => `f${i}`) },
    no("bad-request"),
  );
  add("POST", "data/files/uses")("files that are no list", { ids: "uno" }, no("bad-request"));
  add("POST", "data/uses")("counts that are no days", { days: [1] }, no("bad-request"))(
    "a day there is not",
    { days: { "2027-02-30": { "screen.today": 1 } } },
    no("bad-request"),
  )(
    "half a use",
    { days: { "2027-01-02": { "screen.today": 0.5 } } },
    no("bad-request"),
  )("a part of a newer app", { days: { "2027-01-02": { "screen.of_tomorrow": 1 } } });
  add("PUT", "data/language")("a language there is not", { language: "fr" }, no("bad-request"));
  add("PUT", "data/left-notice")("an hour there is not", { at: "24:00" }, no("bad-request"));
  add("PUT", "data/free")("no hour left", { start: "20:00", end: "10:00" }, no("bad-request"))(
    "nothing to change",
    {},
    no("bad-request"),
  )("no day of the week", { days: [] }, no("bad-request"));
  add("PUT", "data/calls")("an hour there is not", { from: "24:00" }, no("bad-request"))(
    "nothing to change",
    {},
    no("bad-request"),
  )("more calls a day than there may be", { perDay: 6 }, no("bad-request"))(
    "a time between two that is not offered",
    { gapMin: 5 },
    no("bad-request"),
  );
  const trial = (more: object) => ({ trials: [{ id: "t-1", began: 0, ...more }] });
  add("PUT", "data/calls/trials")("no list", {}, no("bad-request"))(
    "more than a phone keeps",
    { trials: Array.from({ length: 21 }, (_, i) => ({ id: `t-${i}`, began: 0 })) },
    no("bad-request"),
  )("one with no moment", trial({ began: "ayer" }), no("bad-request"))(
    "a log too long",
    trial({ events: "a".repeat(40_001) }),
    no("bad-request"),
  );
  add("PUT", "data/calls/trials/t-1/sound")("no sound", {}, no("bad-request"))(
    "what is no sound",
    { sound: "aG9sYQ==" },
    no("bad-request"),
  );
  add("POST", "data/situations")("a situation with no name", { name: " " }, no("bad-request"))(
    "a name too long",
    { name: "a".repeat(61) },
    no("bad-request"),
  )("what a new one does not take", { name: "En casa", here: true }, no("bad-request"))(
    "six signs",
    { name: "En casa", signs: Array(6).fill({ kind: "bluetooth" }) },
    no("bad-request"),
  )(
    "a kind of sign there is not",
    { name: "En casa", signs: [{ kind: "app" }] },
    no("bad-request"),
  )(
    "hours of no day",
    { name: "En casa", signs: [{ kind: "hours", days: [], from: "09:00", to: "10:00" }] },
    no("bad-request"),
  )(
    "a title too long",
    {
      name: "En casa",
      signs: [{ kind: "event", calendars: ["cal"], lasts: "both", title: "a".repeat(101) }],
    },
    no("bad-request"),
  );
  add("POST", "data/places")(
    "a place with no name",
    { name: " ", lat: 40, lon: 0 },
    no("bad-request"),
  )("a name too long", { name: "a".repeat(61), lat: 40, lon: 0 }, no("bad-request"))(
    "one that is nowhere",
    { name: "Oficina", lat: 91, lon: 0 },
    no("bad-request"),
  );
  add("PUT", "data/places/p_nada")("nothing to change", {}, no("bad-request"))(
    "where it is",
    { name: "Oficina", lat: 40 },
    no("bad-request"),
  );
  add("PUT", "data/situations/s_nada")("nothing to change", {}, no("bad-request"))(
    "all of its signs, said as something else",
    { every: "all" },
    no("bad-request"),
  )("neither begun nor ended", { now: {} }, no("bad-request"))(
    "an end that has passed",
    { now: { on: true, until: 1 } },
    no("bad-request"),
  )("ended until an hour", { now: { on: false, until: 4e12 } }, no("bad-request"));
  add("PUT", "data/intention")("nothing to change", {}, no("bad-request"))(
    "a word for now that has passed",
    { now: { mode: "quiet", until: 1 } },
    no("bad-request"),
  )(
    "a word for now for more than a day",
    { now: { mode: "open", until: 4e12 } },
    no("bad-request"),
  )("a word for now there is not", { now: { mode: "always", until: 4e12 } }, no("bad-request"))(
    "a rule there is not",
    { situation: "s_nada", rule: { calls: "silent" } },
    no("bad-request"),
  )("a situation left as it was", { situation: "s_nada", rule: {} }, no("bad-request"))(
    "an answer to something that Boni does not propose",
    { situation: "s_nada", habit: "always", yes: true },
    no("bad-request"),
  )("the chat, neither open nor closed", { chat: 1 }, no("bad-request"));
  add("PUT", "data/left-notice")("neither the switch nor the hour", {}, no("bad-request"));

  // ------------------------------------------------------------------ «Mis datos»
  add("PUT", "data/rows/sys_data_t_libro")(
    "a collection with no name, in «Mis datos»",
    value("f_titulo", " "),
    no("bad-body"),
  )("a collection's name taken, in «Mis datos»", value("f_titulo", "Documentos"), no("taken", 409))(
    "a collection inside itself, in «Mis datos»",
    value("f_madre", "sys_data_t_libro"),
    no("bad-body"),
  )("a level there is not, in «Mis datos»", value("f_nivel", "o_nivel_nada"), no("bad-body"));
  add("PUT", `data/rows/sys_data_${PAGE}`)(
    "a page's name over its limit, in «Mis datos»",
    value("f_titulo", x(PAGE_LIMITS.title + 1)),
    no("bad-body"),
  );

  add("PUT", "data/rows/sys_data_t_libro")(
    "values that are none, in «Mis datos»",
    { values: 3 },
    no("bad-body"),
  )("whether it shows, neither yes nor no, in «Mis datos»", value("f_barra", "sí"), no("bad-body"))(
    "a collection inside one there is not, in «Mis datos»",
    value("f_madre", "sys_data_t_nada"),
    no("not-found", 404),
  )(
    "a collection inside a page, in «Mis datos»",
    value("f_madre", `sys_data_${PAGE}`),
    no("bad-body"),
  );
  add("PUT", `data/rows/sys_data_${PAGE}`)(
    "a page inside a collection, in «Mis datos»",
    value("f_madre", "sys_data_t_libro"),
    no("bad-body"),
  );
  add("POST", "data/types/t_sys_datos/rows")(
    "a new one of a kind there is not, in «Mis datos»",
    value("f_tipo", "o_tipo_boni"),
    no("read-only"),
  )(
    "a new one inside one there is not, in «Mis datos»",
    value("f_madre", "sys_data_t_nada"),
    no("not-found", 404),
  )(
    "a new one with a name taken, in «Mis datos»",
    value("f_titulo", "Documentos"),
    no("taken", 409),
  );
  add("PUT", "data/rows/sys_auto_nada")(
    "a change to a row of «Automatizaciones», which is changed in its editor",
    { values: { f_titulo: "Otro" } },
    no("read-only"),
  );

  // ------------------------------------------------------------------ automations
  const draft = (more: object = {}) => ({
    automation: { ...automationDoc(automation), ...more },
  });
  add("PUT", `agent/automations/${automation}/draft`)("a draft", draft({ name: "Otro nombre" }))(
    "a draft over its limit",
    draft({ name: x(DRAFT_MAX) }),
    no("too-large", 413),
  )("a draft with a key there is not", draft({ sabor: 1 }), no("bad-request"))(
    "a draft with a step that is not one",
    draft({ steps: [{ id: "s_1" }] }),
    no("bad-request"),
  )("a draft of another automation", draft({ id: `a_${"0".repeat(26)}` }), no("bad-request"));
  add("POST", "agent/automations")(
    "a new automation that is not one",
    { automation: { name: "Nada" } },
    no("bad-request"),
  )(
    "a new automation with a step that is not one",
    { automation: { ...automationDoc(""), steps: [{ id: "s_1" }] } },
    no("bad-request"),
  )(
    "a new automation with a key there is not",
    { automation: { ...automationDoc(""), sabor: 1 } },
    no("bad-request"),
  );
  add("POST", `agent/automations/${automation}/duplicate`)(
    "a copy with no name",
    { name: " " },
    no("bad-request"),
  );
  const ask = (more: object = {}) => ({ what: "change", rev: 1, text: "Añade un aviso", ...more });
  add("POST", `agent/automations/${automation}/ask`)(
    "what he asks Boni, over its limit",
    ask({ text: x(2_001) }),
    [200, { refused: "too-long" }],
  )("nothing asked of Boni", ask({ text: " " }), no("bad-request"))(
    "something else asked of Boni",
    ask({ what: "todo" }),
    no("bad-argument"),
  )("a code asked of Boni for no step", ask({ what: "code" }), no("bad-argument"));
  const fn = (more: object = {}) => ({
    fn: { name: "iva", inputs: [], code: "return 1;", about: "", tests: [], ...more },
  });
  const inputs = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ name: `e${i}`, type: "number" }));
  const blocked = (code: string): LimitCase["refused"] => [
    200,
    { refused: "blocked", problems: [{ code }] },
  ];
  add("POST", "agent/automations/functions")("a function", fn())(
    "a second function of that name",
    fn(),
    [200, { refused: "taken" }],
  )("a function with a name of Boni's", fn({ name: "find" }), no("bad-request"))(
    "a function with more inputs than one takes",
    fn({ name: "otra", inputs: inputs(FUNCTION_LIMITS.inputs + 1) }),
    no("bad-request"),
  )(
    "a function whose purpose is over its limit",
    fn({ name: "otra", about: x(FUNCTION_LIMITS.aboutChars + 1) }),
    no("bad-request"),
  )(
    "a function that is not JavaScript",
    fn({ name: "otra", code: "return (" }),
    blocked("code.syntax"),
  )(
    "a function that reads the rows of its step",
    fn({ name: "otra", code: "return $input.all();" }),
    blocked("code.functionScope"),
  );

  const pack = (more: object = {}) => ({
    text: JSON.stringify({
      boni: "package",
      format: 1,
      name: "Ejemplo",
      about: "",
      automations: [],
      collections: [],
      functions: [],
      pages: [{ id: PAGE, title: "Casa", icon: "", spec: { version: 1, blocks: [] } }],
      ...more,
    }),
  });
  const unread = (problem: object): LimitCase["refused"] => [200, { refused: "package", problem }];
  add("POST", "agent/automations/packages/preview")("a package looked at", pack())(
    "a package with no text",
    {},
    no("bad-request"),
  )("a file that is no package", { text: "{}" }, unread({ why: "not" }))(
    "a package of a newer Boni",
    pack({ format: 3 }),
    unread({ why: "newer" }),
  )(
    "a package whose name is over its limit",
    pack({ name: x(PACKAGE_LIMITS.name + 1) }),
    unread({ why: "broken", where: "name" }),
  );
  add("POST", "agent/automations/packages")(
    "a package installed that is none",
    { text: "nada", seen: "" },
    unread({ why: "not" }),
  )("a package installed that nobody looked at", { ...pack(), seen: "" }, [
    200,
    { refused: "stale" },
  ]);
  add("POST", "agent/automations/packages/file")("a package made of a page", {
    name: "Ejemplo",
    about: "",
    automations: [],
    pages: [PAGE],
  })(
    "a package made of nothing",
    { name: "Ejemplo", automations: [], pages: [] },
    no("bad-request"),
  )(
    "a package made of an automation there is not",
    { name: "Ejemplo", automations: [{ id: "a_nada" }], pages: [] },
    no("bad-request"),
  );

  // ------------------------------------------------------------------ the conversation
  add("POST", "agent/turn")("a message as long as it may be", { text: x(8000) })(
    "a message over its limit",
    { text: x(8001) },
    no("bad-request"),
  )("a message with nothing", { text: "" }, no("bad-request"))(
    "a message for a conversation that is not one",
    { text: "Hola", conversation: x(81) },
    no("bad-request"),
  )("a message with a screen that is not one", { text: "Hola", screen: 3 }, no("bad-request"))(
    "a message pointing at a block of no page",
    { text: "Hola", screen: { pointed: [{ kind: "block", block: "b1" }] } },
    no("bad-request"),
  );
  add("POST", "agent/conversations")("a conversation's name as long as it may be", {
    title: x(120),
  })("a conversation's name over its limit", { title: x(121) }, no("bad-request"));
  add("PUT", "agent/conversations/c_nada")(
    "a conversation renamed over the limit",
    { title: x(121) },
    no("bad-request"),
  )("a conversation renamed to nothing", { title: "" }, no("bad-request"))(
    "a conversation pinned, neither yes nor no",
    { pinned: 1 },
    no("bad-request"),
  );
  add("POST", "agent/answer")(
    "an answer over its limit",
    { run: "r", ask: "a", text: x(501) },
    no("bad-request"),
  )("an answer that says nothing", { run: "r", ask: "a" }, no("bad-request"));
  for (const [what, over] of Object.entries({
    words: x(501),
    record: x(81),
    option: x(201),
    choices: Array.from({ length: 51 }, (_, i) => i),
    date: "2026-01-002",
    file: x(81),
  }))
    add("POST", "agent/answer")(
      `an answer over its limit, by «${what}»`,
      { run: "r", ask: "a", [what]: over },
      no("bad-request"),
    );
  add("POST", "agent/decline")("a card declined with no run", {}, no("bad-request"));
  add("POST", "agent/chats")("a chat of no page", {}, no("bad-request"));
  add("POST", "agent/replies")(
    "a mail answered with nothing said",
    { mail: "m1", say: " " },
    no("bad-request"),
  )("no mail to answer", { say: "Sí" }, no("bad-request"))(
    "more said than a request takes",
    { mail: "m1", say: x(REPLY_LIMITS.say + 1) },
    no("bad-request"),
  );
  // Whether the chat is there is asked after what is asked of it.
  add("PUT", "agent/chats/nadie")(
    "a chat changed with no version",
    { name: "Taller" },
    no("bad-request"),
  )("a chat with no name", { version: 1, name: " " }, no("bad-request"))(
    "a chat's instructions over their limit",
    { version: 1, instructions: x(CHAT_SETTINGS.instructions + 1) },
    no("bad-request"),
  )(
    "a chat's button over its limit",
    { version: 1, buttons: [{ label: x(CHAT_LIMITS.label + 1), text: "hoy" }] },
    no("bad-request"),
  )("a chat with a «Sí»", { version: 1, sees: { pedido: "yes" } }, no("bad-request"));
  add("PUT", "agent/models/tagged")("tags that are no list", { tags: "uno" }, no("bad-request"));
  add("PUT", "agent/models/account/agent")(
    "a model that is no text",
    { value: 3 },
    no("bad-request"),
  );
  add("PUT", "agent/models/roles/nadie")("a use there is not", {}, no("not-found", 404));
  add("POST", "agent/confirm")("a card confirmed with no run", {}, no("bad-request"));
  add("PUT", "agent/learning")("learning, neither on nor off", { on: 1 }, no("bad-request"));
  add("POST", "agent/confirm")(
    "a search's phrase left empty",
    { run: "r", confirmation: "c", query: " " },
    no("bad-request"),
  )(
    "a search's phrase over its limit",
    { run: "r", confirmation: "c", query: x(501) },
    no("bad-request"),
  );
  add("PUT", "agent/search")(
    "searching the internet, neither on nor off",
    { on: "no" },
    no("bad-request"),
  );
  add("PUT", "agent/webs")("asking webs, neither on nor off", { on: "no" }, no("bad-request"));
  const key = { name: "Contador", site: "api.example.org", bearer: true, key: x(WEB_KEYS.min) };
  const header = { ...key, header: "Cookie" };
  add("PUT", `agent/webs/keys/${WEB_KEY}`)(
    "a key changed that is not there",
    { ...key, key: undefined },
    no("not-found", 404),
  )("a key with no name", { ...key, name: " " }, no("web-key-name"))(
    "a key's name over its limit",
    { ...key, name: x(WEB_KEYS.name + 1) },
    no("web-key-name"),
  )("a key of no site", { ...key, site: "api.example.org/v1" }, no("web-key-site"))(
    "a key in a header that says something else",
    header,
    no("web-key-header"),
  )("a key not said how it is sent", { ...key, bearer: undefined }, no("bad-request"))(
    "a key too short",
    { ...key, key: x(WEB_KEYS.min - 1) },
    no("web-key-shape"),
  )(
    "a key over its limit",
    { ...key, key: x(WEB_KEYS.chars + 1) },
    no("web-key-shape"),
  )("a key as long as it may be", { ...key, key: x(WEB_KEYS.chars) })(
    "a key renamed, and it stays",
    { ...key, name: "Otro nombre", key: undefined },
  )("a key moved to another site", { ...key, site: "otra.example.org" }, no("web-key-site"));
  add("PUT", "agent/webs/keys/mala")("a key of another id", key, no("bad-request"));
  add("DELETE", `agent/webs/keys/${WEB_KEY}`)("a key deleted", undefined)(
    "a key deleted again",
    undefined,
  );

  add("POST", "agent/press")("a button of no page", { block: "b" }, no("bad-request"))(
    "a control changed that says no control",
    { page: "p_nada", event: "change" },
    no("bad-request"),
  )("a page opened with a block", { page: "p_nada", block: "b", event: "open" }, no("bad-request"))(
    "an event there is not",
    { page: "p_nada", block: "b", event: "close" },
    no("bad-request"),
  );

  // ------------------------------------------------------------------ «Memoria»
  // The longest there may be (`ownerWords`, apps/server/src/proposalEdits.ts).
  const MEMORY_MAX = 2000;
  const now = { version: 1 };
  add("PUT", `data/memories/${MEMORY}`)(
    "something to remember over its limit",
    { ...now, text: x(MEMORY_MAX + 1) },
    no("bad-text"),
  )("nothing to remember", { ...now, text: "  " }, no("bad-text"))(
    "a part of Memoria there is not",
    { ...now, part: "otra" },
    no("bad-part"),
  )("a memory changed in nothing", now, no("bad-request"))(
    "a memory changed since it was seen, before its words are looked at",
    { version: 9, text: "" },
    no("changed", 409),
  )("something to remember as long as it may be", { ...now, text: x(MEMORY_MAX), part: "you" });
  add("PUT", "data/memories/e_nada")(
    "a memory there is not, before its words are looked at",
    { ...now, text: "" },
    no("not-found", 404),
  );

  // ------------------------------------------------------------------ «Modelos» and the mail's guide
  add("PUT", "agent/models/roles/planner")(
    "a model from nowhere",
    { connection: "nadie", model: "uno" },
    no("invalid"),
  );
  add("PUT", "agent/models/budget")(
    "a budget over its limit",
    { monthlyEur: 10_001 },
    no("invalid"),
  );
  add("PUT", "agent/models/chat")(
    "the chat's way by no yes or no",
    { looks: "on" },
    no("bad-request"),
  );
  add("POST", "agent/models/list")(
    "a model of no connection",
    { connection: "nadie", model: "uno" },
    no("bad-request"),
  );
  add("PUT", "agent/models/order")("an order that is no list", { ids: "uno" }, no("bad-request"));
  // One model of his and one label: what an order must be of, and what a model or a row may be given.
  const mine = MODEL_ADDED;
  add("POST", "agent/models/list")("a model added", {
    connection: "openrouter",
    model: mine.slice("openrouter:".length),
  });
  add("PUT", "agent/models/order")(
    "an order with a model left out",
    { ids: [] },
    no("bad-request"),
  )("an order that says a model twice", { ids: [mine, mine] }, no("bad-request"))(
    "an order of a model there is not",
    { ids: [`${mine}-otro`] },
    no("bad-request"),
  )("an order of every model", { ids: [mine] });
  add("POST", "agent/models/tags")("a label", { name: "Barato" })(
    "a label there is already, however it is written",
    { name: " barato " },
    no("invalid"),
  );
  add("PUT", "agent/models/tagged")(
    "a label there is not, put on a model",
    { id: mine, tags: ["tag:0000000000000000"] },
    no("bad-request"),
  )("a label put on a model there is not", { id: `${mine}-otro`, tags: [] }, no("not-found", 404));
  add("PUT", "agent/models/tags/0000000000000000")(
    "a label there is not renamed, before its name is looked at",
    { name: "" },
    no("not-found", 404),
  );
  add("PUT", "agent/models/account/agent")(
    "a row of the account given a label there is not",
    { value: "tag:0000000000000000" },
    no("not-offered", 409),
  );
  add("PUT", "agent/visibility/t_libro")(
    "what the AI sees, at a level there is not",
    { level: "secreto" },
    no("bad-level"),
  )("what the AI sees, as the rest", { level: null });
  add("PUT", "agent/visibility")(
    "what the AI sees of every collection, at a level there is not",
    { level: "secreto" },
    no("bad-level"),
  )("every collection locked at once", { level: "private" }, no("bad-level"));
  add("PUT", "agent/access/t_libro")(
    "what an assistant may do, at a level there is not",
    { actor: "mcp:lector", level: "secreto" },
    no("bad-level"),
  )(
    "a part of a collection that is neither a field nor a filter",
    { actor: "mcp:lector", part: { level: "none" } },
    no("bad-part"),
  )(
    "a part at a level there is not",
    { actor: "mcp:lector", part: { field: "f_paginas", level: "write" } },
    no("bad-level"),
  )(
    "a part with a filter that is not one",
    { actor: "mcp:lector", part: { filter: [{ field: "f_paginas", op: "casi" }], level: "none" } },
    no("bad-filter"),
  )(
    "a part with more conditions than a filter has",
    {
      actor: "mcp:lector",
      part: { filter: Array(21).fill({ field: "f_paginas", op: "gt", value: 1 }), level: "none" },
    },
    no("bad-filter"),
  );
  add("POST", "observations")("a series Boni can record", { series: "location" })(
    "one it does not know",
    { series: "nada" },
    no("not-found", 404),
  );
  add("PUT", "observations/location")("what is kept of a series, in months", { keepMonths: 1200 })(
    "more months than it takes",
    { keepMonths: 1201 },
    no("invalid"),
  )("a level a series does not have", { ai: "opaque" }, no("bad-request"))(
    "turned on from where it is not recorded",
    { on: true },
    no("bad-request"),
  )("nothing to change of it", {}, no("bad-request"));
  add("POST", "observations/location/cuts")("a stretch of it deleted", { from: 1, to: 2 })(
    "one that ends before it starts",
    { from: 2, to: 1 },
    no("bad-request"),
  );
  add("PUT", "mail")("a mail server that is not one", { host: "un servidor" }, no("bad-server"))(
    "a port there is not",
    { host: "imap.example.com", port: 70_000 },
    no("bad-server"),
  )(
    "a mail user over its limit",
    { host: "imap.example.com", port: 993, user: x(321), password: "p" },
    no("bad-login"),
  );
  add("PUT", "agent/models/keys/anthropic")("a key too short", { key: x(9) }, no("bad-key"))(
    "a key too long",
    { key: x(501) },
    no("bad-key"),
  )("a key with a space", { key: "una clave cualquiera" }, no("bad-key"));
  add("POST", "agent/models/tags")(
    "a tag's name over its limit",
    { name: x(TAG_NAME_MAX + 1) },
    no("invalid"),
  )("a tag with no name", { name: "" }, no("invalid"));
  add("PUT", "mail/guide")(
    "a guide over its limit",
    { instructions: x(GUIDE_LIMITS.instructions + 1) },
    no("bad-guide"),
  )("a rule for no sender", { rules: [{ from: "nadie", action: "skip" }] }, no("bad-rule"))(
    "a rule that takes mail to no collection",
    { rules: [{ from: "tienda@example.com", action: "collection" }] },
    no("bad-rule"),
  )(
    "too many rules",
    { rules: Array(101).fill({ from: "tienda@example.com", action: "skip" }) },
    no("bad-guide"),
  )("examples that are no list", { keepExamples: "uno" }, no("bad-guide"));
  add("PUT", "mail")(
    "a mail password over its limit",
    { host: "imap.example.com", port: 993, user: "ana", password: x(501) },
    no("bad-login"),
  )(
    "a mail folder over its limit",
    { host: "imap.example.com", port: 993, user: "ana", password: "p", folder: x(201) },
    no("bad-folder"),
  );

  const app = "00000000-1111-2222-3333-444444444444";
  const back = "https://boni.example.com/api/agent/banks/callback";
  add("PUT", "agent/banks/app")(
    "an application that is none",
    { id: "una", key: "x", redirect: back },
    no("bad-app"),
  )(
    "a bank's way back that is not over https",
    { id: app, key: "x", redirect: back.replace("https", "http") },
    no("bad-address"),
  )(
    "a bank's way back that is not Boni's page",
    { id: app, key: "x", redirect: "https://boni.example.com/" },
    no("bad-address"),
  )("a file that is no key", { id: app, key: "x", redirect: back }, no("bad-key"));
  add("PUT", `agent/banks/accounts/${BANK_ACCOUNT}`)(
    "an account's name over its limit",
    { label: x(LABEL_MAX + 1) },
    no("bad-label"),
  )("an account's name that is blank", { label: "  " }, no("bad-label"))(
    "a first day that is none",
    { from: "2026-02-30" },
    no("bad-day"),
  )("a first day to come", { from: "2999-01-01" }, no("bad-day"));

  // ------------------------------------------------------------------ what one did, taken back (undoBy.ts)
  add("POST", "data/audit/undo-by")(
    "what one did since no moment",
    { by: "mcp:asistente", dry: true },
    no("bad-request"),
  )(
    "what one did since a moment to come",
    { by: "mcp:asistente", since: 8_000_000_000_000, dry: true },
    no("bad-request"),
  )("what nobody did", { since: 1, dry: true }, no("bad-request"))(
    "what Boni's own upkeep did",
    { by: "system", since: 1, dry: true },
    no("bad-request"),
  )("a run that is not one of these, taken back", { back: "r_otra" }, no("bad-request"));

  // ------------------------------------------------------------------ «Hoy»
  const undone = { id: "r1", day: "2026-10-21", time: null, to: "done" };
  add("POST", "data/today")(
    "a task left undone asked something there is not",
    { ...undone, to: "delete" },
    no("bad-request"),
  )("one that says no day", { ...undone, day: "ayer" }, no("bad-request"))(
    "one of a series at a time that is no day",
    { ...undone, time: 3 },
    no("bad-request"),
  );

  // ------------------------------------------------------------------ the charts and the money
  const v1 = (name: string, method: "POST" | "PUT", path: string, body: unknown) =>
    add(method, path)(name, body, [422, { error: { code: "bad_request" } }]);
  v1("a chart of a kind there is not", "POST", "v1/charts", { title: "Uno", kind: "radar" });
  v1("a shortcut with no name", "POST", "v1/shortcuts", { label: "", screen: "s" });
  v1("a shortcut's name over its limit", "POST", "v1/shortcuts", { label: x(61), screen: "s" });
  v1("an order of charts that is no list", "PUT", "v1/charts/order", { ids: "uno" });
  v1("a widget of a size there is not", "POST", "v1/widgets", { chart_id: "c", size: "enorme" });
  v1("an expense with no id of its own", "POST", "v1/actions", {
    action: "expense",
    client_id: "1",
    values: {},
  });
  v1("a chart tried, of a kind there is not", "POST", "v1/charts/preview", {
    spec: { title: "Uno", kind: "radar" },
  });
  v1("a chart taken back that is not one", "POST", "v1/charts/restore", {
    chart: { title: "Uno", kind: "radar" },
  });
  v1("a chart of a collection not chosen yet", "POST", "v1/charts", {
    title: "Uno",
    kind: "bar",
    period: { kind: "all" },
    collection: "",
  });
  add("POST", "v1/charts")(
    "a chart of a collection that is not there",
    { title: "Uno", kind: "number", period: { kind: "all" }, collection: "t_ninguna" },
    [422, { error: { code: "collection_gone" } }],
  );
  add("POST", "v1/charts")(
    "a chart with nothing on its axis",
    { title: "Uno", kind: "bar", period: { kind: "all" } },
    [422, { error: { code: "invalid" } }],
  );
  const shortcut = { label: "Café", screen: "gasto" };
  v1("a shortcut in a way there is not", "POST", "v1/shortcuts", { ...shortcut, mode: "nada" });
  v1("a shortcut whose values are none", "POST", "v1/shortcuts", { ...shortcut, values: [] });
  v1("a shortcut of a colour that is no text", "POST", "v1/shortcuts", { ...shortcut, color: 3 });
  v1("a shortcut to nowhere", "POST", "v1/shortcuts", { label: "Café" });
  v1("a widget of no chart", "POST", "v1/widgets", { size: "small" });
  const id = "00000000-0000-4000-8000-000000000001";
  v1("an expense whose values are none", "POST", "v1/actions", {
    action: "expense",
    client_id: id,
    values: [],
  });
  v1("an expense that says no action", "POST", "v1/actions", { client_id: id, values: {} });
  v1("a request about money longer than any may be", "POST", "v1/charts", {
    title: x(PAGE_LIMITS.size),
  });
  return cases;
}

/** What an answer differs in from what a case expects; empty when it is as it says. */
export function differs(c: LimitCase, got: { status: number; body: unknown }): string {
  const taken = got.status >= 200 && got.status < 300;
  const says = JSON.stringify(got.body)?.slice(0, 200);
  if (!c.refused) return taken ? "" : `${c.name}: refused, ${got.status} ${says}`;
  const [status, want] = c.refused;
  const has = (w: unknown, g: unknown): boolean =>
    typeof w === "object" && w !== null
      ? Object.entries(w).every(([k, v]) => has(v, (g as Record<string, unknown> | null)?.[k]))
      : w === g;
  // A detail the case does not name is one more thing to say: `kind` for a value that does not fit.
  const unsaid =
    want.error === "bad-values" && !("kind" in want) && "kind" in ((got.body ?? {}) as object);
  return got.status === status && has(want, got.body) && !unsaid
    ? ""
    : `${c.name}: ${status} ${JSON.stringify(want)} expected, got ${got.status} ${says}`;
}
