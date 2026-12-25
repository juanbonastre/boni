// The thread that indexes a store's records again for «Buscar» after a change of what it finds (D-93), beside the server (fileMoves.ts): a few records, a rest, and so on until none is left.
import { setTimeout as rest } from "node:timers/promises";
import { workerData } from "node:worker_threads";
import { indexing } from "@boni/store";

/** How long a step holds the store's write lock (ms), which a save of the server's waits for. */
const STEP = 15;
/** It then rests this many times what the step took: a save seldom meets it, and the disk is the server's. */
const REST = 3;

const index = indexing((workerData as { path: string }).path);
try {
  for (;;) {
    const t = performance.now();
    if (!index.step(STEP)) break;
    await rest(REST * (performance.now() - t));
  }
} finally {
  index.close();
}
