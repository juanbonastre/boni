import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import {
  accountZone,
  type CalEvent,
  type CollectionSnapshot,
  externalCalendarOf,
  hasReminders,
  linkExternals,
  makeModel,
  parseIcal,
  parseReminderDefaults,
  type ReminderDefaults,
  remindersForAll,
  remindersInForce,
  rowToEvent,
} from "@boni/calendar";
import { type Notice, noticesFor } from "@boni/calendar-web/src/notifications.ts";
import type { Account, Prefs } from "./account.ts";
import { mayAnswer, type NoticeMore } from "./automations/waits.ts";
import type { CalendarSource } from "./calendarStore.ts";
import type { Db } from "./db.ts";
import type { Feeds } from "./feeds.ts";
import { encrypt, type PushKeys, validKeys } from "./webpush.ts";

/**
 * A snapshot with the reminders in force in each calendar, its own or those for all: an app from before task 380 knows
 * no others. `follows` says which are not its own.
 */
export function withReminders<T extends Pick<CollectionSnapshot, "views">>(
  snap: T,
  prefs: Prefs,
): T {
  const all = remindersForAll(prefs);
  if (!hasReminders(all)) return snap;
  return {
    ...snap,
    views: snap.views.map((v) => ({ ...v, reminders: remindersInForce(v.reminders, all) })),
  };
}

/**
 * Reminders for a device that is not running the calendar (phase 5): the Android app asks for the
 * notices of the coming days and sets them as system alarms. The server words them as the app would,
 * in the device's timezone and language; external calendars that remind are downloaded here too.
 */
export async function noticesOfAccount(
  /** None: only its external calendars remind (task 338). */
  calendar: Pick<CalendarSource, "snapshot"> | null,
  account: Account,
  feeds: Feeds,
  userId: number,
  opts: {
    tz: string;
    hours: number;
    locale: "es" | "en";
    h24: boolean;
    now?: number;
    waitMs?: number;
  },
): Promise<Notice[]> {
  const snap = (await calendar?.snapshot()) ?? { collections: [], views: [], rows: [] };
  // An outside event with no zone of its own is in the account's, as the app reads it.
  const zone = accountZone(snap.views) ?? opts.tz;
  const model = makeModel(snap.collections, snap.views, { defaultTz: opts.tz });
  const events: CalEvent[] = [];
  for (const row of snap.rows) {
    const ev = rowToEvent(model, row);
    if (ev) events.push(ev);
  }
  const all = remindersForAll(account.prefs);
  const defaults = new Map<string, ReminderDefaults>();
  for (const v of snap.views) defaults.set(v.id, remindersInForce(v.reminders, all));
  // A record linked to an outside event is reminded at that event's time and once, as the app shows it.
  const linkedTo = new Set(events.map((e) => e.external && externalCalendarOf(e.external)));
  const here = new Set<string>();
  const reminding = account.externals.filter((ext) => {
    const d = remindersInForce(ext.reminders && parseReminderDefaults(ext.reminders), all);
    defaults.set(ext.id, d);
    return hasReminders(d) || linkedTo.has(ext.id);
  });
  // The device's list is replaced by this one: a calendar that does not answer now keeps the reminders of its last
  // copy, and all are asked at once, so that slow ones do not make the device give up (task 278, D-96).
  const copies = await Promise.all(
    reminding.map((ext) => feeds.latest(userId, ext.id, ext.url, opts.waitMs)),
  );
  for (const [i, ext] of reminding.entries()) {
    const copy = copies[i];
    if (!copy) continue;
    // One by one: a calendar may hold more events than a call takes arguments.
    for (const e of parseIcal(copy.text, { calendarId: ext.id, defaultTz: zone }).events)
      events.push(e);
    here.add(ext.id);
  }
  return noticesFor(linkExternals(events, here), (id) => defaults.get(id), {
    ...opts,
    now: opts.now ?? Date.now(),
  });
}

