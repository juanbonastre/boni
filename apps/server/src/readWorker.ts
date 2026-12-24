// The thread that reads whole collections for the server (readThreads.ts, DT-36): it stays, with a connection of its own to each store it is asked about, opened only to read.
import { parentPort, workerData } from "node:worker_threads";
import { openUserStore, type UserStore } from "@boni/store";
// First: with audit.ts before it, the cycle through the list of actions (actions.ts) does not load.
import "./mcp.ts";
import { type Ask, readFor } from "./reads.ts";

const { zone } = workerData as { zone: string };
const stores = new Map<string, UserStore>();

parentPort?.on("message", ({ id, path, ask }: { id: number; path: string; ask: Ask }) => {
  try {
    let store = stores.get(path);
    if (!store) {
      store = openUserStore(path, { readOnly: true, zone });
      stores.set(path, store);
    }
    const out = readFor(store, ask);
    parentPort?.postMessage({ id, out }, "json" in out ? [out.json.buffer] : []);
  } catch (e) {
    // Whatever it was, the server reads it itself and answers, or says what is wrong with it.
    parentPort?.postMessage({ id, failed: e instanceof Error ? e.name : "error" });
  }
});
parentPort?.postMessage({ ready: true });
