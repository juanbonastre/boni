/**
 * What «Buscar» and «Buscar conversaciones» find in what was said (D-93): asked of the server after a pause in the
 * typing, the last answer kept while the next one comes, so the list does not jump.
 */
import { useEffect, useRef, useState } from "react";
import { failedOf, type NotLoaded } from "../core/notLoaded.ts";
import type { TalkFound, TalksFound } from "../core/talkFound.ts";
import { findTalks } from "../store.ts";

/** How long typing pauses before it is asked for (a person types a word in ~200–300 ms). */
export const FIND_PAUSE_MS = 150;
/** The longest search the server takes (apps/server related.ts, agent.ts). */
export const MAX_QUERY = 200;
/** One letter is said everywhere. */
const asks = (typed: string) => typed.length > 1;

interface Talks {
  q: string;
  found: TalkFound[];
  more: boolean;
  titled: TalksFound["titled"];
  failed?: NotLoaded;
}
const NONE: Talks = { q: "", found: [], more: false, titled: [] };

/** `news`: asked again when it changes, as the list does when something is said on another device. */
export function useTalks(typed: string, news?: unknown) {
  const [talks, setTalks] = useState<Talks>(NONE);
  const asked = useRef(0);
  const ask = async (q: string, n: number) => {
    let now: Talks;
    try {
      // Null, a server of before: only the titles are looked in, as it was.
      now = { ...NONE, ...(await findTalks(q)), q };
    } catch (e) {
      now = { ...NONE, q, failed: failedOf(e) };
    }
    // Only the answer to what is typed now.
    if (asked.current === n) setTalks(now);
  };
  useEffect(() => {
    const n = ++asked.current;
    if (!asks(typed)) return setTalks(NONE);
    const timer = setTimeout(() => void ask(typed, n), FIND_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [typed, news]);
  const none = !asks(typed);
  return {
    found: none ? NONE.found : talks.found,
    more: !none && talks.more,
    titled: none ? NONE.titled : talks.titled,
    asking: !none && talks.q !== typed,
    failed: none || talks.q !== typed ? undefined : talks.failed,
    again: () => ask(typed, asked.current),
  };
}
