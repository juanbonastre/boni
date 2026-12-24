/**
 * The tabs of one browser, which share its storage (Boni's and Boni Calendar's): each says that it is open, so what a
 * tab that is gone left unsent is taken by another, and what an open one has is left to it (tasks 209 and 246). For a
 * page only (`@boni/calendar/tabs`): the engine itself uses no browser.
 *
 * Whatever a tab keeps goes under a key with its own id, never in a list they all rewrite: two tabs that go at the
 * same moment (the browser closed) each read the list as it was before the other's, and the last to write takes the
 * other's out (measured: in 99 of 100 writes at one moment).
 */

/** An open tab answers in milliseconds, hidden too; one that crashed, or that the phone froze, never. */
const ANSWER_MS = 1000;

const get = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const put = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // No storage, or full: nothing is shared.
  }
};

export interface Tab {
  readonly id: string;
  /** Says that it is open, from now until it goes: before it keeps something, or another would take it. */
  mark(): void;
  /** Says nothing more: it has nothing kept, or leaves it to whoever wants it. */
  unmark(): void;
  /**
   * Which of `ids` are tabs that are gone: closed, or crashed without a word (a phone kills a hidden tab so), whose
   * mark is still there and nobody answers for. A tab frozen for a while is taken for gone too: its writes go with the
   * version they were made on, so nothing is written over when it comes back.
   */
  gone(ids: readonly string[]): Promise<Set<string>>;
}

/** This tab, `id` among those whose keys start with `prefix`. */
export function openTab(prefix: string, id: string): Tab {
  /** Each open tab's mark: the last time it said it is there. */
  const markOf = (tab: string) => `${prefix}tab:${tab}`;
  /** Written by a tab that asks which others are still open: each answers with its mark. */
  const asking = `${prefix}tabs-asked`;
  let marked = false;
  let going = false;
  const say = () => {
    // What a tab keeps as it goes leaves no mark behind.
    if (marked && !going) put(markOf(id), String(Date.now()));
  };
  if (typeof window !== "undefined") {
    window.addEventListener("storage", (e) => {
      if (e.key === asking) say();
    });
    // Also back from the browser's cache of pages («Atrás»).
    window.addEventListener("pageshow", () => {
      going = false;
      say();
    });
    window.addEventListener("pagehide", () => {
      going = true;
      put(markOf(id), null);
    });
  }
  return {
    id,
    mark: () => {
      marked = true;
      say();
    },
    unmark: () => {
      if (marked) put(markOf(id), null);
      marked = false;
    },
    gone: async (ids) => {
      const asked = Date.now();
      const silent = () => ids.filter((t) => Number(get(markOf(t)) ?? 0) < asked);
      if (silent().some((t) => get(markOf(t)) !== null)) {
        put(asking, String(asked));
        while (silent().length && Date.now() - asked < ANSWER_MS)
          await new Promise((r) => setTimeout(r, 20));
      }
      const gone = silent();
      for (const t of gone) put(markOf(t), null);
      return new Set(gone);
    },
  };
}
