/**
 * The actions that change what a page already has (docs/sistema.md §4.6, D-170): one of its blocks changed, put
 * elsewhere or taken off, as the owner does by hand. The editor's own code moves and takes off (grid.ts and nesting.ts of
 * `@boni/views`), a change keeps what it does not name, and a block the models may not see is, for them, not there.
 */
import { randomUUID } from "node:crypto";
import {
  codeLabel,
  type deepLabel,
  fieldByName,
  leaf,
  plain,
  type ReadStore,
  rec,
  ToolError,
  type ToolRegistry,
  trusted,
  typeByKey,
  type Val,
} from "@boni/agent";
import { called } from "@boni/entities";
import {
  applies,
  buttonDoes,
  controlsOf,
  controlsOfBlock,
  type DatabaseView,
  feedOf,
  HEIGHTS,
  kindOf,
  type PageBlock,
  type PageSpec,
  type Place,
  putBy,
  setHeight,
  setWidth,
  toEdge,
  valueRefErrors,
  type Where,
  withChildren,
  withoutBlocks,
} from "@boni/views";
import { unknownIn } from "./mcpArgs.ts";
import {
  BLOCK_KEYS,
  blockFrom,
  byHand,
  controlCalled,
  finderOf,
  hiddenControls,
  isObj,
  leftOfView,
  mayPress,
  namedRefs,
  type PageFinder,
  type PagesService,
  pageArg,
  pageOf,
  pageVal,
  pressParts,
  serviceOf,
  TEXT_KINDS,
  text,
  UnfitError,
  viewOf,
  withBlocks,
  wrap,
  writer,
} from "./pageActions.ts";
import { getPage, type Page, updatePage } from "./pages.ts";

const code = codeLabel("pages");
type Raw = Record<string, unknown>;

/** What a block is called on its page: its title or name, its own text, or the collection a table shows. */
function nameOf(ro: ReadStore, b: PageBlock): string {
  const x = b as { title?: string; name?: string; label?: string; text?: string };
  const said = x.title || x.name || x.label || x.text;
  if (said) return said;
  return b.type === "database" ? (ro.schema().types[b.source]?.name ?? "") : "";
}

/**
 * A block of the page by its id or by what it is called (D-103), among those the models may see: one that is closed to
 * them is said as one that is not there, so nothing tells that it is.
 */
function blockOf(s: PagesService, ro: ReadStore, p: Page, said: string): PageBlock {
  const seen = (b: PageBlock) => byHand(s) || !!s.figures?.(p.id, b.id);
  // Looked for again without the ones they may not see, until all that are found are seen: a closed block of that very
  // name takes no other's place.
  let all: readonly PageBlock[] = p.spec.blocks;
  let found = called(all, said, (b) => ({ name: nameOf(ro, b) }));
  for (let closed = found.filter((b) => !seen(b)); closed.length; ) {
    all = all.filter((b) => !closed.includes(b));
    found = called(all, said, (b) => ({ name: nameOf(ro, b) }));
    closed = found.filter((b) => !seen(b));
  }
  const [one, ...more] = found;
  if (!one || more.length) throw new ToolError(one ? "ambiguous-block" : "no-such-block");
  return one;
}

/** What a block is called, when they may see it. */
const seenName = (s: PagesService, ro: ReadStore, p: Page) => (b: PageBlock) =>
  byHand(s) || s.figures?.(p.id, b.id) ? nameOf(ro, b) : null;

/** The settings of each kind of text besides its text. */
const TEXT_SETTINGS: Readonly<Record<string, readonly string[]>> = {
  heading: ["level"],
  todo: ["done"],
  toggle: ["open"],
  callout: ["icon"],
  code: ["lang"],
  divider: [],
};
/** What a button runs or opens, and a link: read together, by the collection or the page it is over. */
const PRESS_KEYS = ["does", "action", "collection", "record", "set", "to", "pass"];
/** The settings that are read by their names in the collection. */
const OF_DATA = ["collection", "field", "groupBy", "date", "filterField", "filterValue"];
const COUNTS = ["number", "bars", "graph"];
/** What a setting decides: with another of the first, the rest is no longer of it unless it is given too. */
const HANGS: readonly (readonly [string, readonly string[]])[] = [
  [
    "collection",
    ["field", "groupBy", "date", "filterField", "filterValue", "value", "record", "set"],
  ],
  ["filterField", ["filterValue"]],
  ["field", ["value"]],
  ["kind", ["value"]],
  ["to", ["pass"]],
];

