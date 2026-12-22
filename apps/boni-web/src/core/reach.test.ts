import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ASK_EVERY, type Reached, reachOf } from "./reach.ts";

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
});
