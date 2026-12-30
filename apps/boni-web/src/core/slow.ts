// When the server is slow (task 175, docs/design-guide.md «Waiting», I-44): a request that should answer in seconds and has not after 5 s shows one notice, «Servidor lento», until it ends; one cut at the hosts' limit says «Tiempo de espera agotado».
import { useSyncExternalStore } from "react";
import { neverConnected, type Transport, type TransportAnswer } from "./api.ts";

/**
 * After this long a request that answers in under a second (the server's reads, saves and pages) is slow: ten times
 * the usual answer, and before the 10 s at which attention goes (NN/g); Material 3 also asks for more than a moving
 * line past 5 s. Under it nothing new shows, so a request that is only a little late never flashes a notice.
 */
export const SLOW_AFTER = 5_000;
/** Once shown, the notice stays this long at least: a notice gone before it is read is a flash (NN/g). */
export const SLOW_SHOWN_FOR = 2_000;
/** «Tiempo de espera agotado» stays this long, or until it is closed. */
export const CUT_SHOWN_FOR = 10_000;

/**
 * Requests that are long by nature and say so where they were asked: a turn of the conversation and anything that
 * runs a plan or a model (a page's button, a flow or an automation run or tried, the mailbox's check, review and
 * reread, the models' evaluation), the server's measures (another thread reads the whole store), «Comprobar registro» (it reads the whole log), and any request that
 * carries `live` (its steps arrive as they happen). Their own place shows what they do («Comprobando…», the live steps), so «Servidor lento» would be false for them.
 */
const LONG_WORK =
  /^api\/(agent\/(turn|answer|confirm|decline|press|flows\/[^/]+\/(test|run)|automations\/[^/]+\/(run|try|test|ask)|automations\/[^/]+\/runs\/[^/]+\/answer|models\/list\/evaluate)|mail\/(check|reread|review|propose)|data\/(server\/measures|audit\/verify))(\?|$)/;

/** Whether a request should answer in seconds, so that taking longer means the server is slow. */
export function quick(path: string, body?: unknown): boolean {
  if (LONG_WORK.test(path)) return false;
  return !(typeof body === "object" && body !== null && "live" in body);
}

/**
 * Whether a request that failed after `elapsed` ms was cut at its `limit` (the hosts' `requestTimeout` /
 * `timeoutFor` / `Paths.timeoutMs`) rather than refused: the hosts say only "offline", with the error's text, and
 * that text differs on each (Electron, the browser, Android's socket), so the time it took decides. Android's read
 * timeout counts from the last byte, so a cut there may come a little after the limit, never before.
 */
export const wasCut = (elapsed: number, limit: number) => elapsed >= limit * 0.97;

export interface SlowState {
  /** When the oldest slow request started (epoch ms), while the notice says «Servidor lento»; null otherwise. */
  since: number | null;
  /** The limit (s) of the last request cut, while «Tiempo de espera agotado» shows; null otherwise. */
  cut: number | null;
}

const IDLE: SlowState = { since: null, cut: null };
let state: SlowState = IDLE;
/** The quick requests in flight: their start (epoch ms), by a number of their own. */
const flying = new Map<number, number>();
let next = 0;
let shownAt = 0;
let checkTimer: ReturnType<typeof setTimeout> | null = null;
let cutTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

const set = (s: SlowState) => {
  if (s.since === state.since && s.cut === state.cut) return;
  state = s;
  for (const l of listeners) l();
};

/** The oldest quick request in flight, when it is past SLOW_AFTER. */
const oldestSlow = (now: number): number | null => {
  let oldest: number | null = null;
  for (const t of flying.values()) if (oldest === null || t < oldest) oldest = t;
  return oldest !== null && now - oldest >= SLOW_AFTER ? oldest : null;
};