/** Which settings a block of this kind takes here. */
function keysOf(b: PageBlock, type: string): string[] {
  const size = ["type", "width", "height"];
  if ("text" in b || type === "divider") return [...size, "text", ...(TEXT_SETTINGS[type] ?? [])];
  if (type === "database") return [...size, "collection", "view", "name"];
  // What a button of a form saves and the automation one starts are the owner's to choose, on the page.
  if (type === "action") return [...size, "color", ...(BLOCK_KEYS.action ?? [])];
  return [...size, ...(kindOf(type)?.settings ?? []).map((s) => s.key)];
}

/** Whether a block may become this other kind: a text another text, and what counts rows another way of showing them. */
const becomes = (b: PageBlock, type: string): boolean =>
  ("text" in b && TEXT_KINDS.includes(type) && type !== "divider") ||
  (COUNTS.includes(b.type) && COUNTS.includes(type));

/** An object's values with those read put over them, and without the ones given as null (each by `idOf` its name). */
function over(
  was: unknown,
  given: Raw,
  read: Raw,
  idOf: (name: string) => string = (name) => name,
): Raw | undefined {
  const out: Raw = { ...(isObj(was) ? was : {}), ...read };
  for (const [k, v] of Object.entries(given)) if (v === null) delete out[idOf(k)];
  return Object.keys(out).length ? out : undefined;
}
const given = (o: Raw): Raw => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null));

/**
 * The page with one block changed as `raw` says: only what it names, by the names a block is written with
 * (`blockFrom`), null to leave a setting out. What the change leaves without sense goes (another collection has other
 * fields, a chart that is now a number has no groups); the whole page is checked as the editor would save it.
 */
export function withChange(
  p: Page,
  ro: ReadStore,
  b: PageBlock,
  raw: unknown,
  o: { pages: PageFinder; hidden: ReadonlySet<string>; called: (b: PageBlock) => string | null },
): PageSpec {
  if (!isObj(raw) || !Object.keys(raw).length) throw new ToolError("bad-argument");
  for (const k of ["type", "collection", "does"])
    if (raw[k] !== undefined && typeof raw[k] !== "string")
      throw new UnfitError("bad-block", `${k} is a text, and is not left out`);
  const type = typeof raw.type === "string" ? raw.type : b.type;
  if (type !== b.type && !becomes(b, type))
    throw new UnfitError(
      "bad-block",
      `a block "${b.type}" does not become "${type}": remove it and add the other`,
    );
  const odd = unknownIn(raw, keysOf(b, type), `a block "${type}"`) ?? leftOfView(raw.view);
  if (odd) throw new UnfitError("bad-block", odd);
  const { width, height, ...set } = namedRefs(raw, p, o.hidden) as Raw;
  const out = changed(ro, b, type, set, o.pages);
  let blocks = p.spec.blocks.map((x) => (x.id === b.id ? out : x));
  if (width !== undefined) {
    if (!Number.isInteger(width) || (width as number) < 1 || (width as number) > 12)
      throw new UnfitError("bad-block", "width is 1 to 12 (twelfths of the page)");
    blocks = setWidth(blocks, b.id, width as number);
    if (blocks.find((x) => x.id === b.id)?.at?.w !== width)
      throw new UnfitError(
        "no-room",
        "in a row of columns the others keep at least 1 each: a smaller width, or move it out of the row first (pages.move_block)",
      );
  }
  if (height !== undefined) {
    if (height !== null && !HEIGHTS.some((h) => h.value === height))
      throw new UnfitError("bad-block", 'height is "s", "m" or "l"');
    blocks = setHeight(blocks, b.id, (height ?? undefined) as Place["h"]);
  }
  // A control of another kind, or over another field, that others follow as it was.
  if (b.type === "control" && valueRefErrors(blocks).length)
    throw followed(p.spec.blocks, [b.id], o.called);
  return withBlocks(p, blocks);
}

