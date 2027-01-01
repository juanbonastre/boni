/**
 * What the server does with an automation in F14b (docs/automatizaciones.md §5.7, §5.8): keep it and its draft, keep
 * where its boxes are, and test it. Each function is what one route or one action runs; none of them is reached but
 * through the list of actions (routes.ts in this folder).
 *
 * «Se guarda solo» (AU-62), in calls:
 * 1. «Nueva» makes no call. The first step added is `createAutomation` with the whole document: the automation
 *    exists from then on, with its draft at `rev` 1.
 * 2. Every change of the draft after that (a step, an arrow, a parameter, a setting, the name) is `keepDraft` with
 *    the whole document, sent after a short pause without changes and at once when the editor is left, the window
 *    hidden or the app closed. One save at a time, in order; one that fails is tried again, waiting longer each time.
 * 3. The answer says the draft's new `rev` and which steps' kept tests are now stale (AU-92).
 * 4. Moving a box is `placeSteps`, on its own: it changes no `rev` and makes nothing stale (AU-05).
 * 5. A save says the `rev` it started from (the same automation open in two tabs, or on two devices): over a newer
 *    draft it is refused (`stale`, a 409) and keeps nothing. A caller that says none (an app from before this, the
 *    server's own writes, made on the draft they just read) saves over whatever there is; the draft says which device
 *    wrote it last.
 * A draft is refused when it is not the format (`parseAutomation`), when its `id` is another's, or over 200,000
 * characters. One with problems of `validate` is kept all the same: a draft may be half made.
 */

import { randomUUID } from "node:crypto";
import { type ReadStore, readWhole, TRIGGER_NAMES, type Trust } from "@boni/agent";
import {
  type AskAnswer,
  type AskRecord,
  type Automation,
  actionOf,
  addressFault,
  addressOf,
  agentFixed,
  answerFits,
  arrowAncestors,
  arrowsInto,
  BONI_TRIGGER_OWNER,
  BONI_TRIGGERS,
  type Box,
  bornParams,
  type CallPort,
  CannotRun,
  type Cell,
  CODE_LIMITS,
  type Collections,
  type Connection,
  CREATE_CHOSEN,
  callFault,
  DRAFT_MAX,
  type Execution,
  executionOrder,
  FormatError,
  type GivenAnswer,
  inputsOf,
  isExpr,
  isTrigger,
  type Kept,
  type KeptNames,
  keep,
  loweredWeb,
  lowerWebs,
  namedFor,
  OUT,
  outputsOf,
  type ParamValue,
  type PolicyCall,
  type Preview,
  type Print,
  type Problem,
  parseAutomation,
  preview,
  type Row,
  type RunDeps,
  type RunReply,
  renameStep,
  resume,
  returnedRows,
  run as runAutomation,
  runTest,
  SETTINGS_DEFAULTS,
  SITUATION_TYPE,
  type Step,
  type StepError,
  type StepRecord,
  type StepState,
  type StepWrites,
  staleSteps,
  startedInTest,
  stepPrints,
  type TestExecution,
  type TestInput,
  WEB_TYPE,
  WebFault,
  type WebPort,
  type WriteAction,
  type WriteRecord,
  webAllowed,
  websFrom,
  withoutFunctions,
} from "@boni/automations";
import { type Label, newId } from "@boni/entities";
import type { AskedAction } from "@boni/entities/shared";
import {
  type AutomationPlace,
  type AutomationTestRow,
  BODY,
  kindOf,
  type Level,
  type UserStore,
} from "@boni/store";
import type { ShownContent } from "@boni/views";
import { automationLabel, handLabel } from "../ownerLabels.ts";
import { getPage } from "../pages.ts";
import { sha256 } from "../sha256.ts";
import { aiFor } from "./ai.ts";
import { boniOf, boniPortFor, boniTestRow, stepErrorCode } from "./boni.ts";
import { sandboxBox } from "./box.ts";
import { actorOfAutomation, calledNow, calledShape, callersOfRun, mayRead } from "./calls.ts";
import { changeTestRow } from "./changedRow.ts";
import { closeKept } from "./closed.ts";
import { collectionNamed, reachStore, storeCollections } from "./collections.ts";
import { serverDates } from "./dates.ts";
import { failureTestRow } from "./failures.ts";
import { pruneRuns } from "./keep.ts";
import { attached } from "./library.ts";
import { mailCapOf } from "./mailCap.ts";
import { pageOfRun } from "./page.ts";
import { inHisWords, pagesPort } from "./pages.ts";
import { automationPolicy, stillYes } from "./policy.ts";
import { publishedOf } from "./published.ts";
import { keepTestRun, type PinView, pinnedRecords, pinsView } from "./record.ts";
import { cancelWaits } from "./runs.ts";
import { situationPort } from "./situationPort.ts";
import { peoplePort } from "./waits.ts";
import { askingPort, testedPort } from "./web.ts";
import { entering, PACKAGE_BY, PACKAGE_COPY_BY, rowLabelled, wordsOfPackage } from "./words.ts";

/** How many rows of a step's input or output one call gives (AU-71, AU-72). */
export const ROWS_PAGE = 50;

/** Who asks: the owner, from one of his devices. */
export interface Hand {
  device: string;
  now: number;
  /** The trust of his device, when it says one: only a personal one allows a web's address (IN-07). */
  trust?: Trust;
  /** Who else a test is for: an assistant that tries it, the automations that call it. It does no more than they may (DT-21). */
  as?: readonly string[];
  /** A test a model asked for (`tryOnly`): its steps read only the records the models read whole (`readWhole`). */
  whole?: true;
  /** An answer said in a call with the phone locked (D-127): even a chosen one carries the room's label, and what its run writes asks. */
  overheard?: true;
}

/** One output of a step in its last test: how many rows, never the rows (they are asked by page: `testRows`). */
export interface StepTestView {
  state: StepState;
  /** When it was tested (epoch ms) and how long it took. */
  at: number;
  ms: number;
  /** Rows in by input and rows out by output, in the catalogue's order. */
  in: Record<string, number>;
  out: Record<string, number>;
  retries: number;
  failed: number;
  /** Writes of a test are never done: how many it would do («Haría esto»). */
  wouldWrite: number;
  /**
   * Of the writes it reached, how many it would ask the owner about instead of doing them: its «Permiso» «Preguntar»
   * (every write of a converted flow is born so, decision 13) or the policy's answer. Not counted in `wouldWrite`.
   */
  wouldAsk: number;
  /** Why it failed: `error.failure` is the key the screen says, with the parameter at fault (AU-84). */
  error?: StepError;
  /** Its kept test no longer stands for the step as it is (AU-92). */
  stale: boolean;
  /** «Consola» (AU-33): what its JavaScript wrote, the code's own text, for the app to paint as plain text. */
  console?: KeptRecord["console"];
  /**
   * What its JavaScript read through its connections (AU-101, AU-161): which collection and how many rows, never the
   * rows, as a run's record says it, so the «Registro» of the editor shows them as a run's does.
   */
  reads?: { collection: string; rows: number }[];
  /** «Haría esto» of a «Código» (AU-181): what its requests would save, of which nothing was saved. */
  would?: CodeWould;
  /** An «Agente»'s «Lo que hizo» (AU-54, F15 P1): its units, rounds and lines, written by code, never by the model. */
  agent?: KeptRecord["agent"];
  /** What its calls to a model cost (AU-54): how many, which models answered, how long, how many texts were cut. */
  ai?: KeptRecord["ai"];
  /**
   * A «Preguntar»'s questions in that test (AU-125, AU-203): while the test waits, what the test's panel asks and
   * answers; once answered, how it ended. Its texts are plain, with their labels: the app paints them as text.
   */
  ask?: KeptRecord["ask"];
  /** What an «Avisar» would send (AU-201: «Avisaría…»): a test sends nothing. */
  notices?: KeptRecord["notices"];
  /** What a «Mostrar en un bloque» would show (AU-134): a test shows nothing. */
  shown?: KeptRecord["shown"];
  /** What a «Leer valores» read in the controls of a page, and what a «Poner valor» would put, or put, in one. */
  pageRead?: KeptRecord["pageRead"];
  pageSet?: KeptRecord["pageSet"];
  /** What an «Empezar o acabar una situación» would say, or said (D-180). */
  situationSet?: KeptRecord["situationSet"];
  /** What a «Llamar automatización» called (AU-112), until when an «Esperar» would wait (AU-119), a «Por tandas»'s groups. */
  called?: KeptRecord["called"];
  wait?: KeptRecord["wait"];
  batch?: KeptRecord["batch"];
  /** Which page an «Abrir página» would open, or opens. */
  pageOpen?: KeptRecord["pageOpen"];
  /** What a «Preparar respuesta» would leave in the Bandeja, or why nothing (IN-25). */
  prepared?: KeptRecord["prepared"];
  /** What a «Consultar una web» asked and the lists it found (IN-09, IN-12). */
  web?: KeptRecord["web"];
}

/**
 * What a «Código»'s requests would save in a test (AU-181): how many rows of each collection each action would
 * change, whether a run would ask first (all of the step together, AU-174), and the first `WOULD_ROWS` rows with
 * their before and after. Values are the code's: the app paints them as plain text (A-01).
 */
export interface CodeWould {
  asks: boolean;
  /** In the order first asked: one per collection and action. */
  counts: { collection: string; action: WriteAction; n: number }[];
  records: WriteRecord[];
}

/** Rows of «Haría esto» a kept test holds: the counts say the rest (a test of 3,000 rows keeps no 3,000 rows twice). */
export const WOULD_ROWS = 100;

/** A test's writes as the step's kept test holds them; undefined when it asked for nothing. */
export function codeWould(writes: StepWrites | undefined): CodeWould | undefined {
  if (!writes || writes.kind !== "tested" || writes.records.length === 0) return undefined;
  const counts: CodeWould["counts"] = [];
  for (const r of writes.records) {
    const c = counts.find((x) => x.collection === r.collection && x.action === r.action);
    if (c) c.n++;
    else counts.push({ collection: r.collection, action: r.action, n: 1 });
  }
  return { asks: writes.asks, counts, records: writes.records.slice(0, WOULD_ROWS) };
}