/**
 * The account's calendars, downloaded again when their copies are old, for its phones: with no app open nobody else
 * asks, and an outside event that moved went on reminding at its old hour until the phone's next look, hours later.
 * What changed tells them (`Feeds.onChange`).
 */
export function renewCalendars(
  push: Pick<Push, "reminds"> | undefined,
  feeds: Pick<Feeds, "get">,
  userId: number,
  externals: readonly { id: string; url: string }[],
): void {
  if (!push?.reminds(userId)) return;
  for (const c of externals) feeds.get(userId, c.id, c.url).catch(() => {});
}

/** What an address is for: Boni Calendar's reminders, or Boni's notices (task 62). */
export type PushKind = "reminders" | "notices";

/** At most this many notices go to an account's devices in an hour: a flow that notifies in a loop stops there. */
export const NOTICES_PER_HOUR = 10;
const HOUR = 3_600_000;

/**
 * UnifiedPush (phase 5): each device session may register the address its distributor (Boni itself, D-114, or the
 * ntfy app) gave it. When the account's calendar or settings change, the server posts a short message there and
 * the device asks for its reminders again; that message carries nothing. Only addresses on the configured
 * hosts are accepted (the server must not post anywhere a device says).
 * Boni's notices (task 62, A-17): Boni's app registers its address «for notices» with the Web Push keys it
 * made, and a notice of Boni's (the agent's `notify`, a flow's «Avisar») goes to the account's addresses for
 * notices at once, sealed for each device (webpush.ts): the distributor never reads it. The recipient is the
 * code's: the account's own devices, never an argument (docs/nucleo.md 7.9).
 */
/** How a sealed message says it is (RFC 8291). */
const SEALED = {
  "content-encoding": "aes128gcm",
  "content-type": "application/octet-stream",
};

/** How a post went: taken or not, `refused` (the distributor does not accept who sends it), or nobody answered. */
type Tried = boolean | "refused" | "no-answer";

/**
 * How long a post that the distributor refused (401, 403) waits before each new try: a good key is refused too while
 * ntfy cannot read its accounts, as on a stalled disk (task 352). In all, a little over what makes a cause sure
 * (`HEALTH.sureMs`), so a key that is really bad is told then. Few, because ntfy bans who is refused often.
 */
export const REFUSED_WAITS = [5000, 15_000, 40_000, 60_000, 70_000] as const;

/**
 * How Boni's app listens to the notices server by itself (D-114, task 358): its address, a key that only reads there, and
 * the topics where the server's machine says that something of it is down, which the app shows as they come.
 */
export interface OwnPush {
  server: string;
  key: string;
  alerts: string[];
}

/** How many alert topics the phone listens to at most (OwnPushRules.kt). */
const MAX_ALERTS = 5;

/**
 * From the environment (main.ts): the first of the push hosts, and only with a key to give, which is never the one the
 * server writes with (`writes`). What it leaves out it says, once, as the server starts.
 */
export function ownPush(
  hosts: readonly string[],
  set: { key?: string; alerts?: string; writes?: string },
  log: (line: string) => void = console.error,
): OwnPush | null {
  const key = set.key?.trim();
  const [host] = hosts;
  if (!host || !key) return null;
  if (key === set.writes?.trim()) {
    log("push: BONI_PUSH_READ_TOKEN is the token that writes: not given to the phones");
    return null;
  }
  const named = (set.alerts ?? "")
    .split(",")
    .map((a) => a.trim())
    .filter(Boolean);
  const alerts = named.filter((a) => /^[\w-]{1,64}$/.test(a)).slice(0, MAX_ALERTS);
  if (alerts.length < named.length)
    log(`push: BONI_PUSH_ALERTS takes ${MAX_ALERTS} topics at most: ${alerts.length} used`);
  return { server: `https://${host}`, key, alerts };
}