/** The refusal of what would leave other blocks following a control that is not there, by the names of the ones seen. */
function followed(
  blocks: readonly PageBlock[],
  controls: readonly string[],
  called: (b: PageBlock) => string | null,
): UnfitError {
  const names = blocks
    .filter((b) => !controls.includes(b.id))
    .filter((b) => controlsOfBlock(b, blocks).some((c) => controls.includes(c)))
    .map(called)
    .filter((n): n is string => !!n);
  return new UnfitError(
    "in-use",
    `other blocks of the page follow it${names.length ? ` (${names.map((n) => `"${n}"`).join(", ")})` : ""}: change or remove them first`,
  );
}

function changed(
  ro: ReadStore,
  b: PageBlock,
  type: string,
  set: Raw,
  pages: PageFinder,
): PageBlock {
  const was = b as unknown as Raw;
  const out: Raw = { ...was, type };
  const has = (k: string) => set[k] !== undefined && set[k] !== null;
  if (
    feedOf(b) &&
    [
      "collection",
      "view",
      "measure",
      "field",
      "groupBy",
      "period",
      "date",
      "filterField",
      "filterValue",
    ].some((k) => k in set)
  )
    throw new UnfitError(
      "bad-block",
      "what it shows comes from an automation: the owner changes that on the page",
    );
  if (b.type === "database") {
    if (has("name")) out.name = set.name;
    if (set.name === null) delete out.name;
    // Its collection is read only for what is of it: a name is changed without it.
    if (!has("collection") && !("view" in set)) return out as unknown as PageBlock;
    const d = has("collection")
      ? typeByKey(ro, String(set.collection))
      : ro.schema().types[b.source];
    if (!d) throw new ToolError("unknown-type");
    const from: DatabaseView = d.id === b.source ? b.view : { layout: "table" };
    out.source = d.id;
    const view = isObj(set.view) ? set.view : {};
    if (set.view !== undefined && !isObj(set.view)) throw new ToolError("bad-view");
    const read = viewOf(
      d,
      { layout: from.layout, ...given(view) },
      true,
      ro,
      from.own,
    ) as unknown as Raw;
    out.view = over(from, view, read);
    return out as unknown as PageBlock;
  }
  // What hangs from a setting that is now another goes, unless it comes with it.
  for (const [k, hang] of HANGS)
    if (has(k)) for (const h of hang) if (!has(h) && isOther(ro, was, k, set[k])) delete out[h];
  const asked = given(set);
  let read: Raw = asked;
  // Its collection is read only when something of it changes: a title is changed without it.
  if (COUNTS.includes(type) && OF_DATA.some((k) => k in set))
    read = {
      ...asked,
      ...blockFrom(ro, {
        type,
        collection: was.collection,
        ...(has("filterValue") && out.filterField ? { filterField: out.filterField } : {}),
        ...asked,
      }),
    };
  else if (type === "control" && ["kind", "collection", "field", "value"].some((k) => k in set))
    read = blockFrom(ro, { ...out, value: undefined, ...asked }) as unknown as Raw;
  else if ((type === "action" || type === "link") && PRESS_KEYS.some((k) => k in set)) {
    // What a button of a form or an automation does is chosen, and lost, only by his hand.
    if (b.type === "action" && ["screen", "flow"].includes(buttonDoes(b)))
      throw new UnfitError(
        "bad-block",
        "a button that opens a form or starts an automation is the owner's: here, only its label, color and size",
      );
    const pressed: Raw = { type, does: was.does, ...asked };
    if (type === "action" && pressed.does === "action") pressed.collection ??= was.collection;
    if (has("pass") && !has("to")) pressed.to = was.to;
    for (const k of ["set", "pass"]) if (isObj(asked[k])) pressed[k] = given(asked[k]);
    read = { ...asked, ...pressParts(ro, given(pressed), pages) };
    // A value taken out, by its field's name or its control's: one that is none is refused.
    const namesIn = (k: string) => (name: string) => {
      if (k === "set") {
        const f = fieldByName(typeByKey(ro, String(read.collection ?? was.collection)), name);
        if (!f) throw new ToolError("unknown-field");
        return f.id;
      }
      const to = pages(String(read.to ?? was.to));
      const c = to && controlCalled(controlsOf(to.spec.blocks), name);
      if (!c) throw new ToolError("no-such-block");
      return c.id;
    };
    for (const k of ["set", "pass"])
      if (isObj(set[k])) read[k] = over(out[k], set[k], read[k] as Raw, namesIn(k));
  }
  for (const [k, v] of Object.entries(read)) if (k !== "id" && v !== undefined) out[k] = v;
  for (const [k, v] of Object.entries(set)) if (v === null) delete out[k];
  for (const k of ["set", "pass"]) if (k in read && read[k] === undefined) delete out[k];
  if ("text" in b)
    for (const k of Object.values(TEXT_SETTINGS).flat())
      if (!TEXT_SETTINGS[type]?.includes(k) && !has(k)) delete out[k];
  const kind = "text" in b ? undefined : kindOf(type);
  if (kind) {
    const known = kind.settings.map((s) => s.key);
    for (const k of Object.keys(out))
      if (!["id", "type", "at", "feed", "onChange", ...known].includes(k)) delete out[k];
    for (const s of kind.settings) {
      if (!applies(s, out)) {
        if (!has(s.key)) delete out[s.key];
      } else if (type !== b.type && !s.optional && out[s.key] === undefined)
        if (kind.defaults[s.key] !== undefined) out[s.key] = kind.defaults[s.key];
    }
  }
  return out as unknown as PageBlock;
}

