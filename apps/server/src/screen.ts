/**
 * What the owner has on screen as he writes (docs/sistema.md §4.7, F9; task 85). The app sends references only: what is
 * open, the Bandeja's cards in the order he sees them (the first at the top), the rows he chose, and what he pointed
 * at (`Ctrl+Shift+E`: a block of a page, a row, a card). From them the server builds what the planner gets, through
 * the models' view (`readStore`): each value with its label, so what came from outside reaches a model as a handle
 * and nothing of a collection closed to the models is there. Never what the app says a thing is: only what the store
 * holds.
 */

import {
  codeLabel,
  deepLabel,
  entityVal,
  fieldName,
  leaf,
  list,
  pendingVal,
  readStore,
  rec,
  typeName,
  type Val,
} from "@boni/agent";
import { dayToIso, todayIn } from "@boni/calendar";
import {
  ancestors,
  branch,
  type Entity,
  type FieldDef,
  INTEGRITY_ORDER,
  type Integrity,
  join,
  type Label,
  label,
  SENSITIVITY_ORDER,
  type Sensitivity,
  type TypeDef,
} from "@boni/entities";
import { BODY, languageOf, type StoredEntity, type UserStore, wholeOf } from "@boni/store";
import {
  blockDateField,
  blockRows,
  boxOfView,
  buttonDoes,
  type ChartData,
  type ChartSpec,
  type CollectionChart,
  type ControlBlock,
  chartGone,
  collectionChartDay,
  collectionChartFields,
  collectionChartRows,
  computeBlock,
  computeCollectionChart,
  controlsOf,
  type DataBlock,
  type DatabaseFilter,
  type DatabaseView,
  type FilterItem,
  feedOf,
  filterErrors,
  findPart,
  heldValue,
  isFilterGroup,
  markdownToBlocks,
  NOT_CHOSEN,
  type PageBlock,
  ROWS,
  refOf,
  rulesWithValues,
  sortsOf,
} from "@boni/views";
import { taskDoneField } from "./calendarStore.ts";
import { rowUiOf } from "./data.ts";
import { fileFacts } from "./fileActions.ts";
import type { MoneyReads } from "./money/book.ts";
import { pendingFacts } from "./origin.ts";
import { ownViewFrom } from "./ownViews.ts";
import { getPage } from "./pages.ts";
import { automationReader } from "./screenAutomation.ts";
import {
  controlAt,
  isObj,
  MAX_VISIBLE,
  type PointedRef,
  type ScreenRefs,
  screenAt,
} from "./screenRefs.ts";
import { type MoneySource, StoreMoney } from "./v1/storeMoney.ts";

export {
  MAX_POINTED,
  MAX_VISIBLE,
  type PointedRef,
  pointedRef,
  type ScreenRefs,
  screenAt,
  screenRefs,
} from "./screenRefs.ts";

/** The most points of a chart given with a message. */
const MAX_POINTS = 60;
/** The most of a text block given (a page's paragraph; the rest is read with the page). */
const MAX_TEXT = 2000;
/** A saved chart of the first pages (the v1 API's): its spec, and its numbers over the money a source gives. */
export interface SavedChart {
  spec: ChartSpec;
  /** The collection it counts (its id), when it is one of the account's. */
  collection?: string;
  /** It, when it is of one of the collections and not of the money (D-178). */
  of?: CollectionChart;
  over(money: MoneySource): ChartData;
}

/**
 * What a control of the app says, by its action (task 167): the app's own words, one for every control of that action,
 * with their key in its texts (screen.test.ts holds them to those). The app sends the action and never the words
 * (A-21); one that is not here, or whose controls say different things, goes by its action's title.
 */
export const CONTROL_WORDS: Readonly<Record<string, { key: string; es: string; en: string }>> = {
  "entities.create": { key: "db.new", es: "Nuevo", en: "New" },
  "pages.create": { key: "page.new", es: "Nueva página", en: "New page" },
  "screen.filter": { key: "db.filter", es: "Filtro", en: "Filter" },
  "connectors.mail_check": { key: "mail.check", es: "Comprobar ahora", en: "Check now" },
};

/** The text blocks of a page: what they say is the page's own words. */
const TEXT_BLOCKS = new Set([
  "heading",
  "text",
  "bullet",
  "numbered",
  "todo",
  "toggle",
  "quote",
  "callout",
  "code",
]);
const GROUP_TIME: Record<string, string> = { "@day": "day", "@week": "week", "@month": "month" };

/**
 * The screen as the planner gets it: null when nothing on it is worth saying. A record by reference (its id, its
 * collection, its title): the planner reads the rest with `entities.get`, as it may; one of a collection or a row
 * closed or opaque to the models is not on it. A card as `inbox.pending` gives it (`pendingVal`): its title as a
 * reader's words from outside, never what it would write; a question with what it asks, its options and where it
 * comes from, when nothing it read was kept from the models. What was pointed at, in its order: a row and a card as
 * those; a block of a page as what it is (its kind, its title, the collection it shows), what it counts (its
 * measure, its field, its group, its period, its filter, by the keys the planner knows) and its numbers, computed
 * here over the rows the models may read; a paragraph of a note as its words; a node of the map or a step as
 * what it stands for (the automation, the step, the collection, the connector); something closed to the
 * models says only that it is closed. Without pointing: the view of the open collection with its filters, what is in view,
 * what had the focus and what the right panel shows, resolved the same way, leaving out what is closed or gone. And
 * the controls in view (task 167), each by its action's name, its words and what it is in.
 */
