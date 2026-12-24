// The thread of one long read of a whole store (readThreads.ts, DT-36): the export, or the check of its log. Its own connection, opened only to read; it answers and ends.
import { parentPort, workerData } from "node:worker_threads";
import { openUserStore, type UserStore } from "@boni/store";
import type { LongAsk } from "./readThreads.ts";

const { path, zone, ask } = workerData as { path: string; zone: string; ask: LongAsk };

/** An export goes in these, each used again once it is sent: no more are made, however slow who downloads is. */
const PARTS = 4;
const PART_BYTES = 1024 * 1024;

/** The zip a part at a time, waiting for one to come back when all are on their way. */
async function send(store: UserStore, o: LongAsk & { read: "export" }): Promise<void> {
  const { exportChunks, releaseSent } = await import("@boni/export");
  const free = Array.from({ length: PARTS }, () => new Uint8Array(PART_BYTES));
  let wake: (() => void) | null = null;
  parentPort?.on("message", (part: Uint8Array<ArrayBuffer>) => {
    free.push(part);
    wake?.();
  });
  let part: Uint8Array<ArrayBuffer> | null = null;
  let size = 0;
  const post = () => {
    if (part && size) parentPort?.postMessage({ part, size }, [part.buffer]);
    part = null;
    size = 0;
  };
  const release = releaseSent();
  // Its records are read at one moment; its files and its log, a piece at a time as they are sent.
  const chunks = store.still(() => exportChunks(store, { views: o.views, log: o.log }));
  for (const c of chunks) {
    release(c.length);
    for (let at = 0; at < c.length; ) {
      if (!part) {
        while (!free.length)
          await new Promise<void>((ok) => {
            wake = ok;
          });
        part = free.pop() as Uint8Array<ArrayBuffer>;
      }
      const n = Math.min(part.length - size, c.length - at);
      part.set(c.subarray(at, at + n), size);
      size += n;
      at += n;
      if (size === part.length) post();
    }
  }
  post();
  parentPort?.postMessage({ end: true });
}

const store = openUserStore(path, { readOnly: true, zone });
try {
  if (ask.read === "verify") parentPort?.postMessage(store.still(() => store.audit.verify()));
  else await send(store, ask);
} finally {
  store.close();
}
