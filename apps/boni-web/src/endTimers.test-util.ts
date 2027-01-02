/**
 * Every test file's (vite.config.ts): the timers its stores left go as it ends. A request a test never answers leaves
 * one that raises the doubt a second later (`reach.waits`): with the file ended it found no page to ask, and the run
 * was red with every test passing (tasks 434 and 438).
 */
import { afterAll } from "vitest";

const timers = new Set<ReturnType<typeof setTimeout>>();
const real = globalThis.setTimeout;
globalThis.setTimeout = Object.assign((...a: Parameters<typeof setTimeout>) => {
  const timer = real(...a);
  timers.add(timer);
  return timer;
}, real);
afterAll(() => {
  globalThis.setTimeout = real;
  for (const timer of timers) clearTimeout(timer);
});
