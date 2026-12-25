// The pace of the machine (T-11): bounds as tight as written on a free machine, widened by a loaded one up to a cap,
// and A-15 still bites: a code three times over its bound fails at any load; over its bound, a time fails in CI and is
// said elsewhere.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getHeapSpaceStatistics } from "node:v8";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  alone,
  boundsChecked,
  CLOCK_CAP,
  CPU_CAP,
  clock,
  cpu,
  factors,
  idleTimed,
  measure,
  measureAsync,
  type Pace,
  pace,
  settle,
  strict,
  TIMED,
  TIMEOUT_CAP,
  TIMEOUT_FLOOR,
  timeouts,
  under,
} from "./index.ts";

const free: Pace = { clock: 1, cpu: 1, load: 0.3 };

/** Runs `fn` with these variables set (a string) or unset (undefined), then puts them back as they were. */
function withEnv<T>(vars: Record<string, string | undefined>, fn: () => T): T {
  const before = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  const put = (v: Record<string, string | undefined>) => {
    for (const [k, x] of Object.entries(v))
      if (x === undefined) delete process.env[k];
      else process.env[k] = x;
  };
  put(vars);
  try {
    return fn();
  } finally {
    put(before);
  }
}

// What the bounds do when they fail is tested here wherever these tests run: a laptop as CI (task 182). The cases of
// «fails only in CI» below set the variables themselves.
let strictBefore: string | undefined;
beforeAll(() => {
  strictBefore = process.env.BONI_PACE_STRICT;
  process.env.BONI_PACE_STRICT = "1";
});
afterAll(() => {
  if (strictBefore === undefined) delete process.env.BONI_PACE_STRICT;
  else process.env.BONI_PACE_STRICT = strictBefore;
});
/** A machine whose reference ran `f` times longer on the clock than in CPU time, as `pace()` reads it. */
const loaded = (f: number): Pace => ({
  clock: Math.min(CLOCK_CAP, f),
  cpu: Math.min(CPU_CAP, 1 + (f - 1) / 10),
  load: 2.5,
});

/** Synchronous work of a fixed size: `n` rounds of it take `n` times as long. */
function work(n: number): number {
  let s = 0;
  for (let r = 0; r < n; r++) {
    const a: number[] = [];
    for (let i = 0; i < 40_000; i++) a.push((i * 2654435761) % 1000);
    a.sort((x, y) => x - y);
    s += a[a.length >> 1] ?? 0;
  }
  return s;
}

