/**
 * Tests that bound time, held to how loaded the machine is at that moment (T-11, task 134), and timed as they are
 * bound: `measure` settles the heap first and reads the clock its kind says (task 182). Several sessions and other
 * work share the development machine, and `make check` runs many packages' tests at once, so a bound on time failed
 * although the code was right. Every test that bounds time reads its clock here and checks its bound with `under`;
 * vitest's own limits come from `timeouts`.
 *
 * How loaded the machine is, is measured right then: a short fixed workload, timed on the clock and in this thread's
 * CPU time. Its CPU time barely moves with the load; its clock stretches as much as other work stops this thread
 * (task 134, measured with 16 busy loops on 8 cores: the clock ×4 to ×7, CPU time ×1.1 to ×1.25). Their ratio is the
 * factor, so nothing here knows any machine's speed: the same code is as tight in CI as on a laptop. The load average
 * per core is the second signal: it is printed with every failure; past one per core, the clock's factor is at least
 * it, because what a test waits for may run in other threads (the box's workers) that the load stops while this
 * thread's short reference ran free (task 143); and it widens vitest's limits, which are set once when a package's
 * tests start, before the other packages of the same run load the machine.
 *
 * On a free machine every factor is 1 and every bound is as tight as it was written. Each factor has a cap, so a hang
 * still fails, and a code three times over its bound fails at any load: the same load that widens the bound slows the
 * code it measures (`pace.test.ts` proves both).
 *
 * A bound over its limit fails only where it is `strict`: in CI, or with `BONI_PACE_STRICT=1` (decided 2026-12-03,
 * task 182). On a developer's machine the same check says, in a line of its own, what took how long against which
 * limit, and the run goes on; the shared queue counts those lines at the end of the run (`scripts/queue.mjs`). A
 * laptop's speed moves with its power profile and with what ran just before, which no factor here can follow (task
 * 182, measured), while CI's machines are the same each run and every change passes through them.
 */
import { appendFileSync } from "node:fs";
import { availableParallelism, loadavg } from "node:os";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

/**
 * This thread's CPU time, in ms: what a test of synchronous code measures (tasks 113 and 116). On Linux it moves by a
 * tick of the scheduler (1 ms at 1000 Hz, measured; 4 ms at 250 Hz): a bound of a few ms is timed on the clock, with
 * `runs`.
 */
export const cpu = (): number => {
  const u = process.threadCpuUsage();
  return (u.user + u.system) / 1000;
};

/** The clock, in ms: what a test of something that waits (a timer, a child process, a browser) measures. */
export const clock = (): number => performance.now();

/** What a bound is on: this thread's CPU time (`cpu()`) or the clock (`clock()`). */
export type Kind = "cpu" | "clock";

/** A time measured by `measure`: the figure `under` checks, the clock it was read on, and every run's time. */
export interface Measured {
  /** The median of the runs, in ms. */
  ms: number;
  on: Kind;
  /** Each run's time, in the order they ran. */
  times: number[];
}

export interface MeasureOptions {
  /** The clock to read: `cpu` for synchronous code, `clock` for what waits on a timer, a thread or a process. */
  on: Kind;
  /**
   * How many times to time it; the figure is the median. One by default: a call that changes what it reads (a tick
   * that starts runs, a conversion) is timed once. An odd number over one, for a call that can be repeated, makes a
   * single run stopped by something else (a collection of another thread's garbage, the scheduler) not decide.
   */
  runs?: number;
  /** Untimed calls before the first timed one: the first call compiles and fills caches. None by default. */
  warm?: number;
  /**
   * When the heap is settled: before each run (by default), or once before them all, for many short calls (300 saves
   * of a millisecond), where a collection each time would cost more than what is measured.
   */
  settle?: "each" | "once";
}

/** V8's collector, reached at the first `settle`. */
let collector: (() => void) | undefined;

/**
 * Collects all of the heap now, so what the test's own setup left behind is not collected inside the time measured
 * (task 182: a year of decisions built in the test made a 42 ms collection of the young generation land inside one
 * ask of 10 ms, five CI runs in six). What the code measured allocates is still collected inside its time, as it is
 * part of its cost. The collector is `--expose-gc`'s (every package's vitest passes it, `suite()`); outside vitest (a
 * script, a test started by hand) the flag is set then, and a new context sees the function.
 */
export function settle(): void {
  if (!collector) {
    const g = (globalThis as { gc?: () => void }).gc;
    if (!g) setFlagsFromString("--expose-gc");
    collector = g ?? (runInNewContext("gc") as () => void);
  }
  collector();
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[s.length >> 1] ?? 0;
};

