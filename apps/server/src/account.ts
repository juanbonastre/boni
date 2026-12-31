import {
  EXTERNAL_LIMITS,
  formatReminderDefaults,
  hasReminders,
  ownReminders,
  parseReminderDefaults,
  REMINDER_KINDS,
  REMINDER_PREFS,
  type ReminderTexts,
  remindersForAll,
  remindersInForce,
} from "@boni/calendar";
import type { Db } from "./db.ts";
import { decrypt, encrypt, type SecretKey } from "./secret.ts";

/**
 * What an account keeps on the server, shared by all its devices (phase 4): its preferences (language,
 * first day of the week, 24-hour clock... the app chooses which) and its external calendars. The
 * address of a private calendar is a secret, so the list of external calendars is stored encrypted.
 */
export interface External {
  id: string;
  name: string;
  url: string;
  color: string;
  /** Its own reminders (phase 5), as text: `{ timed: "10m", allDay: "none" }`; what is missing follows those for all. */
  reminders?: ReminderTexts;
}

export type Prefs = Record<string, string | number | boolean | null>;

export interface Account {
  prefs: Prefs;
  externals: External[];
  /** When either last changed (ms); 0 if never. */
  updated: number;
}

const MAX_PREFS = 16_000;

function row(db: Db, userId: number, key: string): { value: string; updated: number } | undefined {
  return db
    .prepare("SELECT value, updated FROM account_data WHERE account_id = ? AND key = ?")
    .get(userId, key) as { value: string; updated: number } | undefined;
}

function put(db: Db, userId: number, key: string, value: string): number {
  // Strictly increasing, so two changes in the same millisecond still tell apart.
  const last = Math.max(
    row(db, userId, "prefs")?.updated ?? 0,
    row(db, userId, "externals")?.updated ?? 0,
  );
  const updated = Math.max(Date.now(), last + 1);
  db.prepare(
    `INSERT INTO account_data (account_id, key, value, updated) VALUES (?, ?, ?, ?)
     ON CONFLICT (account_id, key) DO UPDATE SET value = excluded.value, updated = excluded.updated`,
  ).run(userId, key, value, updated);
  return updated;
}

export function readAccount(db: Db, key: SecretKey, userId: number): Account {
  const p = row(db, userId, "prefs");
  const e = row(db, userId, "externals");
  return {
    prefs: p ? (JSON.parse(p.value) as Prefs) : {},
    externals: e ? (JSON.parse(decrypt(key, e.value)) as External[]) : [],
    updated: Math.max(p?.updated ?? 0, e?.updated ?? 0),
  };
}

/** What a device is given of an external calendar: `reminders` in force, and in `follows` those that are not its own. */
export interface SentExternal extends External {
  follows?: ReminderTexts;
}

/**
 * The account as its devices get it. An app from before task 380 knows no reminders for all calendars: it finds those in
 * force in each one, and sends them back in `follows` with its list, so that they do not become the calendar's own.
 */
export function accountForDevices(a: Account): Omit<Account, "externals"> & {
  externals: SentExternal[];
} {
  const all = remindersForAll(a.prefs);
  const text = formatReminderDefaults(all);
  return {
    ...a,
    // Always said: an app knows by them that this server keeps them.
    prefs: { ...a.prefs, [REMINDER_PREFS.timed]: text.timed, [REMINDER_PREFS.allDay]: text.allDay },
    externals: a.externals.map((c) => {
      const now = remindersInForce(c.reminders && parseReminderDefaults(c.reminders), all);
      if (!now.follows) return c;
      const follows = Object.fromEntries(now.follows.map((k) => [k, text[k]]));
      return { ...c, reminders: formatReminderDefaults(now), follows };
    }),
  };
}

/** Whether it is a list of reminders of that preference's kind, «none» included. */
const validFor = (key: string, v: unknown): boolean =>
  typeof v === "string" &&
  (v.trim().toLowerCase() === "none" || hasReminders(remindersForAll({ [key]: v })));

/** The reminders for all calendars that a device sent, as they are kept; those it does not say stay as they were. */
export function keepReminderPrefs(sent: Prefs, kept: Prefs): Prefs {
  const out = { ...sent };
  for (const key of Object.values(REMINDER_PREFS)) {
    const v = validFor(key, out[key]) ? out[key] : kept[key];
    delete out[key];
    if (v !== undefined) out[key] = v;
  }
  if (!Object.values(REMINDER_PREFS).some((key) => key in out)) return out;
  const text = formatReminderDefaults(remindersForAll(out));
  return { ...out, [REMINDER_PREFS.timed]: text.timed, [REMINDER_PREFS.allDay]: text.allDay };
}

/** Its own reminders in what a device sent: not those it was given as followed and sends back as they were. */
function sentReminders(reminders: unknown, follows: unknown): ReminderTexts {
  const own = ownReminders(parseReminderDefaults(reminders));
  const given = ownReminders(parseReminderDefaults(follows));
  for (const k of REMINDER_KINDS) if (given[k] !== undefined && given[k] === own[k]) delete own[k];
  return own;
}

/** Preferences as sent by a device, or null when they are not a small object of plain values. */
export function validPrefs(v: unknown): Prefs | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  if (JSON.stringify(v).length > MAX_PREFS) return null;
  for (const x of Object.values(v)) {
    if (x !== null && !["string", "number", "boolean"].includes(typeof x)) return null;
  }
  return v as Prefs;
}

/** A list of external calendars as sent by a device, or null when it is not one. */
export function validExternals(v: unknown): External[] | null {
  if (!Array.isArray(v) || v.length > EXTERNAL_LIMITS.calendars) return null;
  const out: External[] = [];
  for (const x of v) {
    if (!x || typeof x !== "object") return null;
    const { id, name, url, color, reminders, follows } = x as Record<string, unknown>;
    if (typeof id !== "string" || !/^ext-[a-z0-9]{1,32}$/.test(id)) return null;
    if (typeof name !== "string" || name.length > EXTERNAL_LIMITS.name) return null;
    if (typeof color !== "string" || color.length > 40) return null;
    if (typeof url !== "string" || url.length > EXTERNAL_LIMITS.url) return null;
    if (!/^https?:\/\//i.test(url)) return null;
    const own = sentReminders(reminders, follows);
    out.push({
      id,
      name,
      url,
      color,
      ...(Object.keys(own).length ? { reminders: own } : {}),
    });
  }
  return out;
}

export const savePrefs = (db: Db, userId: number, prefs: Prefs): number =>
  put(db, userId, "prefs", JSON.stringify(prefs));

export const saveExternals = (db: Db, key: SecretKey, userId: number, list: External[]): number =>
  put(db, userId, "externals", encrypt(key, JSON.stringify(list)));