/** Whether what is given for this setting is not what the block has. */
function isOther(ro: ReadStore, was: Raw, key: string, now: unknown): boolean {
  if (key === "collection") return typeByKey(ro, String(now)).id !== was.collection;
  if (key !== "field" && key !== "filterField") return now !== was[key];
  const f = ro.schema().types[String(was.collection)]?.fields.find((x) => x.id === was[key]);
  return !f || ![f.id, f.name, f.key].includes(String(now));
}

const PLACES = ["above", "below", "left", "right"] as const;
/** The page with a block (and what is nested under it) somewhere else, by the editor's own code. */
export function withMove(p: Page, id: string, where: string, by: string | null): PageSpec {
  const { blocks } = p.spec;
  if (where === "start" || where === "end") {
    if (by !== null) throw new ToolError("bad-argument");
    return withBlocks(p, toEdge(blocks, id, where));
  }
  if (!(PLACES as readonly string[]).includes(where) || by === null || by === id)
    throw new ToolError("bad-argument");
  const next = putBy(blocks, id, by, where as Where);
  const beside = where === "left" || where === "right";
  if (!next || (beside && next.every((b, i) => b === blocks[i]))) throw new ToolError("no-room");
  return withBlocks(p, next);
}

/** The page without a block, and without the ones nested under it, as «Eliminar» of its menu does. */
export function withoutBlock(
  p: Page,
  id: string,
  called: (b: PageBlock) => string | null,
): PageSpec {
  const at = p.spec.blocks.findIndex((b) => b.id === id);
  const gone = withChildren(p.spec.blocks, at).map((b) => b.id);
  const left = withoutBlocks(p.spec.blocks, gone, () => `b_${randomUUID().slice(0, 8)}`);
  // A control others follow: they would name nothing, and the page would not be saved.
  if (left.some((b) => controlsOfBlock(b, p.spec.blocks).some((c) => gone.includes(c))))
    throw followed(p.spec.blocks, gone, called);
  return withBlocks(p, left);
}

const block = {
  role: "option" as const,
  required: true,
  describe: "the block's id, as the screen or pages.read gives it, or its title",
};

