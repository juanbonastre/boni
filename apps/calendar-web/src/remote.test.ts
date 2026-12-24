/** The server's live stream as a device follows it (`Remote.follow`). */
import { afterEach, describe, expect, it, vi } from "vitest";
import { Remote } from "./remote.ts";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the live stream", () => {
  it("I-49 · cut without a word it is not taken for open: silent too long, it connects again (task 280)", async () => {
    vi.useFakeTimers();
    const streams: ReadableStreamDefaultController<Uint8Array>[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          streams.push(c);
          init.signal?.addEventListener("abort", () => c.error(new Error("aborted")));
        },
      });
      return new Response(body);
    });
    const states: boolean[] = [];
    const following = new Remote("https://boni.example.test", "tok").follow(
      () => {},
      (live) => states.push(live),
    );
    await vi.advanceTimersByTimeAsync(0);
    // The server's `: ping` keeps it, however long nothing changes.
    for (let i = 0; i < 6; i++) {
      streams[0]?.enqueue(new TextEncoder().encode(": ping\n\n"));
      await vi.advanceTimersByTimeAsync(25_000);
    }
    expect(states).toEqual([true]);
    await vi.advanceTimersByTimeAsync(Remote.SILENT_MS + 2_000);
    expect(streams).toHaveLength(2);
    expect(states[1]).toBe(false);
    expect(states.at(-1)).toBe(true);
    following.stop();
  });
});