/** What the editor opens with. */
export interface AutomationView {
  id: string;
  rev: number;
  /** The draft: the automation as it is being made. */
  automation: Automation;
  places: AutomationPlace[];
  /** The last test of each step that has one, by step id. */
  tests: Record<string, StepTestView>;
  /**
   * By trigger id, the fields it was last tested with: what «Probar» offers again (AU-94). Not kept apart: they are
   * the one row the trigger gave in its kept test (the first row of its only output).
   */
  tested: Record<string, Record<string, Cell>>;
  /** «Fijar» (AU-93): by step id, the output pinned on the draft, which «Probar» gives instead of running the step. */
  pins: Record<string, PinView>;
  /** The device that saved it last, and when. */
  device: string | null;
  updated: number;
  /**
   * A flow of before made this automation (F16, AU-225): its state, «Lo que cambia» and the versions it could not
   * convert, for the band the screens show (P1); null for one made here.
   */
  conversion: {
    state: "converted" | "kept";
    at: number;
    changes: string[];
    skipped: number;
  } | null;
  /**
   * One of Boni's own (`BONI_STORED`, made by `BONI_AUTHOR`; AU-221): «De: Boni», never «Eliminar», and «Volver al de
   * Boni» in its «⋯» when the version that runs is not Boni's.
   */
  boni: boolean;
}

export type ServiceError = { error: "not-found" | "bad-request" | "too-large" | "stale" };

export const NOT_FOUND: ServiceError = { error: "not-found" };
export const BAD: ServiceError = { error: "bad-request" };

/** An automation's id: a ULID like any of the account's, with its own prefix. */
export const automationId = () => `a_${newId("e").slice(2)}`;
/**
 * The id the app's word (`once`) gives the automation its first draft makes (AU-61, task 275): sent again, because its
 * answer was lost or its window was reloaded halfway, it is found by it, after a restart of the server too. Null with no
 * word, or one that is no id of the app's.
 */
export const automationOf = (once: string | undefined): string | null =>
  once && /^e_[0-9a-hjkmnp-tv-z]{26}$/.test(once) ? `a_${once.slice(2)}` : null;

/** A document as a draft: its JSON within the size, in the format. `id`: the id it must have (or is given). */
function draftOf(doc: unknown, id: string, give: boolean): Automation | ServiceError {
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return BAD;
  const withId = give ? { ...(doc as object), id } : doc;
  let text: string;
  try {
    text = JSON.stringify(withId);
  } catch {
    return BAD;
  }
  if (text.length > DRAFT_MAX) return { error: "too-large" };
  let a: Automation;
  try {
    a = parseAutomation(withId);
  } catch (e) {
    if (e instanceof FormatError) return BAD;
    throw e;
  }
  // The functions it calls are the store's (`open`), never a copy that comes with the document (AU-147).
  return a.id === id ? withoutFunctions(a) : BAD;
}

/**
 * The label of what the owner types for a test (AU-94): his own, from any device. Decided 2026-11-17 (decision 14 of §10):
 * what he types for «Probar» on a shared device counts as his, so a test says the same on both. A test saves
 * nothing, and a shared device still cannot write a draft, set a «Sí», publish or pin (decision 13), so nothing a
 * test leaves carries this label into a real run.
 */
const typedLabel = (hand: Hand & { trust: Trust }): Label => handLabel(hand.device);

/**
 * The automation, if there is one and it is not deleted, with its draft parsed and the saved functions it calls as
 * they are now (AU-147): what it is tested, compared and published as.
 */
export function open(store: UserStore, id: string) {
  const row = store.journal.automation(id);
  const draft = row && !row.deleted ? store.journal.automationDraft(id) : null;
  if (!draft) return null;
  return {
    draft,
    automation: attached(store, parseAutomation(JSON.parse(draft.doc)), draft.doc),
  };
}

export const isError = (x: unknown): x is ServiceError =>
  typeof x === "object" && x !== null && "error" in x && Object.keys(x).length === 1;

/** What the list says starts it (AU-61): its first trigger's type, kept at each save so no list parses a draft. */
export const triggerOf = (a: Automation): string | null => a.steps.find(isTrigger)?.type ?? null;

/**
 * Every function of the server that writes a draft (AU-188, decision 13 of §10), and how what it writes arrives: from
 * the owner's hand (the editor, «Duplicar», his actions), or without it (an assistant's proposal, the MCP, a package: none
 * in F14d), which must pass the document through `lowerYes` (`@boni/automations`' writes.ts) before it is a draft, so
 * no «Sí» arrives but by his hand. `publish.test.ts` finds every function that writes one and holds this list to
 * them: a new one missing here fails it, and one marked `outside` that does not call `lowerYes` fails it too.
 * Publishing, «Volver a esta», the switch, «Eliminar» and «Recuperar» write no draft (AU-98, AU-191).
 */
export const DRAFT_WRITERS: Readonly<Record<string, "hand" | "outside">> = {
  createAutomation: "hand",
  keepDraft: "hand",
  duplicateAutomation: "hand",
  // The actions of the owner's hand (actions.ts) that call the three above.
  withAutomationActions: "hand",
  // The flows of before made automations (convert.ts, F16): a document no hand wrote, every «Sí» lowered.
  convertFlow: "outside",
  convertFlows: "outside",
  // A page's new chat (newChat.ts, AU-137), Boni's document with every «Sí» lowered, and its route (agent.ts).
  newChat: "outside",
  // The chat changed in its own block (chatSettings.ts, task 361): his hand, and it has no «Sí» to say.
  saveChat: "hand",
  serveConversations: "outside",
  conversionReport: "outside",
  // The converted ones whose lists read as nothing, put right once (convertedLists.ts, task 356).
  openToButtons: "outside",
  repairConvertedLists: "outside",
  // Boni's own (AU-221): made from its code's drawing and kept with it, every «Sí» lowered.
  keepBoni: "outside",
  followDrawn: "outside",
  // «Aceptar» of «Revisar instrucciones»'s suggestion (review.ts, AU-211): his hand, a change a model proposed.
  takeInstructions: "outside",
  // A model's proposal opened by his hand in the Bandeja, and a turn's plan saved as one (assistant.ts, AU-140,
  // AU-143): documents no hand wrote, every «Sí» lowered (`kept`) before `createAutomation` or `keepDraft`.
  acceptAutomationProposal: "outside",
  saveTurnAsAutomation: "outside",
  // A package installed (packages.ts, AU-145), and the owner's action that does it.
  installPackage: "outside",
};

/** Who made an automation from a page (AU-133), in its `by`: this and the page's id. */
export const PAGE_BY = "page:";

/** The first step added to a new canvas: the automation and its first draft. The id is made here, unless `of` says it. */
export function createAutomation(
  store: UserStore,
  doc: unknown,
  hand: Hand,
  /** The page of his it is made from (AU-133): what «De» says. */
  page?: string,
  /**
   * The id it is given, by the package it comes in (AU-145) or by the app's word (`automationOf`); `copied`, the package
   * whose words a copy carries (`wordsOfPackage`).
   */
  of?: { id?: string; package?: string; copied?: string },
): AutomationView | ServiceError {
  const id = of?.id ?? automationId();
  const read = draftOf(doc, id, true);
  if (isError(read)) return read;
  const a = hand.trust === "personal" ? read : lowerWebs(read);
  store.journal.createAutomation(
    {
      id,
      by: of?.package
        ? `${PACKAGE_BY}${of.package}`
        : of?.copied
          ? `${PACKAGE_COPY_BY}${of.copied}`
          : page && getPage(store, page)
            ? `${PAGE_BY}${page}`
            : "user",
      created: hand.now,
    },
    {
      id,
      name: a.name,
      trigger: triggerOf(a),
      doc: JSON.stringify(a),
      device: hand.device,
      updated: hand.now,
    },
  );
  return automationView(store, id);
}

/** What is kept of a step's test, read back: the record without rows, and its print. */
export function keptTests(
  store: UserStore,
  id: string,
): Map<string, AutomationTestRow & { kept: KeptRecord }> {
  return new Map(
    store.journal
      .automationTests(id)
      .map((t) => [t.step, { ...t, kept: JSON.parse(t.record) as KeptRecord }]),
  );
}

/** The fields given for a trigger as its row will hold them: each it declares, null where none was given (AU-94),
 * so the print of the test is the one its kept row gives back. A field it does not declare stays, for the engine to
 * refuse. */
export function asDeclared(
  a: Automation,
  trigger: string,
  given: Record<string, Cell>,
): Record<string, Cell> {
  const s = a.steps.find((x) => x.id === trigger);
  const declared = Array.isArray(s?.params.fields) ? s.params.fields : [];
  const out: Record<string, Cell> = {};
  for (const f of declared) {
    const key = (f as Record<string, unknown>).key;
    if (typeof key === "string") out[key] = given[key] ?? null;
  }
  return { ...out, ...given };
}

/** By trigger id, the fields of the row it gave in its kept test (AU-94). */
export function testedFields(
  store: UserStore,
  a: Automation,
  kept: ReadonlyMap<string, { kept: KeptRecord }>,
): Record<string, Record<string, Cell>> {
  const out: Record<string, Record<string, Cell>> = {};
  for (const s of a.steps) {
    if (!isTrigger(s) || !kept.has(s.id)) continue;
    const output = outputsOf(s)[0];
    const [first] = output ? store.journal.automationTestRows(a.id, s.id, output, 0, 1) : [];
    if (first) out[s.id] = (first as KeptRow).json;
  }
  return out;
}

const sayer = (store: UserStore, a: Automation) => (c: ShownContent) =>
  inHisWords(store, a, c).content;