export function screenOf(
  store: UserStore,
  refs: ScreenRefs,
  o: {
    mailAccount: string | null;
    /** The collection his mail comes into, by its id: an automation started by a mail reads it. */
    mailType?: string | null;
    today?: string;
    /** The owner's IANA zone: their «hoy» when it is not given, and the day a date-time counts in. */
    zone?: string;
    chart?: (id: string) => SavedChart | null;
    /** A tool's title from the registry («Crear»), for a control of the app. */
    toolTitle?: (tool: string) => string | null;
  } = {
    mailAccount: null,
  },
): Val | null {
  const view = readStore(store, Date.now, o.zone);
  const code = codeLabel("screen");
  const visible = view.schema().types;
  const record = (id: string): Val | null => {
    const s = view.get(id);
    if (!s || s.entity.deleted !== undefined) return null;
    const def = visible[s.entity.type] ?? store.schema().types[s.entity.type];
    const whole = entityVal(s, def);
    // What only code may compute with (an opaque collection's, a closing rule's) is not on the screen (§4.7).
    if (whole.t !== "rec" || deepLabel(whole).noModel) return null;
    const titleKey = def?.fields.find((f) => f.id === def.titleField)?.key;
    const title = titleKey ? whole.fields[titleKey] : undefined;
    return rec(
      {
        id: whole.fields.id as Val,
        type: whole.fields.type as Val,
        ...(title ? { title } : {}),
        // A file of his (a chip he dropped): its type, size, folder and what a reader would get (A-24).
        ...(fileFacts(store, id) ?? {}),
      },
      code,
    );
  };
  const all = [
    ...(refs.pointed ?? []),
    ...(refs.visible ?? []),
    ...(refs.focus ? [refs.focus] : []),
    ...(refs.panel?.ref ? [refs.panel.ref] : []),
  ];
  const wantsFacts =
    refs.inbox.some((c) => c.kind === "proposal") ||
    refs.open?.kind === "proposal" ||
    all.some((p) => p.kind === "proposal");
  const facts = wantsFacts ? new Map(pendingFacts(store, o).map((p) => [p.id, p])) : new Map();
  const card = (id: string): Val | null => {
    const fact = facts.get(id);
    const v = fact ? pendingVal(fact, view) : null;
    return v?.t === "rec" ? rec({ kind: leaf("proposal", code), ...v.fields }, code) : null;
  };
  const reader = screenReader(store, view, visible, code, record, o);
  const question = (id: string): Val | null => {
    const q = store.journal.request(id);
    if (q?.status !== "pending") return null;
    const out: Record<string, Val> = {
      kind: leaf("question", code),
      id: leaf(q.id, code),
      asked: leaf(new Date(q.created).toISOString(), code),
      expires: leaf(new Date(q.expires).toISOString(), code),
    };
    const run = store.journal.run(q.run);
    // An automation's question says which one asks (task 292).
    const asked = reader.automations.asks(q.view, reader.mayHide);
    if (asked?.ref) out.automation = asked.ref;
    // The record that started its run (the mail being read), by reference, as a row.
    const about = run?.input ? record(run.input) : null;
    if (about) out.about = about;
    // What it asks and its options, with the labels they were painted with (a mail's words reach the planner as a
    // handle). Its words were made from what its run read: when that was a collection the models may not read whole
    // (closed, opaque, a rule keeping rows from them), or a record they may not read, it does not say them.
    const kept = !asked?.told;
    const v = q.view as { kind?: unknown; control?: unknown; prompt?: unknown; options?: unknown };
    if (!kept && v?.kind === "ask") {
      const prompt = paintedLeaf(v.prompt);
      if (prompt) out.prompt = prompt;
      // An automation's asks in more ways («Sí o no», a number, a date), each a word of the code's own.
      if (
        v.control === "choice" ||
        v.control === "text" ||
        (asked && typeof v.control === "string")
      )
        out.control = leaf(v.control as string, code);
      const options = (Array.isArray(v.options) ? v.options : []).slice(0, 20).flatMap((x) => {
        const l = paintedLeaf(x);
        return l ? [l] : [];
      });
      if (options.length) out.options = list(options, code);
    }
    return rec(out, code);
  };
  // Something closed to the models says only that it is: Boni can say so, and learns nothing of it. So does what is
  // no longer there (a card decided since it was pointed at, a row or a block deleted), which is another thing to
  // say. Only the app sends these references, never a model: telling the two apart probes nothing.
  const said = (why: Missing): Val => rec({ kind: leaf(why, code) }, code);
  const there = (id: string) => {
    const s = store.get(id);
    return !!s && s.entity.deleted === undefined;
  };
  /** The automation open in the editor: he sees its draft there, and elsewhere what runs. */
  const inEditor = refs.open?.automation;
  const resolve = (p: PointedRef): Val | Missing => {
    if (p.kind === "block") return reader.block(p.page, p.block);
    if (p.kind === "proposal") return card(p.id) ?? (facts.has(p.id) ? "closed" : "gone");
    if (p.kind === "question") return question(p.id) ?? "gone";
    if (p.kind === "part") return reader.part(p.id, p.part, p.n);
    if (p.kind === "collection") return reader.collection(p.id);
    // One of the format of before (an app of before may point at it) is not there any more (AU-152).
    if (p.kind === "flow")
      return (p.automation && reader.automations.automation(p.id, p.id === inEditor)) || "gone";
    if (p.kind === "step")
      return (
        (p.automation &&
          reader.automations.step(p.flow, p.step, p.flow === inEditor, reader.mayHide)) ||
        "gone"
      );
    if (p.kind === "chart") return reader.chart(p.id);
    if (p.kind === "node") return reader.node(p.id);
    const r = record(p.id);
    return r?.t === "rec"
      ? rec({ kind: leaf("row", code), ...r.fields }, code)
      : there(p.id)
        ? "closed"
        : "gone";
  };
  // A block in view, under the focus and holding a control is computed once (A-15).
  const known = new Map<string, Val | Missing>();
  const once = (p: PointedRef): Val | Missing => {
    const k = screenAt(p);
    const v = known.get(k) ?? resolve(p);
    known.set(k, v);
    return v;
  };
  /** With where it is on the screen (`at`), for Boni's screen actions; what is closed or gone has none. */
  const placed = (p: PointedRef): Val | Missing => {
    const v = once(p);
    // A node's id past its code is outside text (an MCP client's name): such a node is said without its place.
    const outside =
      (p.kind === "node" && p.id.split(":").length > 2) ||
      (p.kind === "step" && !reader.automations.placeable(p.flow, p.step));
    return typeof v !== "string" && v.t === "rec" && !outside
      ? rec({ ...v.fields, at: leaf(screenAt(p), code) }, v.label)
      : v;
  };
  /** What is on the screen without pointing: only what the models may see and is there. */
  const quiet = (p: PointedRef): Val | null => {
    const v = placed(p);
    return typeof v === "string" ? null : v;
  };
  const fields: Record<string, Val> = {};
  const open = refs.open;
  if (open) {
    const what: Record<string, Val> = {
      kind: leaf(open.screen ?? open.kind, code),
      ...(open.before ? { before: leaf(true, code) } : {}),
    };
    const def = open.kind === "collection" && open.id ? visible[open.id] : undefined;
    if (def && !def.system) {
      // By the name the models know it by (a collection named from outside, by its id).
      what.collection = leaf(typeName(def), code);
      what.name = leaf(def.name, def.label);
      // The view it shows (its tab, as the account keeps it): its layout, group, order and filters.
      if (reader.open(def.id)) {
        const views = rowUiOf(store, def.id).views;
        const shown = views.find((x) => x.id === open.view) ?? views[0];
        const kept = shown ?? { layout: "table" as const };
        const view = reader.view(def, kept, def.label, shown?.name);
        // What filters it now without being saved in it counts too: he sees those rows and no others. Its words may be
        // a model's (`screen.filter`) and nothing here tells them from his: they are never taken for his (P2).
        const said: Label = { ...code, integrity: "model" };
        const over = open.filter && !filterErrors(open.filter).length ? open.filter : [];
        const now = reader.view(def, { ...kept, filter: over as FilterItem[] }, said);
        const rules = [view, now].flatMap((v) => {
          const f = v.t === "rec" ? v.fields.filter : undefined;
          return f?.t === "list" ? f.items : [];
        });
        what.view =
          view.t === "rec" && rules.length
            ? rec({ ...view.fields, filter: list(rules, code) }, view.label)
            : view;
        if (open.search) what.search = leaf(open.search, said);
      }
    }
    const a = open.automation ? reader.automations.automation(open.automation, true) : null;
    if (a) what.automation = a;
    const ran = open.run ? reader.automations.ran(open.run, reader.mayHide) : null;
    if (ran) what.run = ran;
    if (open.kind === "chart" && open.id) {
      const c = reader.chart(open.id);
      if (typeof c !== "string") what.chart = c;
    }
    const r = (open.kind === "row" || open.kind === "page") && open.id ? record(open.id) : null;
    if (r) what.record = r;
    if (open.kind === "proposal" && open.id) {
      const c = facts.get(open.id);
      const v = c ? pendingVal(c, view) : null;
      if (v) what.proposal = v;
    }
    // What is open and closed to the models says only that something is open.
    fields.open = rec(what, code);
  }
  const cards = refs.inbox.flatMap((c) => {
    const v = c.kind === "question" ? question(c.id) : card(c.id);
    return v?.t === "rec"
      ? [
          rec(
            {
              ...v.fields,
              at: leaf(`${c.kind === "question" ? "question" : "proposal"}:${c.id}`, code),
            },
            v.label,
          ),
        ]
      : [];
  });
  if (cards.length) fields.inbox = list(cards, code);
  const chosen = refs.chosen.flatMap((id) => {
    const r = record(id);
    return r?.t === "rec" ? [rec({ ...r.fields, at: leaf(`row:${id}`, code) }, r.label)] : [];
  });
  if (chosen.length) fields.chosen = list(chosen, code);
  if (refs.pointed?.length)
    fields.pointed = list(
      refs.pointed.map((p) => {
        const v = placed(p);
        return typeof v === "string" ? said(v) : v;
      }),
      code,
    );
  const inView = (refs.visible ?? []).flatMap((p) => {
    const v = quiet(p);
    return v ? [v] : [];
  });
  if (inView.length) fields.visible = list(inView, code);
  const focus = refs.focus ? quiet(refs.focus) : null;
  if (focus) fields.focus = focus;
  if (refs.panel) {
    const shows = refs.panel.ref ? quiet(refs.panel.ref) : null;
    fields.panel = rec({ kind: leaf(refs.panel.kind, code), ...(shows ? { shows } : {}) }, code);
  }
  const english = languageOf(store) === "en";
  const press = (refs.controls ?? []).flatMap((c) => {
    // Only an action of the list, and nothing of what the models may not see or is no longer there.
    const title = o.toolTitle?.(c.action);
    const on = c.on ? once(c.on) : null;
    if (!title || typeof on === "string") return [];
    const words = CONTROL_WORDS[c.action];
    return [
      rec(
        {
          name: leaf(words ? (english ? words.en : words.es) : title, code),
          action: leaf(c.action, code),
          ...(on?.t === "rec" ? { on: rec(briefly(on.fields), on.label) } : {}),
          at: leaf(controlAt(c), code),
        },
        code,
      ),
    ];
  });
  // An app that says them and has none in view says so (an empty list): another thing than one that does not say.
  if (press.length || (refs.controls && Object.keys(fields).length)) {
    fields.controls = list(press, code);
    if (refs.controlsLeft) fields.more_controls = leaf(refs.controlsLeft, code);
  }
  return Object.keys(fields).length ? rec(fields, code) : null;
}

