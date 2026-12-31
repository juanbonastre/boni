/**
 * Where Boni is with each bank (docs/bancos.md §6), kept in the account's store outside its operation log: which accounts,
 * what he calls them, from when their lines are entered, and how the last reading went. No secret: the key and the
 * consents are sealed apart (banks.ts).
 */
import type { BankCode } from "@boni/banks";
import type { UserStore } from "@boni/store";
import { bankType, type FedAccount } from "./bankLines.ts";
import { accountOf } from "./reconcile.ts";
import type { BankLine } from "./statements.ts";

const STATE = "ext/bancos/state";

export interface AccountState {
  key: string;
  /** The connection it is read through (`ConnectionState.id`). */
  connection: string;
  /** The bank's words for it, and the last four of its IBAN. */
  name: string;
  iban4: string | null;
  currency: string | null;
  /** What `account` says in his movements. */
  label: string;
  /** Whether it is read, and from which day its lines are entered. */
  on: boolean;
  from: string;
  /** The last day read whole; null before the first reading ends. */
  upTo: string | null;
  lastCheck: number;
  error: BankCode | null;
  /** Its last reading ended: until then its lines may lack some between them, and none is tied or entered. */
  whole: boolean;
  /** Booked movements of that reading that Boni could not make out. */
  lost: number;
  /** The hour of the schedule `tries` are of, and how many readings nobody asked it had for it. */
  slot: number;
  tries: number;
  /** Not before then, after a failure. */
  retryAt: number;
}
export interface ConnectionState {
  id: string;
  bank: { name: string; country: string };
  validUntil: number;
  /** The bank said it is over, or he took it back there. */
  expired: boolean;
  /** The days before its end he was told of. */
  told: number[];
}
export interface BankState {
  /** «Banco», once made. */
  type: string | null;
  /** Enters what waits by itself after each reading. */
  alone: boolean;
  connections: ConnectionState[];
  accounts: AccountState[];
  /** What he had said of the accounts of a bank he disconnected, for when he connects it again. */
  left: Pick<AccountState, "key" | "label" | "on" | "from">[];
  /** The lines that waited when he last knew of them: how many, the day he was told, and when it was last looked at. */
  waiting: { n: number; day: string | null; at: number };
}
const BORN: BankState = {
  type: null,
  alone: false,
  connections: [],
  accounts: [],
  left: [],
  waiting: { n: 0, day: null, at: 0 },
};

export function bankState(store: Pick<UserStore, "setting">): BankState {
  const v = store.setting(STATE);
  return v ? { ...BORN, ...(JSON.parse(v) as Partial<BankState>) } : structuredClone(BORN);
}
export const saveBankState = (store: Pick<UserStore, "setSetting">, s: BankState | null): void =>
  store.setSetting(STATE, s && JSON.stringify(s));

export interface Feed {
  type: string;
  accounts: FedAccount[];
  /** What it has read of the account a statement's line is of; null when Boni does not read it. */
  readBy(ln: Pick<BankLine, "account" | "currency">): { from: string; upTo: string } | null;
}

/** What Boni reads of the banks, for the reconciliation; null when it reads none. */
export function bankFeed(store: UserStore): Feed | null {
  const s = bankState(store);
  if (!s.type || !bankType(store, s.type)) return null;
  return {
    type: s.type,
    accounts: s.accounts.map(({ key, label, on, from, whole }) => ({
      key,
      label,
      on,
      from,
      whole,
    })),
    readBy(ln) {
      const a = s.accounts.find(
        (x) =>
          x.on &&
          x.upTo &&
          accountOf(x.label) === accountOf(ln.account) &&
          (!x.currency || x.currency === ln.currency),
      );
      return a?.upTo ? { from: a.from, upTo: a.upTo } : null;
    },
  };
}