function views(
  kept: ReadonlyMap<string, AutomationTestRow & { kept: KeptRecord }>,
  prints: Readonly<Record<string, Print>>,
  /** What a «Mostrar en un bloque» would show, as his page would say it. */
  said: (content: ShownContent) => ShownContent,
): Record<string, StepTestView> {
  const tests: Record<string, StepTestView> = {};
  for (const [step, t] of kept) {
    const k = t.kept;
    tests[step] = {
      state: k.state,
      at: t.at,
      ms: k.ms,
      in: k.in,
      out: k.out,
      retries: k.retries,
      failed: k.failed,
      wouldWrite: k.wouldWrite,
      wouldAsk: k.asked ?? 0,
      ...(k.error ? { error: k.error } : {}),
      ...(k.console ? { console: k.console } : {}),
      ...(k.reads?.length
        ? { reads: k.reads.map((r) => ({ collection: r.collection, rows: r.rows })) }
        : {}),
      ...(k.would ? { would: k.would } : {}),
      ...(k.agent ? { agent: k.agent } : {}),
      ...(k.ai ? { ai: k.ai } : {}),
      ...(k.ask ? { ask: k.ask } : {}),
      ...(k.notices ? { notices: k.notices } : {}),
      ...(k.shown ? { shown: { ...k.shown, content: said(k.shown.content) } } : {}),
      ...(k.pageRead ? { pageRead: k.pageRead } : {}),
      ...(k.pageSet ? { pageSet: k.pageSet } : {}),
      ...(k.situationSet ? { situationSet: k.situationSet } : {}),
      ...(k.called ? { called: k.called } : {}),
      ...(k.wait ? { wait: k.wait } : {}),
      ...(k.batch ? { batch: k.batch } : {}),
      ...(k.pageOpen ? { pageOpen: k.pageOpen } : {}),
      ...(k.prepared ? { prepared: k.prepared } : {}),
      ...(k.web ? { web: k.web } : {}),
      stale: prints[step] !== undefined && prints[step] !== t.print,
    };
  }
  return tests;
}

/** The editor's read of one automation, or `not-found` (a deleted one too). */
export function automationView(store: UserStore, id: string): AutomationView | ServiceError {
  const o = open(store, id);
  if (!o) return NOT_FOUND;
  const kept = keptTests(store, id);
  const tested = testedFields(store, o.automation, kept);
  const prints = stepPrints(o.automation, tested, sha256);
  return {
    id,
    rev: o.draft.rev,
    // Without the copy of the functions: the editor has «Funciones» whole (functions.ts).
    automation: withoutFunctions(o.automation),
    places: store.journal.automationLayout(id),
    tests: views(kept, prints, sayer(store, o.automation)),
    tested,
    pins: pinsView(store, id, o.automation, prints, tested),
    device: o.draft.device,
    updated: o.draft.updated,
    conversion: conversionOf(store, id),
    boni: boniOf(store, id) !== undefined,
  };
}

function conversionOf(store: UserStore, id: string): AutomationView["conversion"] {
  const c = store.journal.flowConversion(id);
  return c
    ? {
        state: c.state === "kept" ? "kept" : "converted",
        at: c.at,
        changes: c.changes,
        skipped: c.skipped,
      }
    : null;
}

/** What saving a draft answers. `lowered`: the webs whose permission did not stay, since this device cannot give it (IN-07). */
interface KeptDraft {
  rev: number;
  stale: string[];
  lowered?: string[];
}

/** A save of the draft: see «Se guarda solo» above. `over`: the `rev` it started from; a newer draft is not overwritten. */
export function keepDraft(
  store: UserStore,
  id: string,
  doc: unknown,
  hand: Hand,
  over?: number,
): KeptDraft | ServiceError {
  const o = open(store, id);
  if (!o) return NOT_FOUND;
  const read = draftOf(doc, id, false);
  if (isError(read)) return read;
  const a = hand.trust === "personal" ? read : lowerWebs(read, o.automation);
  if (over !== undefined && over !== o.draft.rev) return { error: "stale" };
  const rev = store.journal.saveAutomationDraft({
    id,
    name: a.name,
    trigger: triggerOf(a),
    doc: JSON.stringify(a),
    device: hand.device,
    updated: hand.now,
  });
  // The steps the draft no longer has lost their test with the save; the rest are compared by their prints.
  const kept = keptTests(store, id);
  const prints = stepPrints(attached(store, a), testedFields(store, a, kept), sha256);
  const lowered = read.steps.flatMap((s, i) =>
    webAllowed(s) && a.steps[i] && !webAllowed(a.steps[i]) ? [s.id] : [],
  );
  return {
    rev,
    stale: staleSteps(prints, printsOf(kept)),
    ...(lowered.length ? { lowered } : {}),
  };
}

const printsOf = (kept: ReadonlyMap<string, AutomationTestRow>) =>
  Object.fromEntries([...kept].map(([step, t]) => [step, { print: t.print }]));

/** Where boxes were left (AU-05): the steps named, the rest as they were. A step the draft lacks is `bad-request`. */
export function placeSteps(
  store: UserStore,
  id: string,
  places: readonly AutomationPlace[],
): { ok: true } | ServiceError {
  const o = open(store, id);
  if (!o) return NOT_FOUND;
  const steps = new Set(o.automation.steps.map((s) => s.id));
  const ok = (p: AutomationPlace) =>
    p && typeof p === "object" && steps.has(p.step) && Number.isFinite(p.x) && Number.isFinite(p.y);
  if (!Array.isArray(places) || !places.every(ok)) return BAD;
  store.journal.placeAutomationSteps(
    id,
    places.map((p) => ({ step: p.step, x: p.x, y: p.y })),
  );
  return { ok: true };
}

/** What a copy asks for in place of what Boni's code gave: the figures of «El gasto llega al aviso», as texts. */
const COPY_ASKS: Readonly<Record<string, { key: string; name: string; type: string }[]>> = {
  [BONI_TRIGGERS.spending]: [
    { key: "spent", name: "Gasto del mes", type: "text" },
    { key: "budget", name: "Presupuesto", type: "text" },
    { key: "notice", name: "Aviso", type: "text" },
  ],
};

/**
 * «Duplicar» (AU-62): a new automation named «<name> (copia)» with the same steps, arrows and places; no tests. A
 * trigger that exists only in one automation of Boni's («Llega correo al buzón», «Cuando tus decisiones lo piden»,
 * «El gasto llega al aviso») is born «Disparado por el usuario» in the copy, with its id, so its arrows stay (AU-220),
 * and what cites it cites the new one, which asks for what it gave. One of a package's, or of a copy of it, remembers
 * whose words it carries (task 299).
 */
export function duplicateAutomation(
  store: UserStore,
  id: string,
  copyName: string,
  hand: Hand,
): AutomationView | ServiceError {
  const o = open(store, id);
  if (!o) return NOT_FOUND;
  if (typeof copyName !== "string" || !copyName.trim()) return BAD;
  let doc = o.automation;
  for (const { id: step, type, name } of o.automation.steps) {
    if (!BONI_TRIGGER_OWNER[type]) continue;
    // Renamed with its citations, so what the other steps take from it is still there to take.
    doc = renameStep(doc, step, TRIGGER_NAMES.manual ?? name);
    const fields = COPY_ASKS[type];
    const params = { ...bornParams("manual", undefined), ...(fields ? { fields } : {}) };
    doc = {
      ...doc,
      steps: doc.steps.map((s) =>
        s.id === step ? { id: s.id, name: s.name, type: "manual", params } : s,
      ),
    };
  }
  const copied = wordsOfPackage(store.journal.automation(id)?.by ?? "") ?? undefined;
  // A copied step counts as new: its address stays, and he allows it again (IN-07).
  const steps = doc.steps.map((s) => (s.type === WEB_TYPE ? loweredWeb(s, true) : s));
  const made = createAutomation(store, { ...doc, steps, name: copyName.trim() }, hand, undefined, {
    copied,
  });
  if (isError(made)) return made;
  store.journal.placeAutomationSteps(made.id, store.journal.automationLayout(id));
  // Held to what the owner let the one it is a copy of: a copy is no way round a level (DT-21, D-92).
  store.access.copyGrants(actorOfAutomation(id), actorOfAutomation(made.id), `user:${hand.device}`);
  return automationView(store, made.id);
}

/** «Eliminar» and its «Deshacer» (AU-62): out of the list and back, with everything it had. */
export function setDeleted(
  store: UserStore,
  id: string,
  deleted: boolean,
): { ok: true } | ServiceError {
  if (!store.journal.automation(id)) return NOT_FOUND;
  // Boni's own are turned off, never deleted (AU-221).
  if (deleted && boniOf(store, id)) return BAD;
  store.journal.setAutomationDeleted(id, deleted);
  // What waited for an answer is cancelled, and stays so if it comes back (AU-203).
  if (deleted) cancelWaits(store, id);
  return { ok: true };
}

/** The row a test starts with, when it is a record's (a mail) and those it is for may read it, else none (DT-21). */
function readable<T extends { json: Record<string, Cell> }>(
  store: UserStore,
  id: string,
  as: readonly string[] = [],
  row: T | null,
  /** For a model: only the records it reads whole. */
  seen: Pick<ReadStore, "get"> = store,
): T | null {
  const about = row?.json.id;
  if (typeof about !== "string") return row;
  return mayRead(store, [actorOfAutomation(id), ...as], about) && seen.get(about) ? row : null;
}

export interface TestRequest {
  /** The trigger it starts in. */
  trigger: string;
  /** What that trigger asks, by field key, as the owner typed them (AU-94): labelled as his, from his device. */
  fields: Record<string, Cell>;
  /** «Probar paso»: only that step and what it lacks (AU-91). Absent: the whole draft (AU-90). */
  step?: string;
  /**
   * The answers to the test that waits (AU-203: in «Probar» the question is asked and answered in the test's panel),
   * by the «Preguntar»'s step id, one per question in order, as the Bandeja's controls give them; null is «Sin
   * respuesta». Given, the test that waits goes on with them instead of starting again.
   */
  answers?: Record<string, (TestGiven | null)[]>;
}

