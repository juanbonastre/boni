/**
 * What of Boni's own has stopped working, told to its owner once, and once more when it works again (task 208, A-53).
 * What Boni does alone (bring the mail, download calendars, call models, copy the data, push notices, run his
 * automations) says here how each try went, with a fixed code; this decides when that is worth a notice:
 *
 * - **At once** for what does not pass by itself (`AT_ONCE`: a password or a key refused, no credit, a full disk).
 * - **Sure of the cause.** What another server answers may be its own trouble (ntfy refuses a good key while its disk is
 *   stalled), so a cause that sends him to change something (`BLAMES`) is only said once it was answered again
 *   (`isSure`). Until then the rest of these rules hold as for what may pass; told unsure, the words say so, and the
 *   cause is told once it is sure (task 352).
 * - **After an hour failing** for the rest (a network cut, a server that does not answer), counted between two tries
 *   that failed with none between them that worked: a cut that passes tells nothing.
 * - **Never per try.** What was told stays told, across restarts, until it works again; then that is told, once. What
 *   fails again within six hours of that has to last before it is told, so what comes and goes makes no stream.
 * - **One notice per cut.** What the network took down together is told in one notice, and its return in another. A cut
 *   is the server's while nothing outside has answered since it began; if something has, each thing is told by itself.
 * - **A cause that changes** to one that does not pass by itself is told, once: what to do is another thing.
 *
 * It goes to the phone and to the desktop. One that could not be reached is tried again until it can or the thing
 * works again: then neither its failure nor its return is told there. Everything is kept in the account's store,
 * outside the operation log, and said in the server's log by its key and code, never by a name or an address. What
 * failed, told or not, is remembered some days with what was slow then (`past`, failures.ts).
 */
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { ACCOUNT_REFUSED, type Kind, type ModelProvider } from "@boni/agent";
import { MS_DAY } from "@boni/calendar";
import { languageOf, type UserStore } from "@boni/store";
import { FailureLog } from "./failures.ts";
import type { Feeds } from "./feeds.ts";
import { backText, downText, type HealthKind } from "./healthWords.ts";
import type { NoticeDoor } from "./noticeDoor.ts";
import { slowDisk } from "./perf.ts";

export const HEALTH = {
  /** How long what may pass by itself fails before it is told. */
  graceMs: 3_600_000,
  /** The same for what was told to work again less than `quietMs` ago. */
  againMs: 3 * 3_600_000,
  quietMs: 6 * 3_600_000,
  /** How long the same answer has to last, in two tries at least, for its cause to be sure. */
  sureMs: 3 * 60_000,
  /** How long a model's provider that refused is given before the same call is made again. */
  askAgainMs: 2000,
  /** Two failed tries further apart than this say nothing of the time between them. */
  staleMs: 3 * 3_600_000,
  /** Told, and not tried again in this long (a model he no longer uses): forgotten. */
  forgetMs: 7 * MS_DAY,
  /** How long the return of a part of a notice waits for the rest, to be told together. */
  togetherMs: 3_600_000,
  /** How often a device that could not be reached is tried again. */
  retryMs: 10 * 60_000,
} as const;

/** What does not pass by itself: told the first time it is seen. */
export const AT_ONCE: ReadonlySet<string> = new Set([
  "store-gone",
  "auth",
  "fetch-stopped",
  "bad-key",
  "no-api-key",
  "no-credit",
  "spend-limit",
  "no-model",
  "budget",
  "disk-full",
  "push-refused",
  "not-started",
  "expired",
  "setup",
  "action-required",
]);
/** What puts the blame on something of his, by what another answered once: to be answered again before it is said. */
const BLAMES: Partial<Record<HealthKind, RegExp>> = {
  mail: /^(?:auth|protocol)$/,
  reading: /^not-started$/,
  calendar: /^(?:http-4(?:0[134]|10)|not-calendar)$/,
  models: /^(?:bad-key|no-credit|spend-limit)$/,
  model: /^(?:no-model|forbidden)$/,
  push: /^push-refused$/,
  bank: /^(?:setup|action-required)$/,
};
/** Whether why it fails is known, and not only what one try was told. */
const isSure = (f: Failing): boolean =>
  !BLAMES[f.kind]?.test(f.code) ||
  !!f.twice ||
  !!f.sure?.includes(f.code) ||
  f.last - (f.same ?? f.last) >= HEALTH.sureMs;
