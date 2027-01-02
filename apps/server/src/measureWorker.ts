// The thread that measures a store (measuring.ts, task 247): its own connection, opened only to read, one answer and out.
import { parentPort, workerData } from "node:worker_threads";
import { openUserStore } from "@boni/store";
import { measureStore } from "./measures.ts";

const { path, now, zone } = workerData as { path: string; now: number; zone: string };
const store = openUserStore(path, { readOnly: true, zone });
try {
  parentPort?.postMessage(measureStore(store, now, zone));
} finally {
  store.close();
}
