import { randomUUID } from "node:crypto";
import {
  codeLabel,
  deepLabel,
  fieldByName,
  leaf,
  plain,
  type ReadStore,
  rec,
  recordsNamed,
  ToolError,
  type ToolRegistry,
  typeByKey,
  type Val,
} from "@boni/agent";
import {
  called,
  isDay,
  join,
  type Label,
  optionsCalled,
  type TypeDef,
  theCalled,
} from "@boni/entities";
import type { OpMeta, UserStore } from "@boni/store";
import {
  type ButtonArg,
  type ControlBlock,
  controlsOf,
  controlValueOk,
  DATA_BLOCKS,
  DATABASE_LAYOUTS,
  databaseViewOk,
  FILTER_OPS,
  fillSlots,
  filterErrors,
  heldValue,
  keepSlots,
  type OwnUse,
  type OwnViewSpec,
  ownColumns,
  type PageBlock,
  type PageSpec,
  pageErrors,
  refOf,
  refTo,
  useErrors,
} from "@boni/views";
import { leaving } from "./automations/words.ts";
import { asField } from "./buttonValue.ts";
import { unknownIn } from "./mcpArgs.ts";
import { type OwnView, ownViewFrom, VIEW_TYPE } from "./ownViews.ts";
import {
  createPage,
  getPage,
  type Page,
  PageError,
  type PageWriter,
  removePage,
  updatePage,
} from "./pages.ts";

/**
 * The actions of the area «Páginas y vistas» (docs/sistema.md §4.1, F10): making a page, adding a block to it (a
 * text, a number, a bar list, a chart, a table of a collection), changing a table's view, renaming, moving and
 * deleting a page. The planner, a flow and an assistant by the MCP do it with the same code the app's routes run
 * (pages.ts), each as its own writer, so Undo of the run takes it back. What a model writes names collections and
 * fields as it knows them (their keys): the code turns them into ids, and a collection the models may not see is
 * not found.
 */

/** What the server gives a page action for its run (`ToolDef.service` "pages"). */
export interface PagesService {
  store: UserStore;
  meta: OpMeta;
  /** One block of a page as the screen gives it, its numbers computed now (screen.ts `blockFigures`); null: none. */
  figures?: (page: string, block: string) => Val | null;
  /**
   * Whether whom the run is for may change that collection's records (null: all he has), so that it leaves a button that
   * does (D-170). Without it, no model's run leaves one.
   */
  presses?: (type: string | null) => boolean;
}
export const serviceOf = (s: unknown): PagesService => {
  if (!s || typeof s !== "object" || !("store" in s)) throw new ToolError("not-available");
  return s as PagesService;
};
const code = codeLabel("pages");
export const text = (v: Val | undefined): string => {
  const x = v ? plain(v) : null;
  if (typeof x !== "string") throw new ToolError("bad-argument");
  return x;
};
export const pageOf = (store: UserStore, v: Val | undefined, hand = false): Page => {
  const p = getPage(store, text(v));
  // Boni's template pages are its own: a model reads them, never changes them. The owner's hand does.
  if (!p || (p.template && !hand)) throw new ToolError("no-such-page");
  return p;
};
export const wrap = <T>(f: () => T): T => {
  try {
    return f();
  } catch (e) {
    if (e instanceof PageError)
      throw new ToolError(e.code === "not-found" ? "no-such-page" : e.code, { cause: e });
    throw e;
  }
};
export const pageVal = (p: Page) =>
  // Not how many blocks it has: beside the ones pages.read gives, it would tell that some are closed (D-170).
  rec({ id: leaf(p.id, code), title: leaf(p.title, code) }, code);

export const isObj = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);

/** A block or a view that does not fit, with why in words of the code's own (what the MCP says beside the code). */
export class UnfitError extends ToolError {
  constructor(code: string, why?: string) {
    super(code);
    if (why !== undefined) this.why = why;
  }
}

/** The operators of a rule that ask for no value. */
export const NO_VALUE: ReadonlySet<string> = new Set([
  "empty",
  "not_empty",
  "checked",
  "unchecked",
]);

const VIEW_KEYS = [
  "layout",
  "sort",
  "group",
  "groupSpan",
  "date",
  "box",
  "span",
  "hide",
  "order",
  "filter",
  "calc",
  "pin",
  "wrap",
  "own",
];
export const DATA_KEYS = [
  "type",
  "collection",
  "title",
  "measure",
  "field",
  "groupBy",
  "period",
  "date",
  "shape",
  "filterField",
  "filterValue",
];
export const BLOCK_KEYS: Record<string, readonly string[]> = {
  database: ["type", "collection", "view"],
  control: ["type", "name", "kind", "collection", "field", "value"],
  action: ["type", "label", "does", "action", "collection", "record", "set", "to", "pass"],
  link: ["type", "title", "to", "pass"],
  ...Object.fromEntries(DATA_BLOCKS.map((k) => [k, DATA_KEYS])),
};

/** What a button says of its size and its look when it is changed, of what it opens and of what it runs. */
const LOOKS = ["color", "width", "height"];
const OPENS = ["to", "pass"];
const RUNS = ["action", "collection", "record", "set"];
const LINK_KEYS = ["type", "title", ...LOOKS, ...OPENS];