describe("the machine's pace (T-11, task 134)", () => {
  it("T-11: measures the machine now, each factor between 1 and its cap", () => {
    const p = pace();
    expect(p.clock).toBeGreaterThanOrEqual(1);
    expect(p.clock).toBeLessThanOrEqual(CLOCK_CAP);
    expect(p.cpu).toBeGreaterThanOrEqual(1);
    expect(p.cpu).toBeLessThanOrEqual(CPU_CAP);
    expect(p.load).toBeGreaterThanOrEqual(0);
  });

  it("T-11: the clock's factor is at least the load per core past one, up to its cap, as what a test waits for may run in other threads (task 143)", () => {
    // At a load of one per core or less, with the reference free, a bound is exactly as written.
    for (const load of [0, 0.5, 1]) {
      expect(factors(1, load)).toMatchObject({ clock: 1, cpu: 1, load });
      expect(() => under(599.9, 600, "clock", "it", factors(1, load))).not.toThrow();
      expect(() => under(600.1, 600, "clock", "it", factors(1, load))).toThrow(/×1\.00/);
    }
    // Over one it grows with the load, though the reference ran free; the CPU's factor does not move with it.
    expect(factors(1, 1.13).clock).toBeCloseTo(1.13);
    expect(factors(1, 2.27)).toMatchObject({ clock: 2.27, cpu: 1 });
    expect(() => under(935, 600, "clock", "a call of the box", factors(1, 2.27))).not.toThrow();
    // The reference's own ratio still counts when it is the larger.
    expect(factors(2.1, 1.5).clock).toBeCloseTo(2.1);
    // The cap holds: three times the bound fails at any load, and the failure says the factor and the load.
    for (const load of [2.5, 4, 20]) {
      expect(factors(1, load).clock).toBe(CLOCK_CAP);
      expect(() => under(1800, 600, "clock", "it", factors(1, load))).toThrow(
        new RegExp(`×2\\.50 slower.*load ${load.toFixed(2).replace(".", "\\.")} per core`),
      );
    }
  });

  it("T-11: on a free machine a bound is as tight as written", () => {
    expect(() => under(39.9, 40, "cpu", "it", free)).not.toThrow();
    expect(() => under(40.1, 40, "cpu", "it", free)).toThrow(
      /the machine is free: the code is slow/,
    );
    expect(() => under(100.5, 100, "clock", "it", free)).toThrow(/×1\.00/);
    // The reference ran free while the load average says busy: the verdict says both.
    expect(() => under(41, 40, "cpu", "it", { clock: 1, cpu: 1, load: 2 })).toThrow(
      /the reference ran free though the load is 2\.00 per core/,
    );
  });

  it("T-11: a loaded machine widens a bound by its factor, up to its cap, and the failure says the load", () => {
    // CPU time: 45.8 ms against 40 failed on a loaded laptop (storageVolume.test.ts, task 134).
    expect(() => under(45.8, 40, "cpu", "it", loaded(4))).not.toThrow();
    expect(() => under(104, 100, "clock", "typing", loaded(1.5))).not.toThrow();
    const failed = (() => {
      try {
        under(90, 40, "cpu", "the sum", loaded(5));
      } catch (e) {
        return (e as Error).message;
      }
    })();
    expect(failed).toMatch(
      /^the sum took 90\.0 ms of this thread's CPU time, not under 40 ms × 1\.40/,
    );
    expect(failed).toMatch(/load 2\.50 per core/);
    expect(failed).toMatch(/the bound already counts this load: the code is slow/);
    expect(() => under(70, 40, "cpu", "it", loaded(8))).toThrow(/at its cap/);
    expect(() => under(260, 100, "clock", "it", loaded(8))).toThrow(/at its cap/);
  });

  it("T-11, A-15: a code three times over its bound fails at any load, as the load slows it too", () => {
    // As written: both caps are under three, so three times the bound fails whatever the machine reads.
    for (const f of [1, 1.3, 2, 3, 8, 100]) {
      expect(() => under(300, 100, "clock", "it", loaded(f))).toThrow();
      expect(() => under(300, 100, "cpu", "it", loaded(f))).toThrow();
    }
    expect(CLOCK_CAP).toBeLessThan(3);
    expect(CPU_CAP).toBeLessThan(3);
    // And measured, on this machine now: the bound is one round's CPU time (what it takes on a free machine); three
    // rounds go over it on the clock and in CPU time, whatever the load. Both are read by turns, for a load that comes
    // or goes between them would change one and not the other (tasks 142 and 304): one round is the fastest, the one the
    // rest of the machine slowed least, and three are the median.
    work(2);
    const ones: number[] = [];
    const threes: { cpu: number; clock: number }[] = [];
    for (let r = 0; r < 7; r++) {
      const c0 = cpu();
      work(1);
      ones.push(cpu() - c0);
      const w = clock();
      const c = cpu();
      work(3);
      threes.push({ cpu: cpu() - c, clock: clock() - w });
    }
    const median = (of: number[]) => of.sort((a, b) => a - b)[of.length >> 1] as number;
    const one = Math.min(...ones);
    const threeCpu = median(threes.map((t) => t.cpu));
    const threeClock = median(threes.map((t) => t.clock));
    const p = pace();
    expect(() => under(threeCpu, one, "cpu", "three rounds", p)).toThrow(/three rounds took/);
    expect(() => under(threeClock, one, "clock", "three rounds", p)).toThrow(/three rounds took/);
    under(one * 0.9, one, "cpu", "most of a round", p);
  });

  it("T-11: vitest's limits stretch with the machine, four times at least and six at most, so a hang still fails", () => {
    // Four times on any machine: a load that comes after a package's tests start is not in the factor read then.
    expect(timeouts(free)).toEqual({ testTimeout: 20_000, hookTimeout: 40_000 });
    expect(timeouts({ clock: CLOCK_CAP, cpu: 1.15, load: 0.5 })).toEqual({
      testTimeout: 20_000,
      hookTimeout: 40_000,
    });
    expect(timeouts({ clock: 1, cpu: 1, load: 2 })).toEqual({
      testTimeout: 20_000,
      hookTimeout: 40_000,
    });
    // 17 s at 2.5 per core, a test of mail.test.ts (task 134), is under the limit then.
    expect(timeouts({ clock: 1, cpu: 1, load: 2.5 })).toEqual({
      testTimeout: 25_000,
      hookTimeout: 50_000,
    });
    // A wave that just ebbed: a login of the API v1 took 14.2 s with the minute at 1 per core and the five minutes at
    // 2.5 (http.test.ts, task 134); 0.45 s free.
    expect(timeouts({ clock: 1, cpu: 1, load: 1, recent: 2.5 })).toEqual({
      testTimeout: 25_000,
      hookTimeout: 50_000,
    });
    expect(timeouts({ clock: CLOCK_CAP, cpu: CPU_CAP, load: 9 })).toEqual({
      testTimeout: 5000 * TIMEOUT_CAP,
      hookTimeout: 10_000 * TIMEOUT_CAP,
    });
    expect(TIMEOUT_FLOOR).toBeLessThan(TIMEOUT_CAP);
  });

  it("T-11: what it adds is small: one measure of the machine is a few ms of CPU", TIMED, () => {
    pace();
    const c = cpu();
    for (let i = 0; i < 5; i++) pace();
    under((cpu() - c) / 5, 40, "cpu", "a measure of the machine");
  });
});

