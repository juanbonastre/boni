// What an account's store holds and which engine its turns would take (tasks 35, 184 and 247): counts and codes, read once and never written, for `diagnose`, the app and an assistant.
import {
  type Plan,
  RUN_LIMITS,
  rowCollectionIn,
  someOpaque,
  type ToolRegistry,
  turnDetail,
  turnFieldIn,
  turnRoute,
} from "@boni/agent";
import { MS_DAY } from "@boni/calendar";
import type { HistoryPhase, Storage, UserStore } from "@boni/store";
import { serverRegistry } from "./actions.ts";
import type { KeptCopy } from "./backups.ts";
import { type PartsUsed, partsToldToModels, partsUsed } from "./partsUsed.ts";
import type { SlowView } from "./slowDays.ts";

/** How far back the engines' count reads the turns (AU-256). */
export const TURN_MEASURE_DAYS = 90;

/** Read from a store, on whatever thread it is open (measureWorker.ts: one of its own). */
export interface StoreMeasures {
  /** When they were read. */
  at: number;
  storage: Storage;
  /** The runs' plans (in `storage.other`, DT-06). */
  plans: { runs: number; bytes: number };
  turns: TurnEngines;
  /** The history's move to facts (docs/datos.md §6.2). */
  history: HistoryMeasure;
  /** How many times a day each part of Boni is used (D-199). */
  used: PartsUsed;
  /** How long each part took to read, in ms: the cost of asking, on this machine. */
  took: { storage: number; turns: number; used: number };
}

/** Where the history's move is, and what it found: counts only, none of them of what a change says. */
export interface HistoryMeasure {
  phase: HistoryPhase;
  /** Changes in the log, how many are facts and how many have no old form any more. */
  changes: number;
  converted: number;
  emptied: number;
  /** Since when both forms are kept (epoch ms). */
  since: number | null;
  /** Records completed with what was found, and what does not agree (it stops the move). */
  found: number;
  bad: number;
  stopped: boolean;
}

const historyMeasure = (store: UserStore): HistoryMeasure => {
  const { phase, last, converted, emptied, since, found, bad, stopped } = store.history.status();
  return {
    phase,
    changes: last,
    converted,
    emptied,
    since,
    found,
    bad: bad.length,
    stopped,
  };
};

export function measureStore(store: UserStore, now: number, zone: string): StoreMeasures {
  const t0 = performance.now();
  const storage = store.audit.storage();
  const plans = store.journal.planBytes();
  const t1 = performance.now();
  const turns = turnEngines(store, now - TURN_MEASURE_DAYS * MS_DAY, now + 1);
  const t2 = performance.now();
  const used = partsUsed(store, now, zone);
  const t3 = performance.now();
  return {
    at: now,
    storage,
    plans,
    turns,
    history: historyMeasure(store),
    used,
    took: {
      storage: Math.round(t1 - t0),
      turns: Math.round(t2 - t1),
      used: Math.round(t3 - t2),
    },
  };
}

/** What the app shows and an assistant is told. */
export interface MeasuresView {
  at: number;
  took: StoreMeasures["took"];
  /** Bytes, and how many of each thing. */
  size: {
    total: number;
    database: number;
    collections: { name: string; records: number; bytes: number; history: number }[];
    files: { count: number; bytes: number };
    calls: { count: number; bytes: number };
    audit: { actions: number; bytes: number };
    runs: { count: number; bytes: number };
    /** What none of them is: indexes, the search, free pages. */
    rest: number;
  };
  turns: TurnEngines & { days: number };
  history: HistoryMeasure;
  used: PartsUsed;
  /** What was slow on the last days; null where it is not kept. */
  slow: SlowView | null;
  /** The copies kept and whether each would come back whole (A-58), the newest first; null where none is made. */
  copies: KeptCopy[] | null;
}

/**
 * The measures as they are said. `nameOf`: a collection's name, or null for one that is not to be said: it goes
 * without a trace of its own, its bytes in `rest` with what has no name (a model's view, mcp.ts).
 */
export function measuresView(
  m: StoreMeasures,
  slow: SlowView | null,
  copies: KeptCopy[] | null,
  nameOf: (type: string) => string | null,
): MeasuresView {
  const s = m.storage;
  const collections = s.types
    .flatMap((t) => {
      const name = nameOf(t.type);
      return name === null ? [] : [{ name, records: t.rows, bytes: t.bytes, history: t.history }];
    })
    .sort((a, b) => b.bytes + b.history - (a.bytes + a.history));
  const known =
    collections.reduce((n, c) => n + c.bytes + c.history, 0) +
    s.files.bytes +
    s.modelCalls.bytes +
    s.audit.bytes +
    m.plans.bytes;
  return {
    at: m.at,
    took: m.took,
    size: {
      total: s.total,
      database: s.database,
      collections,
      files: s.files,
      calls: { count: s.modelCalls.rows, bytes: s.modelCalls.bytes },
      audit: { actions: s.audit.actions, bytes: s.audit.bytes },
      runs: { count: m.plans.runs, bytes: m.plans.bytes },
      rest: s.total - known,
    },
    turns: { days: TURN_MEASURE_DAYS, ...m.turns },
    history: m.history,
    used: m.used,
    slow,
    copies,
  };
}