/** What a cut of the server's own network looks like from each thing that needs it. */
const CUT: ReadonlySet<string> = new Set(["network", "timeout"]);
/** What is reached over the internet, and what it answered when it answered badly: the network works. */
const OUTSIDE = /^(?:mail$|calendar:|models?:|bank:)/;
const ANSWERED_BADLY =
  /^(?:auth|protocol|not-calendar|http-.*|bad-key|no-credit|spend-limit|forbidden|no-model|overloaded|server-error|rate-limit|expired|setup|action-required|bank-down)$/;

/** One thing that may stop working. */
export interface Thing {
  /** Which one, for the log and across restarts: `mail`, `calendar:<id>`, `models:<connection>`… */
  key: string;
  kind: HealthKind;
  /** The owner's name for it (a calendar, an automation), or the model's. */
  name?: string;
  /** Whose key a model goes with: the server's, not one he can change in the app. */
  server?: boolean;
  /** The model Boni uses meanwhile, when the account is refused and another he admitted may stand in (A-54). */
  instead?: { model: string; kind: Kind };
  /** Who says it asked again before saying so, and was answered the same. */
  twice?: boolean;
}

export interface Failing extends Omit<Thing, "key"> {
  code: string;
  since: number;
  last: number;
  /** Since when every try has failed with this same code (for `push`, with the server's disk well: `slowDisk`). */
  same?: number;
  /** The longest a write waited for the server's disk while it failed, when that was very long: it may be why. */
  slow?: number;
  /** The notice that told it. */
  told?: string;
  /** Told without being sure of the cause: told again, once, when it is. */
  vague?: boolean;
  /** When it worked again, while its return waits to be told. */
  back?: number;
  /** The codes of `AT_ONCE` told of it. */
  sure?: string[];
  /** When he changed what it failed for (its key), while nothing has tried it since: it is not known to fail now. */
  renewed?: number;
  /** Not in its notice's words: it began to fail within a cut already told. */
  part?: boolean;
  /** Since when it is known not to be part of that cut. */
  apart?: number;
  /** The devices that were told that it fails: only they are told that it works again. */
  heard?: { phone?: boolean; desktop?: boolean };
}

/** A notice and the devices still to be reached. */
interface Out {
  notice: string;
  way: "down" | "back";
  /** A return's words. A failure's are written as it is sent: by then part of it may be over. */
  text?: string;
  phone: boolean;
  desktop: boolean;
  /** When the phone is tried next. */
  next: number;
}

interface State {
  failing: Record<string, Failing>;
  /** When each thing's return was last told. */
  returned: Record<string, number>;
  out: Out[];
}

export interface HealthHost {
  hasStore(account: number): boolean;
  store(account: number): UserStore;
  now(): number;
  readonly tz: string;
  /** Whether an app of the account is listening now (the desktop's). */
  listening(account: number): boolean;
  /** Where its notices leave by (noticeDoor.ts): to the phones, a promise of false when none could be reached now. */
  readonly door: Pick<NoticeDoor, "say">;
}

const AT = "health";
/** How long after a try that failed it explains a run that fails (its last call was a moment ago). */
const EXPLAINS_MS = 10 * 60_000;

export class Health {
  private host: HealthHost;
  private states = new Map<number, State>();
  private timer: ReturnType<typeof setInterval> | null = null;
  /** When something outside last answered, by account: a cut of the server's own network is over. */
  private answered = new Map<number, number>();
  /** The notices on their way to a phone now. */
  private sending = new Set<string>();
  /** Every failure of the last days, told or not (task 355). */
  readonly past: FailureLog;

  constructor(host: HealthHost) {
    this.host = host;
    this.past = new FailureLog(host);
  }

