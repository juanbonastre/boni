/**
 * «Avisarme de lo que quedó sin hacer» (task 331): once a day, at the hour he chose, one notice with how many tasks were
 * left undone and the first names, from the very list of «Hoy» (today.ts `leftOf`), which it opens. Off until he turns
 * it on. One a day in all: the account's, sent to one device (`AgentHost.notifyOne`), whatever the clock or the server
 * did meanwhile. A day with none left says nothing. With the server off at that hour, or nobody there to hear it, it
 * goes as soon as it can that same day (or within the three hours of any schedule, after midnight), with the list as it
 * is by then.
 */
import { dayToIso, fromLocal, todayIn, toLocal } from "@boni/calendar";
import { type AppLanguage, languageOf, type UserStore } from "@boni/store";
import { graceOf, lastSlot, type Schedule } from "./flowScheduler.ts";
import type { LeftItem } from "./today.ts";

const SETTING = "today/left-notice";
const HOUR_OF_DAY = /^([01]\d|2[0-3]):[0-5]\d$/;
/** The names it says; the rest are counted. */
const NAMES = 3;
/** Characters of each name. */
const NAME_MAX = 60;
/** A phone that did not take it is tried again after this long (as health.ts does). */
const RETRY_MS = 10 * 60_000;
/** A phone that is off gets it when it is turned on that same day, and for this long at least near midnight. */
const HELD_MS = 60 * 60_000;

interface Kept {
  on: boolean;
  /** "HH:MM", in the server's zone. */
  at: string;
  /** When he turned it on, or chose this hour: an hour already past by then is of the next day. */
  since: number;
  /** The last day it was told of, or looked at with nothing left: never a second time that day. */
  told: string | null;
}
const BORN: Kept = { on: false, at: "09:00", since: 0, told: null };

function kept(store: Pick<UserStore, "setting">): Kept {
  const v = store.setting(SETTING);
  if (!v) return BORN;
  try {
    return { ...BORN, ...(JSON.parse(v) as Partial<Kept>) };
  } catch {
    return BORN;
  }
}
const keep = (store: Pick<UserStore, "setSetting">, k: Kept) =>
  store.setSetting(SETTING, JSON.stringify(k));

const daily = (k: Kept): Schedule => ({ every: "day", at: k.at });

/** What «Ajustes» shows: `next`, the instant of the next one, and the zone its hour is in. */
export function leftNoticeView(
  store: Pick<UserStore, "setting">,
  now: number,
  tz: string,
): { on: boolean; at: string; next: number; zone: string } {
  const k = kept(store);
  const today = todayIn(tz, now);
  const [h, m] = k.at.split(":").map(Number) as [number, number];
  const on = (day: number) => fromLocal(day, h * 60 + m, tz);
  const gone = k.told === dayToIso(today) || now >= on(today);
  return { on: k.on, at: k.at, next: on(gone ? today + 1 : today), zone: tz };
}

/**
 * What he changed there, the switch or the hour (`on`, `at`), each alone, so two devices do not undo each other's; false
 * when it is neither. What was told today stays told, however often he changes it.
 */
export function setLeftNotice(
  store: Pick<UserStore, "setting" | "setSetting">,
  body: unknown,
  now: number,
): boolean {
  const b = (body ?? {}) as Record<string, unknown>;
  if (b.on === undefined && b.at === undefined) return false;
  if (b.on !== undefined && typeof b.on !== "boolean") return false;
  if (b.at !== undefined && (typeof b.at !== "string" || !HOUR_OF_DAY.test(b.at))) return false;
  const k = kept(store);
  const { on = k.on, at = k.at } = b as Partial<Kept>;
  if (k.on !== on || k.at !== at) keep(store, { ...k, on, at, since: now });
  return true;
}

/** The day whose notice is to go now ("YYYY-MM-DD"), or null. */
function dueDay(k: Kept, now: number, tz: string): string | null {
  if (!k.on) return null;
  const slot = lastSlot(daily(k), now, tz);
  if (slot > now || slot <= k.since) return null;
  const day = dayToIso(toLocal(slot, tz).day);
  const today = dayToIso(todayIn(tz, now));
  // An hour lived twice, or one chosen again: that day, or today's, was told already.
  if (k.told !== null && k.told >= day && k.told <= today) return null;
  return day === today || now - slot <= graceOf(daily(k)) ? day : null;
}