/** What a control is in, by its kind, its names and its collection: its numbers are given once, where it is in view. */
const briefly = (f: Readonly<Record<string, Val>>): Record<string, Val> =>
  Object.fromEntries(
    ["kind", "id", "name", "title", "collection"].flatMap((k) => (f[k] ? [[k, f[k]]] : [])),
  );

/**
 * Whether a block uses a field that `store`, as whoever asks has it, is without (`access.as`, docs/datos.md §6.6): with
 * that condition or that sum left out its numbers would be others, so it gives none.
 */
function namesKept(store: UserStore, page: string, block: string): boolean {
  const whole = wholeOf(store);
  if (whole === store) return false;
  const text = JSON.stringify(
    getPage(store, page)?.spec.blocks.find((b) => b.id === block) ?? null,
  );
  const seen = store.schema().types;
  return Object.values(whole.schema().types).some(
    (t) =>
      text.includes(`"${t.id}"`) &&
      t.fields.some(
        (f) => text.includes(`"${f.id}"`) && !seen[t.id]?.fields.some((x) => x.id === f.id),
      ),
  );
}

/**
 * One block of a page as the screen gives it (`pages.figures`, a page's chat, D-61): what it is and its numbers,
 * computed now with the page's values as they are saved, over the rows the models may read; null when it is closed
 * to them or gone.
 */