  private state(account: number): State {
    let s = this.states.get(account);
    if (!s) {
      s = { failing: {}, returned: {}, out: [] };
      try {
        const v = JSON.parse(this.host.store(account).setting(AT) ?? "null") as State | null;
        if (v) s = { ...s, ...v };
      } catch {
        // Not readable: as if nothing had been told.
      }
      this.states.set(account, s);
    }
    return s;
  }
  /** A full disk does not keep the notice that says so from being sent: what is not kept is still in memory. */
  private save(account: number, s: State): void {
    try {
      this.host.store(account).setSetting(AT, JSON.stringify(s));
    } catch (e) {
      console.error(`health ${account}: not kept (${(e as Error).message})`);
    }
  }
  /** What tells how it went never fails for having told it. */
  private safely(account: number, f: () => void): void {
    try {
      f();
    } catch (e) {
      console.error(`health ${account}: ${(e as Error).message}`);
    }
  }
  private log(account: number, line: string): void {
    console.log(`health ${account}: ${line}`);
  }

  /** What is failing now for an account, by key. */
  failing(account: number): Readonly<Record<string, Failing>> {
    return this.host.hasStore(account) ? this.state(account).failing : {};
  }

  /** Whether it is known already to be failing now, and for this. */
  knows(account: number, key: string, code: string): boolean {
    const f = this.failing(account)[key];
    return (
      f?.code === code &&
      !f.back &&
      !f.renewed &&
      isSure(f) &&
      this.host.now() - f.last <= (f.told ? HEALTH.forgetMs : HEALTH.staleMs)
    );
  }

  /** How a try went: null, it worked; else the code of why not. */
  report(account: number, thing: Thing, code: string | null): void {
    if (code === null) this.works(account, thing.key);
    else this.failed(account, thing, code);
  }

  /** A try that failed. `said`: its failure was already told some other way; only its return is told from here. */
  failed(account: number, thing: Thing, code: string, said = false): void {
    this.safely(account, () => this.onFailed(account, thing, code, said));
  }
  private onFailed(account: number, thing: Thing, code: string, said: boolean): void {
    if (!this.host.hasStore(account)) return;
    const s = this.state(account);
    const now = this.host.now();
    const { key, ...what } = thing;
    let f = s.failing[key];
    const saved = f?.last ?? 0;
    const before = f?.code;
    if (OUTSIDE.test(key) && ANSWERED_BADLY.test(code)) this.answered.set(account, now);
    // Told, only a model may be left unused long enough to be told as new: the rest is tried by itself all the time.
    const unused = f?.kind === "model" || f?.kind === "models" ? HEALTH.forgetMs : Infinity;
    if (f && now - f.last > (f.told ? unused : HEALTH.staleMs)) f = undefined;
    const fresh = !f;
    const slow = slowDisk(now, f?.last);
    if (fresh)
      this.log(
        account,
        `${key} is failing (${code})${slow ? `, with a write that took ${Math.round(slow / 1000)} s` : ""}`,
      );
    else if (before !== code && AT_ONCE.has(code))
      this.log(account, `${key} is failing now for another reason (${code})`);
    const same = !fresh && before === code ? (f?.same ?? now) : now;
    f = { since: now, ...f, ...what, code, last: now, same };
    if (slow) {
      f.slow = Math.max(f.slow ?? 0, slow);
      // The notices server may be on this same disk: what it answers meanwhile says nothing of the key.
      if (f.kind === "push" && slowDisk(now)) f.same = now;
    }
    const sure = isSure(f);
    this.past.tried(account, {
      key,
      kind: f.kind,
      code,
      since: f.back ? now : f.since,
      sure,
      said,
      first: fresh,
    });
    // It failed again before its return was told: he still knows it as failing.
    delete f.back;
    const renewed = !!f.renewed;
    delete f.renewed;
    s.failing[key] = f;
    if (said) {
      f.told ??= randomUUID();
      f.heard = { phone: true, desktop: true };
    } else if (
      f.told &&
      sure &&
      ((AT_ONCE.has(code) && !f.sure?.includes(code)) || (f.vague && BLAMES[f.kind]?.test(code)))
    )
      this.leave(s, f);
    else if (f.told && f.part && this.isApart(account, s, f, now)) this.leave(s, f);
    const quiet = now - (s.returned[key] ?? Number.NEGATIVE_INFINITY) < HEALTH.quietMs;
    const grace = AT_ONCE.has(code)
      ? quiet || !sure
        ? HEALTH.graceMs
        : 0
      : quiet
        ? HEALTH.againMs
        : HEALTH.graceMs;
    if (!f.told && now - f.since >= grace) this.tell(account, s, key, now);
    else if (fresh || said || renewed || now - saved > 60_000) this.save(account, s);
  }

