/**
 * What failed of what Boni does alone, kept some days with what the server was measuring then (task 355, A-53).
 * health.ts tells the owner once; this remembers every failure it was told of, also the ones that passed before they were
 * worth a notice, so that «¿por qué falló a las 16:32?» has an answer afterwards.
 *
 * Only codes, times and names of Boni's own code are kept: a calendar or an automation goes by its id, and its name is
 * looked up when the owner reads it. It is in the account's store, outside the operation log, beside health.ts's.
 */
import { ToolError } from "@boni/agent";
import {
  dayToIso,
  formatMinute,
  fromLocal,
  fromLocalNear,
  isoToDay,
  MS_DAY,
  MS_HOUR,
  MS_MIN,
  todayIn,
  toLocal,
} from "@boni/calendar";
import type { AppLanguage, UserStore } from "@boni/store";
import { type HealthKind, reasonText, thingText } from "./healthWords.ts";
import { unrecordedName } from "./measures.ts";
import { type SlowMinute, slowDisk } from "./perf.ts";

/** Kept as long as what was slow (slowDays.ts), and no more than this many: the oldest go first. */
export const FAILURE_DAYS = 14;
export const MAX_FAILURES = 200;
/** A slow minute this near a try that failed may explain it. */
const NEAR_MS = 3 * MS_MIN;
/** The names kept of what was slow around a failure, the worst ones. */
const MAX_SLOW = 3;
const MAX_NAME = 160;
/** Not tried in this long, nobody knows whether it still fails, nor when it ended (health.ts, `staleMs`). */
const UNTRIED_MS = 3 * MS_HOUR;
/** What has hours or days between its tries: it fails until the next one works. */
const OWN_HOUR: ReadonlySet<HealthKind> = new Set(["automation", "copies"]);
/** An answer to a model: the newest ones. */
const SAID = 20;
/** Asked for a time, what failed this near it answers: a notice says the minute, and a person rounds. */
const ROUND_MS = 5 * MS_MIN;
const AT = "failures";

interface SlowWork {
  name: string;
  /** The worst time, in ms. */
  max: number;
  /** On another thread: nobody waited (perf.ts). */
  beside?: true;
}
/** One stretch in which every try of one thing failed. */
export interface Failure {
  /** health.ts's key: `mail`, `calendar:<id>`, `models:<connection>`… */
  key: string;
  kind: HealthKind;
  /** The code of its last try, and each one its tries failed with, in the order they first came. */
  code: string;
  codes: string[];
  since: number;
  last: number;
  tries: number;
  /** Whether the last code is known to be why, and not only what one try was told. */
  sure: boolean;
  /** When the owner was told; without it, it passed before it was worth a notice. */
  told?: number;
  /** When it worked again. */
  until?: number;
  /** Nobody knows when it ended: he removed it, or it was not tried again in hours. */
  left?: true;
  /** The longest a write waited for the server's disk around it, when that was very long. */
  write?: number;
  /** How long the server answered nobody around it, at most, and what held it. */
  held?: { ms: number; by: string | null };
  /** What else took longer than it may around it, the worst first. */
  slow?: SlowWork[];
}
interface Kept {
  /** Since when they are kept: before it nothing is known. */
  since: number;
  list: Failure[];
}
interface Host {
  store(account: number): UserStore;
  now(): number;
}
/** A try that failed, as health.ts has it. */
export interface Tried {
  key: string;
  kind: HealthKind;
  code: string;
  /** Since when it fails; the try itself when it worked, or was forgotten, before. */
  since: number;
  sure: boolean;
  /** Told in this very try, some other way than health.ts's notice. */
  said: boolean;
  /** The first of a failure: one of before still open is left as it was. */
  first: boolean;
}

const open = (f: Failure) => f.until === undefined && !f.left;
/** Whether so long went by since its last try that what became of it is not known. */
const untried = (f: Failure, now: number) => !OWN_HOUR.has(f.kind) && now - f.last > UNTRIED_MS;
/** What decides that it is written at once: not what each try changes. */
const lasting = (f: Failure) => JSON.stringify({ ...f, last: 0, tries: 0, code: "", sure: false });