/** A rule or a group of a view's filter: a name it does not have, or a rule with no value, which filters nothing. */
function leftOfRule(r: unknown): string | null {
  if (!isObj(r)) return "a rule is an object: {field, op, value}";
  if ("rules" in r) {
    const inner = Array.isArray(r.rules) ? r.rules : [];
    return (
      unknownIn(r, ["join", "rules"], "a group of rules") ??
      inner.map(leftOfRule).find((x) => x !== null) ??
      null
    );
  }
  const odd = unknownIn(r, ["field", "op", "value", "from"], "a rule");
  if (odd) return odd;
  const asks = (FILTER_OPS as readonly unknown[]).includes(r.op) && !NO_VALUE.has(String(r.op));
  const none = (r.value === undefined || r.value === null) && r.from === undefined;
  return asks && none ? `the rule of ${String(r.field)} (${String(r.op)}) has no value` : null;
}

/**
 * What of a view as a model writes it the page would leave out in silence (a `filters`, a `sort` that is a list): why,
 * or null when all of it is read (D-108).
 */
export function leftOfView(raw: unknown): string | null {
  if (!isObj(raw)) return null;
  const odd = unknownIn(raw, VIEW_KEYS, "a view");
  if (odd) return odd;
  // A null is one not given, as in the rest of a call.
  const given = (x: unknown) => x !== undefined && x !== null;
  for (const k of ["hide", "order", "wrap", "filter"])
    if (given(raw[k]) && !Array.isArray(raw[k])) return `${k} is a list`;
  for (const k of ["sort", "calc", "own"])
    if (given(raw[k]) && !isObj(raw[k])) return `${k} is an object`;
  for (const r of Array.isArray(raw.filter) ? raw.filter : []) {
    const wrong = leftOfRule(r);
    if (wrong) return wrong;
  }
  const inOwn = isObj(raw.own) ? unknownIn(raw.own, ["view", "slots"], "own") : null;
  if (inOwn) return inOwn;
  if (!isObj(raw.sort)) return null;
  if (given(raw.sort.more) && !Array.isArray(raw.sort.more)) return "sort.more is a list";
  const by = unknownIn(raw.sort, ["field", "desc", "more"], "sort");
  const more = (Array.isArray(raw.sort.more) ? raw.sort.more : []).filter(isObj);
  return (
    by ??
    more.map((m) => unknownIn(m, ["field", "desc"], "sort.more")).find((x) => x !== null) ??
    null
  );
}
/** The same for a block; a text's own is said by the page's check. */
export function leftOfBlock(raw: unknown): string | null {
  if (!isObj(raw) || typeof raw.type !== "string") return null;
  const keys = Object.hasOwn(BLOCK_KEYS, raw.type) ? BLOCK_KEYS[raw.type] : undefined;
  return (keys && unknownIn(raw, keys, `a block "${raw.type}"`)) ?? leftOfView(raw.view);
}

export const TEXT_KINDS: readonly string[] = [
  "heading",
  "text",
  "bullet",
  "numbered",
  "todo",
  "quote",
  "callout",
  "divider",
];
/**
 * A block as a model writes it, as the page keeps it: a fresh id, its collection and fields by id. Only texts, a
 * page's value (a «Control», D-59), what reads a collection (a number, a bar list, a chart, a table), a button that
 * makes, changes or deletes a record or opens a page, and a link to a page (D-170); a button that opens a form or starts
 * an automation, or a file, is the app's. A data block names a control of the page as `$<its block id>`. `pages` finds
 * the page one opens.
 */
