/**
 * The app's references to what is on its screen (docs/sistema.md §4.7, F9), as a turn brings them: their shape, bounded.
 * What they stand for is read in screen.ts. It imports nothing, so the stand-in server of Boni's browser tests refuses
 * what this refuses (T-28).
 */

/** The most cards and rows a screen gives: what a person sees at once, not a list to read. */
const MAX_CARDS = 20;
const MAX_ROWS = 50;
/** The most things pointed at in one message. */
export const MAX_POINTED = 20;
/** The most things on the screen given without pointing (blocks, rows, paragraphs in view). */
export const MAX_VISIBLE = 30;
/** The most controls in view given with a message; the app says how many more there were. */
export const MAX_CONTROLS = 20;
/** What may be open in the right panel (the app's `Panel`). */
const PANELS = new Set([
  "screen",
  "edit",
  "shortcut",
  "block",
  "opening",
  "rows",
  "chartRows",
  "row",
]);
/** A kind the app may have and this server not know yet: said as nothing, never the message refused for it (task 287). */
const KIND = /^[A-Za-z]{1,40}$/;
/** A node of the map that is none of the account's records: a connector, a piece of Boni, someone, the devices. */
const MAP_NODE = /^(conn|boni|actor|dev)(:[A-Za-z0-9_.-]{1,60}){0,2}$/;
/** What may be open (the app's views). */
const KINDS = new Set([
  "home",
  "chat",
  "inbox",
  "log",
  "audit",
  "page",
  "row",
  "allPages",
  "flows",
  "collection",
  "proposal",
  "chart",
]);
/** Screens said beside `kind`, as a server from before refuses the whole message for a kind it does not know (task 351). */
const SCREENS = new Set(["today", "memory"]);
/** The most of a table's search given: words to look for, not a text. */
const MAX_SEARCH = 200;

/** What is open, as the app says it. All but its kind and id are left out by a server from before. */
export interface OpenRef {
  kind: string;
  id: string | null;
  /** Of a collection, the view (its tab) it shows. */
  view?: string;
  /** Of «Automatizaciones», the automation open, by its id. */
  automation?: string;
  /** The run of an automation he is looking at, on its canvas or drawn on the map. */
  run?: string;
  /** «Hoy» and «Memoria», whose `kind` says another. */
  screen?: string;
  /** The filter over the view, never saved in it (`screen.filter`): its shape is checked where it is read. */
  filter?: unknown[];
  /** What he looks for in the table. */
  search?: string;
  /** He is in the conversation, which fills the screen: this is what he had open before it. */
  before?: true;
}

/**
 * Something on the screen, by reference: a block of a page, a row (a record, a page), a card of the Bandeja, a
 * paragraph of a note's text (`part`: its words' key and which of them, `@boni/views` partKey), a collection, a flow,
 * a step of a flow, a chart on its own screen, or another node of the map (a connector, a piece of Boni).
 *
 * An automation, and a step of one, is a flow's reference that says so (`automation`; task 292): the two may share an
 * id (one converted keeps its flow's). A mark and not a kind of its own, as a server up to 0.8.143 refuses the whole
 * message for a kind it does not know.
 */
export type PointedRef =
  | { kind: "block"; page: string; block: string }
  | { kind: "row"; id: string }
  | { kind: "proposal" | "question"; id: string }
  | { kind: "part"; id: string; part: string; n: number }
  | { kind: "collection" | "chart" | "node"; id: string }
  | { kind: "flow"; id: string; automation?: true }
  | { kind: "step"; flow: string; step: string; automation?: true };

/**
 * Where a thing is on the screen, as the app finds it (`data-boni-ref`, apps/boni-web `pointKey`): what Boni's screen
 * actions name to scroll to it or light it (`screen.scroll`, `screen.highlight`), the code's own key.
 */
export const screenAt = (r: PointedRef): string =>
  r.kind === "block"
    ? `block:${r.page}/${r.block}`
    : r.kind === "step"
      ? `step:${r.automation ? "auto:" : ""}${r.flow}/${r.step}`
      : r.kind === "part"
        ? `part:${r.id}/${r.part}/${r.n}`
        : r.kind === "flow" && r.automation
          ? `automation:${r.id}`
          : `${r.kind}:${r.id}`;

