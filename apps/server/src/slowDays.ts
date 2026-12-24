// What was slow on each of the last days (task 247): the minutes perf.ts finds, added up by name and kept in a file beside the databases, so they outlast a restart and are read without the log.
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { dayToIso, todayIn } from "@boni/calendar";
import type { SlowMinute } from "./perf.ts";

/** Two weeks: a release lives about that long, and the file stays in tens of KB. */
export const SLOW_DAYS = 14;
/** Names kept a day of each kind, the worst ones: they are routes and functions of Boni's code, some dozens. */
const MAX_NAMES = 40;
/** A name as a file may bring it: no longer than one of the code's. */
const MAX_NAME = 200;

/** How often something went over its budget in a day, the worst time in ms and the instant of the last. */
export interface Slow {
  name: string;
  count: number;
  max: number;
  last: number;
  /** On another thread, holding nobody (perf.ts). */
  beside?: true;
}
export interface SlowDay {
  /** The civil day in the server's zone, «2026-12-24». */
  day: string;
  /** Requests by their route and named work that took longer than they may. */
  work: Slow[];
  /** What held the server (nobody was answered meanwhile): per minute, only the longest. */
  held: Slow[];
}
export interface SlowView {
  /** Since when it is kept: a day without lines after it had none; before it, nothing is known. */
  since: number;
  /** The newest first; a day with nothing slow is not there. */
  days: SlowDay[];
}

const slowIn = (v: unknown): Slow[] =>
  (Array.isArray(v) ? v : []).filter(
    (s): s is Slow =>
      typeof s?.name === "string" &&
      s.name.length <= MAX_NAME &&
      [s.count, s.max, s.last].every((n) => typeof n === "number" && Number.isFinite(n)),
  );

export class SlowDays {
  private path: string | null;
  private tz: string;
  private log: (line: string) => void;
  private kept: SlowView;
  private failed = false;

  /** `path`: the file (null: only in memory). One that cannot be read starts again: these are measures, not data. */
  constructor(
    path: string | null,
    tz: string,
    now = Date.now(),
    log: (line: string) => void = console.warn,
  ) {
    this.path = path;
    this.tz = tz;
    this.log = log;
    this.kept = this.load() ?? { since: now, days: [] };
    // Written at once, so that a server with nothing slow also says since when.
    this.save();
  }

  private load(): SlowView | null {
    if (!this.path) return null;
    try {
      const v = JSON.parse(readFileSync(this.path, "utf8")) as Partial<SlowView> | null;
      if (typeof v?.since !== "number" || !Array.isArray(v.days)) return null;
      return {
        since: v.since,
        days: v.days
          .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d?.day)))
          .map((d) => ({ day: d.day, work: slowIn(d.work), held: slowIn(d.held) })),
      };
    } catch {
      return null;
    }
  }

  private save(): void {
    if (!this.path) return;
    try {
      writeFileSync(`${this.path}.tmp`, JSON.stringify(this.kept), { mode: 0o600 });
      renameSync(`${this.path}.tmp`, this.path);
      this.failed = false;
    } catch (e) {
      // Said once: a full disk says so in more important places.
      if (!this.failed) this.log(`what is slow cannot be kept (${(e as Error).message})`);
      this.failed = true;
    }
  }

  /** The days inside the window, the newest first. */
  private recent(now: number): SlowDay[] {
    const first = dayToIso(todayIn(this.tz, now) - SLOW_DAYS + 1);
    return this.kept.days
      .filter((d) => d.day >= first)
      .sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
  }

  add(minute: SlowMinute, now = Date.now()): void {
    const day = dayToIso(todayIn(this.tz, now));
    const days = this.recent(now);
    let of = days.find((d) => d.day === day);
    if (!of) {
      of = { day, work: [], held: [] };
      days.unshift(of);
    }
    for (const w of minute.work) sum(of.work, w.name, w.count, w.max, now, w.beside);
    if (minute.held) sum(of.held, minute.held.by ?? "unknown", 1, minute.held.ms, now);
    this.kept = { since: this.kept.since, days };
    this.save();
  }

  view(now = Date.now()): SlowView {
    return structuredClone({ since: this.kept.since, days: this.recent(now) });
  }
}

/** Adds one line to a day's, kept with the worst first and at most `MAX_NAMES`. */
function sum(
  into: Slow[],
  name: string,
  count: number,
  ms: number,
  now: number,
  beside?: true,
): void {
  const key = name.slice(0, MAX_NAME);
  const max = Math.round(ms);
  const s = into.find((x) => x.name === key);
  if (s) {
    s.count += count;
    s.max = Math.max(s.max, max);
    s.last = now;
  } else into.push({ name: key, count, max, last: now, ...(beside ? { beside } : {}) });
  into.sort((a, b) => b.max - a.max);
  into.length = Math.min(into.length, MAX_NAMES);
}
