/**
 * The steps that join automations and decide when what follows runs (docs/automatizaciones.md §5.9, AU-112, AU-118,
 * AU-119, phase F18): «Llamar automatización» and «Devolver», the trigger «Falla una automatización», «Esperar» and «Por
 * tandas». Their keys, their limits, what a run keeps of them, the port a call goes through, and the two questions about
 * a chain of calls: whether it comes back to where it started, and how deep it is.
 *
 * - **A call is another run**, of the version published of the automation it names, with that one's own «Sí», limits and
 *   steps. The engine never runs it: it hands the fields over (`CallPort`) and takes the rows that reached its «Devolver».
 *   Which automation it is, is fixed in the step, so what calls what is known without running anything.
 * - **«Esperar» and a call that waits** leave the run waiting as a «Preguntar» does (AU-203), and it goes on from there.
 * - **«Por tandas»** runs what hangs from it once per group of rows, one after another. Nothing inside it waits: a run
 *   goes on from a step, never from the middle of a group.
 */
import type { Label } from "@boni/entities";
import type { RowOut, StepRecord } from "./engine.ts";
import { StepFault } from "./failures.ts";
import type { Automation, Step } from "./format.ts";
import { START_FROM } from "./pageShow.ts";
import { ASK_TYPE, DAY_MS } from "./people.ts";
import type { Cell, FieldLabel, Row } from "./rows.ts";

export const CALL_TYPE = "call";
export const RETURN_TYPE = "return";
export const WAIT_TYPE = "wait";
export const BATCH_TYPE = "batch";
/** «Falla una automatización» (AU-118), a trigger. */
export const FAILURE_TYPE = "failure";

/**
 * «Llamar automatización»: which one, by its id; «Campos», the ones it asks for and what each is given; and «Se ejecuta»,
 * once with all the rows (born) or once per row.
 */
export const CALL_PARAMS = { automation: "automation", fields: "fields", mode: "mode" } as const;
export const CALL_MODES = ["all", "perRow"] as const;
/** «Esperar»: during a time (an amount of a unit), or until an hour, of a day when one is given. */
export const WAIT_PARAMS = {
  how: "how",
  amount: "amount",
  unit: "unit",
  at: "at",
  day: "day",
} as const;
export const WAIT_HOW = ["for", "until"] as const;
export const WAIT_UNITS = ["minutes", "hours", "days"] as const;
export type WaitUnit = (typeof WAIT_UNITS)[number];
export const BATCH_PARAMS = { size: "size" } as const;
/** «Falla una automatización»: any of them, or the ones of a list. */
export const FAILURE_PARAMS = { which: "which", automations: "automations" } as const;
export const FAILURE_WHICH = ["all", "some"] as const;
/** What «Falla una automatización» gives, in one row: which failed, in which step, why, when, and its run. */
export const FAILURE_ROW = {
  automation: "automation",
  name: "name",
  step: "step",
  reason: "reason",
  date: "date",
  run: "run",
} as const;

/** «La pueden iniciar» (AU-111), beside `page`: other automations, by «Llamar automatización». */
export const FROM_AUTOMATIONS = "automation";

/**
 * How deep a chain of calls goes, the first automation counted (decision 3 of §10: three, as a flow of before had one),
 * and how many times one «Llamar automatización» calls in «Una vez por fila» (each is a run of its own, kept whole).
 */
export const CALL_LIMITS = { depth: 3, calls: 50 } as const;
/** «Esperar» waits 30 days at most, as a «Preguntar» does (`ASK_LIMITS.waitDays`). */
export const WAIT_LIMITS = { days: 30 } as const;
export const BATCH_LIMITS = { size: { born: 10, max: 1_000 } } as const;

const UNIT_MS: Readonly<Record<WaitUnit, number>> = {
  minutes: 60_000,
  hours: 3_600_000,
  days: DAY_MS,
};
/** How long an amount of a unit is: a day is 24 hours of instants, as a question's wait. */
export const waitMs = (amount: number, unit: WaitUnit): number => amount * UNIT_MS[unit];

// ---------------------------------------------------------------- what a run keeps

/** What a «Llamar automatización» did: which one it called and the run of each call, in order (none in a test). */
export interface CalledRecord {
  automation: string;
  /** How many calls it made: in a test they leave no run. */
  times: number;
  runs: string[];
  /** The call it waits on: its run, the row it was made for, and when the run looks at it again by itself. */
  pending?: { run: string; unit: number; until: number };
}
/** What an «Esperar» waits for. In a test, and when the hour had passed, it is where it would have waited to. */
export interface WaitRecord {
  until: number;
}
/** What a «Por tandas» made of its rows. */
export interface BatchRecord {
  size: number;
  groups: number;
}