  /** Out of the notice that told it, to be told by itself; that notice is not sent any more if it was its only one. */
  private leave(s: State, f: Failing): void {
    const notice = f.told;
    delete f.told;
    delete f.part;
    delete f.apart;
    delete f.vague;
    if (!Object.values(s.failing).some((x) => x.told === notice))
      s.out = s.out.filter((o) => o.notice !== notice || o.way !== "down");
  }

  /** Whether what seemed part of a told cut is not: something outside answered an hour ago and the cut's own did not. */
  private isApart(account: number, s: State, f: Failing, now: number): boolean {
    if ((this.answered.get(account) ?? 0) <= f.since) return false;
    if (Object.values(s.failing).some((x) => x.told === f.told && x.back)) return false;
    f.apart ??= now;
    return now - f.apart >= HEALTH.graceMs;
  }

  /** Tells that `key` is failing, with whatever else the same cut took down. */
  private tell(account: number, s: State, key: string, now: number): void {
    const f = s.failing[key] as Failing;
    const all = Object.entries(s.failing);
    const answered = this.answered.get(account) ?? 0;
    const cut = CUT.has(f.code) && answered < f.since;
    if (cut) {
      // The cut he was already told of a moment ago: this is part of it, and its return is told with the rest.
      const same = all.find(
        ([, x]) =>
          x.told &&
          !x.back &&
          CUT.has(x.code) &&
          answered < x.since &&
          now - x.since < HEALTH.quietMs,
      )?.[1].told;
      if (same) {
        f.told = same;
        f.part = true;
        this.past.told(account, [key]);
        this.log(account, `${key} is part of what was told`);
        this.save(account, s);
        return;
      }
    }
    // What failed only once may have been slow, and nothing more.
    const with_ = all.filter(
      ([k, x]) =>
        k === key ||
        (cut &&
          !x.told &&
          CUT.has(x.code) &&
          answered < x.since &&
          x.last > x.since &&
          now - x.last < HEALTH.graceMs / 2),
    );
    const notice = randomUUID();
    for (const [, x] of with_) {
      x.told = notice;
      if (!isSure(x)) x.vague = true;
      else if (AT_ONCE.has(x.code) && !x.sure?.includes(x.code))
        x.sure = [...(x.sure ?? []), x.code];
    }
    this.log(
      account,
      `told: ${with_.map(([k, x]) => `${k} stopped working (${x.code}${isSure(x) ? "" : ", not sure"})`).join(", ")}`,
    );
    this.past.told(
      account,
      with_.map(([k]) => k),
    );
    // That the phone's notices do not work cannot be told on the phone.
    const phone = with_.some(([, x]) => x.kind !== "push");
    s.out.push({ notice, way: "down", phone, desktop: true, next: 0 });
    this.save(account, s);
    this.flush(account);
  }