function opts(o: MeasureOptions): {
  runs: number;
  warm: number;
  read: () => number;
  each: boolean;
} {
  const runs = o.runs ?? 1;
  const warm = o.warm ?? 0;
  if (!Number.isInteger(runs) || runs < 1 || (runs > 1 && runs % 2 === 0))
    throw new Error(`runs is one or an odd number, so the median is a run's time: ${runs}`);
  return { runs, warm, read: o.on === "cpu" ? cpu : clock, each: o.settle !== "once" };
}

/**
 * Times synchronous code as a bound on it is checked (T-11, task 182): the heap settled before each run, on the clock
 * its kind says, the median of `runs`. `under(measure(fn, { on: "cpu" }), bound, what)` checks it; `value` is what the
 * last run returned. For code that awaits, `measureAsync`.
 */
export function measure<T>(fn: () => T, o: MeasureOptions): Measured & { value: T } {
  const { runs, warm, read, each } = opts(o);
  for (let i = 0; i < warm; i++) fn();
  const times: number[] = [];
  let value: T | undefined;
  if (!each) settle();
  for (let i = 0; i < runs; i++) {
    if (each) settle();
    const t = read();
    value = fn();
    times.push(read() - t);
  }
  return { ms: median(times), on: o.on, times, value: value as T };
}

/**
 * `measure` for code that awaits. Its CPU time is this thread's while it ran, what it awaits on in other threads or
 * processes is not in it: those are bound on the clock.
 */
export async function measureAsync<T>(
  fn: () => Promise<T>,
  o: MeasureOptions,
): Promise<Measured & { value: T }> {
  const { runs, warm, read, each } = opts(o);
  for (let i = 0; i < warm; i++) await fn();
  const times: number[] = [];
  let value: T | undefined;
  if (!each) settle();
  for (let i = 0; i < runs; i++) {
    if (each) settle();
    const t = read();
    value = await fn();
    times.push(read() - t);
  }
  return { ms: median(times), on: o.on, times, value: value as T };
}

/** How loaded the machine is now: what each kind of bound is multiplied by. */
export interface Pace {
  /**
   * The factor for a bound on the clock: how much longer the clock ran than the CPU on the reference, or the load per
   * core when it is over one and more. 1 to 2.5.
   */
  clock: number;
  /** The factor for a bound in this thread's CPU time: what a busy machine adds to it (shared caches, cores). 1 to 1.5. */
  cpu: number;
  /** The load average of the last minute per core. */
  load: number;
  /** The load average of the last five minutes per core: load comes in waves, and a wave that just ebbed comes back. */
  recent?: number;
}

/** A clock ratio below this is a free machine (timer grain, a collection): the factor stays 1. */
const FREE = 1.25;
/**
 * The caps: past them a test fails, loaded or not. Both under three, so a code three times over its bound fails at any
 * load as written (A-15), not only because the load slows it too.
 */
export const CLOCK_CAP = 2.5;
export const CPU_CAP = 1.5;
/** How many times the reference runs: its median ratio is the factor. */
const SAMPLES = 3;

/** The reference: about four milliseconds of the work (longer than a turn of the scheduler, so a loaded machine stops it) tests time (objects, strings, a map, a sort), always the same. */
function reference(): number {
  const rows: { i: number; t: string }[] = [];
  for (let i = 0; i < 2500; i++) rows.push({ i, t: `r${(i * 7919) % 2500}` });
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.t, (m.get(r.t) ?? 0) + r.i);
  rows.sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
  return JSON.parse(JSON.stringify(rows)).length + m.size;
}

const clamp = (x: number, cap: number) => Math.min(cap, Math.max(1, x));

/**
 * The machine now: the reference timed `SAMPLES` times. Costs about 15 ms of CPU (and its clock, longer on a loaded
 * machine); call it right before or after what is measured, never once for a whole file.
 */
export function pace(): Pace {
  reference(); // warm
  const ratios: number[] = [];
  for (let i = 0; i < SAMPLES; i++) {
    const w = clock();
    const c = cpu();
    reference();
    const dc = cpu() - c;
    const dw = clock() - w;
    ratios.push(dc > 0 ? dw / dc : 1);
  }
  ratios.sort((a, b) => a - b);
  const [one = 0, five = 0] = loadavg();
  const cores = availableParallelism();
  return factors(ratios[SAMPLES >> 1] ?? 1, one / cores, five / cores);
}

/**
 * The factors from what was read: the reference's clock-to-CPU ratio and the load average per core of the last minute
 * and of the last five (`pace()` reads them at the call, never at import). Apart so the tests give it a load instead
 * of reading this machine's.
 */