export function blockFrom(ro: ReadStore, raw: unknown, pages?: PageFinder): PageBlock {
  if (!isObj(raw) || typeof raw.type !== "string") throw new ToolError("bad-block");
  const id = `b_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const { type } = raw;
  if (TEXT_KINDS.includes(type)) {
    const { at: _at, id: _id, ...rest } = raw;
    return { ...rest, id } as PageBlock;
  }
  const def = (): TypeDef => {
    if (typeof raw.collection !== "string") throw new ToolError("bad-block");
    return typeByKey(ro, raw.collection);
  };
  const field = (d: TypeDef, name: unknown): string | undefined => {
    if (name === undefined || name === null || name === "") return undefined;
    if (typeof name !== "string") throw new ToolError("bad-block");
    // A chart by month, week or day of its rows' date.
    if (name === "@month" || name === "@week" || name === "@day") return name;
    const f = fieldByName(d, name);
    if (!f) throw new ToolError("unknown-field");
    return f.id;
  };
  if ((DATA_BLOCKS as readonly string[]).includes(type)) {
    const d = def();
    const out: Record<string, unknown> = { id, type, collection: d.id };
    for (const k of ["title", "measure", "period", "shape", "filterValue"] as const)
      if (raw[k] !== undefined) out[k] = raw[k];
    for (const k of ["field", "groupBy", "date", "filterField"] as const) {
      const f = field(d, raw[k]);
      if (f) out[k] = f;
    }
    if (typeof out.filterField === "string")
      out.filterValue = askedValue(ro, d, out.filterField, out.filterValue);
    return out as PageBlock;
  }
  if (type === "database") {
    const d = def();
    return {
      id,
      type,
      source: d.id,
      view: viewFrom(d, raw.view ?? { layout: "table" }, field, true, ro),
    };
  }
  if (type === "control") {
    const out: Record<string, unknown> = { id, type, name: raw.name, kind: raw.kind };
    if (raw.kind === "option") {
      const d = def();
      out.collection = d.id;
      const f = field(d, raw.field);
      if (!f) throw new ToolError("bad-block");
      out.field = f;
    }
    const c = out as unknown as ControlBlock;
    if (raw.value !== undefined && raw.value !== null) {
      const v = valueFor(ro, c, raw.value);
      if (v !== undefined) out.value = v;
    }
    return out as PageBlock;
  }
  // Without `pages`, whoever asks leaves none (a page's own chat, D-61).
  if ((type === "link" || type === "action") && pages)
    return { id, type, ...pressParts(ro, raw, pages) } as unknown as PageBlock;
  throw new ToolError("bad-block");
}

/** A page of the owner's that a button or a link may open; null: there is none. */
export type PageFinder = (id: string) => Page | null;

/**
 * What a button or a link says, as the page keeps it (buttons.ts of `@boni/views`): only the settings it gives. Its
 * collection and fields by id, each value one its field takes (an option or a record by its name), or `$<a control>`; what
 * it passes to a page, by that page's controls, each by its name too. What it runs is judged again each time it is pressed,
 * by the policy, with the label of whoever wrote the page (D-60).
 */
export function pressParts(
  ro: ReadStore,
  raw: Readonly<Record<string, unknown>>,
  pages: PageFinder,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (raw.type !== "link") {
    if (raw.does !== "action" && raw.does !== "page")
      throw new UnfitError(
        "bad-block",
        'does is "action" (with action, collection, record, set) or "page" (with to, pass); one that opens a form or starts an automation is the owner\'s to add, on the page',
      );
    out.does = raw.does;
  }
  // Each kind takes its own: what would be left out in silence is refused (D-108).
  const page = raw.type === "link" || raw.does === "page";
  const odd = unknownIn(
    raw,
    raw.type === "link" ? LINK_KEYS : ["type", "label", "does", ...LOOKS, ...(page ? OPENS : RUNS)],
    raw.type === "link" ? "a link" : `a button whose does is "${String(raw.does)}"`,
  );
  if (odd) throw new UnfitError("bad-block", odd);
  if (page ? raw.pass && !raw.to : raw.set && !raw.collection)
    throw new UnfitError("bad-block", page ? "pass goes with to" : "set goes with collection");
  for (const k of ["title", "label", "action", "record"] as const)
    if (raw[k] !== undefined && raw[k] !== null) out[k] = raw[k];
  if (raw.collection !== undefined) {
    if (typeof raw.collection !== "string") throw new ToolError("bad-block");
    const d = typeByKey(ro, raw.collection);
    out.collection = d.id;
    if (raw.set !== undefined && raw.set !== null) out.set = setFrom(ro, d, raw.set);
  }
  if (raw.to !== undefined) {
    const to = typeof raw.to === "string" ? pages(raw.to) : null;
    if (!to) throw new ToolError("no-such-page");
    out.to = to.id;
    if (raw.pass !== undefined && raw.pass !== null) out.pass = passFrom(ro, to, raw.pass);
  }
  return out;
}

/** The values a button gives a record, by field: one that its field cannot take is refused now, not when pressed. */
function setFrom(ro: ReadStore, d: TypeDef, raw: unknown): Record<string, unknown> {
  if (!isObj(raw)) throw new ToolError("bad-block");
  const out: Record<string, unknown> = {};
  for (const [name, v] of Object.entries(raw)) {
    const f = fieldByName(d, name);
    if (!f) throw new ToolError("unknown-field");
    if (f.id in out) throw new ToolError("bad-block");
    const said = askedValue(ro, d, f.id, v);
    const held = typeof said === "string" && refOf(said) !== null;
    const day = (f.type === "date" || f.type === "datetime") && !isDay(String(said).slice(0, 10));
    if (!held && (!isArg(said) || day || asField(f, said) === null))
      throw new ToolError("bad-value");
    out[f.id] = said;
  }
  return out;
}
const isArg = (v: unknown): v is ButtonArg =>
  typeof v === "string" || typeof v === "number" || typeof v === "boolean";

/**
 * A button that changes records is written only by whom the owner lets change them, though it is he who presses it; one
 * that opens a form or starts an automation is changed only by whom he limits in nothing.
 */
export function mayPress(s: PagesService, b: PageBlock): void {
  if (b.type !== "action" || b.does === "page" || byHand(s)) return;
  if (!s.presses?.(b.does === "action" ? (b.collection ?? null) : null))
    throw new ToolError("not-writable");
}

/** What is passed to page `to`, by its controls' ids: each control by its name, its value as that control holds it. */
function passFrom(ro: ReadStore, to: Page, raw: unknown): Record<string, unknown> {
  if (!isObj(raw)) throw new ToolError("bad-block");
  const cs = controlsOf(to.spec.blocks);
  const out: Record<string, unknown> = {};
  for (const [name, v] of Object.entries(raw)) {
    const c = controlCalled(cs, name);
    if (!c) throw new ToolError("no-such-block");
    out[c.id] = typeof v === "string" && refOf(v) !== null ? v : valueFor(ro, c, v);
  }
  return out;
}

/** A control of the page by its id or its name (D-103); undefined when it is none, or may be several. */
export const controlCalled = <C extends { id: string; name: string }>(
  cs: readonly C[],
  said: string,
) => theCalled(cs, said, (c) => ({ name: c.name }));

/**
 * A value as a model writes it, as the control keeps it: an option by its id or its name, a record a relation points
 * to by its id or its title (one the models may see), a month as YYYY-MM, a period as YYYY-MM-DD/YYYY-MM-DD, a
 * number, a text. One that is none of them is refused, never another in its place.
 */
export function valueFor(ro: ReadStore, c: ControlBlock, raw: unknown): string | number {
  if (c.kind === "number" && typeof raw === "string" && raw.trim() && Number.isFinite(Number(raw)))
    raw = Number(raw);
  if (c.kind === "option" && typeof raw === "string") {
    const def = c.collection ? ro.schema().types[c.collection] : undefined;
    const f = def?.fields.find((x) => x.id === c.field);
    if (!f) throw new ToolError("unknown-field");
    // An option or a record as everywhere else (D-103): one that may be several is said as that, never taken.
    const named =
      f.type === "relation"
        ? recordsNamed(ro, f, raw)
        : optionsCalled(f.options, raw).map((o) => o.id);
    const [one, ...more] = named;
    if (!one || more.length) throw new ToolError(one ? "ambiguous-value" : "no-such-value");
    return one;
  }
  if (!controlValueOk(c.kind, raw)) throw new ToolError("bad-value");
  return raw as string | number;
}

const NONE: ReadonlySet<string> = new Set();
/** No control has this id: what a name of a hidden one becomes, so the page's check refuses it as any other. */
const NOWHERE = "no-control";

/** The controls of a page that whom the run is for may not see: over a collection closed to them (D-170). */
export const hiddenControls = (s: PagesService, p: Page): ReadonlySet<string> =>
  byHand(s)
    ? NONE
    : new Set(
        controlsOf(p.spec.blocks)
          .filter((c) => c.collection && !s.figures?.(p.id, c.id))
          .map((c) => c.id),
      );
/** The page a button or a link opens, as whom the run is for sees it. */
export const finderOf =
  (s: PagesService): PageFinder =>
  (id) => {
    const p = getPage(s.store, id);
    if (!p) return null;
    const hidden = hiddenControls(s, p);
    const blocks = p.spec.blocks.filter((b) => !hidden.has(b.id));
    return hidden.size ? { ...p, spec: { ...p.spec, blocks } } : p;
  };

/**
 * A block as a model writes it may name a control of the page by its name (`"$Categoría"`, a rule's `from`), as it
 * cannot know the id the control was given: the name becomes that id. A name that is no control is left as it is,
 * and the page's check refuses it.
 */
export function namedRefs(raw: unknown, p: Page, hidden: ReadonlySet<string> = NONE): unknown {
  if (!isObj(raw)) return raw;
  const cs = controlsOf(p.spec.blocks).filter((c) => !hidden.has(c.id));
  // One that is hidden from whoever writes is as one that is not there, also by its id.
  const idOf = (name: string) => (hidden.has(name) ? NOWHERE : controlCalled(cs, name)?.id);
  const ref = (v: unknown) => {
    if (typeof v !== "string" || !v.startsWith("$")) return v;
    const id = idOf(v.slice(1));
    return id ? refTo(id) : v;
  };
  const out: Record<string, unknown> = { ...raw };
  for (const k of ["filterValue", "period"] as const) if (k in out) out[k] = ref(out[k]);
  // A button's record, and what it or a link passes.
  if ("record" in out) out.record = ref(out.record);
  for (const k of ["set", "pass"] as const) {
    const given = out[k];
    if (isObj(given))
      out[k] = Object.fromEntries(Object.entries(given).map(([n, v]) => [n, ref(v)]));
  }
  const rule = (r: unknown) =>
    isObj(r) && typeof r.from === "string" ? { ...r, from: idOf(r.from) ?? r.from } : r;
  if (isObj(out.view) && Array.isArray(out.view.filter))
    out.view = {
      ...out.view,
      filter: out.view.filter.map((r) =>
        isObj(r) && Array.isArray(r.rules) ? { ...r, rules: r.rules.map(rule) } : rule(r),
      ),
    };
  return out;
}

/** The page with one control holding another value (none: `null`), found by its block id or its name. */
export function withValue(p: Page, ro: ReadStore, control: string, raw: unknown): PageSpec {
  const { types } = ro.schema();
  // One over a collection closed to them is as one that is not there, also when another is called the same (D-170).
  const cs = controlsOf(p.spec.blocks).filter((c) => !c.collection || types[c.collection]);
  const c = controlCalled(cs, control);
  if (!c) throw new ToolError("no-such-block");
  const value = raw === null || raw === "" ? undefined : valueFor(ro, c, raw);
  const { value: _old, ...rest } = c;
  const next = (value === undefined ? rest : { ...rest, value }) as PageBlock;
  const spec: PageSpec = {
    ...p.spec,
    blocks: p.spec.blocks.map((x) => (x.id === c.id ? next : x)),
  };
  if (pageErrors(spec).length) throw new ToolError("bad-value");
  return spec;
}

/**
 * What a rule asks a field for, as the page keeps it: an option or a record is compared by its id, and a model knows it
 * by its name (D-103). Kept by name, the table was empty and nothing said why (task 307). A control's (`$<id>`) is its own.
 */
export function askedValue(ro: ReadStore, d: TypeDef, id: string, v: unknown): unknown {
  const f = d.fields.find((x) => x.id === id);
  if (typeof v !== "string" || v === "" || v.startsWith("$")) return v;
  if (!f || (f.type !== "select" && f.type !== "multiselect" && f.type !== "relation")) return v;
  const [one, ...more] =
    f.type === "relation" ? recordsNamed(ro, f, v) : optionsCalled(f.options, v).map((o) => o.id);
  if (!one || more.length) throw new ToolError(one ? "ambiguous-value" : "no-such-value");
  return one;
}

/** His views, as whoever reads may see them: not the one made for a collection closed to the models (`readStore`). */
export const viewsIn = (ro: ReadStore): OwnView[] =>
  ro.schema().types[VIEW_TYPE] ? ro.list(VIEW_TYPE).map((e) => ownViewFrom(e.entity)) : [];

/** One of his views by its id or its name (D-103). */
export function viewCalled(ro: ReadStore, said: string): OwnView & { spec: OwnViewSpec } {
  const [one, ...more] = called(viewsIn(ro), said, (v) => ({ name: v.name }));
  if (!one || more.length) throw new ToolError(one ? "ambiguous-view" : "no-such-view");
  if (!one.spec) throw new ToolError("no-such-view");
  return { ...one, spec: one.spec };
}

/** The columns a model names for the slots of a view (each slot by its id or its name), by id; the rest are filled. */
export function slotsFrom(
  ro: ReadStore,
  spec: OwnViewSpec,
  def: TypeDef,
  raw: unknown,
  /** The ones it had, for a place that already uses it: only what is said changes. */
  had?: Record<string, string>,
): Record<string, string> {
  if (raw !== null && raw !== undefined && (typeof raw !== "object" || Array.isArray(raw)))
    throw new UnfitError("bad-view", "slots is an object: {slot: column}");
  const said: Record<string, string> = {};
  const none = new Set<string>();
  for (const [k, v] of Object.entries(raw ?? {})) {
    const [slot, ...more] = called(spec.slots, k, (s) => ({ name: s.name }));
    if (!slot || more.length)
      throw new UnfitError(
        "bad-view",
        `there is no slot "${k.slice(0, 40)}": they are ${spec.slots.map((s) => s.id).join(", ")}`,
      );
    if (slot.kind === "automation")
      throw new UnfitError(
        "bad-view",
        `the slot "${slot.id}" is left out: which automation it starts, only he picks it, in «Huecos»`,
      );
    if (v === null) {
      none.add(slot.id);
      continue;
    }
    const f = viewField(def, v);
    if (!f) throw new UnfitError("bad-view", `the slot "${slot.id}" takes a field's key, or null`);
    said[slot.id] = f;
  }
  const columns = ownColumns(def, (id) => ro.schema().types[id]?.fields);
  const [wrong] = useErrors(spec, said, columns);
  if (wrong) throw new UnfitError("bad-view", wrong);
  // What was not named stays as it was, also what this model cannot judge: a column closed to it, or of what it points to.
  if (had)
    return keepSlots(spec, had, {
      ...Object.fromEntries(
        Object.entries(had).filter(([k]) => !none.has(k) && spec.slots.some((s) => s.id === k)),
      ),
      ...said,
    });
  const left = spec.slots.filter((s) => !none.has(s.id));
  return fillSlots(left, columns, said);
}