/** An answer of the test's panel, as the Bandeja's controls give one (runs.ts `AskGiven`). */
export type TestGiven =
  | { yes: boolean }
  | { choice: number }
  | { choices: number[] }
  | { text: string };

export interface TestAnswer {
  /** `invalid`: it did not run, and `problems` says why (AU-64); nothing kept changes. */
  /** `waiting`: it reached a «Preguntar» (AU-203); its panel answers it (`TestRequest.answers`). */
  state: "done" | "failed" | "waiting" | "invalid";
  problems: Problem[];
  ms: number;
  /** The steps that ran now and the ones taken from their kept test, in order. */
  ran: string[];
  reused: string[];
  /** Of `reused`, the steps that gave their pinned output instead of running (AU-93). */
  pinned: string[];
  /** A whole «Probar» is kept as a run marked as a test (AU-99): its id. */
  run?: string;
  /** Every step's test as it stands after this one, by step id. */
  tests: Record<string, StepTestView>;
  /** The step that stopped it, when `failed`. */
  failedAt?: string;
  /** The test's answer (AU-202): the last «Responder» that ran, plain, with its label. */
  reply?: RunReply;
}

/**
 * A test that waits for its panel's answer (AU-203), by automation: one each, the last test's, kept in memory and
 * not in the store, since a test leaves nothing in the journal but its kept results (AU-90). A restart forgets it,
 * and its answer is then `not-found`: «Probar» runs it again. At most `WAITING_TESTS` of them, the oldest dropped.
 */
interface WaitingTest {
  input: TestInput;
  execution: TestExecution;
  request: TestRequest;
}
const waitingTests = new WeakMap<UserStore, Map<string, WaitingTest>>();
const WAITING_TESTS = 20;
function waitingOf(store: UserStore): Map<string, WaitingTest> {
  let m = waitingTests.get(store);
  if (!m) {
    m = new Map();
    waitingTests.set(store, m);
  }
  return m;
}

/** The value of a panel's answer for its question, or undefined when it does not fit (as the Bandeja's, runs.ts). */
function givenValue(ask: AskRecord, i: number, given: unknown): Cell | undefined {
  const g = (given ?? {}) as Record<string, unknown>;
  const q = ask.questions[i];
  if (!q) return undefined;
  const option = (n: unknown) =>
    Number.isInteger(n) && (n as number) >= 0 ? q.options?.[n as number]?.value : undefined;
  const kind: AskAnswer = ask.answer;
  let value: Cell | undefined;
  if (kind === "yesNo" && typeof g.yes === "boolean") value = g.yes;
  else if (kind === "one") value = option(g.choice);
  else if (kind === "several" && Array.isArray(g.choices)) {
    const values = g.choices.map(option);
    value = values.every((x) => x !== undefined) ? (values as string[]) : undefined;
  } else if (kind === "text" && typeof g.text === "string") value = g.text;
  else if (kind === "number" && typeof g.number === "number") value = g.number;
  else if (kind === "date" && typeof g.date === "string") value = g.date;
  return value !== undefined && answerFits(q, kind, value) ? value : undefined;
}

/** The panel's answers as the engine takes them, each with his hand's label; null when one does not fit. */
function testAnswers(
  e: Execution,
  given: NonNullable<TestRequest["answers"]>,
  hand: Hand & { trust: Trust },
): Record<string, (GivenAnswer | null)[]> | null {
  const out: Record<string, (GivenAnswer | null)[]> = {};
  for (const [step, list] of Object.entries(given)) {
    const ask = e.steps[step]?.state === "waiting" ? e.steps[step]?.ask : undefined;
    if (!ask || !Array.isArray(list) || list.length !== ask.questions.length) return null;
    const answers: (GivenAnswer | null)[] = [];
    for (const [i, g] of list.entries()) {
      if (g === null) {
        answers.push(null);
        continue;
      }
      const value = givenValue(ask, i, g);
      if (value === undefined) return null;
      answers.push({ value, by: typedLabel(hand) });
    }
    out[step] = answers;
  }
  return out;
}

/** What a step that writes would do to a row it gives (AU-72). */
const wouldOf = (step: Step, row: Row): AskedAction =>
  actionOf(step)?.destroys ? "trash" : row.origin ? "update" : "create";
const writes = (step: Step) => actionOf(step)?.effect === "write";

/** The version of an automation that runs now, each read once; null while it is off, or gone. */
function runsNow(store: UserStore, id: string): () => Automation | null {
  let n: number | null = null;
  let doc: Automation | null = null;
  return () => {
    const row = store.journal.automation(id);
    if (!row || row.deleted || !row.enabled || row.published === null) return null;
    if (row.published !== n) {
      doc = publishedOf(store, id)?.automation ?? null;
      n = row.published;
    }
    return doc;
  };
}

/**
 * «Probar» and «Probar paso» (AU-90, AU-91, AU-94, AU-115): runs the draft as the store has it, from `trigger`,
 * with the real `Collections` and the real `Policy` and `test: true`. It reads and computes for real; it writes
 * nothing in any collection, proposes nothing, notifies nothing and leaves no run in the journal: the operation log
 * is as long after it as before. The only thing it changes is the kept test of the steps that ran.
 * A trigger of any type is tested this way, by hand, with the fields it declares (AU-115).
 * `zone`: the owner's IANA time zone, the day «hoy» is.
 */
/**
 * The hour a «Programada» was last tried at, for «Probar paso» of a step after a web whose kept test still serves: with
 * another hour every kept test is another's, and the site would be asked again by a button that does not say so (IN-01).
 */
function webDateKept(
  store: UserStore,
  a: Automation,
  trigger: string,
  step: string,
  kept: ReadonlyMap<string, AutomationTestRow & { kept: KeptRecord }>,
): Cell | undefined {
  const before = arrowAncestors(a, step);
  const webs = websFrom(a, trigger).filter((w) => w.id !== step && before.has(w.id));
  const tested = testedFields(store, a, kept);
  const had = tested[trigger];
  if (!webs.length || !had) return undefined;
  const prints = stepPrints(a, { ...tested, [trigger]: asDeclared(a, trigger, had) }, sha256);
  const serves = webs.every((w) => {
    const t = kept.get(w.id);
    return t?.kept.state === "done" && t.print === prints[w.id];
  });
  return serves ? had.date : undefined;
}

/**
 * What an automation runs with on the server: the user's store behind the policy of the origin `automation` (P28),
 * whoever starts the run (A-36), with the «Sí» of each write read from the document the store keeps (AU-188, A-37):
 * for a run for real (`run` given) that is the published version, and an automation with none has no run for real
 * at all (this throws: a draft never runs for real, AU-95); for «Probar», which saves nothing, the draft, so its
 * test says what it would save and what it would ask. His clock and zone, the box and the collections by name. A
 * run for real gives its id, and every operation it saves carries it in the log, so `undoRun` takes back all the
 * run saved, each step's change whole (AU-174, AU-185). Make one per run: the policy's counter is the run's.
 * The callers with a `run` are `runPublished` (publish.ts), which reads the document it runs from the same
 * version, and `carryOn` (runs.ts), which gives the version a waiting run started with (`kept`). A test of a
 * document kept nowhere yet (a proposal's dry run, AU-140) gives it with its id, in place of the id: it, instead of
 * the draft, and never for real; one that a test calls (AU-112) is given its published version, with its names.
 */