export class FailureLog {
  private host: Host;
  private kept = new Map<number, Kept>();
  /** When each account's was last written: tries alone are counted in memory and written once a minute. */
  private saved = new Map<number, number>();
  /** Those whose last write failed: tried again every minute. */
  private unsaved = new Set<number>();
  private minutes: { at: number; minute: SlowMinute }[] = [];

  constructor(host: Host) {
    this.host = host;
  }

  /** Throws when the store cannot be read: what is there is then neither taken as empty nor written over. */
  private of(account: number): Kept {
    let k = this.kept.get(account);
    if (k) return k;
    const text = this.host.store(account).setting(AT);
    try {
      const v = JSON.parse(text ?? "null") as Kept | null;
      if (typeof v?.since === "number" && Array.isArray(v.list)) k = v;
    } catch {
      // Not what it was written as: these are measures, not data. It starts again.
    }
    if (k) this.kept.set(account, k);
    else {
      k = { since: this.host.now(), list: [] };
      this.kept.set(account, k);
      // Written at once, so that one with no failure also says since when.
      this.save(account, k);
    }
    return k;
  }

  private save(account: number, k: Kept): void {
    k.list = this.recent(k);
    this.saved.set(account, this.host.now());
    try {
      this.host.store(account).setSetting(AT, JSON.stringify(k));
      this.unsaved.delete(account);
    } catch (e) {
      // A full disk says so in more important places.
      if (!this.unsaved.has(account))
        console.error(`failures ${account}: not kept (${(e as Error).message})`);
      this.unsaved.add(account);
    }
  }

  /** What is remembered never stops what tells him of it now. */
  private safely(account: number, f: (k: Kept) => void): void {
    try {
      f(this.of(account));
    } catch (e) {
      console.error(`failures ${account}: ${(e as Error).message}`);
    }
  }

  /** The last days', and of too many the ones that ended go first, the oldest. */
  private recent(k: Kept): Failure[] {
    const from = this.host.now() - FAILURE_DAYS * MS_DAY;
    const list = k.list.filter((f) => (f.until ?? f.last) >= from);
    let over = list.length - MAX_FAILURES;
    if (over <= 0) return list;
    const some = list.filter((f) => open(f) || over-- <= 0);
    return some.slice(-MAX_FAILURES);
  }

  /** Those of the last days, the oldest first, and since when they are kept. */
  view(account: number): Kept {
    const k = this.of(account);
    return structuredClone({ since: k.since, list: this.recent(k) });
  }
  any(account: number): boolean {
    let any = false;
    this.safely(account, (k) => {
      any = this.recent(k).length > 0;
    });
    return any;
  }
  /** Every minute: kept from the first one on, and what could not be written, again. */
  tick(account: number): void {
    this.safely(account, (k) => {
      if (this.unsaved.has(account)) this.save(account, k);
    });
  }

  tried(account: number, t: Tried): void {
    this.safely(account, (k) => {
      const now = this.host.now();
      let f = k.list.findLast((x) => x.key === t.key && open(x));
      if (f && t.first) {
        f.left = true;
        f = undefined;
      }
      const was = f && lasting(f);
      if (!f) {
        const since = t.first ? now : t.since;
        f = {
          key: t.key,
          kind: t.kind,
          code: t.code,
          codes: [],
          since,
          last: now,
          tries: 0,
          sure: t.sure,
        };
        k.list.push(f);
      }
      f.last = now;
      f.tries++;
      f.code = t.code;
      if (!f.codes.includes(t.code)) f.codes.push(t.code);
      f.sure = t.sure;
      if (t.said) f.told ??= now;
      disk(f, now);
      for (const m of this.minutes) if (now - m.at < NEAR_MS) with_(f, m.minute);
      if (lasting(f) !== was || now - (this.saved.get(account) ?? 0) > MS_MIN)
        this.save(account, k);
    });
  }

