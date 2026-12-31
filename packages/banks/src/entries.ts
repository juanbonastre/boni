/**
 * A bank's movement into Boni's shape (docs/bancos.md §5): exact hundredths, its days, its words, and a reference that
 * is the same each time it is read. All pure.
 */
import { createHash } from "node:crypto";
import { isoToDay } from "@boni/calendar";
import type { BankEntry } from "./model.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
/** The longest text kept of a movement, and of who is at its other end. */
export const TEXT_MAX = 500;
export const PARTY_MAX = 120;
const line = (v: unknown, max: number): string =>
  typeof v === "string"
    ? v
        .slice(0, max * 4)
        .replace(/[\s\p{Cc}]+/gu, " ")
        .trim()
        .slice(0, max)
    : "";

const day = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const d = v.slice(0, 10);
  return isoToDay(d) === null ? null : d;
};
const daysApart = (a: string, b: string) => Math.abs((isoToDay(a) ?? 0) - (isoToDay(b) ?? 0));

/** A decimal as exact hundredths, never through a float: "-12.3" is -1230. Null when it is no amount. */
export function centsOf(v: unknown): number | null {
  const m = /^([+-]?)(\d{1,12})(?:\.(\d{1,8}))?$/.exec(typeof v === "string" ? v.trim() : "");
  if (!m) return null;
  const dec = `${m[3] ?? ""}000`;
  const cents = Number(m[2]) * 100 + Number(dec.slice(0, 2)) + (Number(dec[2]) >= 5 ? 1 : 0);
  return m[1] === "-" && cents ? -cents : cents;
}

/** A name for an account that says nothing of it: what its references and Boni's settings call it by. */
export const accountKey = (identification: string) =>
  createHash("sha256").update(`account|${identification}`).digest("hex").slice(0, 20);

/** How far the day it was made may be from the one it was booked on; further, the bank means something else by it. */
const MADE_WITHIN = 10;

/** What waits to be booked changes when it is: it comes then. */
export const pending = (raw: unknown): boolean =>
  isObj(raw) && typeof raw.status === "string" && raw.status !== "BOOK";

/**
 * The movements of a reading, one by one, each with its reference: the bank's own (`entry_reference`, the same for an
 * account across consents), with its day and amount beside it for a bank that repeats one; without it, made from its day,
 * amount and words, counting the equal ones of the reading. So a reading always takes whole days. Never
 * `transaction_id`: it changes from one reading to the next.
 */
export function entryReader(account: string): (raw: unknown) => BankEntry | null {
  const seen = new Map<string, number>();
  return (raw) => {
    if (!isObj(raw)) return null;
    if (pending(raw)) return null;
    const amount = isObj(raw.transaction_amount) ? raw.transaction_amount : {};
    const size = centsOf(amount.amount);
    const currency = line(amount.currency, 10).toUpperCase();
    const booked = day(raw.booking_date) ?? day(raw.value_date) ?? day(raw.transaction_date);
    if (size === null || !/^[A-Z]{3}$/.test(currency) || !booked) return null;
    const side = raw.credit_debit_indicator;
    if (side !== "DBIT" && side !== "CRDT") return null;
    const cents = side === "DBIT" ? -Math.abs(size) : Math.abs(size);
    const made = day(raw.transaction_date) ?? day(raw.value_date) ?? booked;
    const other = side === "DBIT" ? raw.creditor : raw.debtor;
    const party = line(isObj(other) ? other.name : "", PARTY_MAX);
    const said = Array.isArray(raw.remittance_information)
      ? raw.remittance_information.filter((x) => typeof x === "string").slice(0, 20)
      : [];
    const kind = isObj(raw.bank_transaction_code) ? raw.bank_transaction_code.description : "";
    const text = line(said.join(" "), TEXT_MAX) || party || line(kind, TEXT_MAX);
    const own = line(raw.entry_reference, 200);
    const base = own
      ? ["own", own, booked, cents, currency]
      : ["made", booked, cents, currency, party.toLowerCase(), text.toLowerCase()];
    const base_ = JSON.stringify([account, ...base]);
    let nth = 1;
    if (!own) {
      nth = (seen.get(base_) ?? 0) + 1;
      seen.set(base_, nth);
    }
    const hash = createHash("sha256").update(nth > 1 ? `${base_}#${nth}` : base_);
    return {
      ref: `eb-${hash.digest("hex").slice(0, 20)}`,
      date: daysApart(made, booked) <= MADE_WITHIN ? made : booked,
      booked,
      cents,
      currency,
      text,
      party,
    };
  };
}