/** Blocks this thread for `ms` of the clock without using the CPU. */
const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

describe("a time measured as it is bound (T-11, task 182)", () => {
  it("T-11 · task 182 · every package's vitest reaches V8's collector, and settling frees what nothing holds", () => {
    expect(typeof (globalThis as { gc?: unknown }).gc).toBe("function");
    let junk: unknown[] | null = Array.from({ length: 200_000 }, (_, i) => ({ i, s: `x${i}` }));
    expect(junk).toHaveLength(200_000);
    junk = null;
    const before = process.memoryUsage().heapUsed;
    settle();
    expect(process.memoryUsage().heapUsed).toBeLessThan(before - 5_000_000);
  });

  it("T-11 · task 182 · it reads the clock its kind says: a wait is on the clock and not in this thread's CPU time", async () => {
    const onCpu = measure(() => sleep(30), { on: "cpu" });
    const onClock = measure(() => sleep(30), { on: "clock" });
    expect(onCpu).toMatchObject({ on: "cpu", times: [onCpu.ms] });
    expect(onCpu.ms).toBeLessThan(10);
    expect(onClock.on).toBe("clock");
    expect(onClock.ms).toBeGreaterThanOrEqual(29);
    // A timer is not a 30 ms wait on `performance.now()`: libuv counts it in whole milliseconds of its loop's clock
    // (`uv__update_time`: CLOCK_MONOTONIC_COARSE when that ticks every millisecond or better, divided down to the
    // millisecond). The start it counts from may be up to a tick behind and then up to a millisecond lower, so it may
    // fire up to 2 ms early on the fine clock, never more: 28.77 in CI (task 182). A sleep in this thread
    // (`Atomics.wait`) is not counted so.
    const waited = await measureAsync(() => new Promise((r) => setTimeout(r, 30)), {
      on: "clock",
    });
    expect(waited.ms).toBeGreaterThan(28);
  });

  it("T-11 · task 182 · the figure is the median of an odd number of runs, after the untimed warm calls; a single slow run does not decide it", () => {
    const sizes = [1, 1, 1, 1, 1, 40, 1];
    let call = 0;
    const m = measure(() => sleep(sizes[call++] ?? 1), { on: "clock", runs: 5, warm: 2 });
    expect(call).toBe(7);
    expect(m.times).toHaveLength(5);
    expect(Math.max(...m.times)).toBeGreaterThanOrEqual(39);
    expect(m.ms).toBeLessThan(20);
    for (const runs of [0, 2, 1.5])
      expect(() => measure(() => 0, { on: "cpu", runs })).toThrow(/odd/);
  });

  it("T-11 · task 182 · `under` takes what was measured: its kind is the clock it was read on, and a failure lists every run", () => {
    const free: Pace = { clock: 1, cpu: 1, load: 0.3 };
    under({ ms: 49, on: "cpu", times: [49] }, 50, "the ask", free);
    expect(() => under({ ms: 51, on: "cpu", times: [51] }, 50, "the ask", free)).toThrow(
      /^the ask took 51\.0 ms of this thread's CPU time, not under 50 ms/,
    );
    expect(() =>
      under({ ms: 120, on: "clock", times: [118, 120, 300] }, 100, "the map", free),
    ).toThrow(
      /^the map \(median of 3 runs: 118\.0, 120\.0, 300\.0 ms\) took 120\.0 ms of the clock/,
    );
  });

  it("T-11 · task 182 · settled, the young generation is empty when the time starts: what the setup keeps is not copied inside it", () => {
    // As learning.test.ts's year of decisions: objects the setup keeps, young when the time was measured. Unsettled,
    // a collection of the young generation copying them landed inside one ask (42 ms against an ask of 10, task 182).
    const young = () =>
      getHeapSpaceStatistics().find((x) => x.space_name === "new_space")?.space_used_size ?? 0;
    const kept = Array.from({ length: 60_000 }, (_, i) => ({ i, s: `decision ${i}` }));
    expect(young()).toBeGreaterThan(1_000_000);
    settle();
    expect(young()).toBeLessThan(100_000);
    expect(kept).toHaveLength(60_000);
    // And each timed run starts so.
    const seen: number[] = [];
    measure(() => seen.push(young()), { on: "cpu", runs: 3 });
    expect(Math.max(...seen)).toBeLessThan(100_000);
  });
});