  told(account: number, keys: readonly string[]): void {
    this.safely(account, (k) => {
      const now = this.host.now();
      const these = k.list.filter((f) => open(f) && f.told === undefined && keys.includes(f.key));
      for (const f of these) f.told = now;
      if (these.length) this.save(account, k);
    });
  }

  /** It works again; or, with `left`, it is not tried any more. */
  ended(account: number, key: string, left = false): void {
    this.safely(account, (k) => {
      const f = k.list.findLast((x) => x.key === key && open(x));
      if (!f) return;
      if (left || untried(f, this.host.now())) f.left = true;
      else f.until = this.host.now();
      this.save(account, k);
    });
  }

  /** What was slow in the minute that ends now (perf.ts): it goes with what a try failed in it. */
  measured(minute: SlowMinute): void {
    const now = this.host.now();
    this.minutes = [...this.minutes.filter((m) => now - m.at < NEAR_MS), { at: now, minute }];
    for (const [account, k] of this.kept) {
      const near = k.list.filter((f) => now - f.last <= MS_MIN + 5000);
      const was = JSON.stringify(near);
      for (const f of near) {
        // A write that made it fail ends, and is known, after it did.
        disk(f, now);
        with_(f, minute);
      }
      if (JSON.stringify(near) !== was) this.save(account, k);
    }
  }

  close(): void {
    this.kept.clear();
  }
}

function disk(f: Failure, now: number): void {
  const ms = slowDisk(now);
  if (ms) f.write = Math.max(f.write ?? 0, Math.round(ms));
}
/** A minute's slowness into a failure's: the worst of each thing, so that the same minute twice changes nothing. */
function with_(f: Failure, m: SlowMinute): void {
  if (m.held && m.held.ms > (f.held?.ms ?? 0))
    f.held = { ms: Math.round(m.held.ms), by: m.held.by?.slice(0, MAX_NAME) ?? null };
  if (!m.work.length) return;
  const by = new Map((f.slow ?? []).map((s) => [s.name, s]));
  for (const w of m.work) {
    const name = w.name.slice(0, MAX_NAME);
    const max = Math.max(Math.round(w.max), by.get(name)?.max ?? 0);
    by.set(name, { name, max, ...(w.beside ? { beside: true } : {}) });
  }
  f.slow = [...by.values()].sort((a, b) => b.max - a.max).slice(0, MAX_SLOW);
}

/** How a failure is said: `what` and `why` in the account's language, from its codes only. */
interface Words {
  what: string;
  why: string;
}
/** A failure as the app shows it to its owner (Ajustes → Servidor, «Medidas»). */
export interface FailureShown extends Words {
  since: number;
  /** Null: it fails still, or nobody knows when it ended. */
  until: number | null;
  state: FailureState;
  told: boolean;
}
/** `unknown`: it was removed, or not tried again in hours. */
export type FailureState = "failing" | "works" | "unknown";
const stateOf = (f: Failure, now: number): FailureState =>
  f.until !== undefined ? "works" : f.left || untried(f, now) ? "unknown" : "failing";

/** The owner's name for a calendar or an automation, by its id; null: it is not to be said, or there is none. */
export type NameOf = (kind: "calendar" | "automation", id: string) => string | null;
const idOf = (f: Failure) => f.key.split(":")[1] ?? "";
function wordsOf(f: Failure, language: AppLanguage, nameOf: NameOf): Words {
  const name =
    f.kind === "calendar" || f.kind === "automation"
      ? nameOf(f.kind, idOf(f))
      : f.kind === "model"
        ? f.key.split(":").slice(2).join(":")
        : idOf(f);
  const said = {
    kind: f.kind,
    code: f.code,
    unsure: !f.sure,
    ...(f.write ? { slow: f.write } : {}),
  };
  return {
    what: thingText({ kind: f.kind, name: name ?? "" }, language),
    why: reasonText(said, language),
  };
}