/** A table's view as a model writes it (its fields by name), as the page keeps it (by id). */
function viewFrom(
  d: TypeDef,
  raw: unknown,
  field: (d: TypeDef, name: unknown) => string | undefined,
  refs = false,
  /** Where the options and records a rule names are looked for; none: they come by id. */
  ro?: ReadStore,
  /** The view of his it is drawn with now. */
  had?: OwnUse,
): Extract<PageBlock, { type: "database" }>["view"] {
  if (!isObj(raw)) throw new ToolError("bad-view");
  const out: Record<string, unknown> = { layout: raw.layout };
  for (const k of ["group", "date"] as const) {
    const f = field(d, raw[k]);
    if (f) out[k] = f;
  }
  // The box a list goes by (D-168): its collection's (true), none (false), or one of its checkboxes by name.
  if (typeof raw.box === "boolean") out.box = raw.box;
  else if (raw.box !== undefined && raw.box !== null) {
    const box = field(d, raw.box);
    // Another kind of property would tick nothing, and nobody would say so.
    if (d.fields.find((f) => f.id === box)?.type !== "checkbox") throw new ToolError("bad-view");
    out.box = box;
  }
  if (raw.span !== undefined) out.span = raw.span;
  if (raw.groupSpan !== undefined) out.groupSpan = raw.groupSpan;
  const by = (s: Record<string, unknown>) => ({
    field: field(d, s.field),
    ...(s.desc !== undefined ? { desc: s.desc } : {}),
  });
  if (isObj(raw.sort))
    out.sort = {
      ...by(raw.sort),
      // What breaks its ties, each by its field's name too (task 219).
      ...(Array.isArray(raw.sort.more)
        ? { more: raw.sort.more.map((m) => (isObj(m) ? by(m) : m)) }
        : {}),
    };
  if (Array.isArray(raw.hide)) out.hide = raw.hide.map((h) => field(d, h));
  if (Array.isArray(raw.order)) out.order = raw.order.map((o) => field(d, o));
  // A table's calculations by column, the column it is pinned up to and the ones that wrap (task 76).
  if (isObj(raw.calc))
    out.calc = Object.fromEntries(Object.entries(raw.calc).map(([k, c]) => [field(d, k), c]));
  if (raw.pin !== undefined) out.pin = field(d, raw.pin);
  if (Array.isArray(raw.wrap)) out.wrap = raw.wrap.map((w) => field(d, w));
  // A rule, or an advanced filter: its join and its rules, each by field (D-58).
  const rule = (r: unknown) => {
    if (!isObj(r)) return r;
    const f = field(d, r.field);
    if (!f) return { ...r, field: f };
    return {
      ...r,
      field: f,
      ...(ro && r.value !== undefined ? { value: askedValue(ro, d, f, r.value) } : {}),
    };
  };
  if (Array.isArray(raw.filter))
    out.filter = raw.filter.map((r) =>
      isObj(r) && Array.isArray(r.rules) ? { ...r, rules: r.rules.map(rule) } : rule(r),
    );
  // One of his views (docs/vistas.md): it by its name or its id, and the column of each slot.
  if (ro && raw.layout === "own") {
    const own = isObj(raw.own) ? raw.own : {};
    const said = own.view ?? had?.view;
    if (typeof said !== "string")
      throw new UnfitError("bad-view", 'own is {"view": its name, "slots": {slot: field}}');
    // Nothing of it is asked: it stays, also one that is gone or that a newer Boni wrote.
    if (had && own.view === undefined && own.slots === undefined) out.own = had;
    else {
      const view = viewCalled(ro, said);
      const was = had?.view === view.id ? had.slots : undefined;
      out.own = { view: view.id, slots: slotsFrom(ro, view.spec, d, own.slots, was) };
    }
  }
  // A page's table may take a rule's value `from` one of the page's controls (D-59).
  if (!databaseViewOk(out, refs))
    throw new UnfitError(
      "bad-view",
      (out.filter !== undefined &&
        filterErrors(out.filter, refs)[0]?.concat(
          `; a rule is {field, op, value} (a number or a text), a group {join: "and" | "or", rules}; op: ${FILTER_OPS.join(", ")}`,
        )) ||
        ((DATABASE_LAYOUTS as readonly unknown[]).includes(out.layout)
          ? undefined
          : `layout is one of ${DATABASE_LAYOUTS.join(", ")}`),
    );
  return out as Extract<PageBlock, { type: "database" }>["view"];
}

