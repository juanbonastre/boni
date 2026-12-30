// The minute's line about slowness (task 35): what it counts and what it never says.
import { alone, clock } from "@boni/pace";
import { afterEach, describe, expect, it } from "vitest";
import {
  type CpuProfile,
  holdWatcher,
  longestHold,
  minuteLine,
  noteBeside,
  noteDisk,
  noteRequest,
  resetSlowness,
  SLOW_REQUEST_MS,
  slowDisk,
  takeMinute,
  timed,
} from "./perf.ts";

describe("the minute's line about slowness", () => {
  afterEach(() => resetSlowness());
  it("a save the disk kept waiting for very long is remembered for some minutes, the longest one", () => {
    const at = 1_800_000_000_000;
    noteDisk(1500, at);
    expect(slowDisk(at)).toBeNull();
    noteDisk(28_000, at);
    noteDisk(6000, at + 60_000);
    expect(slowDisk(at + 60_000)).toBe(28_000);
    expect(slowDisk(at + 200_000)).toBe(6000);
    expect(slowDisk(at + 600_000)).toBeNull();
    // What is tried now and then asks since its last try.
    expect(slowDisk(at + 600_000, at + 1000)).toBe(6000);
  });
  it("counts slow requests by route and slow named work, the worst first; then starts again", () => {
    noteRequest("GET /api/changes", SLOW_REQUEST_MS + 200);
    noteRequest("GET /api/changes", SLOW_REQUEST_MS + 900);
    noteRequest("GET /api/snapshot", SLOW_REQUEST_MS - 1); // fast enough: not counted
    noteRequest("GET /api/stream", 60_000); // a live stream is not slow
    const busy = () => {
      const end = clock() + 30;
      while (clock() < end);
      return 1;
    };
    expect(timed("calendar poll", 10, busy)).toBe(1);
    noteBeside("wal checkpoint", 900, 250); // another thread's: kept, never in the log
    const was = takeMinute(1200);
    expect(was).toEqual({
      work: [
        { name: "GET /api/changes", count: 2, max: SLOW_REQUEST_MS + 900 },
        { name: "wal checkpoint", count: 1, max: 900, beside: true },
        { name: "calendar poll", count: 1, max: expect.any(Number) },
      ],
      held: { ms: 1200, by: null },
    });
    const line = minuteLine(was, 1200, 300);
    expect(line).toMatch(
      /^slow in the last minute: GET \/api\/changes 2× \(max 1900 ms\); calendar poll 1× \(max \d+ ms\); event loop held up to 1200 ms \(p99 300 ms\)$/,
    );
    expect(takeMinute(10)).toBeNull();
    expect(minuteLine(null, 10, 5)).toBeNull();
    noteBeside("wal checkpoint", 900, 250);
    expect(minuteLine(takeMinute(10), 10, 5)).toBeNull();
    expect(minuteLine(takeMinute(800), 800, 40)).toBe(
      "slow in the last minute: nothing named; event loop held up to 800 ms (p99 40 ms)",
    );
  });

  it("says what held the loop longest, from a CPU profile: Boni's three innermost functions, or V8's own (task 43)", () => {
    const frame = (id: number, functionName: string, url = "", children?: number[]) => ({
      id,
      callFrame: { functionName, url, lineNumber: 0 },
      children,
    });
    const ms10 = (n: number) => Array.from({ length: n }, () => 10_000);
    const nodes = [
      frame(1, "(root)", "", [2, 3, 6]),
      frame(2, "(idle)"),
      frame(3, "handle", "file:///app/apps/server/src/http.ts", [4]),
      frame(4, "listTypes", "file:///app/apps/server/src/data.ts", [5]),
      frame(5, "entities", "file:///app/packages/store/src/store.ts", [7]),
      frame(6, "(garbage collector)"),
      frame(7, "all"), // SQLite's, not Boni's: left out of the chain
    ];
    const profile: CpuProfile = {
      nodes,
      samples: [2, 2, 7, 7, 7, 4, 2, 6, 6, 2],
      timeDeltas: ms10(10),
    };
    expect(longestHold(profile)).toEqual({
      ms: 40,
      what: "store.ts entities ← data.ts listTypes ← http.ts handle",
      share: 0.75,
    });
    // Several of one file's functions say only its innermost, then who called that file (perf.ts's wrapper says
    // nothing): the NAS's first named hold said «store.ts readType ← store.ts (anonymous) ← store.ts list».
    const deep = [
      frame(1, "(root)", "", [2, 20]),
      frame(2, "(idle)"),
      frame(20, "poll", "file:///app/apps/server/src/calendarStore.ts", [21]),
      frame(21, "timed", "file:///app/apps/server/src/perf.ts", [22]),
      frame(22, "pollNow", "file:///app/apps/server/src/calendarStore.ts", [23]),
      frame(23, "expandNode", "file:///app/apps/server/src/calendarStore.ts", [24]),
      frame(24, "list", "file:///app/packages/store/src/store.ts", [25]),
      frame(25, "", "file:///app/packages/store/src/store.ts", [26]),
      frame(26, "readType", "file:///app/packages/store/src/store.ts"),
    ];
    expect(longestHold({ nodes: deep, samples: [2, 26, 26, 2], timeDeltas: ms10(4) })?.what).toBe(
      "store.ts readType ← calendarStore.ts expandNode",
    );
    expect(longestHold({ nodes, samples: [2, 6, 6, 6, 2], timeDeltas: ms10(5) })).toEqual({
      ms: 30,
      what: "(garbage collector)",
      share: 1,
    });
    expect(longestHold({ nodes, samples: [2, 2], timeDeltas: ms10(2) })).toBeNull();
    // None of Boni's: a package by its name, or a script by its file's.
    const others = [
      frame(1, "(root)", "", [2, 8, 10]),
      frame(2, "(idle)"),
      frame(
        8,
        "fetch",
        "file:///app/node_modules/.pnpm/imapflow@1.0.0/node_modules/imapflow/lib/imap-flow.js",
        [9],
      ),
      frame(9, "now"),
      frame(10, "busy", "file:///tmp/ejemplo/busy.mjs"),
    ];
    expect(longestHold({ nodes: others, samples: [2, 9, 9, 2], timeDeltas: ms10(4) })?.what).toBe(
      "imapflow fetch",
    );
    expect(longestHold({ nodes: others, samples: [2, 10, 2], timeDeltas: ms10(3) })?.what).toBe(
      "busy.mjs busy",
    );
    const hold = { ms: 900, what: "data.ts listTypes ← http.ts handle", share: 0.8 };
    const held = takeMinute(980, hold);
    expect(held?.held).toEqual({ ms: 980, by: hold.what });
    expect(minuteLine(held, 980, 22, hold)).toBe(
      "slow in the last minute: nothing named; event loop held up to 980 ms (p99 22 ms); held longest by data.ts listTypes ← http.ts handle (900 ms, 80 % of it)",
    );
    // A short hold is no news: the line stays as it was.
    const short = { ms: 90, what: "x", share: 1 };
    expect(minuteLine(takeMinute(100, short), 100, 5, short)).toBeNull();
  });

  it("profiles the thread only while it is held, and names the function that held it", {
    ...alone(
      "the watchdog's hold threshold is a time: a loaded machine stalls the loop and the profiler's samples",
    ),
    timeout: 40_000,
  }, async () => {
    const failures: string[] = [];
    const watcher = holdWatcher((why) => failures.push(why));
    expect(watcher).not.toBeNull();
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    // The hold is this file's own work, with the clock read now and then: a loop of bare `clock()` calls spends its
    // samples inside @boni/pace's clock when V8 does not inline it, and the hold is then named after that (task 143).
    function holdTheLoop(ms = 600) {
      const end = clock() + ms;
      let x = 0;
      while (clock() < end) for (let i = 0; i < 100_000; i++) x = (x * 31 + i) | 0;
      return x;
    }
    // Busy at once, as the server is when it starts: the watchdog still starts (it used to end before it watched).
    holdTheLoop(300);
    // A busy machine (the CI's) starts the thread slowly: what is waited for is waited for, not a fixed time.
    const ready = await Promise.race([
      watcher?.ready.then(() => "watching"),
      wait(15_000).then(() => "not started"),
    ]);
    expect({ ready, failures }).toEqual({ ready: "watching", failures: [] });
    // What it saw of the start is let go; then nothing until the loop is held again.
    await wait(100);
    watcher?.take();
    await wait(100);
    expect(watcher?.take()).toBeNull();
    holdTheLoop();
    // The watchdog sees the loop beat again, stops the profile and sends it.
    let hold = null;
    for (let i = 0; i < 300 && !hold; i++) {
      await wait(50);
      hold = watcher?.take() ?? null;
    }
    await watcher?.stop();
    expect(failures).toEqual([]);
    expect(hold?.ms).toBeGreaterThan(200);
    // This file's own code held it (V8 may fold holdTheLoop into its caller once it is hot).
    expect(hold?.what).toMatch(/^perf\.test\.ts /);
  });
});