export function blockFigures(
  store: UserStore,
  page: string,
  block: string,
  o: { today?: string; zone: string },
): Val | null {
  if (namesKept(store, page, block)) return null;
  const s = screenOf(
    store,
    { open: null, inbox: [], chosen: [], pointed: [{ kind: "block", page, block }] },
    { mailAccount: null, ...o },
  );
  const pointed = s?.t === "rec" ? s.fields.pointed : undefined;
  const v = pointed?.t === "list" ? pointed.items[0] : undefined;
  if (v?.t !== "rec") return null;
  const kind = v.fields.kind;
  return kind?.t === "v" && (kind.value === "closed" || kind.value === "gone") ? null : v;
}

/**
 * A page that need not be open (`pages.read`), as the screen would give it: its name and its blocks from one on, at most
 * `max` of them, `more` how many are left and `next` where they go on. What a block closed to the models is, is
 * not said. Null when the page is closed to them or is not there.
 */
export function pageRead(
  store: UserStore,
  page: string,
  from: number,
  o: Omit<Parameters<typeof screenOf>[2] & object, "mailAccount">,
  /** How many of its blocks. */
  max = MAX_VISIBLE,
): Val | null {
  const whole = getPage(store, page);
  if (!whole) return null;
  const code = codeLabel("screen");
  const s = screenOf(
    store,
    {
      open: { kind: "page", id: page },
      inbox: [],
      chosen: [],
      visible: whole.spec.blocks.map((b) => ({ kind: "block" as const, page, block: b.id })),
    },
    { mailAccount: null, ...o },
  );
  const open = s?.t === "rec" ? s.fields.open : undefined;
  const record = open?.t === "rec" ? open.fields.record : undefined;
  if (s?.t !== "rec" || record?.t !== "rec") return null;
  // Counted among those it may read: a gap in the count would say that there is a closed one, and where.
  const all = s.fields.visible?.t === "list" ? s.fields.visible.items : [];
  const blocks = all.slice(from, from + max).map((v) => placed(v, whole.spec.blocks, all));
  const next = from + blocks.length;
  const more = all.length - next;
  return rec(
    {
      id: record.fields.id as Val,
      type: record.fields.type as Val,
      ...(record.fields.title ? { title: record.fields.title } : {}),
      blocks: list(blocks, code),
      ...(more > 0 ? { more: leaf(more, code), next: leaf(next + 1, code) } : {}),
    },
    code,
  );
}

/**
 * A block with its place among the ones that are said: in a row of columns, how wide it is (of 12) and which are beside it
 * there. One on its own, the whole width, says nothing (D-170).
 */
function placed(v: Val, blocks: readonly PageBlock[], all: readonly Val[]): Val {
  const idOf = (x: Val) =>
    x.t === "rec" && x.fields.block?.t === "v" ? x.fields.block.value : null;
  const at = blocks.find((b) => b.id === idOf(v))?.at;
  if (!at || v.t !== "rec") return v;
  const code = codeLabel("screen");
  const said = new Set(all.map(idOf));
  const row = blocks.filter((b) => b.at?.row === at.row);
  // With a block closed to the models among them, the width would tell that something is there.
  if (row.some((b) => !said.has(b.id))) return v;
  const beside = row.filter((b) => b.at?.col !== at.col);
  return rec(
    {
      ...v.fields,
      width: leaf(at.w, code),
      ...(beside.length
        ? {
            beside: list(
              beside.map((b) => leaf(b.id, code)),
              code,
            ),
          }
        : {}),
    },
    v.label,
  );
}

/** A value the app was painted (a question's words) back as a value with its label; null for anything else. */
function paintedLeaf(p: unknown): Val | null {
  if (!isObj(p) || p.t !== "v") return null;
  const value = p.value;
  if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean")
    return null;
  // What it says it is, never better: an unknown integrity is from outside.
  const integrity = INTEGRITY_ORDER.includes(p.integrity as Integrity)
    ? (p.integrity as Integrity)
    : "external";
  const sensitivity = SENSITIVITY_ORDER.includes(p.sensitivity as Sensitivity)
    ? (p.sensitivity as Sensitivity)
    : "sensitive";
  return leaf(
    typeof value === "string" ? value.slice(0, MAX_TEXT) : value,
    label(integrity, sensitivity, [{ kind: "code", id: "inbox" }]),
  );
}

type ReadView = ReturnType<typeof readStore>;
type Types = Readonly<Record<string, TypeDef>>;
/** Why something pointed at is not on the screen: the models may not see it, or it is no longer there. */
type Missing = "closed" | "gone";

/** What a chart's numbers are, to tell whether two of them say the same. */
const numbersOf = (d: ChartData) =>
  JSON.stringify([d.unit, d.total, d.series.map((x) => x.points.map((p) => [p.key, p.value]))]);

/** The label of everything read, joined a few at a time: a collection has thousands of rows. */
function joined(first: Label, rest: readonly Label[]): Label {
  let out = first;
  for (let i = 0; i < rest.length; i += 1000) out = join(out, ...rest.slice(i, i + 1000));
  return out;
}

/**
 * What the screen's references are, as the planner gets them; «closed» when the models may not see it (its page or
 * its collection closed or opaque to them), «gone» when it is no longer there. A block of a page; a chart of the
 * first pages; a view of a collection; a paragraph of a note; a collection and the other
 * nodes of the map. A collection's rows are read once for all the blocks of a message (A-15: his thousands of
 * records, never once per block).
 */
