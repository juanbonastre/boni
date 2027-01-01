/**
 * Enable Banking (docs/bancos.md §4), a regulated provider of account information: free for one's own accounts. Each
 * request carries a token signed with the application's own key. Read only by construction: `request` refuses whatever
 * is not in `ALLOWED`, and no address there moves money.
 */
import { createPrivateKey, type KeyObject, sign } from "node:crypto";
import { accountKey, entryReader, pending } from "./entries.ts";
import {
  type BankAccount,
  type BankCode,
  BankError,
  type BankProvider,
  type Consent,
  type EntryPage,
  type Institution,
} from "./model.ts";

export const API = "https://api.enablebanking.com";

/** The only requests this client makes: the banks, a consent (asked, given, revoked) and an account's movements. */
const ALLOWED: readonly RegExp[] = [
  /^GET \/aspsps$/,
  /^POST \/auth$/,
  /^POST \/sessions$/,
  /^DELETE \/sessions\/[\w-]{1,100}$/,
  /^GET \/accounts\/[\w-]{1,100}\/transactions$/,
];
export const allowedRequest = (method: string, path: string): boolean =>
  ALLOWED.some((a) => a.test(`${method} ${path}`));

/** How a request leaves: the server gives its safe one (`@boni/net`), the tests a bank of their own. Throws with no answer. */
export type Transport = (r: {
  method: "GET" | "POST" | "DELETE";
  url: string;
  headers: Record<string, string>;
  body?: string;
}) => Promise<{ status: number; json: unknown }>;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

const DAY_S = 86_400;
/** An hour for each token, made again five minutes before it ends. */
const TOKEN_S = 3600;
const RENEW_S = 300;
/** Pages of one reading at most: a bank that never ends is cut. */
const PAGES = 1000;
/** Tries of a request the bank or the network failed, and the wait before the second (doubled for the third). */
const TRIES = 3;

/** The application's private key, or null when that text is none it can sign with. */
export function readKey(pem: string): KeyObject | null {
  if (pem.length > 20_000) return null;
  try {
    const key = createPrivateKey(pem);
    return key.asymmetricKeyType === "rsa" && (key.asymmetricKeyDetails?.modulusLength ?? 0) >= 2048
      ? key
      : null;
  } catch {
    return null;
  }
}

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
/** The token a request carries (RS256): who asks, for whom, and until when. */
export function tokenFor(app: string, key: KeyObject, nowS: number): string {
  const said = `${b64({ typ: "JWT", alg: "RS256", kid: app })}.${b64({
    iss: "enablebanking.com",
    aud: "api.enablebanking.com",
    iat: nowS,
    exp: nowS + TOKEN_S,
  })}`;
  return `${said}.${sign("RSA-SHA256", Buffer.from(said), key).toString("base64url")}`;
}

/** By its own word for what went wrong; its status only when it says none. */
const CODES: Record<string, BankCode> = {
  EXPIRED_SESSION: "expired",
  REVOKED_SESSION: "expired",
  CLOSED_SESSION: "expired",
  SESSION_DOES_NOT_EXIST: "expired",
  ASPSP_RATE_LIMIT_EXCEEDED: "rate-limit",
  ASPSP_PSU_ACTION_REQUIRED: "action-required",
  NO_ACCOUNTS_ADDED: "no-accounts",
  EXPIRED_AUTHORIZATION_CODE: "code",
  WRONG_AUTHORIZATION_CODE: "code",
  ALREADY_AUTHORIZED: "code",
  UNAUTHORIZED_ACCESS: "setup",
  REDIRECT_URI_NOT_ALLOWED: "setup",
  ASPSP_ERROR: "bank-down",
  ASPSP_TIMEOUT: "bank-down",
};
export function codeOf(status: number, json: unknown): BankCode {
  const said = isObj(json) ? json.error : null;
  if (typeof said === "string" && Object.hasOwn(CODES, said)) return CODES[said] as BankCode;
  if (status === 429) return "rate-limit";
  if (status >= 500 || status === 408) return "bank-down";
  return status === 401 || status === 403 ? "setup" : "failed";
}

/**
 * The accounts of a consent, each with a key of its own. The provider's identifier may be the same for two of them (two
 * currencies, or an account and its card, of one IBAN): the first keeps it, and the rest add what tells them apart, in
 * an order that the next consent repeats. What nothing tells apart is one account said twice.
 */
function apartOf(found: readonly { id: string; account: Omit<BankAccount, "key"> }[]) {
  const mark = ({ account: a }: (typeof found)[number]) =>
    JSON.stringify([a.currency === "EUR" ? 0 : 1, a.iban4 ? 0 : 1, a.currency, a.iban4, a.name]);
  return found.flatMap((x): BankAccount[] => {
    const marks = found.filter((y) => y.id === x.id).map(mark);
    const mine = mark(x);
    if (found.find((y) => y.id === x.id && mark(y) === mine) !== x) return [];
    const first = [...marks].sort()[0] === mine;
    return [{ key: accountKey(first ? x.id : `${x.id}|${mine}`), ...x.account }];
  });
}

export class EnableBanking implements BankProvider {
  private readonly o: {
    app: string;
    key: KeyObject;
    transport: Transport;
    now: () => number;
    wait: (ms: number) => Promise<void>;
  };
  private token: { said: string; until: number } | null = null;

