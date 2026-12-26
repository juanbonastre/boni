// A device's open stream (server-sent events): what the account tells it goes only while its session stands. One closed
// from elsewhere gets nothing more, not even what was about to be said, and its stream ends: the app asks again, is
// told 401 and takes away what it still shows of the account (A-61, task 319).
import type { ServerResponse } from "node:http";
import { CORS, SAFE } from "./reply.ts";

/** A comment now and then keeps proxies and phones from dropping a quiet connection, and finds a closed session. */
export const PING_MS = 25_000;

export type Stream = {
  /** An event, its data as JSON; nothing, and false, when the session is over. */
  say(event: string, data: unknown): boolean;
  /** What to undo when the device goes or its session ends. */
  closed(undo: () => void): void;
};

/** Answers with a stream that lasts while `stands()` (the session's row, read each time: a revoke is another process). */
export function openStream(res: ServerResponse, stands: () => boolean): Stream {
  res.writeHead(200, {
    ...CORS,
    ...SAFE,
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-store",
    "x-accel-buffering": "no",
    connection: "keep-alive",
  });
  res.write(": connected\n\n");
  const still = () => {
    try {
      return stands();
    } catch {
      // The server is closing, its database first.
      return false;
    }
  };
  const write = (text: string): boolean => {
    if (res.writableEnded || res.destroyed) return false;
    const stands = still();
    if (stands) res.write(text);
    else res.end();
    return stands;
  };
  const undo: (() => void)[] = [];
  const ping = setInterval(() => write(": ping\n\n"), PING_MS);
  res.on("close", () => {
    clearInterval(ping);
    for (const f of undo) f();
  });
  return {
    say: (event, data) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
    closed: (f) => void undo.push(f),
  };
}