export function factors(ratio: number, load: number, recent?: number): Pace {
  const over = ratio < FREE ? 1 : ratio;
  return {
    // At least the load per core past one: what a test waits for may run in other threads or processes (the box's
    // workers), which a loaded machine stops while this thread's short reference ran free (task 143: ×1.00 at
    // 2.27 per core, and a call of the box 935 ms against 600). The minute's average lags: for about a minute after
    // a wave the bound stays wide. Still capped, so three times the bound fails.
    clock: clamp(Math.max(over, load > 1 ? load : 1), CLOCK_CAP),
    // From the ratio before its cap: CPU time grew about a tenth of what the clock did (task 134, measured).
    cpu: clamp(1 + (over - 1) / 10, CPU_CAP),
    load,
    ...(recent === undefined ? {} : { recent }),
  };
}

/** The machine as one line, for a failure or a log. */
export const said = (p: Pace): string =>
  `the clock ×${p.clock.toFixed(2)} slower than the CPU, CPU time ×${p.cpu.toFixed(2)}, load ${p.load.toFixed(2)} per core`;

/**
 * Checks a time against its bound at the machine's pace: `ms` must be under `bound` times the factor of its kind
 * (`cpu` for an elapsed `cpu()`, `clock` for an elapsed `clock()`). Over it, it fails where `strict()` (CI) and says
 * so in a line elsewhere (task 182). A failure says the factor and the load, and whether
 * the machine was loaded past what the bound allows or the code is slow. `p` is the machine measured; by default, now.
 * Given what `measure` returned, the kind is the clock it was read on, and a failure lists every run.
 */
export function under(m: Measured, bound: number, what?: string, p?: Pace): void;
export function under(ms: number, bound: number, on: Kind, what?: string, p?: Pace): void;
export function under(
  first: number | Measured,
  bound: number,
  third?: Kind | string,
  fourth?: string | Pace,
  fifth?: Pace,
): void {
  if (typeof first === "object") {
    const runs =
      first.times.length > 1
        ? `${third ?? "it"} (median of ${first.times.length} runs: ${first.times.map((t) => t.toFixed(1)).join(", ")} ms)`
        : third;
    check(first.ms, bound, first.on, runs ?? "it", fourth as Pace | undefined);
  } else check(first, bound, third as Kind, (fourth as string | undefined) ?? "it", fifth);
}

/** A variable that is set and not "0" nor "false". */
const set = (v: string | undefined): boolean =>
  v !== undefined && v !== "" && v !== "0" && v !== "false";

/**
 * Whether a time over its bound fails here (task 182): in CI (GitHub Actions sets `CI`, as `playwright.boni.config.ts`
 * reads it), or anywhere with `BONI_PACE_STRICT=1`, for a builder who wants the guard on their own machine. Read at
 * each check, never at import.
 */
export const strict = (env: NodeJS.ProcessEnv = process.env): boolean =>
  set(env.CI) || set(env.BONI_PACE_STRICT);

/** The line that says a bound was over its limit and did not fail: what, how long, the bound and what it was widened to. */
export const overLine = (
  what: string,
  ms: number,
  on: Kind,
  bound: number,
  limit: number,
): string =>
  `${what} took ${ms.toFixed(1)} ms of ${on === "cpu" ? "CPU time" : "the clock"}, bound ${bound} ms, widened to ${limit.toFixed(1)} ms`;

/**
 * The two reasons a test runs in the serial pass, alone, after every other test (T-12, T-23, task 199), given as its
 * options: `it("…", TIMED, fn)`, `describe("…", TIMED, …)`, `{ ...TIMED, timeout }`. `TIMED`: it bounds a time with
 * `under`, which throws in the parallel pass, and a test so tagged that checks no bound fails in the serial one.
 * Every other test runs in the parallel pass, whatever its file imports.
 */
export const TIMED: { tags: string[] } = { tags: ["timed"] };

/**
 * `alone(reason)`: the test bounds no time but needs the machine to itself, and says why (a limit of the code under
 * test that is a time, such as the box's, whose outcome a loaded machine changes). Proven by nothing but its reason,
 * so these are a count that only goes down (`scripts/counts.mjs`, T-23).
 */
export function alone(reason: string): { tags: string[] } {
  if (reason.trim().length < 20)
    throw new Error(
      `alone(reason): say why this test needs the machine to itself, not «${reason}»`,
    );
  return { tags: ["alone"] };
}

let checked = 0;
/** How many bounds `under` has checked in this file so far: the serial pass's setup reads it around each test. */
export const boundsChecked = (): number => checked;

/**
 * What the serial pass says of a test that ended (T-23): a test marked `TIMED` that passed without checking a bound
 * fails, since it held the serial pass for nothing; null for any other. `bounds`: `boundsChecked()` before and after.
 */