describe("a time over its bound fails only in CI (T-11, task 182)", () => {
  const dir = mkdtempSync(join(tmpdir(), "boni-pace-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  let n = 0;
  /** A check of `ms` against 120 ms on the clock at ×1.10, with these variables; what it logged and what it said. */
  function checked(ms: number, vars: Record<string, string | undefined>) {
    const log = join(dir, `log-${++n}`);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      let thrown: unknown;
      withEnv({ ...vars, BONI_PACE_LOG: log }, () => {
        try {
          under(ms, 120, "clock", "the worst key", { clock: 1.1, cpu: 1, load: 0.2 });
        } catch (e) {
          thrown = e;
        }
      });
      const lines = readFileSync(log, "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l));
      return { thrown, said: warn.mock.calls.map((c) => String(c[0])), lines };
    } finally {
      warn.mockRestore();
    }
  }

  it("T-11 · task 182 · in CI a time over its bound fails, as before", () => {
    const r = checked(141, { CI: "true", BONI_PACE_STRICT: undefined });
    expect(String(r.thrown)).toMatch(
      /the worst key took 141\.0 ms of the clock, not under 120 ms × 1\.10 = 132\.0 ms/,
    );
    expect(r.lines).toEqual([
      expect.objectContaining({ ms: 141, bound: 120, limit: 132, ok: false, failed: true }),
    ]);
  });

  it("T-11 · task 182 · outside CI it does not fail: it says what took how long, its bound and what it was widened to, and logs it for the run's count", () => {
    const r = checked(141, { CI: undefined, BONI_PACE_STRICT: undefined });
    expect(r.thrown).toBeUndefined();
    expect(r.said).toHaveLength(1);
    expect(r.said[0]).toContain(
      "pace: over its bound, not failing outside CI (BONI_PACE_STRICT=1 makes it fail): the worst key took 141.0 ms of the clock, bound 120 ms, widened to 132.0 ms",
    );
    expect(r.lines).toEqual([
      expect.objectContaining({ ms: 141, limit: 132, ok: false, failed: false }),
    ]);
  });

  it("T-11 · task 182 · BONI_PACE_STRICT=1 makes it fail outside CI too", () => {
    const r = checked(141, { CI: undefined, BONI_PACE_STRICT: "1" });
    expect(String(r.thrown)).toMatch(/the worst key took 141\.0 ms/);
    expect(r.said).toEqual([]);
  });

  it("T-11 · task 182 · under its bound nothing is said, in CI or not", () => {
    for (const CI of ["true", undefined]) {
      const r = checked(131, { CI, BONI_PACE_STRICT: undefined });
      expect(r.thrown).toBeUndefined();
      expect(r.said).toEqual([]);
      expect(r.lines).toEqual([expect.objectContaining({ ms: 131, ok: true })]);
    }
  });

  it("T-11 · task 182 · CI is any value of `CI` but empty, 0 or false; the switch the same", () => {
    expect(strict({ CI: "true" })).toBe(true);
    expect(strict({ CI: "1" })).toBe(true);
    expect(strict({ BONI_PACE_STRICT: "1" })).toBe(true);
    for (const v of [undefined, "", "0", "false"]) {
      expect(strict({ CI: v })).toBe(false);
      expect(strict({ BONI_PACE_STRICT: v })).toBe(false);
    }
  });
});

describe("only the tests that bound a time run in the serial pass (T-23, task 199)", () => {
  it("T-23 · a bound in the parallel pass fails and says to mark its test TIMED; given its pace, or outside the parallel pass, it is checked", () => {
    withEnv({ BONI_TESTS: "parallel" }, () => {
      expect(() => under(1, 40, "cpu", "the sum")).toThrow(
        /the sum: a time bound in the parallel pass.*TIMED/,
      );
      expect(() => under(1, 40, "cpu", "the sum", free)).not.toThrow();
    });
    for (const run of ["timed", undefined])
      withEnv({ BONI_TESTS: run }, () =>
        expect(() => under(1, 40, "cpu", "the sum")).not.toThrow(),
      );
  });

  it("T-23 · a test marked TIMED that checked no bound fails; one that checked one, one that failed, or one not marked does not", () => {
    expect(idleTimed(["timed"], false, [3, 3])).toMatch(/checked no bound.*alone\(reason\)/);
    expect(idleTimed(["timed"], false, [3, 4])).toBeNull();
    expect(idleTimed(["timed"], true, [3, 3])).toBeNull();
    expect(idleTimed(["alone"], false, [3, 3])).toBeNull();
    expect(idleTimed([], false, [3, 3])).toBeNull();
    const before = boundsChecked();
    under(1, 40, "cpu", "a bound", free);
    expect(boundsChecked()).toBe(before + 1);
  });

  it("T-23 · TIMED and alone are vitest tags; alone wants its reason, not a word", () => {
    expect(TIMED).toEqual({ tags: ["timed"] });
    expect(alone("the watchdog's threshold is a time a loaded machine overruns")).toEqual({
      tags: ["alone"],
    });
    for (const short of ["", "slow", "   needs the machine  "])
      expect(() => alone(short)).toThrow(/say why this test needs the machine to itself/);
  });
});