function screenReader(
  store: UserStore,
  view: ReadView,
  visible: Types,
  code: Label,
  record: (id: string) => Val | null,
  o: {
    mailType?: string | null;
    today?: string;
    zone?: string;
    chart?: (id: string) => SavedChart | null;
  },
) {
  const zone = o.zone ?? "Europe/Madrid";
  const today = o.today ?? dayToIso(todayIn(zone));
  const levels = store.aiAccess();
  /** A record's title as the models may read it (a page's value, a filter by a relation), or none. */
  const recordTitle = (id: string): Val | undefined => {
    const r = record(id);
    return r?.t === "rec" ? r.fields.title : undefined;
  };
  /** A collection the models read whole values of: there, not Boni's own, and neither closed nor opaque. */
  const open = (id: string): TypeDef | null => {
    const def = visible[id];
    return def && !def.system && !def.archived && (levels[id] ?? "visible") === "visible"
      ? def
      : null;
  };
  /** A row a model may read (an opaque one, a collection's or a rule's, is only for code: not on the screen). */
  const readable = (s: StoredEntity) => !Object.values(s.labels).some((l) => l.noModel);
  const rowsCache = new Map<string, StoredEntity[]>();
  const rowsOf = (type: string): StoredEntity[] => {
    let rows = rowsCache.get(type);
    if (!rows) {
      // A collection's numbers count her daughters' records too (docs/clases.md §2.3), those the models may read.
      rows = view.list(type, { deep: true }).filter(readable);
      rowsCache.set(type, rows);
    }
    return rows;
  };
  const pages = new Map<string, { blocks: PageBlock[]; by: Label } | Missing>();
  const pageOf = (id: string) => {
    let page = pages.get(id);
    if (!page) {
      const whole = getPage(store, id);
      const s = whole ? view.get(id) : null;
      // Who wrote the page says who wrote its blocks' words.
      page = !whole
        ? "gone"
        : s && readable(s)
          ? { blocks: whole.spec.blocks, by: joined(code, Object.values(s.labels)) }
          : "closed";
      pages.set(id, page);
    }
    return page;
  };
  /**
   * Whether a collection may keep rows from the models: a rule on its branch, or a collection inside it with a
   * level of its own. Without either, what the models read of it is all of it, and it is not read again to check.
   */
  const rules = store.aiRules();
  const schema = store.schema();
  const mayHide = (id: string) => {
    const line = new Set([id, ...ancestors(schema, id), ...branch(schema, id)]);
    return (
      rules.some((r) => line.has(r.type)) ||
      branch(schema, id).some((x) => (levels[x] ?? "visible") !== "visible")
    );
  };
  const key = (def: TypeDef, id: string | undefined): FieldDef | undefined =>
    id ? def.fields.find((f) => f.id === id && !f.archived) : undefined;

  /** A chart's numbers as the planner may use them: its total, and its points as names and values, in their order. */
  const figures = (data: ChartData, l: Label): Record<string, Val> => {
    // A currency column may hold any text: only what reads as a unit is code's, never what somebody wrote there.
    const unit = /^(|min|[A-Z]{3})$/.test(data.unit) ? data.unit : "?";
    const out: Record<string, Val> = { unit: leaf(unit, code) };
    // What it says under its name: the days it counts, in words («octubre 2026»).
    if (data.subtitle) out.span = leaf(data.subtitle, l);
    if (data.total !== null) out.total = leaf(data.total, l);
    if (data.previous_total !== null) out.previous_total = leaf(data.previous_total, l);
    const series = data.kind === "number" ? [] : data.series;
    const first = series[0];
    if (!first) return out;
    out.labels = list(
      first.points.slice(0, MAX_POINTS).map((p) => leaf(p.label, l)),
      l,
    );
    const values = (s: (typeof series)[number]) =>
      list(
        s.points.slice(0, MAX_POINTS).map((p) => leaf(p.value, l)),
        l,
      );
    if (series.length === 1) out.values = values(first);
    else
      out.series = list(
        series.map((s) => rec({ name: leaf(s.name, l), values: values(s) }, l)),
        l,
      );
    if (first.points.length > MAX_POINTS) out.more = leaf(first.points.length - MAX_POINTS, code);
    return out;
  };

  /** A number, a bar list or a chart over a collection: what it counts, and its numbers. */
  const dataBlock = (
    b: DataBlock,
    by: Label,
    controls: readonly ControlBlock[] = [],
  ): Record<string, Val> | null => {
    const def = open(b.collection);
    if (!def) return null;
    // As the engine reads it (`blockChartSpec`): a sum or an average needs its field, else it counts.
    const of = key(def, b.measure && b.measure !== "count" ? b.field : undefined);
    // A page's values (D-59): what the controls it names hold now, as the server computes it.
    const held = (v: string | undefined) => {
      const ref = refOf(v);
      if (!ref) return v;
      const x = heldValue(controls.find((c) => c.id === ref));
      return x === undefined ? undefined : String(x);
    };
    const filterValue = held(b.filterValue);
    const period = refOf(b.period) ? (held(b.period) ?? "all") : (b.period ?? "all");
    const out: Record<string, Val> = {
      collection: leaf(typeName(def), code),
      measure: leaf(of ? (b.measure ?? "count") : "count", code),
      period: leaf(period, refOf(b.period) ? by : code),
    };
    if (of) out.field = leaf(fieldName(of), code);
    const group = b.type === "number" ? undefined : b.groupBy;
    const groupField = key(def, group);
    if (group && GROUP_TIME[group]) out.group = leaf(GROUP_TIME[group], code);
    else if (groupField) out.group = leaf(fieldName(groupField), code);
    const dateField = key(def, blockDateField(b, def, visible));
    if (dateField) out.date = leaf(fieldName(dateField), code);
    const filterField = key(def, filterValue ? b.filterField : undefined);
    if (filterField) {
      const option = filterField.options?.find((x) => x.id === filterValue);
      out.filter = rec(
        {
          field: leaf(fieldName(filterField), code),
          equals: option
            ? leaf(option.name, option.label)
            : filterField.type === "relation"
              ? (recordTitle(filterValue ?? "") ?? leaf("", code))
              : leaf(filterValue ?? "", by),
        },
        code,
      );
    }
    const used = [dateField, of, groupField, filterField].filter((f): f is FieldDef => !!f);
    const on = { today, zone, controls };
    return {
      ...out,
      ...counted(def, used, {
        numbers: (rows, titleOf) => {
          const r = computeBlock(b, visible, () => rows, {
            ...on,
            ...(titleOf ? { titleOf } : {}),
          });
          return "data" in r ? r.data : null;
        },
        // How many rows its numbers are, as its rows' list counts them (D-08, `blockRows`).
        rows: (rows) => {
          const r = blockRows(b, visible, () => rows, on);
          return "rows" in r ? r.rows.length : null;
        },
      }),
    };
  };

  /** What a figure or a chart over a collection comes to with the rows the models may read; nothing when it cannot be made. */
  const counted = (
    def: TypeDef,
    used: readonly FieldDef[],
    make: {
      numbers: (rows: Entity[], titleOf?: (id: string) => string) => ChartData | null;
      rows: (rows: Entity[]) => number | null;
    },
  ): Record<string, Val> => {
    // The label of its numbers: every value they were computed from (each row's fields it reads, the names of its
    // groups), as `entities.aggregate` labels a sum.
    const read: Label[] = [def.label, ...used.map((f) => f.label)];
    for (const f of used) for (const x of f.options ?? []) read.push(x.label);
    const rows = rowsOf(def.id);
    for (const s of rows)
      for (const f of used) {
        const l = s.labels[f.id];
        if (l) read.push(l);
      }
    const titleOf = (id: string) => {
      const s = view.get(id);
      const t = s && readable(s) ? visible[s.entity.type] : undefined;
      if (!s || !t) return "";
      const l = s.labels[t.titleField];
      if (l) read.push(l);
      return String(s.entity.values[t.titleField] ?? "");
    };
    const seen = rows.map((s) => s.entity);
    const data = make.numbers(seen, titleOf);
    if (!data) return {};
    const out = figures(data, joined(code, read));
    // «en 14 movimientos» comes from the code, like the figure (§4.6 point 7).
    const n = make.rows(seen);
    if (n !== null) out.count = leaf(n, joined(code, read));
    // Rows the models may not read are not in its numbers. When that makes them other than the ones on the owner's
    // screen, it says so (`partial`), so Boni does not give a total he does not see; never how many, nor which.
    if (mayHide(def.id)) {
      const all = store.list(def.id, { deep: true });
      const whole = all.length === rows.length ? null : make.numbers(all.map((s) => s.entity));
      if (whole && numbersOf(whole) !== numbersOf(data)) out.partial = leaf(true, code);
    }
    return out;
  };

  /** What a rule of a saved chart asks for, as the models may read it. */
  const ruleOf = (field: Val, op: string, values: Val | null) =>
    rec({ field, op: leaf(op, code), ...(values ? { values } : {}) }, code);

  /** A saved chart of one of his collections (D-178): as a block of that collection, with what it filters and splits by. */
  const chartOfCollection = (spec: CollectionChart, by: Label): Record<string, Val> | Missing => {
    const def = open(spec.collection);
    if (!def) return store.schema().types[spec.collection] ? "closed" : "gone";
    const title = { title: leaf(spec.title, by) };
    // One that names what is not there says nothing more: as its card, which says that it cannot be made.
    if (chartGone(spec, visible)) return { ...title, collection: leaf(typeName(def), code) };
    const [fn = ROWS, ofId] = (spec.measure ?? ROWS).split(":");
    const of = key(def, ofId);
    const axis = (d: ChartSpec["x"]) => {
      if (!d) return null;
      const f = key(def, d.field);
      return d.field === "date"
        ? leaf(d.granularity ?? "month", code)
        : f
          ? leaf(fieldName(f), code)
          : null;
    };
    const day = key(def, collectionChartDay(spec, visible));
    const [group, split] = [axis(spec.x), axis(spec.split)];
    const out: Record<string, Val> = {
      ...title,
      collection: leaf(typeName(def), code),
      measure: leaf(fn === ROWS ? "count" : fn, code),
      period: leaf(spec.period.kind, code),
      ...(of ? { field: leaf(fieldName(of), code) } : {}),
      ...(spec.period.months ? { months: leaf(spec.period.months, code) } : {}),
      ...(spec.period.days ? { days: leaf(spec.period.days, code) } : {}),
      ...(group ? { group } : {}),
      ...(split ? { split } : {}),
      ...(day ? { date: leaf(fieldName(day), code) } : {}),
    };
    const rules = (spec.filters ?? []).map((r) => {
      const f = key(def, r.field);
      const said = (v: string | number): Val => {
        const option = f?.options?.find((x) => x.id === v);
        if (option) return leaf(option.name, option.label);
        return f?.type === "relation" ? (recordTitle(String(v)) ?? leaf("", code)) : leaf(v, by);
      };
      return ruleOf(
        leaf(f ? fieldName(f) : r.field, code),
        r.op,
        r.values?.length ? list(r.values.map(said), code) : null,
      );
    });
    if (rules.length) out.filter = list(rules, code);
    const used = collectionChartFields(spec, visible).flatMap((id) => key(def, id) ?? []);
    const on = { today, zone };
    return {
      ...out,
      ...counted(def, used, {
        numbers: (rows, titleOf) => {
          try {
            return computeCollectionChart(spec, visible, rows, {
              ...on,
              ...(titleOf ? { titleOf } : {}),
            });
          } catch {
            return null;
          }
        },
        rows: (rows) => collectionChartRows(spec, visible, rows, on).length,
      }),
    };
  };

  /**
   * The money as the models may read it, with the label of every row it gave. `shut` once it asked for a collection
   * they may not read: its numbers would be others than the ones the owner sees, so there are none.
   */
  const moneyAsSeen = () => {
    const read: Label[] = [];
    let shut = false;
    /** A row the money asked for was kept from it (a rule's, a record of a closed collection it names). */
    let held = false;
    /** A category in the trash was read: the models get its kind, not its name, so a filter by its name misses it. */
    let unsaid = false;
    const seen = (s: StoredEntity | null): StoredEntity | null => {
      if (!s || !readable(s)) return null;
      for (const l of Object.values(s.labels)) read.push(l);
      return s;
    };
    const listOf = (type: string) => {
      if (!open(type)) {
        shut = true;
        return [];
      }
      const rows = view.list(type).flatMap((s) => (seen(s) ? [s] : []));
      if (mayHide(type) && rows.length !== store.count(type)) held = true;
      return rows;
    };
    const reads: MoneyReads = {
      // The whole schema: what the money needs is asked for by name, and refused here when it is closed.
      schema: () => store.schema(),
      setting: (key) => store.setting(key),
      get: (id) => {
        const s = view.get(id);
        const got = s && open(s.entity.type) ? seen(s) : null;
        if (!got && store.get(id)) held = true;
        if (got?.entity.deleted !== undefined) unsaid = true;
        return got;
      },
      list: (type) => listOf(type),
      entities: (type) => listOf(type).map((s) => s.entity),
    };
    return {
      money: new StoreMoney(reads),
      label: () => joined(code, read),
      shut: () => shut,
      held: () => held,
      unsaid: () => unsaid,
    };
  };

  /** A chart of the first pages: what its spec says it counts, and its numbers over the money the models may read. */
  const savedChart = (id: string, by: Label): Record<string, Val> | Missing => {
    const chart = o.chart?.(id);
    if (!chart) return "gone";
    const spec = chart.spec;
    if (chart.of) return chartOfCollection(chart.of, by);
    const { money, label, shut, held, unsaid } = moneyAsSeen();
    let data: ChartData | null = null;
    try {
      data = chart.over(money);
    } catch {
      // Its numbers cannot be made (the money is not in Boni, a spec the engine refuses): what it is, without them.
    }
    // A collection it counts is closed to the models: as any block of a closed collection, it is not on the screen.
    if (shut()) return "closed";
    const out: Record<string, Val> = {
      title: leaf(spec.title, by),
      measure: leaf(spec.measure ?? "", code),
      period: leaf(spec.period.kind, code),
    };
    // The collection it counts, to look further with the tools.
    const counted = chart.collection ? open(chart.collection) : null;
    if (counted) out.collection = leaf(typeName(counted), code);
    if (spec.period.months) out.months = leaf(spec.period.months, code);
    if (spec.period.days) out.days = leaf(spec.period.days, code);
    if (spec.x?.field)
      out.group = leaf(
        spec.x.field === "date" ? (spec.x.granularity ?? "date") : spec.x.field,
        code,
      );
    if (spec.split?.field) out.split = leaf(spec.split.field, code);
    // What its filter names (a category, a person) may be a row kept from the models: said only when none was.
    const rules = (spec.filters ?? []).map((r) =>
      ruleOf(
        leaf(r.field, code),
        r.op,
        r.values && !held()
          ? list(
              r.values.map((x) => {
                // A record by its title, which has its own label: it may be words of a mail.
                const title = money.title(String(x));
                return title === null ? leaf(x, by) : leaf(title, joined(by, [label()]));
              }),
              by,
            )
          : null,
      ),
    );
    if (rules.length) out.filter = list(rules, code);
    if (!data) return out;
    Object.assign(out, figures(data, label()));
    // As a data block: when what is kept from the models makes its numbers other than the owner's, it says so.
    if (held() || unsaid()) {
      try {
        if (numbersOf(chart.over(new StoreMoney(store))) !== numbersOf(data))
          out.partial = leaf(true, code);
      } catch {
        // The owner's own cannot be made either: nothing to compare with.
      }
    }
    return out;
  };

  const viewOf = (def: TypeDef, v: DatabaseView, by: Label, name?: string): Val => {
    const out: Record<string, Val> = { layout: leaf(v.layout, code) };
    // A tab is called as the view it draws with, or did before its layout was another: one the models are not told of is
    // not named either.
    const own = v.own ? view.get(v.own.view) : null;
    if (name && (own || !v.own)) out.name = leaf(name, by);
    const group = key(def, v.group);
    if (group) out.group = leaf(fieldName(group), code);
    // The box a list ticks to mark a row done (D-168).
    const box = key(def, boxOfView(v, taskDoneField(store, def.id)?.id) ?? undefined);
    if (box) out.box = leaf(fieldName(box), code);
    // What it sorts by, and in `more` what breaks its ties (a column that is gone says nothing).
    const [sort, ...ties] = sortsOf(v).flatMap((s) => {
      const f = key(def, s.field);
      return f ? [{ field: leaf(fieldName(f), code), desc: leaf(!!s.desc, code) }] : [];
    });
    if (sort)
      out.sort = rec(
        {
          ...sort,
          ...(ties.length
            ? {
                more: list(
                  ties.map((x) => rec(x, code)),
                  code,
                ),
              }
            : {}),
        },
        code,
      );
    // A rule as its field's name, its op and its value; an advanced filter (task 75) as its join and its rules.
    const ruleVal = (r: DatabaseFilter): Val[] => {
      const f = key(def, r.field);
      if (!f) return [];
      const value = (r as { value?: unknown }).value;
      const option = typeof value === "string" ? f.options?.find((x) => x.id === value) : undefined;
      return [
        rec(
          {
            field: leaf(fieldName(f), code),
            op: leaf(String(r.op), code),
            ...(option
              ? { value: leaf(option.name, option.label) }
              : typeof value === "string" || typeof value === "number" || typeof value === "boolean"
                ? { value: leaf(value, by) }
                : {}),
          },
          code,
        ),
      ];
    };
    const rules = (v.filter ?? []).flatMap((x): Val[] => {
      if (!isFilterGroup(x)) return ruleVal(x);
      const inner = x.rules.flatMap(ruleVal);
      return inner.length
        ? [rec({ join: leaf(x.join, code), rules: list(inner, code) }, code)]
        : [];
    });
    if (rules.length) out.filter = list(rules, code);
    // One of his views (docs/vistas.md): which, and the column of each slot, those he may read.
    const drawn =
      v.layout === "own" && own && own.entity.deleted === undefined
        ? ownViewFrom(own.entity)
        : null;
    if (v.own && drawn)
      out.own = rec(
        {
          view: leaf(drawn.name, own?.labels.f_name ?? by),
          slots: rec(
            Object.fromEntries(
              Object.entries(v.own.slots).flatMap(([slot, id]) => {
                const f = key(def, id);
                return f ? [[slot, leaf(fieldName(f), code)]] : [];
              }),
            ),
            code,
          ),
        },
        code,
      );
    return rec(out, code);
  };

  const block = (pageId: string, blockId: string): Val | Missing => {
    const page = pageOf(pageId);
    if (typeof page === "string") return page;
    const b = page.blocks.find((x) => x.id === blockId);
    if (!b) return "gone";
    const by = page.by;
    const said = (kind: string, more: Record<string, Val> = {}): Val =>
      rec(
        { kind: leaf(kind, code), page: leaf(pageId, code), block: leaf(blockId, code), ...more },
        code,
      );
    const controls = controlsOf(page.blocks);
    // What it shows comes from an automation (AU-135): not its collection's numbers, which are not on the screen.
    if (feedOf(b)) {
      // Nor is it there when the collection it is over is closed to them (D-170).
      const over = b.type === "database" ? b.source : "collection" in b ? b.collection : undefined;
      if (over && over !== NOT_CHOSEN && !open(over)) return "closed";
      return said(b.type === "graph" ? "chart" : b.type === "database" ? "view" : b.type, {
        title: leaf("title" in b ? (b.title ?? "") : "", by),
        from: leaf("automation", code),
      });
    }
    if (b.type === "number" || b.type === "bars" || b.type === "graph") {
      // One just added, that counts nothing yet: it is there, for its collection to be chosen (D-170).
      if (b.collection === NOT_CHOSEN)
        return said(b.type === "graph" ? "chart" : b.type, { title: leaf(b.title ?? "", by) });
      const more = dataBlock(b, by, controls);
      return more
        ? said(b.type === "graph" ? "chart" : b.type, { title: leaf(b.title ?? "", by), ...more })
        : "closed";
    }
    if (b.type === "chart") {
      const more = savedChart(b.chart, by);
      return typeof more === "string" ? more : said("chart", more);
    }
    if (b.type === "database") {
      const def = open(b.source);
      return def
        ? said("view", {
            collection: leaf(typeName(def), code),
            name: leaf(def.name, def.label),
            // Its rules with the page's values in them (D-59).
            view: viewOf(
              def,
              { ...b.view, filter: rulesWithValues(b.view.filter ?? [], controls) },
              by,
            ),
          })
        : "closed";
    }
    if (b.type === "control") {
      // A page's value: its name, its kind, and what it holds now as the owner sees it (an option's or a record's name).
      const v = heldValue(b);
      const over = b.collection ? open(b.collection) : null;
      // As any block over a collection closed to them, it is not there (D-170); one just added has none chosen yet.
      if (b.collection && !over && b.collection !== NOT_CHOSEN) return "closed";
      const f = over ? key(over, b.field) : undefined;
      const option = f?.options?.find((x) => x.id === v);
      const shown =
        v === undefined || (b.collection && !over)
          ? undefined
          : option
            ? leaf(option.name, option.label)
            : f?.type === "relation"
              ? recordTitle(String(v))
              : leaf(v, by);
      return said("control", {
        name: leaf(b.name, by),
        type: leaf(b.kind, code),
        ...(shown ? { value: shown } : {}),
      });
    }
    if (TEXT_BLOCKS.has(b.type) && "text" in b)
      return said("text", { text: leaf(b.text.slice(0, MAX_TEXT), by) });
    if (b.type === "action") {
      // One over a collection closed to them is not said: its name would tell what is in there (D-170).
      const over = b.collection ? open(b.collection) : null;
      if (b.collection && !over) return "closed";
      return said("button", {
        title: leaf(b.label, by),
        does: leaf(b.action ?? buttonDoes(b), code),
        ...(over ? { collection: leaf(typeName(over), code) } : {}),
      });
    }
    if (b.type === "link")
      return said("link", { title: leaf(b.title ?? "", by), to: leaf(b.to, by) });
    if (b.type === "page" || b.type === "file") {
      const id = b.type === "page" ? b.page : b.file;
      const r = record(id);
      if (r) return said(b.type, { record: r });
      const s = store.get(id);
      return s && s.entity.deleted === undefined ? "closed" : "gone";
    }
    // A line, or a kind of block that says nothing of its own.
    return said(b.type === "divider" ? "line" : "block");
  };

  /** A chart on its own screen: as a chart block of a page says it. */
  const charts = label("own", "personal", [{ kind: "code", id: "charts" }]);
  const chart = (id: string): Val | Missing => {
    const more = savedChart(id, charts);
    return typeof more === "string"
      ? more
      : rec({ kind: leaf("chart", code), id: leaf(id, code), ...more }, code);
  };

  /** A paragraph of a note's text, found again by its words in the text the store keeps (`@boni/views` partKey). */
  const part = (id: string, key: string, n: number): Val | Missing => {
    const r = record(id);
    const s = r ? view.get(id) : null;
    if (!r || !s) {
      const x = store.get(id);
      return x && x.entity.deleted === undefined ? "closed" : "gone";
    }
    const text = findPart(markdownToBlocks(String(s.entity.body ?? "")), key, n);
    if (text === null) return "gone";
    return rec(
      {
        kind: leaf("text", code),
        record: r,
        text: leaf(text.slice(0, MAX_TEXT), s.labels[BODY] ?? codeLabel("store")),
      },
      code,
    );
  };

  /** A collection (the sidebar's tree, a node of the map): by the key and the name the models know it by. */
  const collection = (id: string): Val | Missing => {
    const def = visible[id];
    if (!def) return store.schema().types[id] ? "closed" : "gone";
    if (def.system)
      return rec(
        { kind: leaf("collection", code), name: leaf(def.name, code), boni: leaf(true, code) },
        code,
      );
    if (!open(id)) return "closed";
    return rec(
      {
        kind: leaf("collection", code),
        collection: leaf(typeName(def), code),
        name: leaf(def.name, def.label),
      },
      code,
    );
  };

  /** A node of the map that is none of the account's records: what it is (a connector, a piece of Boni, someone). */
  const KIND: Record<string, string> = {
    conn: "connector",
    boni: "boni",
    actor: "actor",
    dev: "devices",
  };
  // Only what it is, by its kind and its code («mail», «inbox», «mcp»): a third part (an MCP client's name) is
  // outside text the app copied into the id, never said as the code's.
  const node = (id: string): Val | Missing => {
    const [first, what] = id.split(":");
    const kind = KIND[first ?? ""];
    if (!kind) return "gone";
    return rec(
      {
        kind: leaf(kind, code),
        node: leaf(what ? `${first}:${what}` : (first ?? ""), code),
        ...(what ? { code: leaf(what, code) } : {}),
      },
      code,
    );
  };

  const automations = automationReader(store, open, o.mailType ?? null);
  return {
    block,
    chart,
    part,
    collection,
    automations,
    node,
    view: viewOf,
    open,
    mayHide,
  };
}

/**
 * A file of his as the answer to a question with a file (docs/conversacion.md §3.4): the record the screen gives a
 * row he chose, its place (`at`) with it, so `files.read` reads it as it reads a chip he dropped; null when the row
 * is not one of his files, or the models may not see it.
 */
export function fileOnScreen(store: UserStore, id: string): Val | null {
  if (!fileFacts(store, id)) return null;
  const v = screenOf(store, { open: null, inbox: [], chosen: [id] });
  const chosen = v?.t === "rec" ? v.fields.chosen : undefined;
  return chosen?.t === "list" ? (chosen.items[0] ?? null) : null;
}