/** A day and an hour as they are written, with the seconds and the zone when they are. */
const MOMENT =
  /^(\d{4}-\d{2}-\d{2})[T ]((?:[01]\d|2[0-3]):[0-5]\d)(?::([0-5]\d(?:\.\d+)?))?(Z|[+-]\d{2}:?\d{2})?$/;
const isDay = (day: string): boolean => {
  const at = Date.parse(`${day}T00:00:00Z`);
  return !Number.isNaN(at) && new Date(at).toISOString().startsWith(day);
};

/**
 * A value given to a field another automation asks for, as that field takes it: an amount of money by its number, an
 * instant a collection keeps as text by its moment, a number or a yes or no as text. A day and an hour with no zone
 * are the owner's, by `at`: never the zone of the machine that reads them. One that is not of the type is left as it is,
 * and the call says so (`call.fields`).
 */
export function asAsked(type: string, v: Cell, at: (day: string, time: string) => number): Cell {
  if (v === null || v === "") return type === "text" ? v : null;
  if (type === "text") return typeof v === "number" || typeof v === "boolean" ? String(v) : v;
  if (type === "number") {
    const n =
      typeof v === "object" && !Array.isArray(v) && typeof v.amount === "number" ? v.amount : v;
    return typeof n === "string" && n.trim() && Number.isFinite(Number(n)) ? Number(n) : n;
  }
  if (type === "datetime" && typeof v === "string") {
    const [, day, time, seconds, zone] = MOMENT.exec(v) ?? [];
    // A day the calendar does not have (30 February) is no moment.
    if (!day || !time || !isDay(day)) return v;
    if (!zone) return at(day, time) + Math.round(Number(seconds ?? 0) * 1_000);
    const instant = Date.parse(v);
    return Number.isNaN(instant) ? v : instant;
  }
  return v;
}

// ---------------------------------------------------------------- the port

/** One call: what the fields of the other one's trigger are given, each with its label. */
export interface Call {
  automation: string;
  /** The step that calls. */
  step: string;
  fields: { json: Record<string, Cell>; label: Label; fields: Record<string, FieldLabel> };
  /** What decided that this call is made (AU-164): it goes on deciding in the one called. */
  path: Label | null;
  /** How long it may take with all it calls (ms): what is left to this one, since they go in one turn of the lane. */
  left: number;
}
export type CallAnswer =
  /** It ended well. `rows`: what reached its «Devolver»; null when it has none. */
  | { kind: "done"; run: string | null; rows: readonly CalledRow[] | null }
  /** It waits (a «Preguntar», an «Esperar», a call of its own): `until`, when to look at it again at the latest. */
  | { kind: "waiting"; run: string; until: number };
/** A row another automation gave back: with the label of what decided it there. */
export type CalledRow = RowOut & { path: Label | null };

/** What validation knows of an automation another one calls: its version that runs now. */
export interface CalledShape {
  /** It has a version that runs. */
  published: boolean;
  /** Its «La pueden iniciar» lets other automations. */
  open: boolean;
  /** The fields it asks for, by key, with their type. */
  fields: readonly { key: string; type: string }[];
  /** Something in it, or in what it calls, may leave its run waiting. */
  waits: boolean;
  /** Calling it would close a circle, or pass `CALL_LIMITS.depth`. */
  chain: "cycle" | "deep" | null;
}

/** How «Llamar automatización» reaches the others: the server's; a test's. Without one it does not run. */
export interface CallPort {
  /** What it is to this one; undefined when there is none with that id. */
  shape(automation: string): CalledShape | undefined;
  /** Runs it, and answers when it ends or waits. It throws `StepFault` when it cannot be called or fails. */
  call(call: Call): Promise<CallAnswer>;
  /** How a call that waited stands now. */
  answer(run: string): Promise<CallAnswer>;
  /** Whether a call that failed had saved, proposed, told or asked something: it is not made again by itself. */
  did?(run: string): boolean;
}

/** The rows that reached the «Devolver» steps of a run that ended, in the order they ran; null when it has none. */
export function returnedRows(
  automation: Pick<Automation, "steps">,
  run: { order: readonly string[]; steps: Readonly<Record<string, Pick<StepRecord, "out">>> },
): CalledRow[] | null {
  const back = new Set(automation.steps.filter((s) => s.type === RETURN_TYPE).map((s) => s.id));
  const mine = run.order.filter((id) => back.has(id));
  if (!mine.length) return null;
  return mine.flatMap((id) =>
    Object.values(run.steps[id]?.out ?? {}).flatMap((rows) =>
      rows.map((r: Row) => ({
        json: r.json,
        label: r.label,
        ...(r.fields ? { fields: r.fields } : {}),
        ...(r.origin ? { origin: r.origin } : {}),
        path: r.path,
      })),
    ),
  );
}