export function runDeps(
  store: UserStore,
  target: string | { id: string; automation: Automation; names?: KeptNames },
  hand: Hand & { trust: Trust; zone: string },
  box: Box = sandboxBox(),
  run?: string,
  kept?: { automation: Automation; names: KeptNames },
): RunDeps & { policy: ReturnType<typeof automationPolicy> } {
  const id = typeof target === "string" ? target : target.id;
  const unsaved = typeof target === "string" ? undefined : target.automation;
  if (run && unsaved) throw new Error("a document kept nowhere is only tried, never run for real");
  const own = automationLabel(id);
  // A run that goes on after a wait runs the version it started with, its «Sí» lowered (runs.ts `carryOn`).
  // One that only reads for a block of a page (publish.ts `runToFeed`) is a test of the version published.
  const version = kept ?? (run ? publishedOf(store, id) : null);
  const doc = version?.automation ?? (run ? undefined : (unsaved ?? open(store, id)?.automation));
  if (run && !doc)
    throw new Error(`automation ${id} has no published version: nothing runs for real`);
  // A collection a step's code cites by name: in a run of a published version, first by the name that version kept
  // for that step, while its key is still one of the step's connections (AU-192); otherwise by its name of today.
  const today = collectionNamed(store);
  const names = version?.names ?? (typeof target === "string" ? undefined : target.names);
  const steps = new Map((names ? (doc?.steps ?? []) : []).map((s) => [s.id, s]));
  const named = (name: string, step?: string) => {
    const s = step === undefined ? undefined : steps.get(step);
    return s && names ? namedFor(s, names, today)(name) : today(name);
  };
  // The AI steps' models (AU-199): a run's calls are kept under its id, a test's under the automation's.
  // A real run that started with a mail holds to the day's cap of its automation and sender (AU-253, mailCap.ts).
  const cap = run && doc ? mailCapOf(store, id, run, doc, hand.zone) : null;
  const ai = aiFor(store, run ?? `test:${id}`, !run, cap ?? undefined);
  // It does no more than the owner lets it, nor than he lets any that called it.
  const actors = [actorOfAutomation(id), ...(run ? callersOfRun(store, run) : (hand.as ?? []))];
  // What it finds is without the fields and the rows he keeps from any of them (§6.6). For a test for a model, without
  // the rows kept from the models either, whose number would say what they hold.
  const lent = store.access.as(actors);
  const seen = hand.whole ? readWhole(lent, undefined, hand.zone) : lent;
  // An assistant that tries it is not told of a field kept from it: there is none (DT-22).
  const asks = store.access.as(actors.filter((a) => kindOf(a) === "assistant"));
  const known = hand.whole ? readWhole(asks, undefined, hand.zone) : asks;
  const typesNow = new Map(Object.values(store.schema().types).map((t) => [t.key, t]));
  const allowed = (call: PolicyCall): Level => {
    const t = typesNow.get(call.collection);
    if (!t || call.effect === "read") return store.access.granted(actors, t?.id ?? "");
    const writes = Object.fromEntries(
      Object.entries(call.values).flatMap(([k, v]) => {
        const f = t.fields.find((x) => x.key === k);
        return f || k === BODY ? [[f?.id ?? BODY, v.value]] : [];
      }),
    );
    const change = { ...(call.target === undefined ? {} : { id: call.target }), writes };
    return store.access.reach(actors, t.id, change);
  };
  // «Esta página» (AU-137): the page the version's «Mensaje de chat» names, for its port and for the policy's P26.
  // Boni's steps (AU-127, AU-223): today's code through the account's agent, when the host wired it.
  const boni = boniPortFor(store, id, doc, hand.whole, actors, cap ?? undefined);
  const paged = pageOfRun(
    seen,
    doc,
    { actor: "user", device: hand.device, ...(run ? { run } : {}) },
    hand.zone,
  );
  return {
    policy: automationPolicy(
      doc,
      own,
      reachStore(store, hand.zone),
      paged?.scope,
      allowed,
      run ? stillYes(runsNow(store, id), doc) : undefined,
    ),
    ...(paged ? { page: paged.port } : {}),
    ...(ai ? { ai } : {}),
    ...(boni ? { boni } : {}),
    // «Avisar» and «Preguntar» (AU-201, AU-203): a test's never notifies, and its waits are not counted.
    people: peoplePort(store, id, own, run ?? null),
    situations: situationPort(store, run ?? null, hand.trust === "personal"),
    // «Mostrar en un bloque» (AU-134): a test's shows nothing.
    pages: pagesPort(seen, id, run ?? null, doc, hand.device, actors),
    collections: storeCollections(seen, {
      actor: "user",
      device: hand.device,
      zone: hand.zone,
      own,
      actors,
      known,
      ...(run ? { run } : {}),
      ...(doc?.steps.some((s) => s.type === CREATE_CHOSEN) ? { body: true as const } : {}),
    }),
    clock: {
      now: () => Date.now(),
      zone: hand.zone,
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    },
    dates: serverDates,
    own,
    locale: "es",
    box,
    collectionNamed: named,
    breathe: breather(),
  };
}

/** How long a run works before it lets the rest of the server go on (A-15). */
const TURN_MS = 20;
function breather(): () => Promise<void> {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < TURN_MS) return;
    await new Promise<void>((r) => void setImmediate(r));
    since = performance.now();
  };
}

export async function testAutomation(
  store: UserStore,
  id: string,
  request: TestRequest,
  hand: Hand & { trust: Trust; zone: string },
  box: Box = sandboxBox(),
): Promise<TestAnswer | ServiceError> {
  const o = open(store, id);
  if (!o) return NOT_FOUND;
  const a = o.automation;
  if (
    !request ||
    typeof request.trigger !== "string" ||
    !request.fields ||
    typeof request.fields !== "object" ||
    Array.isArray(request.fields) ||
    (request.step !== undefined && typeof request.step !== "string") ||
    (request.answers !== undefined &&
      (!request.answers || typeof request.answers !== "object" || Array.isArray(request.answers)))
  )
    return BAD;
  if (request.answers !== undefined) return answerTest(store, id, request.answers, hand, box);
  // A «Programada» tried by hand runs as at its hour (AU-195): `$run.startedBy` is `schedule`, and its hour, unless
  // the screen gave one, is now.
  const triggerType = a.steps.find((s) => s.id === request.trigger)?.type;
  const scheduled = triggerType === "schedule" || triggerType === SITUATION_TYPE;
  // One of Boni's triggers whose row its code makes is tried with what that code would give it now, with the code's
  // label, whatever the screen typed (F16 S2c: «El gasto llega al aviso», the month's spending and the budget), as
  // the flow's «Probar» bound it.
  // «Llega un correo» of «Leer correo» (AU-249): the mail whose id the screen gave, else the latest.
  // «Falla una automatización» (AU-118): the last failure it would have heard, else a sample.
  // «Cuando cambia una colección» and «Al subir un archivo» (AU-113, AU-117): the row whose id the screen gave, else the
  // latest it would have heard.
  const givenRow =
    readable(store, id, hand.as, boniTestRow(store, id, triggerType, request.fields)) ??
    failureTestRow(store, a, request.trigger, hand.now) ??
    changeTestRow(
      store.access.as([actorOfAutomation(id), ...(hand.as ?? [])]),
      a,
      request.trigger,
      request.fields,
      hand,
    );
  const boniRow: TestInput["fields"] | null =
    givenRow && rowLabelled(givenRow, entering(store, id));
  const fields: Record<string, Cell> = boniRow
    ? boniRow.json
    : scheduled && request.fields.date === undefined
      ? { ...request.fields, date: hand.now }
      : request.fields;
  const keptRows = keptTests(store, id);
  if (scheduled && !boniRow && request.fields.date === undefined && request.step !== undefined) {
    const date = webDateKept(store, a, request.trigger, request.step, keptRows);
    if (date !== undefined) fields.date = date;
  }
  const tested = {
    ...testedFields(store, a, keptRows),
    [request.trigger]: asDeclared(a, request.trigger, fields),
  };
  const prints = stepPrints(a, tested, sha256);

  // «Probar paso» takes from the kept tests only the steps it may reuse: done, with the print they have now, before it.
  const kept: Record<string, Kept> = {};
  if (request.step !== undefined) {
    const before = arrowAncestors(a, request.step);
    for (const [step, t] of keptRows) {
      if (step === request.step || !before.has(step)) continue;
      if (t.kept.state !== "done" || t.print !== prints[step]) continue;
      kept[step] = keptOf(store, id, t, step);
    }
    const now = closeKept(
      store,
      a,
      Object.fromEntries(Object.entries(kept).map(([step, k]) => [step, k.record])),
      (step) => keptRows.get(step)?.at ?? 0,
    );
    for (const [step, k] of Object.entries(kept)) k.record = now[step] as StepRecord;
  }

  // «Fijar» (AU-93): a pinned step does not run; its pinned rows are its output.
  const pins = pinnedRecords(store, id, a);

  const input: TestInput = {
    automation: a,
    trigger: request.trigger,
    fields: boniRow ?? { json: fields, label: typedLabel(hand) },
    startedBy: startedInTest(triggerType),
    prints,
    ...(request.step !== undefined ? { step: request.step, kept } : {}),
    ...(pins.pins.size ? { pinned: pins.records } : {}),
  };
  const { deps, saved } = testDeps(store, id, hand, box);
  // His hand on a personal device really asks (IN-01, IN-08); any other test gets what he last tested (IN-11).
  deps.web =
    hand.trust === "personal" && !hand.as
      ? askingPort(store, {
          trigger: request.trigger,
          zone: hand.zone,
          own: automationLabel(id),
          retries: false,
          now: () => open(store, id)?.automation ?? null,
        })
      : lastWebs(store, id);
  let execution: TestExecution;
  try {
    execution = await runTest(input, deps);
  } catch (e) {
    if (e instanceof CannotRun)
      return {
        state: "invalid",
        problems: [...e.problems],
        ms: 0,
        ran: [],
        reused: [],
        pinned: [],
        tests: views(keptRows, prints, sayer(store, a)),
      };
    throw e;
  }
  // A new test leaves the one that waited (its panel's question goes with it).
  waitingOf(store).delete(id);
  // A pinned step's kept test is its pin: what the steps after it got, so their inputs read back what came in.
  const pinnedKept = execution.pinned.flatMap((step) => {
    const p = pins.pins.get(step);
    return p ? [{ step, print: p.print, at: p.at, record: p.record, rows: p.rows }] : [];
  });
  return keptTest(store, id, { input, execution, request }, execution.ran, saved, hand, pinnedKept);
}

/**
 * How long a request waits for a test before it answers `running` (task 347): under the 30 s the apps give a request
 * (`paths.cjs`, `Net.kt`), as a test that calls models may take as long as a run (AU-17).
 */
export const TEST_WAIT = 20_000;
/** A test that goes on after its request was answered: what it gives is asked for by its id (`testLater`). */
export interface RunningTest {
  state: "running";
  test: string;
}
interface LateTest {
  automation: string;
  done: Promise<TestAnswer | ServiceError>;
  ended: boolean;
}
/**
 * The tests answered `running`, by their id: in memory, as the ones that wait for their panel (`waitingTests`). One that
 * ended stays, since its answer may be lost on the way and asked for again; at most `LATE_TESTS` of those, the oldest
 * dropped. What a test keeps (AU-91) is in the store whether its answer is asked for or not.
 */
const lateTests = new WeakMap<UserStore, Map<string, LateTest>>();
const LATE_TESTS = 20;

