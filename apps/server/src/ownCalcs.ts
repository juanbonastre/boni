/**
 * The calculations of a view the owner built (docs/vistas.md §4, D-170): each one JavaScript expression over the values of
 * one row, worked out only in the code box, which has no network, no files and nothing of Boni. The app sends the values
 * it shows, so this reads no data; what comes back is a number, a short text or yes/no, that the app writes as text.
 */
import { type Box, CodeFault, readCode } from "@boni/automations";
import { isZone } from "@boni/calendar";
import { OWN_LIMITS, type OwnCalc, type OwnViewSpec } from "@boni/views";

export class CalcError extends Error {
  code: "bad-body" | "no-box" | "busy";
  constructor(code: CalcError["code"]) {
    super(code);
    this.code = code;
  }
}

/** The code says itself what to do with an empty value: a condition, `??`, `||` or `null`. */
const SAYS_EMPTY = /\?|\|\||\bnull\b/;
const OUTSIDE = /\$input\b|\b(?:globalThis|eval|Function)\b/;

/** The values of its row that a calculation reads by their name. */
export function calcReads(code: string): readonly string[] {
  const fields = readCode(code, "expression").input?.fields ?? [];
  return fields === "all" ? [] : fields;
}

/** What is wrong with the code of a view's calculations, before it ever runs, in words a model can put right. */
export function calcErrors(spec: Pick<OwnViewSpec, "slots" | "calcs">): string[] {
  const known = new Set([
    "title",
    ...spec.slots.flatMap((s) => (s.kind === "automation" ? [] : [s.id])),
  ]);
  return (spec.calcs ?? []).flatMap((c) => {
    const r = readCode(c.code, "expression");
    const at = `the calc "${c.id}"`;
    const [wrong] = r.problems;
    // Its row is all it reads: the ones that go to the box with it have nothing to say in it.
    if (OUTSIDE.test(c.code)) return [`${at} reads only $json, $now, $today and $date`];
    if (r.steps.length || r.collections.length || r.functions.length || r.uses.run || r.uses.page)
      return [`${at} reads only $json, $now, $today and $date`];
    if (wrong) return [`${at} is no expression: ${wrong.detail?.message ?? wrong.code}`];
    const fields = r.input?.fields ?? [];
    if (fields === "all") return [`${at} names each value it reads: $json.<slot id>`];
    return fields.flatMap((f) =>
      known.has(f) ? [] : [`${at}: there is no slot "${f.slice(0, 40)}"`],
    );
  });
}

export type CalcValue = string | number | boolean | null;
export interface Calculated {
  /** By calculation, then by row: null, nothing to show. */
  values: CalcValue[][];
  /** The calculations that failed, and in which rows: why the first time, in the code's own words. */
  failed: { calc: number; rows: number[]; message: string; limit?: true }[];
}

type Inputs = Record<string, unknown>;
/** One at a time per account: a page of several tables never takes the box from the automations. */
const lanes = new WeakMap<
  object,
  { last: Promise<unknown>; waiting: number; slow: Map<string, number> }
>();
/** More waiting than this, from all his windows, and the next is refused: the app offers to ask again. */
const WAITING = 30;
/** One stopped for taking too much is not tried again for this long (ms): each time would take the box seconds. */
const SLOW_MS = 60_000;