/** The page with these blocks; checked whole as the app's editor would save it. */
export function withBlocks(p: Page, blocks: PageBlock[]): PageSpec {
  const spec: PageSpec = { ...p.spec, blocks };
  const [wrong] = pageErrors(spec);
  if (wrong) throw new UnfitError("bad-block", wrong.replace(/^blocks\[\d+\]: /, ""));
  return spec;
}
/** The page with one more block, at the end. */
export const withBlock = (p: Page, block: PageBlock): PageSpec =>
  withBlocks(p, [...p.spec.blocks, block]);

const viewField = (d: TypeDef, name: unknown) => {
  if (name === undefined || name === null || name === "") return undefined;
  if (typeof name !== "string") throw new ToolError("bad-view");
  const f = fieldByName(d, name);
  if (!f) throw new ToolError("unknown-field");
  return f.id;
};

/** A view of a collection as a model writes it (its fields by name), as a table or a saved view keeps it (by id). */
export const viewOf = (def: TypeDef, raw: unknown, refs = false, ro?: ReadStore, had?: OwnUse) =>
  viewFrom(def, raw, viewField, refs, ro, had);

/** A table's block with its view changed. */
export function withView(p: Page, ro: ReadStore, blockId: string, raw: unknown): PageSpec {
  const b = p.spec.blocks.find((x) => x.id === blockId);
  if (!b || b.type !== "database") throw new ToolError("no-such-block");
  const def = Object.values(ro.schema().types).find((t) => t.id === b.source);
  // Over a collection closed to them: as a block that is not there (D-170).
  if (!def) throw new ToolError("no-such-block");
  const spec: PageSpec = {
    ...p.spec,
    blocks: p.spec.blocks.map((x) =>
      x.id === blockId ? { ...b, view: viewOf(def, raw, true, ro, b.view.own) } : x,
    ),
  };
  if (pageErrors(spec).length) throw new ToolError("bad-view");
  return spec;
}