  /** A try that worked. */
  works(account: number, key: string): void {
    this.safely(account, () => this.onWorks(account, key));
  }
  private onWorks(account: number, key: string): void {
    if (OUTSIDE.test(key)) this.answered.set(account, this.host.now());
    if (!this.host.hasStore(account)) return;
    this.past.ended(account, key);
    const s = this.state(account);
    const f = s.failing[key];
    if (!f || f.back) return;
    const now = this.host.now();
    this.log(account, `${key} works again, after ${Math.round((now - f.since) / 60_000)} min`);
    // An automation tells each failure of its own (AU-102): one that comes and goes does not tell each return too.
    const often =
      f.kind === "automation" &&
      now - (s.returned[key] ?? Number.NEGATIVE_INFINITY) < HEALTH.quietMs;
    if (!f.told || often) {
      delete s.failing[key];
      this.save(account, s);
      return;
    }
    f.back = now;
    const slow = slowDisk(now, f.last);
    if (slow) f.slow = Math.max(f.slow ?? 0, slow);
    this.tellBack(account, s, f.told, now);
    this.save(account, s);
    this.flush(account);
  }

  /** Tells what of a notice works again: once all of it does, or an hour after the first did. */
  private tellBack(account: number, s: State, notice: string, now: number): void {
    const all = Object.entries(s.failing).filter(([, f]) => f.told === notice);
    const back = all.filter(([, f]) => f.back);
    if (!back.length) return;
    const first = Math.min(...back.map(([, f]) => f.back ?? now));
    if (back.length < all.length && now - first < HEALTH.togetherMs) return;
    // What nobody has tried since the first one came back is not said to fail still.
    const still = all.filter(([, f]) => !f.back && f.last > first).map(([, f]) => f);
    for (const f of still) {
      delete f.part;
      delete f.apart;
    }
    for (const [k] of back) {
      delete s.failing[k];
      s.returned[k] = now;
    }
    if (back.length === all.length)
      s.out = s.out.filter((o) => o.notice !== notice || o.way !== "down");
    // A device that never heard of a failure does not hear of its return either.
    for (const device of ["phone", "desktop"] as const) {
      const things = back
        .map(([, f]) => ({ ...f, unsure: !isSure(f) }))
        .filter((f) => f.heard?.[device] || (device === "phone" && this.sending.has(notice)));
      if (!things.length || (device === "phone" && things.every((f) => f.kind === "push")))
        continue;
      const text = backText(things, still, languageOf(this.host.store(account)), this.host.tz);
      for (const f of still) f.heard = { ...f.heard, [device]: true };
      const to = { phone: device === "phone", desktop: device === "desktop" };
      s.out.push({ notice, way: "back", text, ...to, next: 0 });
    }
  }

  /**
   * He changed what it failed for (a connection's key). Whether it works now is seen at its next try: if it works, its
   * return is told as always; if it fails for the same reason that is news, since he believes it put right, and it is
   * told again.
   */
  renewed(account: number, key: string): void {
    this.safely(account, () => {
      if (!this.host.hasStore(account)) return;
      const s = this.state(account);
      const f = s.failing[key];
      if (!f || f.back) return;
      f.renewed = this.host.now();
      delete f.sure;
      this.save(account, s);
    });
  }

  /** It is no longer his to know about: he turned it off or removed it, or (`worked`) he saw it work again himself. */
  drop(account: number, key: string, worked = false): void {
    this.safely(account, () => {
      if (!this.host.hasStore(account)) return;
      const s = this.state(account);
      const f = s.failing[key];
      if (!f) return;
      if (!f.back) this.past.ended(account, key, !worked);
      delete s.failing[key];
      this.leave(s, f);
      this.save(account, s);
    });
  }

  /**
   * Whether a run that failed just now for this reason (`refusalCode`) is explained by something already told. Its own
   * call has just said here that it fails: what nobody has tried in a while (a provider he left) explains nothing.
   */
  explains(account: number, why: string | null): boolean {
    if (!why || !this.host.hasStore(account)) return false;
    const now = this.host.now();
    return Object.values(this.state(account).failing).some(
      (f) =>
        !!f.told &&
        !f.back &&
        now - f.last < EXPLAINS_MS &&
        (why === "budget"
          ? f.kind === "budget"
          : (f.kind === "models" || f.kind === "model") && why.startsWith(`model-${f.code}`)),
    );
  }

