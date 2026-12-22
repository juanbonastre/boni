/**
 * Whether the server can be reached (task 220): the one source of «Sin conexión», in the top bar and in every screen
 * that could not load. The device's network events and a request that failed only raise the doubt; a small question to
 * the server settles it, so one broken address never says that everything is offline. While it cannot be reached it is
 * asked every few seconds, and the first answer says it is back. A server that is slow (I-44) or answers with an error
 * is reached.
 */

/** How often a server that cannot be reached is asked again. */
export const ASK_EVERY = 3_000;

/** What came of asking the server: it answered, it cannot be reached, or neither can be said (cut at its limit). */
export type Reached = "yes" | "no" | "unknown";

export interface ReachDeps {
  ask(): Promise<Reached>;
  /** It stopped being reachable (`true`), or it is again. */
  changed(lost: boolean): void;
  /** Nobody is looking: it is not asked meanwhile, and `check` follows when it shows again. */
  hidden(): boolean;
}

export interface Reach {
  /** A request of the app ended: answered (with whatever status), or it did not get there. */
  tried(answered: boolean): void;
  /** Asks now (the network came or went, the window shows again). */
  check(): void;
  /** The question on its way, if any, has ended: what is known is said. */
  settled(): Promise<void>;
}

export function reachOf(d: ReachDeps): Reach {
  let lost = false;
  let asked = 0;
  let asking = false;
  let last: Promise<void> = Promise.resolve();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const set = (now: boolean) => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (now !== lost) {
      lost = now;
      d.changed(now);
    }
    if (lost) timer = setTimeout(() => (d.hidden() ? set(true) : check()), ASK_EVERY);
  };
  const check = () => {
    // Only the last one asked says that it is lost: an older one may have left on the network that went.
    const n = ++asked;
    asking = true;
    if (timer) clearTimeout(timer);
    last = d
      .ask()
      .catch((): Reached => "unknown")
      .then((r) => {
        if (n === asked) asking = false;
        if (r === "yes") set(false);
        else if (n === asked) set(lost || r === "no");
      });
  };
  return {
    tried(answered) {
      if (answered) {
        if (!lost) return;
        // A question that left before this answer no longer says anything.
        asked++;
        asking = false;
        set(false);
      } else if (!lost && !asking) check();
    },
    check,
    settled: () => last,
  };
}