// ---------------------------------------------------------------- who calls whom

/** The automation a step calls, when it names one. */
export function calledBy(step: Step): string | undefined {
  const id = step.type === CALL_TYPE ? step.params[CALL_PARAMS.automation] : undefined;
  return typeof id === "string" && id ? id : undefined;
}
/** The automations a document calls, each once, in the order of its steps. A step that is off calls none. */
export const callsOf = (a: Pick<Automation, "steps">): string[] => [
  ...new Set(a.steps.flatMap((s) => (s.settings?.off ? [] : (calledBy(s) ?? [])))),
];

/** The trigger another automation starts it by (AU-111): a «Disparado por el usuario» open to them. */
export const callTrigger = (a: Pick<Automation, "steps">): Step | undefined =>
  a.steps.find((s) => {
    const from = s.type === "manual" ? s.params[START_FROM] : undefined;
    return Array.isArray(from) && from.includes(FROM_AUTOMATIONS);
  });

/** The «Campos que pide» of a trigger, by key. */
export const askedFields = (
  trigger: Step | undefined,
): { key: string; type: string; collection?: string }[] =>
  (Array.isArray(trigger?.params.fields) ? trigger.params.fields : []).flatMap((f) => {
    const o = f as Record<string, unknown> | null;
    return o && typeof o === "object" && typeof o.key === "string"
      ? [
          {
            key: o.key,
            type: typeof o.type === "string" ? o.type : "text",
            ...(typeof o.collection === "string" ? { collection: o.collection } : {}),
          },
        ]
      : [];
  });

/**
 * Whether `from` may call `to` (AU-112), over what each published automation calls (`calls`, by id; what `from` itself
 * had published does not count, since it is what changes): `cycle` when `to` comes back to `from`, itself included, and
 * `deep` when the longest chain through both, whoever calls `from` included, passes `CALL_LIMITS.depth`.
 */
export function chainOf(
  from: string,
  to: string,
  calls: ReadonlyMap<string, readonly string[]>,
): "cycle" | "deep" | null {
  const next = (id: string) => (id === from ? [] : (calls.get(id) ?? []));
  const before = new Map<string, string[]>();
  for (const id of calls.keys())
    for (const n of next(id)) before.set(n, [...(before.get(n) ?? []), id]);
  if (from === to || reaches(to, from, next)) return "cycle";
  const up = longest(from, (id) => before.get(id) ?? []);
  const down = longest(to, next);
  return up + down > CALL_LIMITS.depth ? "deep" : null;
}
function reaches(start: string, end: string, next: (id: string) => readonly string[]): boolean {
  const seen = new Set([start]);
  const todo = [start];
  for (let id = todo.pop(); id !== undefined; id = todo.pop())
    for (const n of next(id)) {
      if (n === end) return true;
      if (!seen.has(n)) {
        seen.add(n);
        todo.push(n);
      }
    }
  return false;
}
/** The automations of the longest chain from `id`, itself included; past the limit it need not be exact. */
function longest(id: string, next: (id: string) => readonly string[], left = 4): number {
  if (left <= 1) return 1;
  return 1 + Math.max(0, ...next(id).map((n) => longest(n, next, left - 1)));
}

/** Whether something in a document may leave its run waiting; `waits`: whether one it calls may. */
export const mayWait = (
  a: Pick<Automation, "steps">,
  waits: (automation: string) => boolean,
): boolean =>
  a.steps.some((s) => {
    if (s.settings?.off) return false;
    const to = calledBy(s);
    return s.type === ASK_TYPE || s.type === WAIT_TYPE || (to !== undefined && waits(to));
  });

/** What a run would say of a call that cannot be made, by what validation knows. */
export function callFault(code: CallFailure, detail?: Record<string, string | number>): StepFault {
  return new StepFault(`the call was not made: ${code}`, {
    code,
    param: CALL_PARAMS.automation,
    ...(detail ? { detail } : {}),
  });
}
export type CallFailure =
  | "call.gone"
  | "call.off"
  | "call.closed"
  | "call.chain"
  | "call.fields"
  | "call.many"
  | "call.failed"
  | "call.cancelled"
  | "call.asks";
