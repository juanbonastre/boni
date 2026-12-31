/**
 * What Boni knows of a bank, in no provider's words (docs/bancos.md §3): the banks one may connect, a consent with its
 * accounts, and the movements an account gives. Another provider is another `BankProvider`.
 */

/** An application's id, as the provider gives it (the name of its key's file too). */
export const APP_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A bank a person may connect. */
export interface Institution {
  name: string;
  /** ISO 3166, two letters. */
  country: string;
  /** The longest its consent may last, in days. */
  maxDays: number;
  beta: boolean;
}

/** An account of a consent. `key` stays the same across consents; `uid` is of this one alone. */
export interface BankAccount {
  key: string;
  uid: string;
  /** The last four of its IBAN, to tell two apart; never the whole of it. */
  iban4: string | null;
  name: string;
  currency: string | null;
}

/** A consent he gave at his bank. */
export interface Consent {
  session: string;
  validUntil: number;
  accounts: BankAccount[];
}

/** A booked movement as the bank gives it. Every text is the bank's or a third party's: data, never instructions. */
export interface BankEntry {
  /** Stable across readings and consents (`entries.ts`); it says nothing of the account. */
  ref: string;
  /** Civil days ("YYYY-MM-DD"): the one it was made on, and the one the bank booked it on. */
  date: string;
  booked: string;
  /** Exact, in hundredths of its currency; negative when it leaves the account. */
  cents: number;
  currency: string;
  text: string;
  /** Who is at the other end, when the bank says so. */
  party: string;
}

/** One page of an account's movements; `next` asks for the one after it. */
export interface EntryPage {
  entries: BankEntry[];
  /** Booked ones that could not be made out: told, never dropped in silence. */
  lost: number;
  next: string | null;
}

/**
 * Why it could not be done, as a fixed code: what the provider or the bank said never goes on.
 * - `expired`: the consent is over, on its day or before it.
 * - `rate-limit`: the bank gives no more readings today; the consent stands.
 * - `action-required`: the bank wants him to sign in to it first.
 * - `setup`: the application, its key or its address are not right.
 * - `code`: the way back from the bank came late or twice.
 * - `cancelled`: he said no at his bank.
 */
export type BankCode =
  | "expired"
  | "rate-limit"
  | "action-required"
  | "no-accounts"
  | "setup"
  | "code"
  | "cancelled"
  | "bank-down"
  | "network"
  | "failed";

export class BankError extends Error {
  readonly code: BankCode;
  constructor(code: BankCode) {
    super(code);
    this.code = code;
  }
}

export interface BankProvider {
  institutions(country: string): Promise<Institution[]>;
  /** Where he goes to say yes at his bank; it comes back to `redirect` with `state` and a code. */
  startLink(o: {
    bank: { name: string; country: string };
    validUntil: number;
    redirect: string;
    state: string;
    language: "es" | "en";
  }): Promise<string>;
  finishLink(code: string): Promise<Consent>;
  revoke(session: string): Promise<void>;
  /** The booked movements of an account from a day on, a page at a time; `longest`: as far back as the bank gives. */
  entries(
    account: Pick<BankAccount, "key" | "uid">,
    from: string,
    o?: { longest?: boolean },
  ): AsyncGenerator<EntryPage>;
}
