/**
 * The editor's own state (docs/automatizaciones.md §5.7): the draft, where the boxes are, what is selected, what is
 * open, the history that Deshacer walks, what is owed to the server and what the last test gave each step. Pure
 * functions from a state to the next one; the component keeps one and calls the client (client.ts) for what `owed`
 * says. Nothing here knows React, the canvas library or the server.
 *
 * What changes the draft comes from edit.ts (the graph) and panel.ts (a step's rows); every such change goes
 * through `change`, which is what makes it undoable and owed to the server (AU-62, AU-68).
 */
import {
  type Arrow,
  type Automation,
  type Cell,
  DRAFT_MAX,
  diffAutomations,
  FORMAT,
  isSame,
  type Problem,
  type RunLimit,
  type Step,
} from "@boni/automations";
import type { Opened, Pin, Place, StepTest, TestAnswer, TestRequest } from "./client.ts";
import type { NewDraft } from "./newDraft.ts";
import { type Places, placeFor, withPlaces } from "./places.ts";
import { allowed } from "./web.ts";

/**
 * Where a new step will go: the four ways of AU-65. Its box is placed once, as it is added (`placeFor` of
 * places.ts, or the point of the right click), and that place is owed to the server like one the owner dropped (AU-05).
 */
export type AddAt =
  /** The «+» of the top: connected to nothing. */
  | { from: "top" }
  /** The «+» of an output with no arrow, or dragging from it: the new step hangs from it. */
  | { from: "output"; step: string; output: string }
  /** The «+» of a selected arrow: the new step goes between its two ends. */
  | { from: "arrow"; arrow: Arrow }
  /** Right click on the canvas: connected to nothing, placed there. */
  | { from: "canvas"; x: number; y: number };

/** What Deshacer brings back: the draft and the boxes (moving and «Ordenar» are undone too, AU-05). */
export interface Snapshot {
  draft: Automation;
  places: Record<string, { x: number; y: number }>;
}

/** How long the editor waits after a change before keeping the draft (one request per pause, not per keystroke). */
export const DRAFT_PAUSE_MS = 800;
/** After a failed keep, when it tries again: twice as long each time, up to a minute. */
export const draftRetryMs = (failures: number) => Math.min(60_000, 2_000 * 2 ** failures);

/**
 * «Guardado» in the header (AU-62), each a key of i18n.ts. `clash`: the server has a draft this editor has not seen
 * (another tab or device saved it), so nothing of here is sent until the owner chooses («Recargar», «Sobrescribir»).
 * `gone`: it was deleted meanwhile, so the server keeps no draft of it until it is restored («Restaurar»).
 */
export type SaveState = "saving" | "saved" | "failed" | "clash" | "gone";

/** The one line of «Registro» (AU-64), as data: words.ts says it. */
export type LogLine =
  | { kind: "untested" }
  | { kind: "problems"; count: number; first: string }
  /** It reached a «Preguntar» (AU-203): «Última prueba hace 1 min · esperando respuesta», its panel asks. */
  | { kind: "waiting"; at: number; step: string }
  | { kind: "tested"; at: number; ok: true; steps: number; ms: number; wouldWrite: number }
  | { kind: "tested"; at: number; ok: false; failedAt: string; steps: number; ms: number };