  /** Sends what waits to the devices that can be reached now. */
  private flush(account: number): void {
    const s = this.state(account);
    const now = this.host.now();
    const before = JSON.stringify(s.out);
    for (const o of [...s.out]) {
      const of =
        o.way === "down"
          ? Object.values(s.failing).filter((f) => f.told === o.notice && !f.back)
          : [];
      const text =
        o.text ??
        (of.length
          ? downText(
              of.map((f) => ({ ...f, unsure: !isSure(f) })),
              languageOf(this.host.store(account)),
              this.host.tz,
            )
          : null);
      if (text === null) continue;
      // None of these waits: they say that something of Boni's stopped working, or that it is back (D-171).
      const said = { text, integrity: "own", must: true, id: `health-${o.notice}-${o.way}` };
      const heard = (device: "phone" | "desktop") => {
        for (const f of of) {
          f.heard = { ...f.heard, [device]: true };
          if (!isSure(f)) f.vague = true;
        }
      };
      if (o.desktop && this.host.listening(account)) {
        o.desktop = false;
        heard("desktop");
        this.host.door.say(account, { ...said, where: "desktop" });
      }
      if (!o.phone || o.next > now) continue;
      const sent = this.host.door.say(account, { ...said, where: "phone", more: { again: true } });
      if (!(sent instanceof Promise)) {
        o.phone = false;
        heard("phone");
        continue;
      }
      o.next = now + HEALTH.retryMs;
      if (o.way === "down") this.sending.add(o.notice);
      void sent
        .then((reached) => {
          if (reached === false || !this.states.has(account)) return;
          o.phone = false;
          heard("phone");
          s.out = s.out.filter((x) => x.phone || x.desktop);
          this.save(account, s);
        })
        .catch((e) => console.warn(`health ${account}: notice not sent (${(e as Error).message})`))
        .finally(() => this.sending.delete(o.notice));
    }
    s.out = s.out.filter((o) => o.phone || o.desktop).slice(-20);
    if (JSON.stringify(s.out) !== before) this.save(account, s);
  }

  /** What only time brings: a return that waited for the rest, and the devices not reached yet. */
  tick(account: number): void {
    if (!this.host.hasStore(account)) return;
    // Kept from the server's first minute on, so that one with no failure says since when it has none.
    this.past.tick(account);
    const s = this.state(account);
    const waiting = new Set(
      Object.values(s.failing).flatMap((f) => (f.back && f.told ? [f.told] : [])),
    );
    for (const n of waiting) this.tellBack(account, s, n, this.host.now());
    if (waiting.size) this.save(account, s);
    if (s.out.length) this.flush(account);
  }

  /** Every minute; `recheck`, every ten, tries again what nothing else would try by itself. */
  start(accounts: () => number[], recheck: (account: number) => void = () => {}): void {
    let n = 0;
    this.timer = setInterval(() => {
      n++;
      for (const a of accounts())
        try {
          this.tick(a);
          if (n % 10 === 0) recheck(a);
        } catch (e) {
          console.error(`health ${a}: ${(e as Error).message}`);
        }
    }, 60_000);
    this.timer.unref();
  }

  close(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.states.clear();
    this.past.close();
  }
}

/**
 * The external calendars that fail, downloaded again: a device may not ask for them in hours, and then neither a cut
 * that passed nor their return would be seen. One he removed is forgotten.
 */
export function recheckCalendars(
  health: Health,
  feeds: Pick<Feeds, "get">,
  account: number,
  externals: readonly { id: string; url: string }[],
): void {
  for (const [key, f] of Object.entries(health.failing(account))) {
    if (f.kind !== "calendar") continue;
    const cal = externals.find((c) => key === `calendar:${c.id}`);
    if (cal) feeds.get(account, cal.id, cal.url, true).catch(() => {});
    else health.drop(account, key);
  }
}

/** What fails and is no longer there to work again: forgotten, so its next failure is a new one. */
export function forgetGone(
  health: Health,
  account: number,
  is: { phone: () => boolean; automation: (id: string) => boolean },
): void {
  for (const [key, f] of Object.entries(health.failing(account)))
    if (
      (f.kind === "push" && !is.phone()) ||
      (f.kind === "automation" && !is.automation(key.split(":")[1] ?? ""))
    )
      health.drop(account, key);
}