export class Push {
  private timers = new Map<number, ReturnType<typeof setTimeout>>();
  /** When each account's latest notices went out (the hourly cap). */
  private sentAt = new Map<number, number[]>();
  /** Those left out by the hourly cap, by account, until one says how many they were. */
  private left = new Map<number, { n: number; timer: ReturnType<typeof setTimeout> }>();
  /** By host, the refused post that is being tried again: the others refused meanwhile wait for how it ends. */
  private trying = new Map<string, Promise<boolean>>();
  /** Hosts that refused to the last try: asked once each time, until one takes a post. */
  private refusing = new Set<string>();
  private readonly closed = new AbortController();
  private readonly db: Db;
  /** How the distributor took the last posts to an account's devices: null, or a code (health.ts, task 208). */
  onPost:
    | ((userId: number, code: "network" | "push-failed" | "push-refused" | null) => void)
    | null = null;
  /** By which door what it has to say itself goes to the phones (noticeDoor.ts); none, straight to them. */
  say: ((userId: number, text: string) => void) | null = null;
  /** One that did not fit in the hour and is not sent again; `alone`, it went to no computer either. */
  onLeft: ((userId: number, text: string, more: NoticeMore, alone: boolean) => void) | null = null;
  private readonly opts: {
    hosts: string[];
    token?: string;
    own?: OwnPush;
    delayMs?: number;
    now?: () => number;
    log?: (line: string) => void;
    refusedWaits?: readonly number[];
  };

  constructor(
    db: Db,
    opts: {
      hosts: string[];
      token?: string;
      own?: OwnPush;
      delayMs?: number;
      now?: () => number;
      log?: (line: string) => void;
      /** Tests only: `REFUSED_WAITS` in less time. */
      refusedWaits?: readonly number[];
    },
  ) {
    this.db = db;
    this.opts = opts;
  }

  /** What a phone needs to receive its notices by itself, with no distributor's app (D-114); null when it is not set up. */
  own(): OwnPush | null {
    return this.opts.own ?? null;
  }

  /** Whether a device may register this address. */
  allowed(endpoint: string): boolean {
    try {
      const u = new URL(endpoint);
      return (
        (u.protocol === "https:" || u.protocol === "http:") &&
        this.opts.hosts.includes(u.host.toLowerCase())
      );
    } catch {
      return false;
    }
  }

  /**
   * This session's address: for reminders, or for notices with the keys its device made (never in the clear). `silent`: its
   * app knows a notice with no sound, which one of before would sound.
   */
  register(
    tokenHash: string,
    userId: number,
    endpoint: string,
    notices?: PushKeys,
    silent = false,
  ): void {
    this.db
      .prepare(
        `INSERT INTO push (token_hash, account_id, endpoint, updated, kind, p256dh, auth, silent) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (token_hash) DO UPDATE SET endpoint = excluded.endpoint, updated = excluded.updated,
           kind = excluded.kind, p256dh = excluded.p256dh, auth = excluded.auth, silent = excluded.silent`,
      )
      .run(
        tokenHash,
        userId,
        endpoint,
        Date.now(),
        notices ? "notices" : "reminders",
        notices?.p256dh ?? null,
        notices?.auth ?? null,
        notices && silent ? 1 : 0,
      );
  }

  unregister(tokenHash: string): void {
    this.db.prepare("DELETE FROM push WHERE token_hash = ?").run(tokenHash);
  }

  /** Something of these accounts changed: tell their devices a moment later (one message per burst). */
  changed(userIds: readonly number[]): void {
    for (const id of userIds) {
      if (this.timers.has(id)) continue;
      this.timers.set(
        id,
        setTimeout(() => {
          this.timers.delete(id);
          void this.send(id);
        }, this.opts.delayMs ?? 5000),
      );
    }
  }