export interface EditorState extends Snapshot {
  /** Null on an empty canvas: the automation exists from its first step (AU-61). */
  id: string | null;
  rev: number;
  /** Steps selected, by id, and the selected arrow. Never both. */
  selected: string[];
  arrow: Arrow | null;
  /** The step whose view is open (AU-70). */
  open: string | null;
  /** The panel «Añadir un paso» and where its step will go; null when closed. */
  adding: AddAt | null;
  /** Since the editor opened; never kept between sessions (AU-68). */
  past: Snapshot[];
  future: Snapshot[];
  /** What the server does not have yet: the draft, and the steps whose box moved. */
  owed: { draft: boolean; places: string[] };
  save: SaveState;
  /** The `rev` the server has while `save` is `clash`: what «Sobrescribir» saves over. */
  theirs: number | null;
  tests: Record<string, StepTest>;
  tested: Record<string, Record<string, Cell>>;
  /** A test is running: the whole automation (`step` null) or one step (AU-64, AU-73). */
  testing: { step: string | null } | null;
  /** The last «Probar» or «Probar paso» answered here, for «Registro». */
  last: (TestAnswer & { at: number }) | null;
  /** Of a run looked at in «Ejecuciones»: its «Responder»'s reply, whole (AU-202). */
  reply?: { step: string; text: string };
  /** A test was asked since the editor opened: every required parameter left empty is marked (AU-83). */
  asked: boolean;
  /** The steps added since that test: theirs are marked as before it, once he leaves each (AU-83). */
  addedSince: string[];
  /**
   * The fields typed for the next test, by trigger id (AU-94): what the box of «Probar» and the trigger's «Datos de
   * prueba» hold, starting from `tested`. Not the draft's: never undone, never saved.
   */
  trial: Record<string, Record<string, Cell>>;
  /**
   * The problems shown: none until a test is asked (AU-64, AU-83); then those of the draft as it was then, each
   * dropped as soon as its step changes.
   */
  problems: Problem[];
  /** Required parameters the owner has left, as `<step id>.<param key>`: only these are marked before a test (AU-83). */
  left: string[];
  /** What changing an action took away (AU-82): the parameters' keys, for the notice with its «Deshacer». */
  dropped: { step: string; params: string[] } | null;
  /**
   * The field being typed in, as the view names it (`<step>.<param>` and the time it was entered): the changes made
   * while it stays the same are one step of Deshacer, not one per key (AU-68).
   */
  typing: string | null;
  /**
   * «⋯ → Ajustes» is open (AU-17), on `limit` when «Cambiar el límite» of a run stopped by one opened it; null when
   * closed.
   */
  ajustes: { limit: RunLimit | null } | null;
  /** «Fijar» (AU-93): the outputs pinned on the draft, by step id, as the server last said them. */
  pins: Record<string, Pin>;
}

const fresh = {
  selected: [],
  arrow: null,
  open: null,
  adding: null,
  past: [],
  future: [],
  owed: { draft: false, places: [] },
  save: "saved",
  theirs: null,
  testing: null,
  last: null,
  asked: false,
  addedSince: [],
  trial: {},
  problems: [],
  left: [],
  dropped: null,
  typing: null,
  ajustes: null,
  pins: {},
} satisfies Partial<EditorState>;

/** An empty canvas for «Nueva» (AU-61): nothing saved, the name already worded. */
export function emptyEditor(name: string): EditorState {
  return {
    ...fresh,
    id: null,
    rev: 0,
    draft: { format: FORMAT, id: "", version: 0, name, steps: [], arrows: [], settings: {} },
    places: {},
    tests: {},
    tested: {},
  };
}

/** That canvas with what a reload left on it (newDraft.ts), still owed: Deshacer empties it, as it did before. */
export const leftEditor = (name: string, left: NewDraft): EditorState => ({
  ...change(emptyEditor(name), { draft: left.draft, places: left.places }),
  asked: left.asked,
});