/** A run, or a version of before, of an automation. */
export type SeenIn = { run: string } | { version: number };
/**
 * The automation of a step's reference and, seen on a run's or a version's canvas, which one (task 300): the app writes it
 * in the id, `a_1@v3` or `a_1@<run>` (apps/boni-web `stepRef`).
 */
export function seenIn(flow: string): { id: string; seen: SeenIn | null } {
  const at = flow.indexOf("@");
  if (at < 0) return { id: flow, seen: null };
  const which = flow.slice(at + 1);
  const version = /^v([1-9]\d{0,8})$/.exec(which);
  return {
    id: flow.slice(0, at),
    seen: version ? { version: Number(version[1]) } : { run: which },
  };
}

/** The app's references to what is on its screen. */
export interface ScreenRefs {
  open: OpenRef | null;
  /** The Bandeja's cards in the order it shows them: a proposal or a question, by id. */
  inbox: { kind: "proposal" | "question"; id: string }[];
  /** Rows the owner chose (a table's selection), by id. */
  chosen: string[];
  /** What he pointed at for this message (`Ctrl+Shift+E`), in the order he did. */
  pointed?: PointedRef[];
  /** What is in view without pointing: blocks, rows and paragraphs, from the top. */
  visible?: PointedRef[];
  /** What had the focus before he wrote (a block, a row, a paragraph). */
  focus?: PointedRef;
  /** What is open in the right panel: its kind, and what it shows when it is something of his. */
  panel?: { kind: string; ref?: PointedRef };
  /** The controls in view (task 167), the page's first; none in view, an empty list; absent, the app does not say. */
  controls?: ControlRef[];
  /** How many more controls were in view. */
  controlsLeft?: number;
}

/**
 * A control in view that does an action of the list (task 167): the action's name, and the block, the collection, the
 * flow or the chart it is in. Never its words: the server names it (screen.ts `CONTROL_WORDS`).
 */
export interface ControlRef {
  action: string;
  on?: PointedRef;
}
const ACTION = /^[a-z_]{1,30}\.[a-z_]{1,40}$/;
/** Where a control is on the screen, as the app finds it (apps/boni-web `controlKey`): the key it is lit by. */
export const controlAt = (c: ControlRef): string =>
  `control:${c.action}${c.on ? `@${screenAt(c.on)}` : ""}`;

const id80 = (x: unknown): string | null =>
  typeof x === "string" && x.length > 0 && x.length <= 80 ? x : null;
export const isObj = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);

/** A flow's reference that is an automation's. */
const marked = (x: Record<string, unknown>): { automation?: true } =>
  x.automation === true ? { automation: true } : {};

export function pointedRef(x: unknown): PointedRef | null {
  if (!isObj(x)) return null;
  if (x.kind === "block") {
    const page = id80(x.page);
    const block = id80(x.block);
    return page && block ? { kind: "block", page, block } : null;
  }
  if (x.kind === "step") {
    const flow = id80(x.flow);
    const step = id80(x.step);
    return flow && step ? { kind: "step", flow, step, ...marked(x) } : null;
  }
  if (x.kind === "part") {
    const id = id80(x.id);
    const part = typeof x.part === "string" && /^[0-9a-f]{8}$/.test(x.part) ? x.part : null;
    const n =
      typeof x.n === "number" && Number.isInteger(x.n) && x.n >= 0 && x.n < 1000 ? x.n : null;
    return id && part && n !== null ? { kind: "part", id, part, n } : null;
  }
  if (
    x.kind === "row" ||
    x.kind === "proposal" ||
    x.kind === "question" ||
    x.kind === "collection" ||
    x.kind === "flow" ||
    x.kind === "chart" ||
    x.kind === "node"
  ) {
    const id = id80(x.id);
    if (!id || (x.kind === "node" && !MAP_NODE.test(id))) return null;
    return x.kind === "flow" ? { kind: "flow", id, ...marked(x) } : { kind: x.kind, id };
  }
  return null;
}
/** A list of references as the app sent them, at most `max`; null when one is not a reference. */
function refsOf(x: unknown, max: number): PointedRef[] | null {
  const out: PointedRef[] = [];
  for (const r of Array.isArray(x) ? x.slice(0, max) : []) {
    const ref = pointedRef(r);
    if (!ref) return null;
    out.push(ref);
  }
  return out;
}