  private rows(userId: number, kind: PushKind) {
    return this.db
      .prepare(
        `SELECT p.token_hash, p.endpoint, p.p256dh, p.auth, p.silent, d.trust, d.id AS device FROM push p
         JOIN sessions s ON s.token_hash = p.token_hash JOIN devices d ON d.id = s.device_id
         WHERE p.account_id = ? AND p.kind = ? ORDER BY p.updated DESC`,
      )
      .all(userId, kind) as {
      token_hash: string;
      endpoint: string;
      p256dh: string | null;
      auth: string | null;
      silent: 0 | 1;
      trust: "personal" | "shared" | "ambient";
      device: string;
    }[];
  }

  private async send(userId: number, again = true): Promise<void> {
    await Promise.all(
      this.rows(userId, "reminders").map((r) =>
        this.post(userId, r.token_hash, r.endpoint, "reminders", {}, again),
      ),
    );
  }

  /**
   * Whether the distributor takes the account's notices again: a message that says nothing, which the app leaves out
   * (it shows only `kind` «notice»), so a failure is seen to last and to end without waiting for the next notice.
   */
  async probe(userId: number): Promise<void> {
    const text = Buffer.from(JSON.stringify({ kind: "probe" }));
    const rows = this.rows(userId, "notices");
    // Only Boni Calendar's: its own message, which makes it ask for its reminders again and shows nothing.
    if (!rows.length) return this.send(userId, false);
    for (const r of rows) {
      let body: Buffer;
      try {
        body = encrypt(text, { p256dh: r.p256dh ?? "", auth: r.auth ?? "" });
      } catch {
        // Keys that are not a point of the curve, as in `notice`.
        this.unregister(r.token_hash);
        continue;
      }
      const headers = { ...SEALED, ttl: "0", urgency: "very-low" };
      await this.post(userId, r.token_hash, r.endpoint, body, headers, false);
    }
  }

  /** Whether the account has a device that shows Boni's notices; `silent`, those with no sound. */
  shows(userId: number, silent = false): boolean {
    return this.rows(userId, "notices").some((r) => !silent || r.silent === 1);
  }
  /** Whether it has any the distributor posts to: Boni's, or Boni Calendar's for its reminders. */
  reaches(userId: number): boolean {
    return this.shows(userId) || this.reminds(userId);
  }
  /** Whether it has a phone that asks for its reminders when told to. */
  reminds(userId: number): boolean {
    return this.rows(userId, "reminders").length > 0;
  }

  /**
   * A notice of Boni's for the account's devices that show them (Boni's app), now: its text (cut at 500, as
   * `notify` cuts it), sealed for each device with its own keys. Returns how many devices it was sent to; none
   * past the hourly cap (said in the log): how many were left out goes in one, as soon as the hour lets it. `more`: the run a tap opens, and the question its buttons answer, for a
   * device that may (AU-102, AU-247); an app from before shows the text alone. `one`: a single device is told. `silent`:
   * only those whose app knows how; the others find it in «Lo que no sonó», so it is not one that was left out.
   */
  async notice(
    userId: number,
    text: string,
    more: NoticeMore = {},
    alone = false,
  ): Promise<number> {
    const rows = this.rows(userId, "notices").filter((r) => !more.silent || r.silent === 1);
    if (!rows.length) return 0;
    const now = this.opts.now?.() ?? Date.now();
    const recent = this.inHour(userId, now);
    if (recent.length >= NOTICES_PER_HOUR) {
      this.log(`push ${userId}: notice not sent, ${NOTICES_PER_HOUR} already in the last hour`);
      if (!more.again && !more.silent) {
        this.leftOut(userId, 1);
        this.onLeft?.(userId, text, more, alone);
      }
      return 0;
    }
    recent.push(now);
    this.sentAt.set(userId, recent);
    const { about, ask, opens, own, silent } = more;
    const id = more.one?.id ?? more.id ?? randomUUID();
    const payload = (trust: (typeof rows)[number]["trust"]) => {
      const said = {
        kind: "notice",
        id,
        text: (own && trust === "personal" ? own : text).slice(0, 500),
        at: now,
        ...(silent ? { silent } : {}),
      };
      if (!about) return Buffer.from(JSON.stringify({ ...said, ...(opens ? { opens } : {}) }));
      if (!ask || !mayAnswer(ask, trust)) return Buffer.from(JSON.stringify({ ...said, about }));
      const { personal: _, ...buttons } = ask;
      return Buffer.from(JSON.stringify({ ...said, about, ask: buttons }));
    };
    const tell = async (r: (typeof rows)[number]): Promise<boolean> => {
      const keys = { p256dh: r.p256dh ?? "", auth: r.auth ?? "" };
      if (!validKeys(keys)) {
        this.unregister(r.token_hash);
        return false;
      }
      let body: Buffer;
      try {
        body = encrypt(payload(r.trust), keys);
      } catch {
        // Keys that are not a point of the curve: that address can never be told anything.
        this.unregister(r.token_hash);
        return false;
      }
      // RFC 8030: how it is sealed, how long it may wait for the device (a day at most) and that it should wake it.
      const headers = {
        ...SEALED,
        ttl: String(more.one?.ttl ?? 86_400),
        urgency: silent ? "normal" : "high",
      };
      return this.post(userId, r.token_hash, r.endpoint, body, headers, !more.again);
    };
    let n = 0;
    if (more.one) {
      for (const r of rows) if (n === 0 && (await tell(r))) n = 1;
    } else n = (await Promise.all(rows.map(tell))).filter(Boolean).length;
    // One that reached nobody does not take the place of the next.
    if (!n) {
      const counted = this.sentAt.get(userId) ?? [];
      const mine = counted.indexOf(now);
      if (mine >= 0) counted.splice(mine, 1);
    }
    this.log(`push ${userId}: notice sent to ${n} of ${rows.length} devices`);
    return n;
  }