/** The editor over what the server has. */
export function openedEditor(opened: Opened): EditorState {
  return {
    ...fresh,
    id: opened.id,
    rev: opened.rev,
    draft: opened.automation,
    places: Object.fromEntries(opened.places.map((p) => [p.step, { x: p.x, y: p.y }])),
    tests: opened.tests,
    tested: opened.tested,
    pins: opened.pins,
  };
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * A change of the draft or of the boxes: the state before it goes into `past`, `future` empties, and it is owed to
 * the server (the draft when it differs; each step whose place differs). A change that changes nothing is nothing.
 * On an empty canvas nothing is owed until the draft has its first step: that step makes it (`automations.create`).
 * `typing`: the field typed in; a change from the same field as the last one joins it in one step of Deshacer.
 * Whatever a change of action took away is no longer said (AU-82): the notice is of the last change only.
 */
export function change(
  state: EditorState,
  next: Partial<Snapshot>,
  typing: string | null = null,
): EditorState {
  const draft = next.draft ?? state.draft;
  const places = next.places ?? state.places;
  const owed = owing(state, draft, places);
  if (!owed) return state;
  const joins = typing !== null && typing === state.typing && state.past.length > 0;
  return {
    ...state,
    draft,
    places,
    past: joins ? state.past : [...state.past, { draft: state.draft, places: state.places }],
    future: [],
    owed,
    save: sending(state, owed),
    dropped: null,
    typing,
    problems: problemsKept(state, draft),
  };
}

/** «Guardando…» once a draft is owed; a clash stays one until it is chosen. */
const sending = (state: EditorState, owed: EditorState["owed"]): SaveState =>
  owed.draft && state.save !== "clash" ? "saving" : state.save;

/** What is owed once the state holds `draft` and `places`; null when neither differs from what it holds now. */
function owing(
  state: EditorState,
  draft: Automation,
  places: Snapshot["places"],
): EditorState["owed"] | null {
  const drafted = !same(draft, state.draft);
  const moved = Object.keys(places).filter((k) => !same(places[k], state.places[k]));
  if (!drafted && !moved.length) return null;
  const owesDraft = state.owed.draft || (drafted && (state.id !== null || draft.steps.length > 0));
  const owesPlaces = state.id === null ? [] : [...new Set([...state.owed.places, ...moved])];
  return { draft: owesDraft, places: owesPlaces };
}

/** Deshacer and Rehacer (AU-68): what comes back is owed to the server like any other change. */
export function undo(state: EditorState): EditorState {
  const back = state.past.at(-1);
  if (!back) return state;
  return walked(state, back, {
    past: state.past.slice(0, -1),
    future: [{ draft: state.draft, places: state.places }, ...state.future],
  });
}
export function redo(state: EditorState): EditorState {
  const ahead = state.future[0];
  if (!ahead) return state;
  return walked(state, ahead, {
    past: [...state.past, { draft: state.draft, places: state.places }],
    future: state.future.slice(1),
  });
}
/** The state at `to`, with the history given: what is selected or open of a step that is gone is let go. */
function walked(
  state: EditorState,
  to: Snapshot,
  history: Pick<EditorState, "past" | "future">,
): EditorState {
  const owed = owing(state, to.draft, to.places) ?? state.owed;
  const ids = new Set(to.draft.steps.map((s) => s.id));
  return {
    ...state,
    ...history,
    draft: to.draft,
    places: to.places,
    owed,
    save: sending(state, owed),
    selected: state.selected.filter((id) => ids.has(id)),
    arrow: null,
    open: state.open && ids.has(state.open) ? state.open : null,
    dropped: null,
    typing: null,
    problems: problemsKept(state, to.draft),
  };
}

/**
 * A step added (AU-05, AU-65, AU-69): its box goes where the right click was or where `placeFor` says, and that
 * place is kept like one the owner dropped, as are those of the boxes it was placed beside, so no later step moves any
 * of them. The step is selected and opened; the panel closes. One change: one Deshacer takes it away.
 */
export function added(
  state: EditorState,
  made: { draft: Automation; step: string },
  at: AddAt,
): EditorState {
  const shown = withPlaces(state.draft, state.places);
  const place =
    at.from === "canvas" ? { x: at.x, y: at.y } : placeFor(made.draft, shown, made.step);
  return {
    ...change(state, { draft: made.draft, places: { ...shown, [made.step]: place } }),
    selected: [made.step],
    arrow: null,
    open: made.step,
    adding: null,
    addedSince: [...state.addedSince, made.step],
  };
}

/** Whether every required parameter left empty of `step` is marked (AU-83): a test was asked since it was there. */
export const allMarked = (state: EditorState, step: string): boolean =>
  state.asked && !state.addedSince.includes(step);

/** A step by its id, as it is or, deleted since the editor opened, as it last was; undefined when nobody knows it. */
export function stepWas(state: EditorState, id: string): Step | undefined {
  const inDraft = (d: Automation) => d.steps.find((s) => s.id === id);
  const now = inDraft(state.draft);
  if (now) return now;
  for (let i = state.past.length - 1; i >= 0; i--) {
    const was = inDraft((state.past[i] as Snapshot).draft);
    if (was) return was;
  }
  return undefined;
}

/**
 * The first step made the automation (AU-61): the editor over what the server answered, with the boxes, the
 * history and what was selected kept, the boxes owed (the server had none to keep before), and what changed while
 * the first step was on its way still owed. So is what changed since an earlier sending of it whose answer was lost
 * (`unanswered`): the server gives back the one that made (`automationOf` there). Changed since by another editor, it is
 * never written over: theirs when nothing was changed here, else his to decide.
 */
export function created(
  was: EditorState,
  made: Opened,
  sent: Automation,
  unanswered: readonly Automation[] = [],
): EditorState {
  const opened = openedEditor(made);
  const withId = (d: Automation): Automation => ({ ...d, id: made.id });
  const kept = same(was.draft, sent) && sameDraft(withId(sent), made.automation);
  const elsewhere = made.rev > 1 && !sameDraft(withId(sent), made.automation);
  const untouched =
    same(was.draft, sent) && unanswered.length > 0 && unanswered.every((d) => sameDraft(d, sent));
  if (elsewhere && untouched) return opened;
  const changed = kept ? opened : change(opened, { draft: withId(was.draft) });
  const base = elsewhere ? clashed(changed, made.rev) : changed;
  // The boxes the server has already were placed since, by who opened it: only the rest are owed.
  const placed = opened.places;
  return {
    ...base,
    places: { ...was.places, ...placed },
    past: was.past.map((p) => ({ ...p, draft: withId(p.draft) })),
    future: was.future.map((p) => ({ ...p, draft: withId(p.draft) })),
    selected: was.selected,
    open: was.open,
    adding: was.adding,
    // A template (AU-146) marks what it leaves to choose at once.
    asked: was.asked,
    owed: { ...base.owed, places: Object.keys(was.places).filter((step) => !placed[step]) },
  };
}

/** The boxes that moved, as `automations.arrange` takes them: the ones owed, where they are now. */
export function owedPlaces(state: EditorState): Place[] {
  return state.owed.places.flatMap((step) => {
    const p = state.places[step];
    return p && state.draft.steps.some((s) => s.id === step) ? [{ step, x: p.x, y: p.y }] : [];
  });
}

/**
 * The server kept these boxes: they are owed no more, but one moved again while they were on their way. A box that
 * had not arrived said «Sin guardar»: with nothing else owed, it is saved now (AU-62).
 */
export function placesKept(state: EditorState, sent: readonly Place[]): EditorState {
  const kept = new Set(
    sent.filter((p) => same(state.places[p.step], { x: p.x, y: p.y })).map((p) => p.step),
  );
  // A box of a step that is gone is no longer owed either: the server would refuse it.
  const ids = new Set(state.draft.steps.map((s) => s.id));
  const places = state.owed.places.filter((s) => !kept.has(s) && ids.has(s));
  const save = state.save === "failed" && !state.owed.draft ? "saved" : state.save;
  return { ...state, save, owed: { ...state.owed, places } };
}

export type { Places };

/**
 * The server kept the draft: its `rev`, and the steps whose test it says is stale (AU-92). `sent`: the draft that
 * save carried; when the draft changed while it was out, what changed after it is still owed, and goes next. `lowered`: the
 * webs it left with no permission, which here go off too (IN-07), or the screen would say one there is not.
 */
export function saved(
  state: EditorState,
  answer: { rev: number; stale: string[]; lowered?: readonly string[] },
  sent?: Automation,
): EditorState {
  const after = sent !== undefined && sent !== state.draft;
  const tests = { ...state.tests };
  const pins = { ...state.pins };
  for (const step of answer.stale) {
    const kept = tests[step];
    if (kept) tests[step] = { ...kept, stale: true };
    // A pinned step that changed may be old too (AU-93, AU-92); the server says it again on the next open.
    const pin = pins[step];
    if (pin) pins[step] = { ...pin, stale: true };
  }
  return {
    ...state,
    draft: (answer.lowered ?? []).reduce((d, step) => allowed(d, step, false), state.draft),
    rev: answer.rev,
    tests,
    pins,
    owed: { ...state.owed, draft: after },
    save: after ? "saving" : "saved",
  };
}

/** A save did not arrive: «Sin guardar · Reintentar»; what is owed stays owed. */
export function saveFailed(state: EditorState): EditorState {
  return { ...state, save: "failed" };
}

/** Deleted in another tab or device: what is here stays, owed, until it is restored. */
export function goneElsewhere(state: EditorState): EditorState {
  return { ...state, save: "gone" };
}

/** By how many characters a draft passes the largest the server keeps (0: it fits). */
export const draftOver = (a: Automation): number =>
  Math.max(0, JSON.stringify(a).length - DRAFT_MAX);

/** The two drafts say the same; an order of keys, steps or arrows is no difference. */
export const sameDraft = (a: Automation, b: Automation): boolean => isSame(diffAutomations(a, b));

/** The draft the server has is one this editor sent (its answer never arrived): the next save goes over it. */
export const rebased = (state: EditorState, rev: number): EditorState => ({ ...state, rev });

/** The server has a draft this editor has not seen, `theirs`: what is here stays, owed and not sent. */
export function clashed(state: EditorState, theirs: number): EditorState {
  return { ...state, save: "clash", theirs, owed: { ...state.owed, draft: true } };
}

/**
 * «Sobrescribir»: this draft goes over the version he was told of, and no newer one; with every box, since the steps
 * the other version lacks lost theirs.
 */
export function overwriting(state: EditorState): EditorState {
  if (state.save !== "clash" || state.theirs === null) return state;
  return {
    ...state,
    rev: state.theirs,
    theirs: null,
    save: "saving",
    owed: { draft: true, places: Object.keys(state.places) },
  };
}

/** Something here has not reached the server. */
export const unsaved = (state: EditorState): boolean =>
  state.owed.draft || state.owed.places.length > 0 || state.save !== "saved";

/**
 * What the server has now, over what the editor shows: the same draft moves only the boxes; another one replaces it,
 * with nothing left to undo (Deshacer would take back the other tab's changes). What is open or selected stays while
 * its step does.
 */
export function refreshed(state: EditorState, now: Opened): EditorState {
  const next = openedEditor(now);
  if (now.rev === state.rev && !unsaved(state))
    return same(next.places, state.places) ? state : { ...state, places: next.places };
  const ids = new Set(next.draft.steps.map((s) => s.id));
  return {
    ...next,
    selected: state.selected.filter((s) => ids.has(s)),
    open: state.open && ids.has(state.open) ? state.open : null,
    ajustes: state.ajustes,
    trial: state.trial,
  };
}

/**
 * «Probar» or «Probar paso» was asked (AU-64, AU-73): `testing` says so until `tested`, and from now on every
 * required parameter left empty is marked (AU-83). The server validates before it runs: with problems it answers
 * `invalid` and nothing is tested.
 */
export function askTest(state: EditorState, step: string | null): EditorState {
  return { ...state, testing: { step }, asked: true, addedSince: [] };
}

/**
 * A test answered: every step's test as the server now has it, and the fields the trigger was tested with (AU-94).
 * `invalid`: nothing ran and the problems are shown (AU-64); the tests kept stay as they were.
 */
export function tested(
  state: EditorState,
  answer: TestAnswer,
  now: number,
  request?: TestRequest,
): EditorState {
  const last = { ...answer, at: now };
  if (answer.state === "invalid")
    return { ...state, testing: null, last, problems: answer.problems, asked: true };
  return {
    ...state,
    testing: null,
    last,
    problems: [],
    tests: answer.tests,
    tested: request ? { ...state.tested, [request.trigger]: request.fields } : state.tested,
    asked: true,
  };
}

/**
 * «Publicar» was opened (AU-96, AU-83): what stops it is shown on its steps, as after a test, and every required
 * parameter left empty is marked from now on. `blocks`: the server's, from the same `publishChecks`.
 */
export function publishAsked(state: EditorState, blocks: readonly Problem[]): EditorState {
  return { ...state, asked: true, addedSince: [], problems: [...blocks] };
}

/** A test that did not arrive (offline, the server down): nothing changes but that it is no longer running. */
export function testLost(state: EditorState): EditorState {
  return { ...state, testing: null };
}

/** The test failed in this step: the last one answered here, or the one the kept tests say failed. */
export function failedAt(state: EditorState): string | null {
  if (state.last) return state.last.state === "failed" ? (state.last.failedAt ?? null) : null;
  return Object.entries(state.tests).find(([, t]) => t.state === "failed")?.[0] ?? null;
}

/**
 * The line of «Registro» (AU-64): the last test answered here or, opened again, what the kept tests say of it (the
 * server keeps each step's, AU-91: they are seen the same on another device).
 */
export function logLine(state: EditorState): LogLine {
  const last = state.last;
  if (last?.state === "invalid") {
    const errors = last.problems.filter((p) => p.severity === "error");
    const shown = errors.length ? errors : last.problems;
    return { kind: "problems", count: shown.length, first: shown.find((p) => p.step)?.step ?? "" };
  }
  const waiting = Object.entries(state.tests).find(([, t]) => t.state === "waiting");
  if (waiting && (!last || last.state === "waiting"))
    return { kind: "waiting", at: last?.at ?? waiting[1].at, step: waiting[0] };
  if (last) {
    const steps = last.ran.length + last.reused.length;
    if (last.state === "failed" && last.failedAt)
      return {
        kind: "tested",
        at: last.at,
        ok: false,
        failedAt: last.failedAt,
        steps,
        ms: last.ms,
      };
    const wouldWrite = [...last.ran, ...last.reused].reduce(
      (n, s) => n + (last.tests[s]?.wouldWrite ?? 0),
      0,
    );
    return { kind: "tested", at: last.at, ok: true, steps, ms: last.ms, wouldWrite };
  }
  const kept = Object.values(state.tests).filter((t) => t.state !== "stopped");
  if (!kept.length) return { kind: "untested" };
  const at = Math.max(...kept.map((t) => t.at));
  const ms = kept.reduce((n, t) => n + t.ms, 0);
  const failed = failedAt(state);
  if (failed) return { kind: "tested", at, ok: false, failedAt: failed, steps: kept.length, ms };
  const wouldWrite = kept.reduce((n, t) => n + t.wouldWrite, 0);
  return { kind: "tested", at, ok: true, steps: kept.length, ms, wouldWrite };
}

/**
 * What an arrow says after a test (AU-67): the rows that passed by it, and whether the count is of a test that is
 * stale (AU-92). Null before any test of its step, and for a step the test did not reach («parado»). An output with
 * no arrow has its count too: `outputCount`.
 */
export function arrowCount(
  state: EditorState,
  arrow: Arrow,
): { rows: number; stale: boolean } | null {
  return outputCount(state, arrow.from.step, arrow.from.output);
}
export function outputCount(
  state: EditorState,
  step: string,
  output: string,
): { rows: number; stale: boolean } | null {
  const t = state.tests[step];
  // A step that failed gave no rows to count: its arrows say nothing, as those it never reached (AU-67).
  if (
    !t ||
    t.state === "stopped" ||
    t.state === "failed" ||
    t.state === "queued" ||
    t.state === "running"
  )
    return null;
  return { rows: t.out[output] ?? 0, stale: t.stale };
}

/** The problems shown that are of steps no longer as they were: a step that changes leaves them (AU-83). */
function problemsKept(state: EditorState, draft: Automation): Problem[] {
  if (!state.problems.length || draft === state.draft) return state.problems;
  const was = new Map(state.draft.steps.map((s) => [s.id, s]));
  const now = new Map(draft.steps.map((s) => [s.id, s]));
  return state.problems.filter((p) => {
    if (!p.step) return true;
    const a = was.get(p.step);
    const b = now.get(p.step);
    return !!b && (a === b || same(a, b));
  });
}

export type { Place };