/** Codes of a provider that did not answer or refused the account: what says it is down. */
const DOWN = /^(?:network|timeout|overloaded|server-error|rate-limit|http-5\d\d(?:-[a-z-]+)?)$/;
/** Codes about one model, not about the account it is called with. */
const ONE_MODEL: ReadonlySet<string> = new Set(["no-model", "forbidden"]);
/** Codes of an answer that came back, whatever was wrong with it: the provider works. */
const ANSWERED: ReadonlySet<string> = new Set(["not-json", "max-tokens", "refusal", "too-long"]);

/** It answered that it does not take the account or the model. */
const refuses = (code: string): boolean => ACCOUNT_REFUSED.has(code) || ONE_MODEL.has(code);
const codeOf = (e: unknown): string => {
  const c = (e as { code?: unknown } | null)?.code;
  return typeof c === "string" ? c : "";
};

/**
 * `p`, telling `health` how each call of the account to it goes. What he stopped, or a request it refuses, says nothing.
 * A provider that refuses the account or the model is asked again a moment later before that is believed (A-53): a
 * refusal that was its own passing trouble neither fails the run nor is told. One known to refuse is asked once.
 */
export function watched(
  health: Health,
  account: number,
  p: ModelProvider,
  o: {
    connection: string;
    model: string;
    server: boolean;
    /** The model that would stand in while the account is refused (A-54); undefined: none. */
    instead?: () => Thing["instead"];
    /** Whether the key it goes with is still the connection's: how a call with an older one went says nothing now. */
    current?: () => boolean;
  },
): ModelProvider {
  const all: Thing = {
    key: `models:${o.connection}`,
    kind: "models",
    name: o.connection,
    server: o.server,
  };
  const one: Thing = { key: `model:${o.connection}:${o.model}`, kind: "model", name: o.model };
  return {
    id: p.id,
    privacy: p.privacy,
    model: o.model,
    ...(p.chats ? { chats: true } : {}),
    async complete(req, call) {
      /** What it refused with, answered twice. */
      let sure = "";
      const ask = async () => {
        try {
          return await p.complete(req, call);
        } catch (e) {
          const code = codeOf(e);
          if (!refuses(code)) throw e;
          if (health.knows(account, ONE_MODEL.has(code) ? one.key : all.key, code)) {
            sure = code;
            throw e;
          }
          // Stopped meanwhile: it is not asked again, and one answer is not sure.
          await sleep(HEALTH.askAgainMs, undefined, { signal: call?.signal }).catch(() => {
            throw e;
          });
          if (o.current && !o.current()) throw e;
          try {
            return await p.complete(req, call);
          } catch (e2) {
            const then = codeOf(e2);
            if (then === code) sure = code;
            // Not reached this time: the refusal is what is known, and another model may answer (A-54).
            throw then !== "timeout" && DOWN.test(then) && !call?.signal?.aborted ? e : e2;
          }
        }
      };
      try {
        const r = await ask();
        if (o.current && !o.current()) return r;
        health.works(account, all.key);
        health.works(account, one.key);
        return r;
      } catch (e) {
        if (o.current && !o.current()) throw e;
        // Cut by its own time limit, not by his «Parar».
        const late =
          call?.signal?.aborted &&
          (call.signal.reason as { name?: unknown } | undefined)?.name === "TimeoutError";
        const own = codeOf(e);
        const code = late && !refuses(own) ? "timeout" : own;
        const twice = sure === code;
        if (ONE_MODEL.has(code)) health.failed(account, { ...one, twice }, code);
        else if (ACCOUNT_REFUSED.has(code))
          health.failed(account, { ...all, twice, instead: o.instead?.() }, code);
        else if (AT_ONCE.has(code) || DOWN.test(code))
          health.failed(account, { ...all, instead: undefined }, code);
        else if (ANSWERED.has(code)) health.works(account, all.key);
        throw e;
      }
    },
  };
}
