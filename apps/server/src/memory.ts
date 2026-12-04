// What the server may take of memory, from the limit it sees at start (docs/datos.md §5, DT-07): no cap is written in code; Node's heap and SQLite's cache are derived from it.
import { totalmem } from "node:os";
import { getHeapStatistics } from "node:v8";

export interface Memory {
  /** The memory the process may use: its container's limit (cgroup), or the machine's when it has none. */
  limit: number;
  from: "container" | "machine";
  /** Node's heap: half of it (the rest goes to SQLite's cache, buffers and the files a part at a time). */
  heap: number;
  /** The most each store's SQLite cache may take: a fifth (`cacheBytes`; each takes its database's size up to it). */
  cache: number;
}

/** From a limit (`process.constrainedMemory()`, 0 or more than the machine when there is none) and the machine's. */
export function memoryFrom(constrained: number, machine: number): Memory {
  const contained = constrained > 0 && constrained < machine;
  const limit = contained ? constrained : machine;
  return {
    limit,
    from: contained ? "container" : "machine",
    heap: Math.floor(limit / 2),
    cache: Math.floor(limit / 5),
  };
}

export const memory = (): Memory => memoryFrom(process.constrainedMemory(), totalmem());

const MB = (n: number) => `${Math.round(n / 1024 / 1024)} MB`;

/**
 * The start's line: the limit seen, the heap derived and the one Node runs with (`heap.ts` gives it to the
 * container's command), and SQLite's cache. Says so when Node's heap is not the derived one (a command without it).
 */
export function memoryLine(m: Memory, heapLimit = getHeapStatistics().heap_size_limit): string {
  const off = Math.abs(heapLimit - m.heap) > m.heap * 0.1;
  return `memory: limit ${MB(m.limit)} (${m.from}), heap ${MB(m.heap)}${off ? ` (node runs with ${MB(heapLimit)}: start it with --max-old-space-size=$(node apps/server/src/heap.ts))` : ""}, sqlite cache up to ${MB(m.cache)} a store`;
}
