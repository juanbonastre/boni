import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ASK_EVERY, DOUBT_AFTER, type Reached, reachOf } from "./reach.ts";

/** A server whose answer the test sets, and what the app was told of it. */
function world() {
  const s = { answer: "yes" as Reached, asked: 0, hidden: false, said: [] as boolean[] };
  const reach = reachOf({
    ask: async () => {
      s.asked++;
      return s.answer;
    },
    changed: (lost) => s.said.push(lost),
    hidden: () => s.hidden,
  });
  return { s, reach };
}
const settled = () => vi.advanceTimersByTimeAsync(0);

describe("whether the server can be reached (task 220, problem 235)", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("a request that fails while the server answers says nothing: one address broken is not «Sin conexión»", async () => {
    const { s, reach } = world();
    reach.tried(false);
    reach.tried(false);
    await settled();
    expect(s.said).toEqual([]);
    expect(s.asked).toBe(1);
    await vi.advanceTimersByTimeAsync(ASK_EVERY * 5);
    expect(s.asked).toBe(1);
  });

  it("out of reach it is said once, asked again every few seconds, and said back with the first answer", async () => {
    const { s, reach } = world();
    s.answer = "no";
    reach.tried(false);
    await settled();
    reach.tried(false);
    expect(s.said).toEqual([true]);
    await vi.advanceTimersByTimeAsync(ASK_EVERY * 2);
    expect(s.asked).toBe(3);
    s.answer = "yes";
    await vi.advanceTimersByTimeAsync(ASK_EVERY);
    expect(s.said).toEqual([true, false]);
    await vi.advanceTimersByTimeAsync(ASK_EVERY * 5);
    expect(s.asked).toBe(4);
  });

  it("any request answered while it was lost says it is back", async () => {
    const { s, reach } = world();
    s.answer = "no";
    reach.check();
    await settled();
    // Also with a question on its way, that left before and does not get there.
    reach.check();
    reach.tried(true);
    await settled();
    expect(s.said).toEqual([true, false]);
  });

  it("an answer cut at its limit (a slow server, I-44) is not «Sin conexión», and does not say it is back either", async () => {
    const { s, reach } = world();
    s.answer = "unknown";
    reach.check();
    await settled();
    expect(s.said).toEqual([]);
    s.answer = "no";
    reach.check();
    await settled();
    s.answer = "unknown";
    await vi.advanceTimersByTimeAsync(ASK_EVERY);
    expect(s.said).toEqual([true]);
    expect(s.asked).toBe(3);
  });

  it("nothing is asked while nobody looks", async () => {
    const { s, reach } = world();
    s.answer = "no";
    reach.check();
    await settled();
    s.hidden = true;
    await vi.advanceTimersByTimeAsync(ASK_EVERY * 4);
    expect(s.asked).toBe(1);
    s.hidden = false;
    await vi.advanceTimersByTimeAsync(ASK_EVERY);
    expect(s.asked).toBe(2);
  });

  it("I-51 · a request that waits raises the doubt, and with the server out of reach whoever waits is told", async () => {
    const { s, reach } = world();
    const given: string[] = [];
    reach.waits(() => given.push("read"));
    reach.waits(() => given.push("write"));
    const ended = reach.waits(() => given.push("ended"));
    ended();
    await vi.advanceTimersByTimeAsync(DOUBT_AFTER - 1);
    expect(s.asked).toBe(0);
    s.answer = "no";
    await vi.advanceTimersByTimeAsync(1);
    expect(s.asked).toBe(1);
    expect([given, s.said]).toEqual([["read", "write"], [true]]);
  });

  it("I-51 · with the server there, or not known, a request that takes long is left alone", async () => {
    const { s, reach } = world();
    const given: string[] = [];
    reach.waits(() => given.push("slow"));
    await vi.advanceTimersByTimeAsync(DOUBT_AFTER);
    s.answer = "unknown";
    reach.waits(() => given.push("slower"));
    await vi.advanceTimersByTimeAsync(DOUBT_AFTER * 20);
    expect([given, s.said, s.asked]).toEqual([[], [], 2]);
  });

  it("I-51 · a question asked before a request left says nothing of it", async () => {
    let answer: (r: Reached) => void = () => undefined;
    let asked = 0;
    const reach = reachOf({
      ask: () =>
        new Promise((ok) => {
          asked++;
          answer = ok;
        }),
      changed: () => undefined,
      hidden: () => false,
    });
    const given: string[] = [];
    reach.check();
    const wait = reach.waits(() => given.push("later"));
    answer("no");
    await settled();
    expect(given).toEqual([]);
    // Nor is another asked for by this one while nobody knows: the next one does say it.
    await vi.advanceTimersByTimeAsync(ASK_EVERY);
    answer("no");
    await settled();
    expect(asked).toBeGreaterThan(1);
    expect(given).toEqual(["later"]);
    wait();
  });
});