/** Looks again at what is in flight: shows the notice, keeps it, or hides it once it was seen long enough. */
function check() {
  if (checkTimer) {
    clearTimeout(checkTimer);
    checkTimer = null;
  }
  const now = Date.now();
  const slow = oldestSlow(now);
  if (slow !== null) {
    if (state.since === null) shownAt = now;
    set({ since: slow, cut: state.cut });
  } else if (state.since !== null) {
    const left = SLOW_SHOWN_FOR - (now - shownAt);
    if (left > 0) {
      // Seen too briefly to be read: it stays its minimum, then this looks again.
      checkTimer = setTimeout(check, left);
      return;
    }
    set({ since: null, cut: state.cut });
  }
  // The next moment one of those in flight becomes slow.
  if (flying.size > 0 && state.since === null) {
    let oldest = Number.POSITIVE_INFINITY;
    for (const t of flying.values()) oldest = Math.min(oldest, t);
    checkTimer = setTimeout(check, Math.max(0, oldest + SLOW_AFTER - now));
  }
}

/**
 * A quick request starts; what it returns ends it, saying whether it was cut at its limit (of `limit` ms).
 * A second call of the end does nothing.
 */
export function start(): (cutAt?: number) => void {
  const id = next++;
  flying.set(id, Date.now());
  check();
  let done = false;
  return (cutAt) => {
    if (done) return;
    done = true;
    flying.delete(id);
    if (cutAt !== undefined) {
      if (cutTimer) clearTimeout(cutTimer);
      cutTimer = setTimeout(dismissCut, CUT_SHOWN_FOR);
      // The cut replaces «Servidor lento» at once (that wait is over, and it ended badly), unless another is slow.
      const now = Date.now();
      const slow = oldestSlow(now);
      if (slow !== null && state.since === null) shownAt = now;
      set({ since: slow, cut: Math.round(cutAt / 1000) });
    }
    check();
  };
}

/** «Tiempo de espera agotado» closed (its ×, or its time). */
export function dismissCut(): void {
  if (cutTimer) {
    clearTimeout(cutTimer);
    cutTimer = null;
  }
  set({ ...state, cut: null });
}

/**
 * The transport every request of the app goes through, watched: a quick request counts for «Servidor lento», and
 * one cut at its limit comes back marked `timedOut` (the clients then throw `TimeoutError`, not «Sin conexión»).
 */
export function watchTransport(t: Transport, limitFor: (path: string) => number): Transport {
  return {
    async request(method, path, body): Promise<TransportAnswer> {
      const began = Date.now();
      // Long work is cut too (at 180 s): said as a cut where it was asked, with no notice of its own.
      if (!quick(path, body))
        return cutAnswer(await t.request(method, path, body), Date.now() - began, limitFor(path));
      const end = start();
      let cutAt: number | undefined;
      try {
        const r = cutAnswer(
          await t.request(method, path, body),
          Date.now() - began,
          limitFor(path),
        );
        if (!r.ok && r.offline && r.timedOut) cutAt = limitFor(path);
        return r;
      } finally {
        end(cutAt);
      }
    },
  };
}

const cutAnswer = (r: TransportAnswer, elapsed: number, limit: number): TransportAnswer =>
  // Waiting for a connection that never came is no slow server, even as long as the limit (task 353).
  !r.ok && r.offline && wasCut(elapsed, limit) && !neverConnected(r.message)
    ? { ...r, timedOut: Math.round(limit / 1000) }
    : r;

export const slowState = (): SlowState => state;

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** What the notice shows now (a React hook). */
export function useSlow(): SlowState {
  return useSyncExternalStore(subscribe, slowState, () => IDLE);
}

/** Tests only: as if nothing had ever been asked. */
export function resetSlow(): void {
  flying.clear();
  state = IDLE;
  shownAt = 0;
  if (checkTimer) clearTimeout(checkTimer);
  if (cutTimer) clearTimeout(cutTimer);
  checkTimer = null;
  cutTimer = null;
}