  /** Whether this device takes Boni's notices, sealed for it, and is his alone: only such a one may be made to ring. */
  tells(userId: number, device: string): boolean {
    return this.rows(userId, "notices").some((r) => r.device === device && r.trust === "personal");
  }
  /**
   * A message for one device that is no notice (calls.ts, D-127: that it rings, or that it stops), sealed as they are.
   * `counts`: it takes a place among the hour's notices, and with none left it is not sent. False when not taken.
   */
  async tell(
    userId: number,
    device: string,
    message: Record<string, unknown>,
    o: { ttl: number; counts: boolean },
  ): Promise<boolean> {
    const r = this.rows(userId, "notices").find(
      (x) => x.device === device && x.trust === "personal",
    );
    if (!r) return false;
    const now = this.opts.now?.() ?? Date.now();
    const recent = this.inHour(userId, now);
    if (o.counts && recent.length >= NOTICES_PER_HOUR) return false;
    let body: Buffer;
    try {
      const keys = { p256dh: r.p256dh ?? "", auth: r.auth ?? "" };
      body = encrypt(Buffer.from(JSON.stringify(message)), keys);
    } catch {
      this.unregister(r.token_hash);
      return false;
    }
    if (o.counts) this.sentAt.set(userId, [...recent, now]);
    const headers = { ...SEALED, ttl: String(o.ttl), urgency: "high" };
    return this.post(userId, r.token_hash, r.endpoint, body, headers, true);
  }

  private inHour(userId: number, now: number): number[] {
    return (this.sentAt.get(userId) ?? []).filter((t) => now - t < HOUR);
  }

  /** `more` notices that the hourly cap left out: as soon as one fits again, it says how many they were. */
  private leftOut(userId: number, more: number): void {
    const waiting = this.left.get(userId);
    if (waiting) {
      waiting.n += more;
      return;
    }
    const now = this.opts.now?.() ?? Date.now();
    const wait = (this.inHour(userId, now)[0] ?? now) + HOUR - now;
    const timer = setTimeout(() => {
      const n = this.left.get(userId)?.n ?? 0;
      this.left.delete(userId);
      // Another took the place first: they wait for the next.
      if (this.inHour(userId, this.opts.now?.() ?? Date.now()).length >= NOTICES_PER_HOUR)
        return this.leftOut(userId, n);
      const text =
        n === 1
          ? "Un aviso más no llegó al móvil: hubo demasiados en una hora."
          : `${n} avisos más no llegaron al móvil: hubo demasiados en una hora.`;
      if (this.say) this.say(userId, text);
      else void this.notice(userId, text);
    }, wait);
    timer.unref();
    this.left.set(userId, { n: more, timer });
  }