/** The notice's words: how many, and the first names in the order of «Hoy», as plain text on one line. */
export function leftText(
  left: { items: readonly Pick<LeftItem, "title">[]; total: number },
  language: AppLanguage,
): string {
  const en = language === "en";
  const names = left.items.slice(0, NAMES).map(({ title }) => {
    const chars = [...title.replace(/[\s\p{Cc}]+/gu, " ").trim()];
    const name =
      chars.length > NAME_MAX ? `${chars.slice(0, NAME_MAX - 1).join("")}…` : chars.join("");
    return `«${name || (en ? "Untitled" : "Sin título")}»`;
  });
  const n = left.total;
  const more = n - names.length;
  if (more > 0) names.push(en ? `${more} more` : `${more} más`);
  const and = en ? " and " : " y ";
  const said =
    names.length > 1 ? `${names.slice(0, -1).join(", ")}${and}${names.at(-1)}` : names[0];
  const how = en
    ? n === 1
      ? "1 task was left undone"
      : `${n} tasks were left undone`
    : n === 1
      ? "Quedó 1 tarea sin hacer"
      : `Quedaron ${n} tareas sin hacer`;
  return `${how}: ${said}.`;
}

export interface LeftNoticesOptions {
  host: {
    hasStore(account: number): boolean;
    store(account: number): UserStore;
    listening(account: number): boolean;
    phones: ((account: number) => boolean) | null;
    leftUndone: ((account: number) => Promise<{ items: LeftItem[]; total: number } | null>) | null;
    notifyOne(
      account: number,
      text: string,
      opens: "today",
      one: { id: string; ttl: number },
    ): Promise<boolean>;
  };
  accounts: () => number[];
  tz: string;
  now?: () => number;
  log?: (line: string) => void;
}

export class LeftNotices {
  private o: LeftNoticesOptions;
  private timer: ReturnType<typeof setInterval> | null = null;
  private busy = new Map<number, Promise<void>>();
  /** When an account whose phone did not take it is tried again. */
  private again = new Map<number, number>();

  constructor(o: LeftNoticesOptions) {
    this.o = o;
  }

  private now(): number {
    return this.o.now?.() ?? Date.now();
  }

  /** Each account whose hour has come, told once; what it started, for a test to wait for. */
  async tick(): Promise<void> {
    const { host } = this.o;
    for (const account of this.o.accounts()) {
      if (!host.hasStore(account) || this.busy.has(account)) continue;
      const day = dueDay(kept(host.store(account)), this.now(), this.o.tz);
      if (day === null || (this.again.get(account) ?? 0) > this.now()) continue;
      // With nobody there to hear it, it waits: a phone that signs in, or the computer turned on.
      if (!host.phones?.(account) && !host.listening(account)) continue;
      const job = this.tell(account, day)
        .catch((e) =>
          this.o.log?.(`left undone ${account}: not told ${(e as Error).message.slice(0, 80)}`),
        )
        .finally(() => this.busy.delete(account));
      this.busy.set(account, job);
    }
    await Promise.all(this.busy.values());
  }

  private async tell(account: number, day: string): Promise<void> {
    const { host } = this.o;
    const store = host.store(account);
    const left = await host.leftUndone?.(account);
    // He may have turned it off, or changed its hour, while the list was read.
    const k = kept(store);
    if (dueDay(k, this.now(), this.o.tz) !== day) return;
    // Told before it goes: a server that stops halfway says nothing that day, never the same twice.
    keep(store, { ...k, told: day });
    if (!left?.total) {
      this.o.log?.(`left undone ${account}: nothing to tell on ${day}`);
      return;
    }
    const text = leftText(left, languageOf(store));
    // A phone that is off all day does not show it the next morning, beside the new one.
    const now = this.now();
    const midnight = fromLocal(todayIn(this.o.tz, now) + 1, 0, this.o.tz);
    const one = { id: `left-${day}`, ttl: Math.ceil(Math.max(midnight - now, HELD_MS) / 1000) };
    const taken = await host.notifyOne(account, text, "today", one).catch(() => false);
    this.o.log?.(
      `left undone ${account}: ${left.total} on ${day}, ${taken ? "told" : "nobody took it"}`,
    );
    if (taken) {
      this.again.delete(account);
      return;
    }
    const since = kept(store);
    if (since.told === day) keep(store, { ...since, told: k.told });
    this.again.set(account, this.now() + RETRY_MS);
  }

  /** Every minute, the first a little after the server starts. */
  start(everyMs = 60_000): void {
    const tick = () => void this.tick();
    this.timer = setInterval(tick, everyMs);
    this.timer.unref();
    setTimeout(tick, 15_000).unref();
  }

  async close(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await Promise.allSettled(this.busy.values());
  }
}
