/**
 * «Ajustes → Bancos» as the server says it (apps/server/src/banks.ts; docs/bancos.md §7), read with care: the bank's words
 * are someone else's text, painted as plain text. And what the screen makes of it: the address to register, the id a key's
 * file is called by, and the days a consent has left.
 */
import { MS_DAY } from "@boni/calendar";

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 200): string => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const list = <T>(v: unknown, f: (x: Record<string, unknown>) => T | null): T[] =>
  (Array.isArray(v) ? v : []).flatMap((x) => (isObj(x) ? (f(x) ?? []) : [])) as T[];

export interface BankLineView {
  id: string;
  date: string;
  amount: number;
  currency: string;
  text: string;
  account: string;
  candidates: { id: string; title: string }[];
}
export interface BankAccountView {
  key: string;
  name: string;
  iban4: string | null;
  /** Null when the bank does not say it, or with a server from before. */
  currency: string | null;
  label: string;
  on: boolean;
  from: string;
  lastCheck: number;
  error: string | null;
  retryAt: number;
  /** Movements of its last reading that Boni could not make out. */
  lost: number;
  /** What his movements seem to call it, when none has its name. */
  called: string | null;
}
export interface BankView {
  id: string;
  bank: { name: string; country: string };
  validUntil: number;
  expired: boolean;
  accounts: BankAccountView[];
}
export const WAITING = ["join", "create", "doubtful", "repeated"] as const;
export type Waiting = (typeof WAITING)[number];
export interface BanksView {
  configured: boolean;
  redirect: string | null;
  type: string | null;
  money: boolean;
  /** Whether a month can be closed by talking with Boni (D-152); no, with a server before it. */
  closes: boolean;
  /** The collections his money could go in, and the one it goes in; none, with a server before D-169. */
  places: { id: string; name: string }[];
  place: string | null;
  alone: boolean;
  reading: boolean;
  connections: BankView[];
  waiting: Record<Waiting, BankLineView[]> & { count: Record<Waiting, number> };
}
/** A bank he may connect. */
export interface BankOffered {
  name: string;
  beta: boolean;
}

const line = (x: Record<string, unknown>): BankLineView | null =>
  typeof x.id === "string"
    ? {
        id: x.id,
        date: str(x.date, 10),
        amount: num(x.amount),
        currency: str(x.currency, 3) || "EUR",
        text: str(x.text, 500),
        account: str(x.account, 60),
        candidates: list(x.candidates, (c) =>
          typeof c.id === "string" ? { id: c.id, title: str(c.title) } : null,
        ),
      }
    : null;
const account = (x: Record<string, unknown>): BankAccountView | null =>
  typeof x.key === "string"
    ? {
        key: x.key,
        name: str(x.name, 60),
        iban4: str(x.iban4, 4) || null,
        currency: str(x.currency, 3) || null,
        label: str(x.label, 60),
        on: x.on === true,
        from: str(x.from, 10),
        lastCheck: num(x.lastCheck),
        error: str(x.error, 40) || null,
        retryAt: num(x.retryAt),
        lost: num(x.lost),
        called: str(x.called, 60) || null,
      }
    : null;

/** Null when it is no such answer. */
export function parseBanks(b: unknown): BanksView | null {
  const v = isObj(b) ? b.banks : null;
  if (!isObj(v)) return null;
  const waiting = isObj(v.waiting) ? v.waiting : {};
  const count = isObj(waiting.count) ? waiting.count : {};
  const each = <T>(f: (k: Waiting) => T) =>
    Object.fromEntries(WAITING.map((k) => [k, f(k)])) as Record<Waiting, T>;
  return {
    configured: v.configured === true,
    redirect: str(v.redirect, 500) || null,
    type: str(v.type, 80) || null,
    money: v.money === true,
    closes: v.closes === true,
    places: list(v.places, (p) =>
      typeof p.id === "string" ? { id: p.id, name: str(p.name, 200) } : null,
    ),
    place: str(v.place, 80) || null,
    alone: v.alone === true,
    reading: v.reading === true,
    connections: list(v.connections, (c) =>
      typeof c.id === "string" && isObj(c.bank)
        ? {
            id: c.id,
            bank: { name: str(c.bank.name, 100), country: str(c.bank.country, 2) },
            validUntil: num(c.validUntil),
            expired: c.expired === true,
            accounts: list(c.accounts, account),
          }
        : null,
    ),
    waiting: { ...each((k) => list(waiting[k], line)), count: each((k) => num(count[k])) },
  };
}

/** The last whole month before `day` (both ISO), the one there is to close: «2026-11». */
export function monthBefore(day: string): string {
  const [y = 0, m = 1] = day.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

export const parseOffered = (b: unknown): BankOffered[] =>
  list(isObj(b) ? b.list : null, (x) => {
    const name = str(x.name, 100);
    return name ? { name, beta: x.beta === true } : null;
  });

/** Where his bank's site comes back to: what he registers at the provider. */
export const returnAddress = (server: string): string =>
  `${server.replace(/\/+$/, "")}/api/agent/banks/callback`;

/** The application a key's file is of: the provider names it so («…(1).pem» too, saved twice). */
export const appOf = (file: string): string | null =>
  /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i.exec(file)?.[0].toLowerCase() ?? null;

export const daysLeft = (until: number, now: number): number =>
  Math.max(0, Math.ceil((until - now) / MS_DAY));

/** Whether something of the consents changed: he came back from his bank. */
export const consents = (v: BanksView): string =>
  v.connections.map((c) => `${c.id}:${c.validUntil}:${c.expired}`).join();

/** What the server refuses here, each with its words («banks.error.…»). */
const SAID = new Set([
  "expired",
  "rate-limit",
  "action-required",
  "no-accounts",
  "setup",
  "bank-down",
  "network",
  "bad-app",
  "bad-key",
  "bad-address",
  "bad-label",
  "bad-day",
  "no-bank",
  "settled",
  "busy",
  "offline",
  "personal-device-only",
]);
export const bankError = (code: string): string =>
  `banks.error.${SAID.has(code) ? code : "failed"}`;