/** The last days' for the app: what fails still, then the rest, the newest first. */
export function failuresShown(
  k: Kept,
  now: number,
  language: AppLanguage,
  nameOf: NameOf,
): { since: number; list: FailureShown[] } {
  return {
    since: k.since,
    list: k.list
      .map((f) => ({
        ...wordsOf(f, language, nameOf),
        since: f.since,
        until: f.until ?? null,
        state: stateOf(f, now),
        told: f.told !== undefined,
      }))
      .sort(
        (a, b) =>
          Number(b.state === "failing") - Number(a.state === "failing") || b.since - a.since,
      ),
  };
}

const local = (at: number, tz: string) => {
  const l = toLocal(at, tz);
  return `${dayToIso(l.day)} ${formatMinute(l.minute, true)}`;
};
/** A failure as a model reads it: codes, times in the account's zone, Boni's own words and names of its code. */
export interface FailureFacts extends Words {
  kind: HealthKind;
  /** The calendar's or the automation's id. */
  id: string | null;
  from: string;
  until: string | null;
  state: FailureState;
  codes: string[];
  sure: boolean;
  tries: number;
  told: string | null;
  slowest_write_ms: number | null;
  server_held_ms: number | null;
  held_by: string | null;
  slow: SlowWork[];
}
/**
 * Those of a day («2026-12-24»), and of a time in it («16:32»; without a day, the last time it was that hour), the
 * newest first; every one of the last days without either. What is not a day or a time is refused.
 */
export function failureFacts(
  k: Kept,
  o: {
    day?: string | null;
    time?: string | null;
    now: number;
    tz: string;
    language: AppLanguage;
    nameOf: NameOf;
    /** With what the server itself was slow at then, everybody's work (DT-54). */
    server: boolean;
  },
): { kept_since: string; more: number; failures: FailureFacts[] } {
  const { now, tz } = o;
  const time = o.time ? /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(o.time) : null;
  const today = todayIn(tz, now);
  const civil = o.day ? isoToDay(o.day) : today;
  if (civil === null || (o.time && !time)) throw new ToolError("bad-argument");
  const between = (from: number, to: number) =>
    k.list
      .filter((f) => {
        const end = f.until ?? (stateOf(f, now) === "failing" ? now : f.last);
        return f.since <= to && end >= from;
      })
      .sort((a, b) => b.since - a.since);
  let all: Failure[];
  if (time) {
    const minute = Number(time[1]) * 60 + Number(time[2]);
    const on = (day: number) => {
      const at = fromLocal(day, minute, tz);
      // In the hour autumn repeats, up to the second time it was that hour.
      const again = fromLocalNear(day, minute, tz, fromLocal(day, 720, tz));
      return between(at - ROUND_MS, again + ROUND_MS);
    };
    all = on(civil);
    if (!all.length && !o.day) all = on(civil - 1);
  } else if (o.day) all = between(fromLocal(civil, 0, tz), fromLocal(civil + 1, 0, tz) - 1);
  else all = between(Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY);
  return {
    kept_since: local(k.since, tz),
    more: Math.max(0, all.length - SAID),
    failures: all.slice(0, SAID).map((f) => {
      const held = o.server && f.held && (!f.held.by || unrecordedName(f.held.by)) ? f.held : null;
      return {
        ...wordsOf(f, o.language, o.nameOf),
        kind: f.kind,
        id: f.kind === "calendar" || f.kind === "automation" ? idOf(f) : null,
        from: local(f.since, tz),
        until: f.until === undefined ? null : local(f.until, tz),
        state: stateOf(f, now),
        codes: f.codes,
        sure: f.sure,
        tries: f.tries,
        told: f.told === undefined ? null : local(f.told, tz),
        slowest_write_ms: (o.server && f.write) || null,
        server_held_ms: held?.ms ?? null,
        held_by: held?.by ?? null,
        slow: (o.server ? (f.slow ?? []) : []).filter((s) => unrecordedName(s.name)),
      };
    }),
  };
}