/** The measures as a model is told them. */
export type ModelMeasures = Omit<MeasuresView, "size" | "copies"> & {
  size: Omit<MeasuresView["size"], "files" | "database">;
  copies: Omit<KeptCopy, "lost">[] | null;
};

/** The routes and files of what Boni records by itself (observations/): a slow one of them would say that it does (D-99). */
const RECORDED =
  /\/api\/(?:observations|data\/(?:places|situations))|\b(?:observations|keeper|derived|segments|analysis|places|situations?|happening)\.ts\b/;
/** Whether a name of the code may be told to a model: not one of those. */
export const unrecordedName = (name: string): boolean => !RECORDED.test(name);
const unrecorded = (slow: SlowView): SlowView => ({
  ...slow,
  days: slow.days.flatMap((d) => {
    const [work, held] = [d.work, d.held].map((l) => l.filter((x) => unrecordedName(x.name)));
    return work?.length || held?.length ? [{ ...d, work: work ?? [], held: held ?? [] }] : [];
  }),
});

/**
 * `measuresView` for a model. `nameOf` gives only the names it may see whole. The files and the database are never
 * told apart from the rest: how many files there are, or their size, would say something of a closed collection's
 * attachments, and leaving them out only when there is one would say that there is one. Nor how many a copy lacks.
 */
export function modelMeasures(
  m: StoreMeasures,
  slow: SlowView | null,
  copies: KeptCopy[] | null,
  nameOf: (type: string) => string | null,
): ModelMeasures {
  const { size, ...v } = measuresView(m, slow && unrecorded(slow), copies, nameOf);
  const { files, database: _, ...said } = size;
  return {
    ...v,
    size: { ...said, rest: size.rest + files.bytes },
    used: partsToldToModels(v.used),
    copies: copies && copies.map(({ lost: _lost, ...c }) => c),
  };
}

/** What `turnEngines` counts: the conversation's turns of a period, by the engine `turnRoute` gives each today. */
export interface TurnEngines {
  /** Turns with a plan read. */
  turns: number;
  /** Those `turnRoute` sends to the new engine. */
  onNew: number;
  /** Of those, the ones that run step by step (AU-267), by why the translator's document would not do (`TURN_STEPS`). */
  bySteps: Record<string, number>;
  /** Those kept on the old one, by reason: none, since no plan of a turn is (AU-264); kept for the apps that show it. */
  before: Record<string, number>;
  /** Within each reason that says one (`op`, `tool`, `translation`), by what it was: `<reason> <code>`. */
  detail: Record<string, number>;
  /**
   * A page's buttons with «Hace: Acción»: counted apart. A pressed one goes through `turnRoute` with what it binds
   * (AU-263), and its saved plan keeps no bound values to route again.
   */
  buttons: number;
  /** Plans that are not a plan any more (an older shape): counted, never guessed. */
  unreadable: number;
}

/**
 * AU-256: how many of the conversation's real turns would run on each engine today, without reading any of them: each
 * turn's saved plan (`runs.plan`) goes through `turnRoute` again with today's actions, one at a time, and only counts
 * and the codes of Boni's code come out (no text, no collection's or field's name: D-14). A plan the new engine refuses
 * at its start (`invalid`) is said only by running it. A page's button is told apart by its one call over what it binds (`$record`,
 * `$values`), as `buttons.ts` writes it; a page's chat and a flow by hand have a flow and are not read.
 */
export function turnEngines(
  store: UserStore,
  from: number,
  to: number,
  registry: ToolRegistry = serverRegistry(),
): TurnEngines {
  const out: TurnEngines = {
    turns: 0,
    onNew: 0,
    bySteps: {},
    before: {},
    detail: {},
    buttons: 0,
    unreadable: 0,
  };
  const add = (m: Record<string, number>, k: string) => {
    m[k] = (m[k] ?? 0) + 1;
  };
  const rowCollection = rowCollectionIn(store);
  const turnField = turnFieldIn(store);
  const opaque = someOpaque(store);
  for (const { id, plan } of store.journal.turnPlans(from, to)) {
    const steps = (plan as { steps?: unknown } | null)?.steps;
    if (!Array.isArray(steps) || !steps.length) continue;
    out.turns++;
    if (isButton(steps)) {
      out.buttons++;
      continue;
    }
    try {
      const r = turnRoute(
        plan as Plan,
        registry,
        RUN_LIMITS,
        `turno-${id}`,
        rowCollection,
        turnField,
        opaque,
      );
      out.onNew++;
      if (r.by === "translation") continue;
      add(out.bySteps, r.reason);
      // A code again, whatever the plan said: this leaves the server (an assistant reads it).
      for (const d of r.detail ?? []) add(out.detail, `${r.reason} ${turnDetail(d)}`);
    } catch {
      out.unreadable++;
    }
  }
  return out;
}

/** A page's button with «Hace: Acción»: one call whose arguments are what it binds (`actionTurn`, buttons.ts). */
function isButton(steps: unknown[]): boolean {
  if (steps.length !== 1) return false;
  const s = steps[0] as { op?: unknown; args?: Record<string, unknown> } | null;
  if (s?.op !== "call" || !s.args) return false;
  return Object.values(s.args).some((e) => {
    const r = (e as { ref?: unknown } | null)?.ref;
    return r === "$record" || r === "$values";
  });
}