/** What `done` gives within `wait` ms, else null. */
async function within<T>(done: Promise<T>, wait: number): Promise<T | null> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((r) => {
    timer = setTimeout(() => r(null), wait);
  });
  try {
    return await Promise.race([done, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** The answer with the steps' tests as they are now: a step changed while the test ran is stale (AU-92). */
function asItIs(store: UserStore, id: string, answer: TestAnswer | ServiceError) {
  const now = "error" in answer ? answer : automationView(store, id);
  return "error" in now ? answer : { ...(answer as TestAnswer), tests: now.tests };
}

/** A test (`testAutomation`) for an app that can ask again: its answer, or `running` when it takes longer than `wait`. */
export async function testSoon(
  store: UserStore,
  id: string,
  done: Promise<TestAnswer | ServiceError>,
  wait = TEST_WAIT,
): Promise<TestAnswer | RunningTest | ServiceError> {
  const now = await within(done, wait);
  if (now) return asItIs(store, id, now);
  const late = lateTests.get(store) ?? new Map<string, LateTest>();
  lateTests.set(store, late);
  const test = randomUUID();
  const kept: LateTest = { automation: id, done, ended: false };
  late.set(test, kept);
  const ended = () => {
    kept.ended = true;
    // Last of the ones that ended, however long ago it started.
    late.delete(test);
    late.set(test, kept);
    const over = [...late].filter(([, t]) => t.ended);
    for (const [key] of over.slice(0, -LATE_TESTS)) late.delete(key);
  };
  // A test that breaks is said to who asks for it; with nobody asking it must not take the server down.
  done.then(ended, ended);
  return { state: "running", test };
}

/** The answer of a test that was answered `running`; again `running` after `wait`; not found once a restart forgot it. */
export async function testLater(
  store: UserStore,
  id: string,
  test: string,
  wait = TEST_WAIT,
): Promise<TestAnswer | RunningTest | ServiceError> {
  const t = lateTests.get(store)?.get(test);
  if (!t || t.automation !== id) return NOT_FOUND;
  const now = await within(t.done, wait);
  return now ? asItIs(store, id, now) : { state: "running", test };
}

/** One step of a test that keeps nothing (`tryOnly`): its state and its counts, never a row nor a text. */
export interface TriedStep {
  step: string;
  type: string;
  state: string;
  /** Rows in, rows out (over every input and output), rows it failed, and the writes it would have asked. */
  in: number;
  out: number;
  failed: number;
  asked: number;
  /** Why it failed, as the key the screen says (failures.ts), or the policy's rule. */
  error?: string;
}

/** What `tryOnly` answers (AU-144, task 63 point 13): facts, codes and counts. */
export interface Tried {
  state: "done" | "failed" | "waiting" | "invalid";
  /** The problems that kept it from running, by step and code. */
  problems: string[];
  ran: string[];
  steps: TriedStep[];
  /** The writes it would have asked for, in all: what it would have written. */
  asked: number;
  failedAt?: string;
}

/**
 * The MCP's `automations_test` (AU-144) and the dry run of a proposal (AU-140): «Probar» of one of the owner's
 * automations, its draft, as the editor runs it, or of a document not saved anywhere (`{ automation }`: a proposal
 * before it is kept), with `fields` labelled as whoever gave them (`said`: a model's), and nothing kept: no test
 * record, no run, no row written (a test writes in no collection, AU-90). It answers facts, never a row or a text, and
 * the rows the owner keeps from the models are not there for it (`Hand.whole`): how many a step finds says what they hold.
 */
export async function tryOnly(
  store: UserStore,
  target: string | { automation: Automation },
  request: { trigger?: string; fields?: Record<string, Cell> },
  hand: Hand & { trust: Trust; zone: string },
  said: Label,
  box: Box = sandboxBox(),
): Promise<Tried | ServiceError> {
  const unsaved = typeof target === "string" ? undefined : target.automation;
  const a = unsaved ?? open(store, target as string)?.automation;
  if (!a) return NOT_FOUND;
  const id = a.id;
  const whole = { ...hand, whole: true as const };
  const given = request.fields ?? {};
  if (!given || typeof given !== "object" || Array.isArray(given)) return BAD;
  const trigger =
    request.trigger ??
    a.steps.find((s) => isTrigger(s) && s.type === "manual")?.id ??
    a.steps.find(isTrigger)?.id;
  if (typeof trigger !== "string" || !a.steps.some((s) => s.id === trigger && isTrigger(s)))
    return BAD;
  const triggerType = a.steps.find((s) => s.id === trigger)?.type;
  const lent = store.access.as([actorOfAutomation(id), ...(hand.as ?? [])]);
  const seen = readWhole(lent, undefined, hand.zone);
  const givenRow =
    (unsaved
      ? null
      : readable(store, id, hand.as, boniTestRow(store, id, triggerType, given), seen)) ??
    failureTestRow(store, a, trigger, hand.now) ??
    changeTestRow(seen, a, trigger, given, hand);
  const boniRow: TestInput["fields"] | null =
    givenRow && rowLabelled(givenRow, entering(store, id));
  const fields: Record<string, Cell> = boniRow
    ? boniRow.json
    : (triggerType === "schedule" || triggerType === SITUATION_TYPE) && given.date === undefined
      ? { ...given, date: hand.now }
      : given;
  const prints = stepPrints(a, { [trigger]: asDeclared(a, trigger, fields) }, sha256);
  const input: TestInput = {
    automation: a,
    trigger,
    fields: boniRow ?? { json: fields, label: said },
    startedBy: startedInTest(triggerType),
    prints,
  };
  let execution: TestExecution;
  try {
    execution = await runTest(input, {
      ...testDeps(store, id, whole, box, unsaved).deps,
      web: lastWebs(store, id),
    });
  } catch (e) {
    if (e instanceof CannotRun)
      return {
        state: "invalid",
        problems: e.problems.slice(0, 20).map((p) => `${p.step ?? "automation"}:${p.code}`),
        ran: [],
        steps: [],
        asked: 0,
      };
    throw e;
  }
  const sum = (x: Record<string, number | readonly unknown[]>) =>
    Object.values(x).reduce<number>((n, v) => n + (typeof v === "number" ? v : v.length), 0);
  // What a «Código» or an «Agente» would ask is in its record's writes, not in its count, which is a real run's.
  const byCode = (r: StepRecord | undefined) =>
    r?.writes?.kind === "tested" && r.writes.asks ? r.writes.records.length : 0;
  const byId = new Map(a.steps.map((s) => [s.id, s]));
  return {
    state: execution.state,
    problems: [],
    ran: execution.ran,
    steps: execution.ran.flatMap((step) => {
      const r = execution.steps[step];
      if (!r) return [];
      const why = r.error ? stepErrorCode(r.error) : undefined;
      return [
        {
          step,
          type: byId.get(step)?.type ?? "",
          state: r.state,
          in: sum(r.in),
          out: sum(r.out),
          failed: r.failed,
          asked: r.asked + byCode(r),
          ...(typeof why === "string" ? { error: why } : {}),
        },
      ];
    }),
    asked: execution.ran.reduce(
      (n, step) => n + byCode(execution.steps[step]),
      execution.asked.length,
    ),
    ...(execution.error ? { failedAt: execution.error.step } : {}),
  };
}

/**
 * A document kept nowhere, tried whole from one of its triggers as `tryOnly` tries it, with its rows: what «Funciones»
 * reads the result of a function's test from (functions.ts).
 */
export const tryDocument = (
  store: UserStore,
  automation: Automation,
  trigger: string,
  hand: Hand & { trust: Trust; zone: string },
  box: Box,
): Promise<TestExecution> =>
  runTest(
    {
      automation,
      trigger,
      fields: { json: {}, label: typedLabel(hand) },
      startedBy: startedInTest("manual"),
      prints: stepPrints(automation, {}, sha256),
    },
    testDeps(store, automation.id, hand, box, automation).deps,
  );

/** A test's deps: the run's, with the saved rows a write reads kept to say what it would leave (AU-168). */
function testDeps(
  store: UserStore,
  id: string,
  hand: Hand & { trust: Trust; zone: string },
  box: Box,
  unsaved?: Automation,
): { deps: RunDeps; saved: Map<string, Record<string, Cell>> } {
  const target = unsaved ? { id, automation: unsaved } : id;
  const own = runDeps(store, target, hand, box);
  const deps = { ...own, calls: testCalls(store, [id], hand, box) };
  const real = deps.collections;
  const saved = new Map<string, Record<string, Cell>>();
  const collections: Collections = {
    ...real,
    async get(collection, rowId) {
      const r = await real.get(collection, rowId);
      if (r) saved.set(rowId, r.json);
      return r;
    },
  };
  return { deps: { ...deps, collections }, saved };
}

/**
 * How a test calls others (AU-112): the version of each that runs now, tried inside this test, so nothing is saved nor
 * kept of it. One that would stop to ask or to wait cannot go on inside a test, and says so. `chain`: the automations it
 * comes through, the caller first.
 */
function testCalls(
  store: UserStore,
  chain: readonly [string, ...string[]],
  hand: Hand & { trust: Trust; zone: string },
  box: Box,
): CallPort {
  return {
    shape: (to) => calledShape(store, chain[0], to),
    async call(c) {
      const { version, trigger } = calledNow(store, chain, c);
      const to = c.automation;
      const { automation } = version;
      const tried = { id: to, automation, names: version.names };
      const callers = [...chain.map(actorOfAutomation), ...(hand.as ?? [])];
      const caller = { ...hand, as: callers };
      const own = runDeps(store, tried, caller, box);
      let e: Execution;
      try {
        e = await runAutomation(
          {
            automation,
            trigger,
            fields: { ...c.fields, path: c.path },
            test: true,
            startedBy: "automation",
          },
          { ...own, calls: testCalls(store, [to, ...chain], hand, box), mostMs: c.left },
        );
      } catch (x) {
        if (x instanceof CannotRun) throw callFault("call.failed");
        throw x;
      }
      if (e.state === "waiting") throw callFault("call.asks");
      if (e.state === "failed") throw callFault("call.failed");
      return { kind: "done", run: null, rows: returnedRows(automation, e) };
    },
    answer: () => Promise.reject(callFault("call.asks")),
  };
}

/**
 * The test that waits goes on with its panel's answers (AU-203): from what it kept, with the draft it started with,
 * deciding only what waited. None waits (answered already, another test since, a restart): `not-found`. An answer
 * that does not fit its question: `bad-request`, and it goes on waiting.
 */
async function answerTest(
  store: UserStore,
  id: string,
  given: NonNullable<TestRequest["answers"]>,
  hand: Hand & { trust: Trust; zone: string },
  box: Box,
): Promise<TestAnswer | ServiceError> {
  const waiting = waitingOf(store);
  const w = waiting.get(id);
  if (!w || !open(store, id)) return NOT_FOUND;
  const answers = testAnswers(w.execution, given, hand);
  if (!answers) return BAD;
  const { step: _step, kept: _kept, prints: _prints, pinned: _pinned, ...input } = w.input;
  // What decides now: the steps the test left waiting or queued; the rest keep the test they had.
  const now = w.execution.order.filter((step) => {
    const st = w.execution.steps[step]?.state;
    return st === "waiting" || st === "queued";
  });
  const { deps, saved } = testDeps(store, id, hand, box);
  let resumed: Execution;
  try {
    const steps = closeKept(store, input.automation, w.execution.steps, () => w.execution.started);
    resumed = await resume({ ...input, test: true }, deps, { ...w.execution, steps }, answers);
  } catch (e) {
    if (e instanceof CannotRun) return BAD;
    throw e;
  }
  waiting.delete(id);
  const execution: TestExecution = {
    ...resumed,
    ran: w.execution.ran,
    reused: w.execution.reused,
    pinned: w.execution.pinned,
  };
  return keptTest(store, id, { ...w, execution }, now, saved, hand, []);
}

/**
 * What a test keeps once it ran (AU-91, AU-99): each step it decided now as that step's last test, its pins, the
 * whole «Probar» as a run marked as a test once it ended, and, while it waits, the test itself for its panel.
 */
function keptTest(
  store: UserStore,
  id: string,
  w: WaitingTest,
  decided: readonly string[],
  saved: ReadonlyMap<string, Record<string, Cell>>,
  hand: Hand & { trust: Trust; zone: string },
  pinnedKept: Parameters<UserStore["journal"]["keepAutomationTests"]>[1],
): TestAnswer {
  const { execution, request, input } = w;
  const a = input.automation;
  const prints = input.prints;
  const started = hand.now;
  const byId = new Map(a.steps.map((s) => [s.id, s]));
  store.journal.keepAutomationTests(
    id,
    decided.flatMap((step) => {
      const record = execution.steps[step];
      const s = byId.get(step);
      if (!record || !s) return [];
      const writer = writes(s);
      const rows: Record<string, string[]> = {};
      let wouldWrite = 0;
      for (const [output, list] of Object.entries(record.out)) {
        if (writer && output !== OUT.error) wouldWrite += list.length;
        rows[output] = list.map((r) => {
          if (!writer || output === OUT.error) return JSON.stringify(r);
          const would = wouldOf(s, r);
          const before = would === "create" ? null : (saved.get(r.origin?.id ?? "") ?? null);
          return JSON.stringify({ ...r, would, before } satisfies KeptRow);
        });
      }
      const { out, writes: asked, ...rest } = record;
      const would = codeWould(asked);
      if (would) wouldWrite += asked?.records.length ?? 0;
      const clock = keep(execution, step, prints[step] ?? "")?.clock;
      const keptRecord: KeptRecord = {
        ...rest,
        out: Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.length])),
        wouldWrite,
        ...(would ? { would } : {}),
        trigger: request.trigger,
        ...(clock ? { clock } : {}),
      };
      return [
        { step, print: prints[step] ?? "", at: started, record: JSON.stringify(keptRecord), rows },
      ];
    }),
  );
  if (pinnedKept.length) store.journal.keepAutomationTests(id, pinnedKept);
  // A test that reaches a «Preguntar» waits (AU-203): its panel answers it, and it is kept as a run once it ends.
  if (execution.state === "waiting") {
    const waiting = waitingOf(store);
    waiting.set(id, w);
    for (const key of waiting.keys()) {
      if (waiting.size <= WAITING_TESTS) break;
      waiting.delete(key);
    }
  }
  const run =
    request.step === undefined && execution.state !== "waiting"
      ? keepTestRun(store, id, a, execution, request, hand)
      : undefined;
  // Of the tests, the last 20 stay (AU-103).
  if (run) pruneRuns(store, id);
  return {
    state: execution.state,
    problems: [],
    ms: execution.ms,
    ran: execution.ran,
    reused: execution.reused,
    pinned: execution.pinned,
    ...(run ? { run } : {}),
    tests: views(keptTests(store, id), prints, sayer(store, a)),
    ...(execution.error ? { failedAt: execution.error.step } : {}),
    ...(execution.reply ? { reply: execution.reply } : {}),
  };
}