/** Who writes, for a run: its meta, and the label of what it was given (a model's, the owner's, from outside). */
/** Whether it is the owner's own hand on a route (`runAction`), not a run's. */
export const byHand = (s: PagesService) => s.meta.actor === "user";
export const writer = (
  s: PagesService,
  args: readonly (Val | undefined)[],
  extra: Label,
): string | PageWriter | undefined =>
  byHand(s)
    ? s.meta.device
    : {
        meta: s.meta,
        // What a page holds is read by the models later: a package's words are saved as from outside (task 302).
        label: leaving(s.store)(join(extra, ...args.filter((a): a is Val => !!a).map(deepLabel))),
      };

export const pageArg = {
  role: "page" as const,
  required: true,
  describe:
    "the page's id, open or not: the screen, entities.search by its title or pages.create gives it",
};

/** The page actions, added to a registry (the server's, and the MCP's that describes what a flow may be made of). */
export function withPageActions(r: ToolRegistry): ToolRegistry {
  r.register({
    name: "pages.create",
    icon: "Plus",
    undo: ["run"],
    effect: "write",
    area: "pages",
    service: "pages",
    title: "Crear página",
    describe:
      "Make one of the owner's pages (in his sidebar), empty, with its title; then add its blocks with pages.add_block. parent: a page to put it under",
    args: {
      title: {
        role: "content",
        required: true,
        describe: "the page's name, in one or a few words",
      },
      parent: { role: "page", describe: "the page it goes under (none: at the top)" },
    },
    run(c, a, extra) {
      const s = serviceOf(c.service);
      const parent = a.parent ? pageOf(s.store, a.parent).id : undefined;
      const p = wrap(() =>
        createPage(
          s.store,
          { title: text(a.title), ...(parent ? { parent } : {}) },
          writer(s, [a.title], extra),
        ),
      );
      return pageVal(p);
    },
  });
  r.register({
    name: "pages.add_block",
    icon: "SquarePlus",
    undo: ["run"],
    effect: "write",
    area: "pages",
    service: "pages",
    title: "Añadir bloque",
    describe:
      'Add a block at the end of one of the owner\'s pages, as he would with «/»: block {"lit": {...}} is a text ({"type": "heading" | "text" | "bullet" | "todo" | "quote" | "callout", "text": "..."}, or {"type": "divider"}), or reads a collection by its key and fields by theirs: a number {"type": "number", "collection", "measure": "count" | "sum" | "avg", "field"}, a bar list {"type": "bars", ..., "groupBy": field}, a chart {"type": "graph", ..., "groupBy": field or "@month" | "@week" | "@day", "shape": "bar" | "hbar" | "line" | "area" | "donut"} (each with "period": "month" | "30d" | "12m" | "year" | "all", "title", "filterField" and "filterValue"), a table {"type": "database", "collection", "view": {"layout": "table" | "board" | "list" | "gallery" | "calendar", "sort": {"field", "desc"}, "group", "box": field | true (in a list, the checkbox that marks a row done; true: the one its collection says), "hide": [fields], "filter": [{"field", "op", "value"}], "own": {"view", "slots"} (with "layout": "own": drawn with one of his views)}}, or a value of the page shown as a control {"type": "control", "name", "kind": "option" | "month" | "number" | "text", "collection" and "field" (an option\'s: a select or a relation), "value"}; a number, bar list or chart then names it as "filterValue": "$<its name>" (an option control over its filterField) or "period": "$<its name>" (a month control), and a table\'s rule as {"field", "op", "from": "<its name>"}. Or a button {"type": "action", "label", "does": "action", "action": "entities.create" | "entities.update" | "entities.delete", "collection", "set": {field: value} and, to change or delete, "record": "$<the name of a control over a relation to that collection>"}, or one that opens a page {"type": "action", "label", "does": "page", "to": page id}, or a link {"type": "link", "title", "to": page id}; a value of set may be "$<a control\'s name>", and pass: {a control of that page: value} gives it values. Then pages.move_block puts a block where he wants it',
    args: {
      page: pageArg,
      block: { role: "definition", required: true, describe: "the block" },
    },
    run(c, a, extra) {
      const s = serviceOf(c.service);
      const p = pageOf(s.store, a.page);
      const raw = namedRefs(a.block ? plain(a.block) : null, p, hiddenControls(s, p));
      const block = blockFrom(c.store, raw, finderOf(s));
      mayPress(s, block);
      const next = wrap(() =>
        updatePage(s.store, p.id, { spec: withBlock(p, block) }, writer(s, [a.block], extra)),
      );
      return rec({ page: pageVal(next), block: leaf(block.id, code) }, code);
    },
  });
  r.register({
    name: "pages.set_view",
    icon: "Table",
    undo: ["run"],
    effect: "write",
    area: "pages",
    service: "pages",
    title: "Cambiar vista",
    describe:
      'Change how a table of a page shows its collection (its block id): view {"lit": {"layout": ..., "sort": ..., "group": ..., "hide": [...], "filter": [...]}}, as in pages.add_block',
    args: {
      page: pageArg,
      block: { role: "option", required: true, describe: "the table's block id" },
      view: { role: "definition", required: true, describe: "the view" },
    },
    run(c, a, extra) {
      const s = serviceOf(c.service);
      const p = pageOf(s.store, a.page);
      // A rule may name a control of the page, as in a block; a closed one is none (D-170).
      const raw = { view: a.view ? plain(a.view) : null };
      const { view } = namedRefs(raw, p, hiddenControls(s, p)) as typeof raw;
      const spec = withView(p, c.store, text(a.block), view);
      return pageVal(wrap(() => updatePage(s.store, p.id, { spec }, writer(s, [a.view], extra))));
    },
  });
  r.register({
    name: "pages.set_value",
    icon: "SlidersHorizontal",
    undo: ["run"],
    effect: "write",
    area: "pages",
    service: "pages",
    title: "Cambiar valor",
    describe:
      "Change what one of a page's controls holds (its block id or its name), as the owner does on the control: the page's numbers, charts and tables follow it. value: an option's name, a record's title (for a relation), YYYY-MM, YYYY-MM-DD/YYYY-MM-DD for a period, a number or a text; null: none (every row)",
    args: {
      page: pageArg,
      control: { role: "option", required: true, describe: "the control's block id or its name" },
      value: { role: "value", required: true, describe: "what it holds now; null: none" },
    },
    run(c, a, extra) {
      const s = serviceOf(c.service);
      const p = pageOf(s.store, a.page);
      const raw = a.value ? plain(a.value) : null;
      const spec = withValue(p, c.store, text(a.control), raw);
      return pageVal(wrap(() => updatePage(s.store, p.id, { spec }, writer(s, [a.value], extra))));
    },
  });
  // A page's numbers as the code computes them (D-61): what a page's chat answers with, by ref, never a number of the
  // model's own. It reads the page as it is saved, after the values the run set.
  r.register({
    name: "pages.figures",
    icon: "Calculator",
    effect: "read",
    area: "pages",
    service: "pages",
    title: "Leer cifras",
    describe:
      "Read one block of one of the owner's pages as the screen shows it, its numbers computed now with the page's values as they are (after pages.set_value): its title, unit, span, total, previous_total, labels and values, and count: how many rows its numbers are. A reply names them by ref ($s.total, $s.count)",
    args: {
      page: pageArg,
      block: {
        role: "option",
        required: true,
        describe: "the block's id (as the screen lists it)",
      },
    },
    run(c, a) {
      const s = serviceOf(c.service);
      if (!s.figures) throw new ToolError("not-available");
      const p = getPage(s.store, text(a.page));
      if (!p) throw new ToolError("no-such-page");
      const v = s.figures(p.id, text(a.block));
      if (!v) throw new ToolError("no-such-block");
      if (v.t !== "rec" || !("count" in v.fields)) return v;
      // Which rows its numbers are (D-08): the page, the block and its values as they are now, so a click on the
      // figure in the chat's answer lists those rows even after the page's values change (§4.6 point 7).
      const values: Record<string, Val> = {};
      for (const c of controlsOf(p.spec.blocks)) {
        const x = heldValue(c);
        if (x !== undefined) values[c.id] = leaf(x, code);
      }
      const rowsOf = rec(
        { page: leaf(p.id, code), block: leaf(text(a.block), code), values: rec(values, code) },
        code,
      );
      return rec({ ...v.fields, rows_of: rowsOf }, v.label);
    },
  });
  r.register({
    name: "pages.update",
    icon: "PenLine",
    undo: ["run"],
    effect: "write",
    area: "pages",
    service: "pages",
    title: "Cambiar página",
    describe:
      "Rename one of the owner's pages, change its icon (one emoji) or move it under another page (parent; null: to the top)",
    args: {
      page: pageArg,
      title: { role: "content", describe: "its new name" },
      icon: { role: "content", describe: "one emoji" },
      parent: { role: "page", describe: "the page it goes under; null: to the top" },
    },
    run(c, a, extra) {
      const s = serviceOf(c.service);
      const p = pageOf(s.store, a.page);
      const input: { title?: string; icon?: string; parent?: string | null } = {};
      if (a.title) input.title = text(a.title);
      if (a.icon) input.icon = text(a.icon);
      if (a.parent) {
        const to = plain(a.parent);
        input.parent = to === null ? null : pageOf(s.store, a.parent).id;
      }
      if (!Object.keys(input).length) throw new ToolError("bad-argument");
      return pageVal(
        wrap(() => updatePage(s.store, p.id, input, writer(s, [a.title, a.icon], extra))),
      );
    },
  });
  r.register({
    name: "pages.delete",
    icon: "Trash",
    undo: ["trash"],
    effect: "write",
    area: "pages",
    service: "pages",
    // Deleting is the owner's touch (docs/sistema.md §4.1): to the trash, and he confirms it (P5).
    alwaysConfirm: true,
    title: "Borrar página",
    describe: "Send one of the owner's pages to the trash (its subpages move up); he confirms it",
    args: { page: pageArg },
    run(c, a, extra) {
      const s = serviceOf(c.service);
      const p = pageOf(s.store, a.page, byHand(s));
      wrap(() => removePage(s.store, p.id, writer(s, [], extra)));
      return leaf({ deleted: p.id }, code);
    },
  });
  return r;
}