/** The controls as the app sent them, at most `MAX_CONTROLS`; null when one is not a control. */
function controlsOf(x: unknown): ControlRef[] | null {
  const out: ControlRef[] = [];
  for (const c of Array.isArray(x) ? x.slice(0, MAX_CONTROLS) : []) {
    if (!isObj(c) || typeof c.action !== "string" || !ACTION.test(c.action)) return null;
    const on = c.on === undefined || c.on === null ? null : pointedRef(c.on);
    if (c.on !== undefined && c.on !== null && !on) return null;
    out.push({ action: c.action, ...(on ? { on } : {}) });
  }
  return out;
}

/** The references as the app sent them, bounded; null when they are not references. */
export function screenRefs(b: unknown): ScreenRefs | null {
  if (!isObj(b)) return null;
  const o = b.open;
  const view = isObj(o) ? id80(o.view) : null;
  const automation = isObj(o) && o.kind === "flows" ? id80(o.automation) : null;
  const run = isObj(o) && o.kind === "flows" ? id80(o.run) : null;
  const over = isObj(o) && o.kind === "collection" ? o : null;
  const filter = Array.isArray(over?.filter) ? over.filter.slice(0, MAX_POINTED) : [];
  const search = typeof over?.search === "string" ? over.search.trim().slice(0, MAX_SEARCH) : "";
  const open: OpenRef | null =
    isObj(o) && typeof o.kind === "string" && KINDS.has(o.kind)
      ? {
          kind: o.kind,
          id: id80(o.id),
          ...(view ? { view } : {}),
          ...(automation ? { automation } : {}),
          ...(run ? { run } : {}),
          ...(typeof o.screen === "string" && SCREENS.has(o.screen) ? { screen: o.screen } : {}),
          ...(filter.length ? { filter } : {}),
          ...(search ? { search } : {}),
          ...(o.before === true ? { before: true as const } : {}),
        }
      : null;
  if (o !== undefined && o !== null && !open) return null;
  const inbox: ScreenRefs["inbox"] = [];
  for (const c of Array.isArray(b.inbox) ? b.inbox.slice(0, MAX_CARDS) : []) {
    const id = isObj(c) ? id80(c.id) : null;
    if (!id || (c.kind !== "proposal" && c.kind !== "question")) return null;
    inbox.push({ kind: c.kind, id });
  }
  const chosen: string[] = [];
  for (const x of Array.isArray(b.chosen) ? b.chosen.slice(0, MAX_ROWS) : []) {
    const id = id80(x);
    if (!id) return null;
    chosen.push(id);
  }
  const pointed = refsOf(b.pointed, MAX_POINTED);
  const visible = refsOf(b.visible, MAX_VISIBLE);
  const controls = controlsOf(b.controls);
  if (!pointed || !visible || !controls) return null;
  const left = Number.isInteger(b.controlsLeft) ? Math.min(b.controlsLeft as number, 999) : 0;
  const focus = b.focus === undefined || b.focus === null ? null : pointedRef(b.focus);
  if (b.focus !== undefined && b.focus !== null && !focus) return null;
  const p = b.panel;
  const panelRef = isObj(p) && p.ref !== undefined ? pointedRef(p.ref) : null;
  if (p !== undefined && p !== null) {
    if (!isObj(p) || typeof p.kind !== "string" || !KIND.test(p.kind)) return null;
    if (p.ref !== undefined && !panelRef) return null;
  }
  const panel =
    isObj(p) && PANELS.has(p.kind as string)
      ? { kind: p.kind as string, ...(panelRef ? { ref: panelRef } : {}) }
      : null;
  return {
    open,
    inbox,
    chosen,
    ...(pointed.length ? { pointed } : {}),
    ...(visible.length ? { visible } : {}),
    ...(focus ? { focus } : {}),
    ...(panel ? { panel } : {}),
    ...(Array.isArray(b.controls) ? { controls } : {}),
    ...(left > 0 ? { controlsLeft: left } : {}),
  };
}