export function idleTimed(
  tags: readonly string[],
  failed: boolean,
  bounds: [number, number],
): string | null {
  if (!tags.includes("timed") || failed || bounds[1] > bounds[0]) return null;
  return "marked TIMED but checked no bound with under(): it holds the serial pass for nothing. Take TIMED off, or, if it needs the machine to itself, give it alone(reason) (T-23)";
}

function check(ms: number, bound: number, on: Kind, what: string, given?: Pace): void {
  // A bound measured now runs in the serial pass, never beside other tests (T-12, task 199): there, a loaded
  // neighbour would widen it or make it fail. Given a machine (`p`), the check is a test of `under` itself.
  if (!given && process.env.BONI_TESTS === "parallel")
    throw new Error(
      `${what}: a time bound in the parallel pass. Give its test the option TIMED from @boni/pace (it("…", TIMED, fn)), so it runs alone in the serial pass (T-23)`,
    );
  checked++;
  const p = given ?? pace();
  const f = on === "cpu" ? p.cpu : p.clock;
  const limit = bound * f;
  const log = process.env.BONI_PACE_LOG;
  const ok = ms < limit;
  // A line per check, to prove a bound over many runs and to count those over at the end of a run (task 182):
  // `BONI_PACE_LOG=<file>`, which the shared queue sets for every run it holds. `failed` says the check threw, so the
  // count leaves it to the test's own failure (and to `@boni/pace`'s tests, which go over on purpose).
  if (log)
    appendFileSync(
      log,
      `${JSON.stringify({ what, ms: +ms.toFixed(2), on, bound, factor: +f.toFixed(2), limit: +limit.toFixed(2), load: +p.load.toFixed(2), ok, failed: !ok && strict() })}\n`,
    );
  if (ok) return;
  if (!strict()) {
    console.warn(
      `pace: over its bound, not failing outside CI (BONI_PACE_STRICT=1 makes it fail): ${overLine(what, ms, on, bound, limit)} (${said(p)})`,
    );
    return;
  }
  const capped = f >= (on === "cpu" ? CPU_CAP : CLOCK_CAP);
  const verdict =
    f === 1
      ? p.load >= 1
        ? `the reference ran free though the load is ${p.load.toFixed(2)} per core: the code is slow, or the load came after it was measured`
        : "the machine is free: the code is slow"
      : capped
        ? "the factor is at its cap: the machine is loaded past what the bound allows, or the code is slow"
        : "the bound already counts this load: the code is slow";
  throw new Error(
    `${what} took ${ms.toFixed(1)} ms of ${on === "cpu" ? "this thread's CPU time" : "the clock"}, not under ${bound} ms × ${f.toFixed(2)} = ${limit.toFixed(1)} ms (${said(p)}): ${verdict}`,
  );
}

/** The cap of vitest's limits: 30 s for a test, 60 s for a hook; a hang still fails. */
export const TIMEOUT_CAP = 6;
/**
 * The floor of vitest's limits: 20 s for a test, 40 s for a hook, on any machine. They are set once, when a package's
 * tests start, and a load that comes after is not in them: with ten busy loops starting with the run, the factor read
 * at the start went from 1.3 to 2.5 under the same load (the load average lags, and the reference sometimes ran
 * between the loops), while the heavy tests under such a load took up to 17 s, and a hook 16 s (task 134). These limits
 * only catch a hang; how fast the code is, is `under`'s.
 */
export const TIMEOUT_FLOOR = 4;

/**
 * The factor for a limit on the clock that only catches a hang: `TIMEOUT_FLOOR`, the reference's, or twice the load per
 * core of the last minute or of the last five, whichever is more, up to `TIMEOUT_CAP` (the reference's counts only if
 * `CLOCK_CAP` ever rises above the floor). Twice, because it is taken when a package's tests
 * start, and the heavy tests then ran slower than the load alone says; the five minutes too, because the load comes in
 * waves (task 134, measured: «brings the mail through its piece…» 17 s at 2.5 per core, the planner's evaluation 1.8 s
 * free and 18.8 to 21 s at 3.7 per core, a hook of AU-60 16 s at 2.5 per core; a login of the API v1 0.45 s free and
 * 14.2 s with the minute at 1 per core and the five minutes at 2.5).
 */
export function stretch(p: Pace = pace()): number {
  const load = Math.max(p.load, p.recent ?? 0);
  return Math.min(TIMEOUT_CAP, Math.max(TIMEOUT_FLOOR, p.clock, 2 * load));
}

export function timeouts(p: Pace = pace()): { testTimeout: number; hookTimeout: number } {
  const f = stretch(p);
  return { testTimeout: Math.round(5000 * f), hookTimeout: Math.round(10_000 * f) };
}
