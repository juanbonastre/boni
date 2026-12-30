/**
 * Whether the server can be reached (task 220): the one source of «Sin conexión», in the top bar and in every screen
 * that could not load. The device's network events and a request that failed only raise the doubt; a small question to
 * the server settles it, so one broken address never says that everything is offline. While it cannot be reached it is
 * asked every few seconds, and the first answer says it is back. A server that is slow (I-44) or answers with an error
 * is reached.
 *
 * A request may also be left waiting, neither answered nor refused: behind a VPN that is what having no network looks
 * like (task 353). One that takes long raises the doubt too, and the server found out of reach, whoever waits for a
 * reading asked before that question is told that there is no answer, not after the request's own limit.
 */

/** How often a server that cannot be reached is asked again. */
export const ASK_EVERY = 3_000;
/**
 * A request with no answer after this long raises the doubt. With the time the question itself takes where a connection
 * goes nowhere (Net.kt `connectMs`), what there is on the device is on the screen before «Servidor lento» (5 s, I-44).
 */
export const DOUBT_AFTER = 1_000;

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
  /**
   * A request is on its way: `giveUp` runs if the server turns out to be out of reach while it waits. What this gives
   * back says that it ended.
   */
  waits(giveUp: () => void): () => void;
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
  /** Those on their way, with the last question there was as each left: only a later one says anything of it. */
  const flying = new Set<{ after: number; giveUp: () => void }>();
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
        else if (n === asked) {
          set(lost || r === "no");
          if (r === "no") for (const w of [...flying]) if (w.after < n) w.giveUp();
        }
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
    waits(giveUp) {
      const w = { after: asked, giveUp };
      flying.add(w);
      const doubt = () => {
        // Asked since it left: that question, or the ones that follow it while the server is lost, says it.
        if (!flying.has(w) || asked > w.after || d.hidden()) return;
        if (asking) void last.then(doubt);
        else check();
      };
      const timer = setTimeout(doubt, DOUBT_AFTER);
      return () => {
        clearTimeout(timer);
        flying.delete(w);
      };
    },
    check,
    settled: () => last,
  };
}
