/**
 * A start sent twice is one run (docs/automatizaciones.md AU-111, task 258): with the connection cut as «Ejecutar» or a
 * page's button is pressed, the app does not know whether it started, and pressing again wrote twice. The app gives each
 * start a word of its own (`once`) and sends the same one while it has no answer; for a word already started, the answer
 * is the run it started. Kept in memory for ten minutes: a restart ends the runs under way too, and says so.
 */
import type { UserStore } from "@boni/store";

/** Longer than the app goes on sending the same word (`apps/boni-web/src/core/once.ts`). */
const ONCE_MS = 10 * 60_000;
const WORD = /^[A-Za-z0-9_-]{8,80}$/;

/** By device, automation and word: the run it started, or null once it was refused. */
type Started = Map<string, { at: number; run: Promise<string | null> }>;
const kept = new WeakMap<UserStore, Started>();

/** A word the app may send with a start; anything else is none, and the start is as it always was. */
export const onceOf = (raw: unknown): string | undefined =>
  typeof raw === "string" && WORD.test(raw) ? raw : undefined;

/** The run that `key` started, when it did and not long ago; else `start`, whose run (`runOf`) is kept for it. */
export async function startedOnce<T>(
  store: UserStore,
  key: string,
  start: () => Promise<T>,
  runOf: (answer: T) => string | null,
): Promise<T | { again: string }> {
  const all: Started = kept.get(store) ?? new Map();
  kept.set(store, all);
  const now = Date.now();
  for (const [k, s] of all) if (now - s.at >= ONCE_MS) all.delete(k);
  const before = all.get(key);
  const run = before ? await before.run : null;
  if (run) return { again: run };
  const answer = start();
  all.set(key, { at: now, run: answer.then(runOf, () => null) });
  return answer;
}
