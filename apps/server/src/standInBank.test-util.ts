/**
 * A stand-in for Enable Banking and a bank behind it, all invented, for the tests and for trying the app by hand: it
 * answers the requests `@boni/banks` makes, with the shapes of the provider's documents (docs/bancos.md §4).
 */
import { generateKeyPairSync } from "node:crypto";
import type { Transport } from "@boni/banks";

const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
export const APP = "00000000-1111-2222-3333-444444444444";
export const PEM = pair.privateKey.export({ type: "pkcs8", format: "pem" }) as string;

interface Moved {
  id: string;
  date: string;
  /** "-12.30" leaves the account. */
  amount: string;
  text: string;
  party?: string;
}
export interface StandInAccount {
  hash: string;
  iban: string | null;
  name: string;
  /** Its currency; euros when it says none. */
  currency?: string;
  moved: Moved[];
}
type Fails = { status: number; error?: string } | "no answer";

export class StandInBank {
  readonly banks = [
    { name: "Banco Ejemplo", country: "ES", maximum_consent_validity: 180 * 86_400, beta: false },
    { name: "Caja Inventada", country: "ES", maximum_consent_validity: 90 * 86_400, beta: true },
  ];
  accounts: StandInAccount[] = [];
  /** What the next reading of an account answers instead, by its hash; `*`, any request. */
  fails = new Map<string, Fails>();
  /** The requests made, as "GET /path". */
  asked: string[] = [];
  /** The addresses readings asked with, to look at their days. */
  readings: URLSearchParams[] = [];
  revoked: string[] = [];
  /** The state and the end asked for with the last consent. */
  auth: { state: string; until: string } | null = null;
  pageSize = 2;
  private n = 0;
  private uids = new Map<string, StandInAccount>();
  private codes = new Set<string>();

  /** He says yes at his bank: the code it comes back with. */
  yes(): string {
    const code = `code-${++this.n}`;
    this.codes.add(code);
    return code;
  }

  private static no = (f: Exclude<Fails, "no answer">) => ({
    status: f.status,
    json: f.error ? { error: f.error, message: "words of the bank's" } : null,
  });

  readonly transport: Transport = async ({ method, url, body }) => {
    const u = new URL(url);
    this.asked.push(`${method} ${u.pathname}`);
    const any = this.fails.get("*");
    if (any === "no answer") throw new Error("ECONNRESET");
    if (any) return StandInBank.no(any);
    const ok = (json: unknown) => ({ status: 200, json });
    const said = body ? JSON.parse(body) : {};
    if (u.pathname === "/aspsps")
      return ok({ aspsps: this.banks.filter((b) => b.country === u.searchParams.get("country")) });
    if (u.pathname === "/auth") {
      this.auth = { state: said.state, until: said.access.valid_until };
      return ok({ url: "https://banco.example.com/permiso", authorization_id: "a1" });
    }
    if (method === "POST" && u.pathname === "/sessions") {
      if (!this.codes.delete(said.code))
        return StandInBank.no({ status: 400, error: "WRONG_AUTHORIZATION_CODE" });
      const session = `session-${++this.n}`;
      return ok({
        session_id: session,
        access: { valid_until: this.auth?.until },
        accounts: this.accounts.map((a) => {
          // Another one with each consent, as the provider gives them.
          const uid = `uid-${++this.n}`;
          this.uids.set(uid, a);
          return {
            uid,
            identification_hash: a.hash,
            account_id: a.iban ? { iban: a.iban } : {},
            product: a.name,
            currency: a.currency ?? "EUR",
          };
        }),
      });
    }
    if (method === "DELETE") {
      this.revoked.push(u.pathname.split("/").at(-1) as string);
      return ok({});
    }
    const asked = this.uids.get(u.pathname.split("/")[2] ?? "");
    const a =
      asked &&
      (this.accounts.find((x) => x === asked) ?? this.accounts.find((x) => x.hash === asked.hash));
    if (!a) return StandInBank.no({ status: 404 });
    const f = this.fails.get(a.hash);
    if (f === "no answer") throw new Error("ECONNRESET");
    if (f) return StandInBank.no(f);
    this.readings.push(u.searchParams);
    const from = u.searchParams.get("date_from") ?? "";
    const mine = a.moved.filter((m) => m.date >= from);
    const at = Number(u.searchParams.get("continuation_key") ?? 0);
    const next = at + this.pageSize;
    return ok({
      transactions: mine.slice(at, next).map((m) => ({
        entry_reference: m.id,
        transaction_id: `t-${++this.n}`,
        transaction_amount: { amount: m.amount.replace("-", ""), currency: a.currency ?? "EUR" },
        credit_debit_indicator: m.amount.startsWith("-") ? "DBIT" : "CRDT",
        status: "BOOK",
        booking_date: m.date,
        ...(m.party
          ? { [m.amount.startsWith("-") ? "creditor" : "debtor"]: { name: m.party } }
          : {}),
        remittance_information: [m.text],
      })),
      continuation_key: next < mine.length ? String(next) : null,
    });
  };
}