/** What a test that asks no web is given: the rows of his last test of each step (IN-11). */
const lastWebs = (store: UserStore, id: string): WebPort =>
  testedPort((step) => {
    const why = addressFault(addressOf(step));
    if (why) return { record: { tries: 0 }, fault: new WebFault("web.address", { why }) };
    const kept = keptTests(store, id).get(step.id)?.kept;
    if (kept?.state !== "done" || !kept.web) return null;
    const { out } = recordOf(store, id, kept, step.id);
    return { record: kept.web, rows: (out[OUT.main] ?? []).map((r) => r.json) };
  });

/** A step's kept test as the engine keeps one: its record with its rows read back, and the instant and seed it ran with. */
function keptOf(
  store: UserStore,
  id: string,
  t: AutomationTestRow & { kept: KeptRecord },
  step: string,
): Kept {
  return {
    print: t.print,
    at: t.at,
    record: recordOf(store, id, t.kept, step),
    ...(t.kept.clock ? { clock: t.kept.clock } : {}),
  };
}

/** A kept test as the engine's record, its rows read back: what «Probar paso» reuses. */
function recordOf(store: UserStore, id: string, k: KeptRecord, step: string): StepRecord {
  const { out, wouldWrite: _w, trigger: _t, clock: _c, would: _wd, ...rest } = k;
  const rows: Record<string, Row[]> = {};
  for (const [output, n] of Object.entries(out))
    rows[output] = store.journal
      .automationTestRows(id, step, output, 0, n)
      .map((r) => rowOfKept(r as KeptRow));
  return { ...rest, out: rows };
}

const rowOfKept = (k: KeptRow): Row => {
  const { would: _w, before: _b, ...row } = k;
  return row;
};

/** A row as the step view paints it: its values, and of each field whether it came from outside. */
export interface RowView {
  json: Record<string, Cell>;
  /** The row's label and, only where they differ, each field's (AU-162): what «de fuera» is painted from. */
  label: Label;
  fields?: Record<string, Label>;
  /** For a row a test would write («Haría esto», AU-72): the saved row as it is now, or null for one it would make. */
  before?: Record<string, Cell> | null;
  /** `create`, `update` or `trash`, for such a row. */
  would?: AskedAction;
}

/** A kept row: the engine's row and, for one a write step gives, what it would do and the saved row it read. */
type KeptRow = Row & { would?: RowView["would"]; before?: RowView["before"] };

const viewOf = (k: KeptRow): RowView => ({
  json: k.json,
  label: k.label,
  ...(k.fields && Object.keys(k.fields).length
    ? { fields: Object.fromEntries(Object.entries(k.fields).map(([f, l]) => [f, l.label])) }
    : {}),
  ...(k.would ? { would: k.would, before: k.before ?? null } : {}),
});

/** The kept output rows that came into a step by one input, as the engine joined them: by arrow, in its order. */
function inputSources(
  a: Automation,
  kept: ReadonlyMap<string, { kept: KeptRecord }>,
  step: string,
  input: string,
): { step: string; output: string; count: number }[] {
  const mine = kept.get(step)?.kept;
  if (!mine) return [];
  let order: string[];
  try {
    order = executionOrder(a, mine.trigger);
  } catch {
    return [];
  }
  return arrowsInto(a, order, step, input).map((arrow) => ({
    step: arrow.from.step,
    output: arrow.from.output,
    count: kept.get(arrow.from.step)?.kept.out[arrow.from.output] ?? 0,
  }));
}

/** Rows `offset` to `offset + limit` of a list made of several kept outputs one after another. */
function pageAcross(
  store: UserStore,
  id: string,
  parts: readonly { step: string; output: string; count: number }[],
  offset: number,
  limit: number,
): KeptRow[] {
  const out: KeptRow[] = [];
  let at = 0;
  for (const p of parts) {
    if (out.length >= limit) break;
    const from = Math.max(0, offset + out.length - at);
    if (from < p.count)
      out.push(
        ...(store.journal.automationTestRows(
          id,
          p.step,
          p.output,
          from,
          limit - out.length,
        ) as KeptRow[]),
      );
    at += p.count;
  }
  return out;
}

/**
 * Some rows of the last test of a step (AU-71, AU-72): of one of its outputs, or of what came in by one of its
 * inputs (the rows the steps before it gave, joined in the engine's order). `ROWS_PAGE` at most per call, whatever
 * `limit` says; `total` is how many there are. Read from the kept chunks, never the whole test (A-15).
 */
export function testRows(
  store: UserStore,
  id: string,
  at: { step: string; side: "in" | "out"; name: string; offset: number; limit: number },
): { rows: RowView[]; total: number } | ServiceError {
  const o = open(store, id);
  if (!o) return NOT_FOUND;
  if (
    !at ||
    (at.side !== "in" && at.side !== "out") ||
    !Number.isInteger(at.offset) ||
    !Number.isInteger(at.limit) ||
    at.offset < 0 ||
    at.limit < 0
  )
    return BAD;
  const limit = Math.min(at.limit, ROWS_PAGE);
  const kept = keptTests(store, id);
  const k = kept.get(at.step)?.kept;
  if (!k) return NOT_FOUND;
  if (at.side === "out") {
    if (!(at.name in k.out)) return BAD;
    const rows = store.journal.automationTestRows(id, at.step, at.name, at.offset, limit);
    return { rows: rows.map((r) => viewOf(r as KeptRow)), total: k.out[at.name] ?? 0 };
  }
  if (!(at.name in k.in)) return BAD;
  const parts = inputSources(o.automation, kept, at.step, at.name);
  const rows = pageAcross(store, id, parts, at.offset, limit);
  return {
    rows: rows.map(viewOf),
    total: parts.reduce((n, p) => n + p.count, 0),
  };
}

