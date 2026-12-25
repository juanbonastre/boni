// What ends a device's open stream: its session closed from elsewhere, found by the next ping at the latest (A-61).
import { EventEmitter } from "node:events";
import type { ServerResponse } from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openStream, PING_MS } from "./streams.ts";

/** An answer that keeps what is written. */
class Answer extends EventEmitter {
  said: string[] = [];
  writableEnded = false;
  writeHead() {}
  write(s: string) {
    this.said.push(s);
  }
  end() {
    this.writableEnded = true;
    this.emit("close");
  }
}

describe("an open stream", () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] }));
  afterEach(() => void vi.useRealTimers());

  it("A-61 · with nothing to say, a closed session is found by the next ping: the stream ends and stops listening", () => {
    const res = new Answer();
    let stands = true;
    const undo = vi.fn();
    const s = openStream(res as unknown as ServerResponse, () => stands);
    s.closed(undo);
    vi.advanceTimersByTime(PING_MS);
    s.say("changed", { what: "charts" });
    const before = [": connected\n\n", ": ping\n\n", 'event: changed\ndata: {"what":"charts"}\n\n'];
    expect(res.said).toEqual(before);
    stands = false;
    vi.advanceTimersByTime(PING_MS);
    s.say("notify", { text: "Aviso de ejemplo" });
    expect(res.said).toEqual(before);
    expect(res.writableEnded).toBe(true);
    expect(undo).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
