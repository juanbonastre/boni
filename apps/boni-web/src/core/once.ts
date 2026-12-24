/**
 * Starting an automation again after its answer was lost (docs/automatizaciones.md AU-111, task 258). With the connection
 * cut just as it is pressed nobody here knows whether it started, and pressing again wrote twice. Each start carries a
 * word of its own (`once`); one that got no answer keeps it for the next press of the same thing, and the server gives
 * back the run it started for that word instead of starting another. A server from before it ignores the word.
 */
import { newId } from "@boni/entities";
import { ApiError } from "./api.ts";

/** How long a start with no answer is taken for the same one; the server remembers it longer (`once.ts` there). */
export const ONCE_MS = 2 * 60_000;

/** By what was asked, whole: the word of the last start that got no answer, and when it was asked. */
const unanswered = new Map<string, { once: string; at: number }>();

/**
 * He changed something since (a row, a page, a version published): the next start reads another thing, so it is another
 * one, never the answer of the run that read what there was before.
 */
export const forgetStarts = (): void => unanswered.clear();

/** `send` with the word for `what`: the one of a start of the same that got no answer, or a new one. */
export async function startOnce<T>(
  what: string,
  send: (once: string) => Promise<T>,
  now: () => number = Date.now,
): Promise<T> {
  const last = unanswered.get(what);
  const { once, at } = last && now() - last.at < ONCE_MS ? last : { once: newId("e"), at: now() };
  try {
    const answer = await send(once);
    unanswered.delete(what);
    return answer;
  } catch (e) {
    // Refused by the server itself: nothing started. A gateway's failure, or none at all, says nothing of it.
    if (e instanceof ApiError && e.status < 500) unanswered.delete(what);
    else unanswered.set(what, { once, at });
    throw e;
  }
}
