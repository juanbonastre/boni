/**
 * When a page starts an automation by itself (docs/automatizaciones.md AU-116, phase F17): what waits between his hand on a
 * control, or a page opened, and the start. It starts nothing itself (`pagePress.ts` does), and only his hand asks it.
 *
 * What a page asks of an automation with the same values has one place here, whatever starts it:
 * - A change waits until his hand has been still for `QUIET_MS`, so a date written digit by digit, or a list gone through
 *   with the arrows, starts it once, with what the page holds at the end.
 * - A control left as it was before starts nothing.
 * - While a run of that automation goes, what comes waits, and one more starts at its end, however many there were; asked
 *   with other values, or by another page, each of them, one after another.
 */
import type { HeldValue } from "@boni/automations";

export const QUIET_MS = 700;

/** What starts it: the control he changed, by its id, or none when the page opened. */
export interface Ask {
  page: string;
  block: string | null;
  /** The control's name, or the page's title: whom a notice is of. */
  label: string;
  flow: string;
  /** What it passes, as text: two controls that pass the same ask for the same. */
  passes: string;
}
interface Waiting {
  timer: ReturnType<typeof setTimeout> | null;
  ask: Ask | null;
  /** The opening is waiting too: it starts even when no control ends up changed. */
  opened: boolean;
  /** What each control changed since the last start held before, and holds now. */
  was: Map<string, HeldValue>;
  now: Map<string, HeldValue>;
  /** What he is writing is not whole yet (a year at «0202»): it waits for the rest, however long. */
  half: boolean;
}

export function eventQueue(start: (a: Ask) => Promise<void>, quiet = QUIET_MS) {
  const all = new Map<string, Waiting>();
  const running = new Set<string>();
  const keyOf = (a: Ask) => JSON.stringify([a.flow, a.page, a.passes]);
  const of = (a: Ask): Waiting => {
    const w = all.get(keyOf(a)) ?? {
      timer: null,
      ask: null,
      opened: false,
      was: new Map(),
      now: new Map(),
      half: false,
    };
    all.set(keyOf(a), w);
    return w;
  };
  const wait = (key: string, w: Waiting) => {
    if (w.timer) clearTimeout(w.timer);
    w.timer = null;
    if (w.half) return;
    w.timer = setTimeout(() => {
      w.timer = null;
      void go(key, w);
    }, quiet);
  };
  const go = async (key: string, w: Waiting): Promise<void> => {
    const { ask } = w;
    if (w.timer || w.half || !ask || running.has(ask.flow)) return;
    all.delete(key);
    if (!w.opened && [...w.now].every(([block, v]) => w.was.get(block) === v)) return;
    running.add(ask.flow);
    await start(ask).catch(() => {});
    running.delete(ask.flow);
    // The first that waited for it; the others, at the end of that one. One that starts nothing lets the next go.
    for (const [k, x] of [...all]) if (x.ask?.flow === ask.flow) void go(k, x);
  };
  return {
    /** His hand changed a control from `was` to `now`; `half`, one he has not written whole. */
    changed(ask: Ask & { block: string }, was: HeldValue, now: HeldValue, half = false) {
      const w = of(ask);
      if (!w.was.has(ask.block)) w.was.set(ask.block, was);
      w.now.set(ask.block, now);
      w.ask = ask;
      w.half = half;
      wait(keyOf(ask), w);
    },
    /** A page opened in front of him. Its answer takes it back, when he leaves before it starts. */
    opened(ask: Ask): () => void {
      const w = of(ask);
      w.opened = true;
      w.ask ??= ask;
      // What he left half written there, the last time, he will not finish.
      w.half = false;
      wait(keyOf(ask), w);
      return () => {
        w.opened = false;
      };
    },
  };
}