const ENTITY_ID = /^e_[0-9a-z]{26}$/;
/**
 * A page of rows with the titles of the records its values point to, by id: the screen says a related record by its
 * title, never by its id (task 222). Only what the page holds is asked, a list and an object looked into one level;
 * one that is gone has none. The rows go to the owner's hand alone (routes.ts), and so do these.
 */
export function withTitles<P extends { rows: readonly RowView[] }>(
  store: UserStore,
  page: P,
): P & { titles: Record<string, string> } {
  const types = store.schema().types;
  const titles: Record<string, string> = {};
  const look = (v: unknown, deep: boolean): void => {
    if (typeof v === "string") {
      if (titles[v] !== undefined || !ENTITY_ID.test(v)) return;
      const e = store.get(v)?.entity;
      const title = e && e.deleted === undefined && e.values[types[e.type]?.titleField ?? ""];
      if (typeof title === "string" && title.trim()) titles[v] = title;
    } else if (deep && v && typeof v === "object") for (const x of Object.values(v)) look(x, false);
  };
  for (const r of page.rows)
    for (const values of [r.json, r.before ?? {}])
      for (const v of Object.values(values)) look(v, true);
  return { ...page, titles };
}

/**
 * What the app previews a step's expressions with (AU-20): the first row that came into the step and, for each step
 * before it by name, the row that one comes from (`item`: null when no row pairs with it) and its first and last
 * rows. One call when a step is opened and after each test; the app resolves every keystroke itself.
 */
export function testSample(
  store: UserStore,
  id: string,
  step: string,
):
  | {
      current: RowView | null;
      total: number;
      steps: Record<string, { item: RowView | null; first: RowView | null; last: RowView | null }>;
    }
  | ServiceError {
  const o = open(store, id);
  if (!o) return NOT_FOUND;
  const a = o.automation;
  const byId = new Map(a.steps.map((s) => [s.id, s]));
  const here = byId.get(step);
  if (!here) return BAD;
  const kept = keptTests(store, id);

  /** The rows a step's inputs joined (as `arriving`: each input cut to one with «Solo la primera fila»). */
  const joined = (s: Step) =>
    inputsOf(s).flatMap((input) => {
      const parts = inputSources(a, kept, s.id, input);
      const firstOnly = s.settings?.firstRowOnly ?? SETTINGS_DEFAULTS.firstRowOnly;
      return firstOnly ? cutTo(parts, 1) : parts;
    });
  /** The row at `index` of a joined list, with the step that made it. */
  const rowAt = (parts: ReturnType<typeof joined>, index: number) => {
    let at = 0;
    for (const p of parts) {
      if (index < at + p.count) {
        const [r] = store.journal.automationTestRows(id, p.step, p.output, index - at, 1);
        return r ? { row: r as KeptRow, step: p.step } : null;
      }
      at += p.count;
    }
    return null;
  };

  const into = joined(here);
  const total = into.reduce((n, p) => n + p.count, 0);
  const first = rowAt(into, 0);
  const steps: Record<
    string,
    { item: RowView | null; first: RowView | null; last: RowView | null }
  > = {};
  for (const before of arrowAncestors(a, step)) {
    const s = byId.get(before);
    if (!s || before === step) continue;
    const outs = outputsOf(s)
      .filter((x) => x !== OUT.error)
      .map((output) => ({
        step: before,
        output,
        count: kept.get(before)?.kept.out[output] ?? 0,
      }));
    const n = outs.reduce((m, p) => m + p.count, 0);
    // `.item`: back through the rows each one comes from, until one of this step's (the engine's `scope`).
    let item: RowView | null = null;
    let cursor = first;
    while (cursor) {
      if (cursor.step === before) {
        item = viewOf(cursor.row);
        break;
      }
      const maker = byId.get(cursor.step);
      if (!maker || cursor.row.parent === null) break;
      cursor = rowAt(joined(maker), cursor.row.parent);
    }
    const at = (i: number) => {
      const r = i >= 0 && i < n ? rowAt(outs, i) : null;
      return r ? viewOf(r.row) : null;
    };
    steps[s.name] = { item, first: at(0), last: at(n - 1) };
  }
  return { current: first ? viewOf(first.row) : null, total, steps };
}

/** The first `n` rows of a list made of parts. */
function cutTo<P extends { count: number }>(parts: readonly P[], n: number): P[] {
  const out: P[] = [];
  let left = n;
  for (const p of parts) {
    if (left <= 0) break;
    const c = Math.min(p.count, left);
    if (c > 0) out.push({ ...p, count: c });
    left -= c;
  }
  return out;
}

/** What is kept of a step's record: everything but its rows (store's `AutomationTestRow.record`). */
export type KeptRecord = Omit<StepRecord, "out" | "writes"> & {
  out: Record<string, number>;
  wouldWrite: number;
  /** A «Código»'s requests in that test (AU-181), cut to `WOULD_ROWS` rows. */
  would?: CodeWould;
  /** The trigger that test started in: what tells which arrows brought its input (`arrowsInto`). */
  trigger: string;
  /**
   * The instant and the seed its JavaScript ran with (AU-34), when it had any: what a preview of one of its
   * expressions is calculated with, so it shows what the test gave (AU-27).
   */
  clock?: { now: number; seed: number };
};

/** Which value to preview: the step, the path to the value in its parameters (as `Problem.param`) and the row. */
export interface PreviewRequest {
  step: string;
  param: string;
  row: number;
  /**
   * The expression as it is being written (AU-23): the line under it is asked when the owner stops typing, before the
   * draft with it is kept, so it is previewed in the draft's place. Absent: the draft's own value.
   */
  expr?: string;
}

/**
 * The longest text a preview takes: a `{{ }}`'s own limit (`code.long`), so that the request's line, with the text in
 * it, stays under what the server reads of a request's head (16 KB). The app asks for none longer.
 */
export const PREVIEW_CHARS = CODE_LIMITS.expressionChars;

/**
 * The step with the value at `path` (as `Problem.param` writes one: of its parameters, or a fixed value of an
 * «Agente»'s connection, `agentFixed`) replaced; undefined if it has none.
 */
function withValue(step: Step, path: string, value: ParamValue): Step | undefined {
  const put = (v: ParamValue, keys: string[]): ParamValue | undefined => {
    const [k, ...rest] = keys;
    if (k === undefined) return value;
    if (Array.isArray(v)) {
      const i = Number(k);
      if (!Number.isInteger(i) || i < 0 || i >= v.length) return undefined;
      const inner = put(v[i] as ParamValue, rest);
      return inner === undefined ? undefined : v.map((x, j) => (j === i ? inner : x));
    }
    if (typeof v !== "object" || v === null || isExpr(v) || !Object.hasOwn(v, k)) return undefined;
    const inner = put((v as Record<string, ParamValue>)[k] as ParamValue, rest);
    return inner === undefined ? undefined : { ...(v as Record<string, ParamValue>), [k]: inner };
  };
  if (agentFixed(step).some(([at]) => at === path)) {
    const connections = put(step.connections as unknown as ParamValue, path.split(".").slice(1));
    return connections
      ? { ...step, connections: connections as unknown as Connection[] }
      : undefined;
  }
  const params = put(step.params as ParamValue, path.split(".")) as Step["params"] | undefined;
  return params && { ...step, params };
}

/**
 * The line under an expression (AU-23, AU-27): what it is worth with one row of its step's kept input, calculated by
 * the engine's `preview` with the box, the rows the draft's tests kept and the instant and seed of the step's own kept
 * test, so it is what the test gave. It reads no collection and keeps nothing. `GET …/test/preview` calls it (F14c
 * P1), with the text being typed in `expr`; box.test.ts times it with 3,000 rows as he types (A-15).
 */
export async function previewExpression(
  store: UserStore,
  id: string,
  request: PreviewRequest,
  hand: Hand & { zone: string },
  box: Box = sandboxBox(),
): Promise<Preview | ServiceError> {
  const o = open(store, id);
  if (!o) return NOT_FOUND;
  const a = o.automation;
  if (
    !request ||
    typeof request.step !== "string" ||
    typeof request.param !== "string" ||
    !Number.isSafeInteger(request.row) ||
    request.row < 0 ||
    !a.steps.some((s) => s.id === request.step) ||
    (request.expr !== undefined &&
      (typeof request.expr !== "string" || request.expr.length > PREVIEW_CHARS))
  )
    return BAD;
  let draft = a;
  if (request.expr !== undefined) {
    const text = request.expr;
    const steps: Step[] = [];
    for (const s of a.steps) {
      if (s.id !== request.step) {
        steps.push(s);
        continue;
      }
      const next = withValue(s, request.param, { expr: text });
      if (!next) return BAD;
      steps.push(next);
    }
    draft = { ...a, steps };
  }
  const keptRows = keptTests(store, id);
  const prints = stepPrints(draft, testedFields(store, draft, keptRows), sha256);
  const kept: Record<string, Kept> = {};
  // A stale test is never what the preview is calculated with (`preview` says to test it again): its rows are not read.
  for (const [step, t] of keptRows)
    if (t.kept.state === "done" && t.print === prints[step])
      kept[step] = keptOf(store, id, t, step);
  // The step's own test gives the instant and the seed even once its expression changed (it is being typed, or was
  // kept since): the rows it previews with are of that test, and so is their hour.
  const clock = keptRows.get(request.step)?.kept.clock ?? { now: hand.now, seed: 0 };
  try {
    return await preview(
      {
        automation: draft,
        step: request.step,
        param: request.param,
        row: request.row,
        kept,
        prints,
        now: clock.now,
        seed: clock.seed,
        zone: hand.zone,
        locale: "es",
      },
      box,
    );
  } catch (e) {
    // `preview` throws only for a parameter the step does not have.
    if (e instanceof Error && !("why" in e)) return BAD;
    throw e;
  }
}