  constructor(o: {
    app: string;
    key: KeyObject;
    transport: Transport;
    now?: () => number;
    wait?: (ms: number) => Promise<void>;
  }) {
    this.o = {
      now: Date.now,
      wait: (ms) => new Promise((r) => setTimeout(r, ms)),
      ...o,
    };
  }

  private bearer(): string {
    const nowS = Math.floor(this.o.now() / 1000);
    if (!this.token || this.token.until - RENEW_S <= nowS)
      this.token = { said: tokenFor(this.o.app, this.o.key, nowS), until: nowS + TOKEN_S };
    return `Bearer ${this.token.said}`;
  }

  /** One request, tried again when the bank or the network failed; `once` for what may not be sent twice. */
  private async request(
    method: "GET" | "POST" | "DELETE",
    path: string,
    o: { query?: Record<string, string>; body?: unknown; once?: boolean } = {},
  ): Promise<unknown> {
    if (!allowedRequest(method, path)) throw new Error("banks: not a request this client makes");
    const query = o.query ? `?${new URLSearchParams(o.query)}` : "";
    for (let n = 1; ; n++) {
      let code: BankCode;
      try {
        const r = await this.o.transport({
          method,
          url: `${API}${path}${query}`,
          headers: {
            accept: "application/json",
            authorization: this.bearer(),
            ...(o.body === undefined ? {} : { "content-type": "application/json" }),
          },
          ...(o.body === undefined ? {} : { body: JSON.stringify(o.body) }),
        });
        if (r.status >= 200 && r.status < 300) return r.json;
        code = codeOf(r.status, r.json);
      } catch {
        code = "network";
      }
      if (o.once || n >= TRIES || (code !== "network" && code !== "bank-down"))
        throw new BankError(code);
      await this.o.wait(1000 * 2 ** (n - 1));
    }
  }

  async institutions(country: string): Promise<Institution[]> {
    const r = await this.request("GET", "/aspsps", { query: { country, psu_type: "personal" } });
    return list(isObj(r) ? r.aspsps : null).flatMap((x) => {
      if (!isObj(x)) return [];
      const name = text(x.name, 100);
      const s = Number(x.maximum_consent_validity);
      return name && text(x.country, 2) === country
        ? [
            {
              name,
              country,
              maxDays: Number.isFinite(s) && s >= DAY_S ? Math.min(180, Math.floor(s / DAY_S)) : 90,
              beta: x.beta === true,
            },
          ]
        : [];
    });
  }

  async startLink(o: Parameters<BankProvider["startLink"]>[0]): Promise<string> {
    const r = await this.request("POST", "/auth", {
      body: {
        access: {
          valid_until: new Date(o.validUntil).toISOString(),
          balances: false,
          transactions: true,
        },
        aspsp: { name: o.bank.name, country: o.bank.country },
        state: o.state,
        redirect_url: o.redirect,
        psu_type: "personal",
        language: o.language,
      },
    });
    const url = isObj(r) ? text(r.url, 4000) : "";
    if (!/^https:\/\/[^\s]+$/.test(url)) throw new BankError("failed");
    return url;
  }

  async finishLink(code: string): Promise<Consent> {
    const r = await this.request("POST", "/sessions", { body: { code }, once: true });
    const session = isObj(r) ? text(r.session_id, 100) : "";
    const access = isObj(r) && isObj(r.access) ? r.access : {};
    const until = Date.parse(text(access.valid_until, 40));
    if (!isObj(r) || !session || Number.isNaN(until)) throw new BankError("failed");
    const found = list(r.accounts).flatMap((x) => {
      if (!isObj(x)) return [];
      const uid = text(x.uid, 100);
      const id = text(x.identification_hash, 500);
      if (!uid || !id) return [];
      const iban = isObj(x.account_id) ? text(x.account_id.iban, 40).replace(/\s/g, "") : "";
      return [
        {
          id,
          account: {
            uid,
            iban4: iban.length > 8 ? iban.slice(-4) : null,
            name: text(x.product, 60) || text(x.details, 60),
            currency: /^[A-Z]{3}$/.test(text(x.currency, 10)) ? text(x.currency, 10) : null,
          },
        },
      ];
    });
    const accounts = apartOf(found);
    if (!accounts.length) throw new BankError("no-accounts");
    return { session, validUntil: until, accounts };
  }

  async revoke(session: string): Promise<void> {
    await this.request("DELETE", `/sessions/${session}`);
  }

  async *entries(
    account: Pick<BankAccount, "key" | "uid">,
    from: string,
    o: { longest?: boolean } = {},
  ): AsyncGenerator<EntryPage> {
    const read = entryReader(account.key);
    const query: Record<string, string> = {
      date_from: from,
      transaction_status: "BOOK",
      ...(o.longest ? { strategy: "longest" } : {}),
    };
    let next: string | null = null;
    for (let page = 0; page < PAGES; page++) {
      const r = await this.request("GET", `/accounts/${account.uid}/transactions`, {
        // The same question each time, with where it goes on.
        query: next === null ? query : { ...query, continuation_key: next },
      });
      if (!isObj(r) || !Array.isArray(r.transactions)) throw new BankError("failed");
      const after = typeof r.continuation_key === "string" ? r.continuation_key : "";
      // An empty page may still say that there is more.
      const more = after !== "" && after !== next;
      const booked = r.transactions.filter((x) => !pending(x));
      const entries = booked.flatMap((x) => read(x) ?? []);
      yield {
        entries,
        lost: booked.length - entries.length,
        next: more ? after : null,
      };
      if (!more) return;
      next = after;
    }
    throw new BankError("failed");
  }
}