/** The calculations over these rows. A box that is not there is `CalcError("no-box")`. */
export function calculate(
  account: object,
  raw: { calcs?: unknown; rows?: unknown; tz?: unknown; lang?: unknown },
  box: Box,
  now = Date.now(),
): Promise<Calculated> {
  const codes = Array.isArray(raw.calcs) ? raw.calcs : [];
  const rows = Array.isArray(raw.rows) ? raw.rows : [];
  if (
    !codes.length ||
    codes.length > OWN_LIMITS.calcs ||
    !codes.every((c) => typeof c === "string" && c.trim() && c.length <= OWN_LIMITS.code) ||
    !rows.length ||
    rows.length > OWN_LIMITS.calcRows ||
    !rows.every((r) => typeof r === "object" && r !== null && !Array.isArray(r)) ||
    !(typeof raw.tz === "string" && isZone(raw.tz))
  )
    throw new CalcError("bad-body");
  const zone = raw.tz as string;
  const locale = raw.lang === "en" ? "en" : "es";
  const lane = lanes.get(account) ?? { last: Promise.resolve(), waiting: 0, slow: new Map() };
  lanes.set(account, lane);
  if (lane.waiting >= WAITING) throw new CalcError("busy");
  lane.waiting++;
  const run = async (): Promise<Calculated> => {
    const out: Calculated = { values: [], failed: [] };
    // One by one, so that one that fails, or never ends, leaves the others as they are.
    for (const [calc, code] of (codes as string[]).entries()) {
      if ((lane.slow.get(code) ?? 0) > Date.now()) {
        out.failed.push({ calc, rows: rows.map((_, i) => i), message: "code.limit", limit: true });
        out.values.push(rows.map(() => null));
        continue;
      }
      out.values.push(
        await one(calc, code, rows as Inputs[], { zone, locale, now }, box, out.failed),
      );
      if (out.failed.at(-1)?.calc === calc && out.failed.at(-1)?.limit)
        lane.slow.set(code, Date.now() + SLOW_MS);
      else lane.slow.delete(code);
      if (lane.slow.size > WAITING) lane.slow.clear();
    }
    return out;
  };
  const next = lane.last.then(run).finally(() => lane.waiting--);
  lane.last = next.catch(() => undefined);
  return next;
}

async function one(
  calc: number,
  code: string,
  rows: readonly Inputs[],
  { zone, locale, now }: { zone: string; locale: string; now: number },
  box: Box,
  failed: Calculated["failed"],
): Promise<CalcValue[]> {
  const no = (message: string, at = rows.map((_, i) => i), limit = false) =>
    void failed.push({ calc, rows: at, message, ...(limit ? { limit: true as const } : {}) });
  const none = () => rows.map(() => null);
  // Asked with what a view could not hold: the same words a save would answer.
  const reading = readCode(code, "expression");
  const slots = [...new Set(rows.flatMap((r) => Object.keys(r)))].map((id) => ({ id }));
  const spec = { slots, calcs: [{ id: "x", name: "x", code } as OwnCalc] } as OwnViewSpec;
  const [wrong] = calcErrors(spec);
  if (wrong) {
    no(wrong);
    return none();
  }
  const reads = reading.input && reading.input.fields !== "all" ? reading.input.fields : [];
  let answer: Awaited<ReturnType<Box["run"]>>;
  try {
    answer = await box.run({
      kind: "expressions",
      sources: [code],
      mode: "perRow",
      input: rows as never,
      from: 0,
      steps: {},
      now,
      zone,
      locale,
      seed: 0,
      run: { test: true, startedBy: "user" },
      reads: {},
    });
  } catch (e) {
    if (!(e instanceof CodeFault)) throw e;
    if (e.why.code === "code.unavailable") throw new CalcError("no-box");
    no(String(e.why.detail?.message ?? e.why.code), undefined, e.why.code === "code.limit");
    return none();
  }
  const bad: number[] = [];
  let [why, limit] = ["", false];
  const said = SAYS_EMPTY.test(code);
  const values = answer.evaluations.map((e, i): CalcValue => {
    const empty = reads.some((k) => rows[i]?.[k] === null || rows[i]?.[k] === undefined);
    // Nothing plus ten is ten for JavaScript, and a figure nobody has for him.
    if (e.state === "done") return empty && !said ? null : plainOf(e.values[0]);
    // A row with nothing in what it reads has nothing to work out, whatever the code does with that.
    if (empty) return null;
    // It gave what is no value, as a division by nothing does: nothing to show either.
    if (e.state === "failed" && e.failure.code === "code.result") return null;
    bad.push(i);
    if (!why && e.state === "failed") {
      why = String(e.failure.detail?.message ?? e.failure.code).slice(0, 200);
      limit = e.failure.code === "code.limit";
    }
    return null;
  });
  if (bad.length) no(why || "code.result", bad, limit);
  return rows.map((_, i) => values[i] ?? null);
}

function plainOf(v: unknown): CalcValue {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "boolean") return v;
  if (typeof v !== "string" || !v.trim()) return null;
  return v.slice(0, OWN_LIMITS.text);
}