/** What a card calls the blocks an action names: by their titles, unless the page came from outside. */
function names(
  c: { store: ReadStore; service?: unknown },
  a: Readonly<Record<string, Val>>,
): Record<string, string> {
  const s = c.service ? serviceOf(c.service) : null;
  const p = s && a.page ? getPage(s.store, text(a.page)) : null;
  if (!s || !p) return {};
  const by = s.store.get(p.id)?.labels.f_spec;
  if (!by || !trusted(by)) return {};
  const out: Record<string, string> = {};
  for (const k of ["block", "by"]) {
    const said = a[k] ? plain(a[k]) : null;
    if (typeof said !== "string") continue;
    const name = nameOf(c.store, blockOf(s, c.store, p, said));
    if (name && name !== said) out[k] = name.length > 60 ? `${name.slice(0, 59)}…` : name;
  }
  return out;
}

/** The three actions, added to a registry beside the page's others (pageActions.ts). */
export function withPageEditActions(r: ToolRegistry): ToolRegistry {
  const common = {
    undo: ["run"] as const,
    effect: "write" as const,
    area: "pages" as const,
    service: "pages",
    names,
  };
  r.register({
    ...common,
    name: "pages.change_block",
    icon: "PenLine",
    title: "Cambiar bloque",
    describe:
      'Change one block of one of the owner\'s pages: set {"lit": {...}} says only what changes, with the names pages.add_block writes it with (a chart\'s "shape", a text\'s "text", a table\'s "view": {"group": ...}, a button\'s "label"); null leaves a setting out, the rest stays. "type" turns a text into another text, and a number, a bar list or a chart into another of those. "width" is 1 to 12 (12: the whole page), "height" "s" | "m" | "l"',
    args: {
      page: pageArg,
      block,
      set: { role: "definition", required: true, describe: "what changes of it" },
    },
    run(c, a, extra) {
      const s = serviceOf(c.service);
      const p = pageOf(s.store, a.page);
      const b = blockOf(s, c.store, p, text(a.block));
      // As it was and as it is left: one they may not write is not made another either.
      mayPress(s, b);
      const spec = withChange(p, c.store, b, a.set ? plain(a.set) : null, {
        pages: finderOf(s),
        hidden: hiddenControls(s, p),
        called: seenName(s, c.store, p),
      });
      const now = spec.blocks.find((x) => x.id === b.id);
      if (now) mayPress(s, now);
      return saved(s, p, spec, b.id, [a.set], extra);
    },
  });
  r.register({
    ...common,
    name: "pages.move_block",
    icon: "Move",
    title: "Mover bloque",
    describe:
      'Put a block of one of the owner\'s pages elsewhere on it, with what is nested under it (alone, into a column). where: "above", "below", "left" or "right" of another block (by), or "start" or "end" of the page. "left" and "right" make columns side by side; above or below a block that is in a column goes in that column',
    args: {
      page: pageArg,
      block,
      where: {
        role: "option",
        required: true,
        describe: "above, below, left, right, start or end",
      },
      by: { role: "option", describe: "the other block, by its id or its title" },
    },
    run(c, a, extra) {
      const s = serviceOf(c.service);
      const p = pageOf(s.store, a.page);
      const b = blockOf(s, c.store, p, text(a.block));
      const to = a.by && plain(a.by) !== null ? blockOf(s, c.store, p, text(a.by)).id : null;
      return saved(s, p, withMove(p, b.id, text(a.where), to), b.id, [], extra);
    },
  });
  r.register({
    ...common,
    name: "pages.remove_block",
    icon: "Trash",
    title: "Quitar bloque",
    describe:
      "Take a block off one of the owner's pages, with what is nested under it (its rows stay in their collection). A control that other blocks follow goes after them",
    args: { page: pageArg, block },
    run(c, a, extra) {
      const s = serviceOf(c.service);
      const p = pageOf(s.store, a.page);
      const b = blockOf(s, c.store, p, text(a.block));
      return saved(s, p, withoutBlock(p, b.id, seenName(s, c.store, p)), b.id, [], extra);
    },
  });
  return r;
}

function saved(
  s: PagesService,
  p: Page,
  spec: PageSpec,
  id: string,
  by: readonly (Val | undefined)[],
  extra: ReturnType<typeof deepLabel>,
): Val {
  const next = wrap(() => updatePage(s.store, p.id, { spec }, writer(s, by, extra)));
  return rec({ page: pageVal(next), block: leaf(id, code) }, code);
}