  /**
   * A post to a distributor's address, tried again while it is refused; false when it was not taken. Only a refusal
   * starts that: it is answered before anything is sent on, and after another failure the device may have it. One of
   * those tries that gets no answer is still within the same trouble, and the next is made: a notice that did arrive
   * then takes its own place on the phone, by its id. `again` false: whoever sends it tries again by itself, later.
   */
  private async post(
    userId: number,
    tokenHash: string,
    endpoint: string,
    body: string | Buffer,
    headers: Record<string, string>,
    again: boolean,
  ): Promise<boolean> {
    // Its device may have signed out while it waited.
    const once = async () =>
      this.db
        .prepare("SELECT 1 FROM push WHERE token_hash = ? AND account_id = ? AND endpoint = ?")
        .get(tokenHash, userId, endpoint)
        ? this.postOnce(userId, tokenHash, endpoint, body, headers)
        : false;
    const { host } = new URL(endpoint);
    let refused = false;
    // Its turn to try again comes, at most, after others' twice.
    for (let turn = 0; turn < 3; turn++) {
      const r = await once();
      if (typeof r === "boolean") return r;
      refused ||= r === "refused";
      if (!refused || !again || this.refusing.has(host)) return false;
      const other = this.trying.get(host);
      if (!other) {
        const mine = this.tryAgain(host, once).finally(() => this.trying.delete(host));
        this.trying.set(host, mine);
        return mine;
      }
      await other;
      if (this.closed.signal.aborted) return false;
    }
    return false;
  }

  /** `once` after each wait, until it is taken or its device is gone. */
  private async tryAgain(host: string, once: () => Promise<Tried>): Promise<boolean> {
    let last: Tried = "refused";
    for (const ms of this.opts.refusedWaits ?? REFUSED_WAITS) {
      try {
        await sleep(ms, undefined, { signal: this.closed.signal, ref: false });
      } catch {
        return false;
      }
      last = await once();
      if (typeof last === "boolean") return last;
    }
    if (last === "refused") this.refusing.add(host);
    return false;
  }

  /** One try. */
  private async postOnce(
    userId: number,
    tokenHash: string,
    endpoint: string,
    body: string | Buffer,
    headers: Record<string, string>,
  ): Promise<Tried> {
    if (!this.allowed(endpoint)) {
      this.unregister(tokenHash);
      return false;
    }
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          ...headers,
          ...(this.opts.token ? { authorization: `Bearer ${this.opts.token}` } : {}),
        },
        body: typeof body === "string" ? body : new Uint8Array(body),
        signal: AbortSignal.timeout(10_000),
      });
      const refused = res.status === 401 || res.status === 403;
      // The distributor forgot this address (the app was removed): stop posting there.
      if (res.status === 404 || res.status === 410) this.unregister(tokenHash);
      else if (res.ok) {
        this.refusing.delete(new URL(endpoint).host);
        this.onPost?.(userId, null);
      } else this.onPost?.(userId, refused ? "push-refused" : "push-failed");
      // What it says besides is not read, however long it is.
      await res.body?.cancel().catch(() => {});
      return refused ? "refused" : res.ok;
    } catch (e) {
      console.warn("push failed", e instanceof Error ? e.message : e);
      this.onPost?.(userId, "network");
      return "no-answer";
    }
  }

  private log(line: string): void {
    (this.opts.log ?? console.log)(line);
  }

  close(): void {
    this.closed.abort();
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    for (const l of this.left.values()) clearTimeout(l.timer);
    this.left.clear();
  }
}
