/**
 * The box's door (docs/suscripciones.md): a Unix socket that only Boni's server reaches (a folder their two containers
 * share), one request per connection and one answer. A connection that closes before its answer ends its call: that is
 * «Parar». A few calls at once and no queue: who asks is one person at a chat, and «busy» says it better than a wait.
 */
import { existsSync, unlinkSync } from "node:fs";
import { chmod } from "node:fs/promises";
import { createServer, type Socket } from "node:net";
import { MAX_REQUEST_BYTES, type PlanAnswer, planRequest } from "@boni/subscription";
import { ask, type ClaudeAt, status } from "./claude.ts";

/** Calls at once: each is a process of some 300 MB. */
const CALLS = 2;
/** What a connection has to send its line, which comes from the next container (ms). */
const LINE_MS = 10_000;

export async function startBox(
  socketPath: string,
  at: ClaudeAt,
): Promise<{ close(): Promise<void> }> {
  const going = new Set<AbortController>();
  /** Every connection, every call not over yet, and the end of all of them. */
  const sockets = new Set<Socket>();
  const calls = new Set<Promise<unknown>>();
  const closing = new AbortController();
  /** One look at whether it is signed in, for all who ask at once. */
  let looking: ReturnType<typeof status> | null = null;
  const look = () => {
    looking ??= status(at, closing.signal).finally(() => {
      looking = null;
    });
    return looking;
  };

  const answer = async (line: string, stop: AbortController): Promise<PlanAnswer> => {
    let x: unknown;
    try {
      x = JSON.parse(line);
    } catch {
      return { id: "", ok: false, error: "invalid" };
    }
    const q = planRequest(x);
    if (!q) {
      const id = (x as { id?: unknown } | null)?.id;
      return { id: typeof id === "string" ? id.slice(0, 64) : "", ok: false, error: "invalid" };
    }
    if (q.op === "ask" && going.size >= CALLS) return { id: q.id, ok: false, error: "busy" };
    if (q.op === "ask") going.add(stop);
    try {
      return { id: q.id, ...(q.op === "status" ? await look() : await ask(at, q, stop.signal)) };
    } catch {
      return { id: q.id, ok: false, error: "failed" };
    } finally {
      going.delete(stop);
    }
  };

  const server = createServer((socket: Socket) => {
    const stop = new AbortController();
    const parts: Buffer[] = [];
    let size = 0;
    let asked = false;
    sockets.add(socket);
    const late = setTimeout(() => socket.destroy(), LINE_MS);
    const reply = (r: PlanAnswer) => {
      if (!socket.destroyed) socket.end(`${JSON.stringify(r)}\n`);
    };
    socket.on("data", (d: Buffer) => {
      if (asked) return;
      const at = d.indexOf(10);
      parts.push(at < 0 ? d : d.subarray(0, at));
      size += d.length;
      if (size > MAX_REQUEST_BYTES) {
        asked = true;
        clearTimeout(late);
        return reply({ id: "", ok: false, error: "too-long" });
      }
      if (at < 0) return;
      asked = true;
      clearTimeout(late);
      const call = answer(Buffer.concat(parts).toString("utf8"), stop).then(reply);
      calls.add(call);
      void call.finally(() => calls.delete(call));
    });
    socket.on("error", () => socket.destroy());
    socket.on("close", () => {
      clearTimeout(late);
      sockets.delete(socket);
      stop.abort();
    });
  });

  if (existsSync(socketPath)) unlinkSync(socketPath);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(socketPath, () => resolve());
  });
  // Only its own user (the server's container runs as the same one) may connect.
  await chmod(socketPath, 0o600);

  return {
    close: async () => {
      const closed = new Promise<void>((resolve) => server.close(() => resolve()));
      closing.abort();
      for (const s of sockets) s.destroy();
      // Until each program is gone: this process ends next, and would leave them running.
      await Promise.all(calls);
      await closed;
      if (existsSync(socketPath)) unlinkSync(socketPath);
    },
  };
}
