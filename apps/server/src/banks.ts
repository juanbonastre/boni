/**
 * The banks as a source (docs/bancos.md): each account of Boni may let it read its bank accounts through `@boni/banks`,
 * read only. He registers an application of his own at the provider and gives Boni its key; he says yes at his bank's own
 * site, which comes back here; and twice a day the new movements go into «Banco» (money/bankLines.ts). From there they go
 * into Movimientos when he says so, or by themselves if he turned that on, each once (D-123).
 *
 * Kept in the account's store, outside its operation log: the key and the consents sealed with his data key, as the mail's
 * password (`SEALED`), never given back to a device, a model or a log; the rest in `money/bankState.ts`.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  APP_ID,
  type BankCode,
  BankError,
  type BankProvider,
  EnableBanking,
  readKey,
  type Transport,
} from "@boni/banks";
import { dayToIso, fromLocal, isoToDay, MS_DAY, todayIn, toLocal } from "@boni/calendar";
import { nameKey, newId } from "@boni/entities";
import { wrappedKeysIn } from "@boni/identity";
import { requestJson } from "@boni/net";
import {
  type AppLanguage,
  languageOf,
  open,
  StoreError,
  seal,
  type UserStore,
  wrappedKeyProvider,
} from "@boni/store";
import { accountLabel, backAddress, LABEL_MAX } from "./bankLimits.ts";
import { endsText, waitText } from "./bankWords.ts";
import { fieldNamed } from "./byName.ts";
import type { Db } from "./db.ts";
import type { Health, Thing } from "./health.ts";
import {
  afterImported,
  bankType,
  enterLines,
  entersAlone,
  hasMoney,
  keepEntries,
  keptRefs,
  LineError,
  type LinesPlan,
  makeBankType,
  mendBankType,
  planLines,
  relabelLines,
  type Say,
  type StoredLine,
  settleLine,
  storedLines,
  tieKnown,
} from "./money/bankLines.ts";
import {
  type AccountState,
  type BankState,
  bankState,
  type ConnectionState,
  saveBankState,
} from "./money/bankState.ts";
import { titleOf } from "./money/book.ts";
import { ruleRows } from "./money/collections.ts";
import { closesMonths } from "./money/month.ts";
import { chooseMoney, moneyCandidates, moneyColumn, moneyIn } from "./money/places.ts";
import type { SecretKey } from "./secret.ts";

export const BANKS = {
  /** When it reads by itself, at the server's hour: what the bank booked overnight, and the day's. */
  at: ["07:30", "19:30"],
  /** Readings of an account that nobody asked, for each of those hours: four a day, what the banks allow. */
  each: 2,
  /** Days read again each time: a bank books late, and never tells. */
  again: 10,
  /** How far back the first reading asks; the bank gives what it has. */
  back: 730,
  retryMs: 90 * 60_000,
  /** After «no more today». */
  limitMs: 6 * 3_600_000,
  /** How long the way back from the bank is waited for, and how many at once. */
  linkMs: 15 * 60_000,
  links: 5,
  /** The days before its end that he is told of. */
  tell: [7, 1],
  /** The hours a notice of its own may go at. */
  hours: [9, 22],
  /** Lines of each kind the screen is given; the rest are counted. */
  shown: 50,
} as const;

const SEALED = "ext/bancos/settings";
/** Nothing told, nothing lost: tried again in ten minutes. */
const NOTICE_RETRY_MS = 10 * 60_000;

interface Secrets {
  app: string;
  key: string;
  redirect: string;
  /** The consents, by connection: its session, and the bank's name for each account within it. */
  sessions: Record<string, { session: string; uids: Record<string, string> }>;
}

/** Why something he asked cannot be done, as a fixed code: the provider's (`BankCode`) or one of these. */
export type BanksCode =
  | BankCode
  | "not-configured"
  | "bad-app"
  | "bad-key"
  | "bad-address"
  | "bad-country"
  | "no-bank"
  | "not-found"
  | "bad-label"
  | "bad-day"
  | "no-money"
  | "settled"
  | "busy";
export class BanksError extends Error {
  readonly code: BanksCode;
  constructor(code: BanksCode) {
    super(code);
    this.code = code;
  }
}

/** A line as the screen shows it, with the movements it may be. */
export interface LineView {
  id: string;
  date: string;
  amount: number;
  currency: string;
  /** The bank's words: painted as plain text. */
  text: string;
  account: string;
  candidates: { id: string; title: string }[];
}
export interface BanksView {
  configured: boolean;
  /** The address the application was registered with. */
  redirect: string | null;
  /** «Banco», to open it. */
  type: string | null;
  /** Whether there is a Movimientos to enter the lines in. */
  money: boolean;
  /** Whether a month can be closed by talking with Boni (D-152): not with his money kept from the models. */
  closes: boolean;
  /** The collections it could go in, and which it is: he chooses where there are several (D-169). */
  places: { id: string; name: string }[];
  place: string | null;
  alone: boolean;
  reading: boolean;
  connections: (Omit<ConnectionState, "told"> & {
    accounts: Omit<AccountState, "connection" | "slot" | "tries" | "whole">[];
  })[];
  waiting: {
    /** Entered as they are, with «Apuntar»: `join` with what he noted, `create` new. */
    join: LineView[];
    create: LineView[];
    doubtful: LineView[];
    repeated: LineView[];
    count: { join: number; create: number; doubtful: number; repeated: number };
  };
}

export interface BanksOptions {
  db: Db;
  key: SecretKey;
  host: {
    readonly hasData: boolean;
    hasStore(account: number): boolean;
    store(account: number): UserStore;
    readonly health: Pick<Health, "failed" | "works" | "drop">;
    emit(account: number, event: string, data: unknown): void;
    notifyOne(
      account: number,
      text: string,
      opens: null,
      one: { id: string; ttl: number },
      about?: undefined,
      how?: "must" | null,
    ): Promise<boolean>;
  };
  tz: string;
  now?: () => number;
  /** How a request leaves; the tests give a bank of their own. */
  transport?: Transport;
  /** How long a bank that failed is left alone before the same request again (tests: not at all). */
  wait?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
}

const outside: Transport = ({ method, url, headers, body }) =>
  requestJson(url, {
    method,
    headers,
    timeoutMs: 60_000,
    ...(body === undefined ? {} : { body }),
  });

const hashOf = (state: string) => createHash("sha256").update(state).digest("hex");
const thing = (c: Pick<ConnectionState, "id" | "bank">): Thing => ({
  key: `bank:${c.id}`,
  kind: "bank",
  name: c.bank.name,
});
const bankCode = (e: unknown): BankCode => (e instanceof BankError ? e.code : "failed");

export class Banks {
  private o: BanksOptions;
  private keys = new Map<number, Buffer>();
  private providers = new Map<number, { app: string; key: string; provider: BankProvider }>();
  /** The ways back waited for, by the hash of what each carries: lost with a restart, and pressed again. */
  private links = new Map<
    string,
    {
      account: number;
      bank: { name: string; country: string };
      language: AppLanguage;
      until: number;
      validUntil: number;
    }
  >();
  private busy = new Map<number, Promise<void>>();
  private noticeAt = new Map<number, number>();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(o: BanksOptions) {
    this.o = o;
  }

  private now = () => (this.o.now ?? Date.now)();
  private today = () => dayToIso(todayIn(this.o.tz, this.now()));
  private log(account: number, line: string) {
    (this.o.log ?? console.log)(`banks ${account}: ${line}`);
  }
  private store = (account: number) => this.o.host.store(account);

  // ------------------------------------------------------------------ what is kept

  private dataKey(account: number): Buffer {
    let k = this.keys.get(account);
    if (!k) {
      k = wrappedKeyProvider(this.o.key, wrappedKeysIn(this.o.db)).dataKey(String(account));
      this.keys.set(account, k);
    }
    return k;
  }
  private secrets(account: number): Secrets | null {
    const v = this.store(account).setting(SEALED);
    return v
      ? (JSON.parse(
          open(this.dataKey(account), Buffer.from(v, "base64"), SEALED).toString("utf8"),
        ) as Secrets)
      : null;
  }
  private saveSecrets(account: number, s: Secrets | null): void {
    this.store(account).setSetting(
      SEALED,
      s &&
        seal(this.dataKey(account), Buffer.from(JSON.stringify(s), "utf8"), SEALED).toString(
          "base64",
        ),
    );
  }
  private need(account: number): Secrets {
    const s = this.secrets(account);
    if (!s) throw new BanksError("not-configured");
    return s;
  }
  /** Changes the state as it is now: a reading that ends never writes over what he changed meanwhile. */
  private change(account: number, f: (s: BankState) => void): BankState {
    const store = this.store(account);
    const s = bankState(store);
    f(s);
    saveBankState(store, s);
    return s;
  }
  private changeAccount(account: number, key: string, f: (a: AccountState) => void): void {
    this.change(account, (s) => {
      const a = s.accounts.find((x) => x.key === key);
      if (a) f(a);
    });
  }

  private provider(account: number, s: Pick<Secrets, "app" | "key">): BankProvider {
    const had = this.providers.get(account);
    if (had?.app === s.app && had.key === s.key) return had.provider;
    const key = readKey(s.key);
    if (!key) throw new BanksError("bad-key");
    const provider = new EnableBanking({
      app: s.app,
      key,
      transport: this.o.transport ?? outside,
      now: this.now,
      ...(this.o.wait ? { wait: this.o.wait } : {}),
    });
    this.providers.set(account, { app: s.app, key: s.key, provider });
    return provider;
  }

  // ------------------------------------------------------------------ what he does

  /** The screen, before him: what waits there is not told again. */
  look(account: number): BanksView {
    const store = this.store(account);
    const secrets = this.secrets(account);
    const s = bankState(store);
    const type = bankType(store, s.type);
    const schema = store.schema();
    const plan = this.plan(store, s);
    this.seen(account, plan);
    const label = new Map(s.accounts.map((a) => [a.key, a.label]));
    const line = (l: StoredLine, candidates: string[] = []): LineView => ({
      id: l.id,
      date: l.date,
      amount: l.amount,
      currency: l.currency,
      text: l.party || l.text,
      account: label.get(l.key) ?? "",
      candidates: candidates.slice(0, 10).map((id) => ({ id, title: titleOf(store, id) })),
    });
    const newest = (a: { line: StoredLine }, b: { line: StoredLine }) =>
      a.line.date < b.line.date ? 1 : a.line.date > b.line.date ? -1 : 0;
    const some = <T extends { line: StoredLine }>(xs: T[], c: (x: T) => string[]) =>
      [...xs]
        .sort(newest)
        .slice(0, BANKS.shown)
        .map((x) => line(x.line, c(x)));
    return {
      configured: !!secrets,
      redirect: secrets?.redirect ?? null,
      type: type?.id ?? null,
      money: hasMoney(store),
      closes: closesMonths(store),
      places: moneyCandidates(schema).map((id) => ({ id, name: schema.types[id]?.name ?? id })),
      place: moneyIn(store).movements,
      alone: s.alone,
      reading: this.busy.has(account),
      connections: s.connections.map(({ told: _t, ...c }) => ({
        ...c,
        accounts: s.accounts
          .filter((a) => a.connection === c.id)
          .map(({ connection: _c, slot: _s, tries: _n, whole: _w, ...a }) => ({
            ...a,
            called: plan.called.get(a.key) ?? null,
          })),
      })),
      waiting: {
        join: some(plan.join, (x) => [x.note.id]),
        create: some(plan.create, () => []),
        doubtful: some(plan.doubtful, (x) => x.candidates),
        repeated: some(plan.repeated, (x) => [x.note]),
        count: {
          join: plan.join.length,
          create: plan.create.length,
          doubtful: plan.doubtful.length,
          repeated: plan.repeated.length,
        },
      },
    };
  }

  /** His application's id and key, kept once they work; another application's consents are not this one's. */
  async saveApp(
    account: number,
    input: Record<string, unknown>,
    /** Asked again once the bank's service answered, which takes long: it throws if the change no longer goes in (D-148). */
    still: () => void = () => {},
  ): Promise<void> {
    const app = String(input.id ?? "")
      .trim()
      .toLowerCase();
    const key = String(input.key ?? "").trim();
    if (!APP_ID.test(app)) throw new BanksError("bad-app");
    const redirect = backAddress(input.redirect);
    if (!redirect) throw new BanksError("bad-address");
    if (!readKey(key)) throw new BanksError("bad-key");
    await this.provider(account, { app, key }).institutions("ES");
    still();
    const old = this.secrets(account);
    const same = old?.app === app;
    // Its consents go with it, taken back with its own key while it is here.
    if (old && !same)
      await Promise.all(
        Object.values(old.sessions).map((x) =>
          this.provider(account, old)
            .revoke(x.session)
            .catch(() => {}),
        ),
      );
    this.saveSecrets(account, {
      app,
      key,
      redirect,
      sessions: same ? old.sessions : {},
    });
    if (old && !same)
      this.change(account, (s) => {
        for (const c of s.connections) c.expired = true;
      });
  }

  async list(account: number, country: string) {
    if (!/^[A-Z]{2}$/.test(country)) throw new BanksError("bad-country");
    const s = this.need(account);
    return (await this.provider(account, s).institutions(country)).sort((a, b) =>
      a.name.localeCompare(b.name, "es"),
    );
  }

  /** Where he goes to say yes at his bank, for a new one or to renew it. */
  async link(
    account: number,
    input: { bank?: unknown; country?: unknown; language?: unknown },
  ): Promise<string> {
    const s = this.need(account);
    const country = String(input.country ?? "");
    const name = String(input.bank ?? "");
    if (!/^[A-Z]{2}$/.test(country)) throw new BanksError("bad-country");
    const provider = this.provider(account, s);
    const bank = (await provider.institutions(country)).find((b) => b.name === name);
    if (!bank) throw new BanksError("no-bank");
    for (const [k, l] of this.links) if (l.until < this.now()) this.links.delete(k);
    if ([...this.links.values()].filter((l) => l.account === account).length >= BANKS.links)
      throw new BanksError("busy");
    const language: AppLanguage = input.language === "en" ? "en" : "es";
    const validUntil = this.now() + bank.maxDays * MS_DAY - 60_000;
    const state = randomBytes(24).toString("base64url");
    const url = await provider.startLink({
      bank: { name, country },
      validUntil,
      redirect: s.redirect,
      state,
      language,
    });
    this.links.set(hashOf(state), {
      account,
      bank: { name, country },
      language,
      validUntil,
      until: this.now() + BANKS.linkMs,
    });
    return url;
  }

  /** The way back from the bank: what it carries says whose it is, once. Null when it went well. */
  async back(q: {
    state: string | null;
    code: string | null;
    error: string | null;
  }): Promise<{ code: BankCode | null; language: AppLanguage }> {
    const k = hashOf(q.state ?? "");
    const link = this.links.get(k);
    this.links.delete(k);
    if (!link || link.until < this.now()) return { code: "code", language: link?.language ?? "es" };
    const { account, language } = link;
    try {
      if (q.error || !q.code)
        throw new BankError(q.error === "access_denied" ? "cancelled" : "failed");
      const secrets = this.need(account);
      const consent = await this.provider(account, secrets).finishLink(q.code.slice(0, 2000));
      const until = Math.min(consent.validUntil, link.validUntil + MS_DAY);
      await this.connected(account, link.bank, { ...consent, validUntil: until });
      return { code: null, language };
    } catch (e) {
      const code = bankCode(e);
      this.log(account, `a bank was not connected (${code})`);
      return { code, language };
    } finally {
      this.o.host.emit(account, "banks", {});
    }
  }

  /** A consent he gave: a bank anew, or the one he had, with what he had said of each of its accounts. */
  private async connected(
    account: number,
    bank: { name: string; country: string },
    consent: Awaited<ReturnType<BankProvider["finishLink"]>>,
  ): Promise<void> {
    const store = this.store(account);
    const keys = new Set(consent.accounts.map((a) => a.key));
    const before = bankState(store);
    const had = before.connections.find(
      (c) =>
        c.bank.name === bank.name &&
        c.bank.country === bank.country &&
        before.accounts.some((a) => a.connection === c.id && keys.has(a.key)),
    );
    const id = had?.id ?? newId("e", this.now());
    const label = labelFor(store, bank.name);
    let gone: ConnectionState[] = [];
    const from = afterImported(store, label) ?? `${this.today().slice(0, 7)}-01`;
    this.change(account, (s) => {
      const c = { id, bank, validUntil: consent.validUntil, expired: false, told: [] };
      s.connections = [...s.connections.filter((x) => x.id !== id), c];
      for (const a of consent.accounts) {
        const known = s.accounts.find((x) => x.key === a.key);
        const fresh = { name: a.name, iban4: a.iban4, currency: a.currency, connection: id };
        if (known) Object.assign(known, fresh, { error: null, retryAt: 0, tries: 0 });
        else
          s.accounts.push({
            key: a.key,
            ...fresh,
            label,
            // One with no number of its own is a card or a pocket, whose movements the account often says too.
            on: a.iban4 !== null,
            from,
            upTo: null,
            lastCheck: 0,
            error: null,
            whole: true,
            lost: 0,
            slot: 0,
            tries: 0,
            retryAt: 0,
            // As he had it before he disconnected it.
            ...s.left.find((x) => x.key === a.key),
          });
      }
      s.left = s.left.filter((x) => !keys.has(x.key));
      for (const a of s.accounts)
        if (a.connection === id && !keys.has(a.key)) a.error = "no-accounts";
      // A bank whose accounts all went to this consent has nothing left.
      const stays = (x: ConnectionState) => s.accounts.some((a) => a.connection === x.id);
      gone = s.connections.filter((x) => !stays(x));
      s.connections = s.connections.filter(stays);
    });
    const secrets = this.need(account);
    const over = gone.flatMap((x) => secrets.sessions[x.id]?.session ?? []);
    for (const x of gone) {
      delete secrets.sessions[x.id];
      this.o.host.health.drop(account, thing(x).key);
    }
    const old = secrets.sessions[id]?.session;
    secrets.sessions[id] = {
      session: consent.session,
      uids: Object.fromEntries(consent.accounts.map((a) => [a.key, a.uid])),
    };
    this.saveSecrets(account, secrets);
    this.o.host.health.drop(account, thing({ id, bank }).key);
    this.log(
      account,
      `a bank ${had ? "renewed" : "connected"}, ${consent.accounts.length} accounts`,
    );
    if (old && old !== consent.session) over.push(old);
    for (const session of over)
      await this.provider(account, secrets)
        .revoke(session)
        .catch(() => {});
    // One under way goes by the consent from before: its own comes after.
    void (this.busy.get(account) ?? Promise.resolve()).then(() => this.read(account, true));
  }

  /** What he says of one account: how he calls it, whether it is read, and from which day it is entered. */
  setAccount(account: number, key: string, b: Record<string, unknown>): void {
    const store = this.store(account);
    const s = bankState(store);
    const a = s.accounts.find((x) => x.key === key);
    if (!a) throw new BanksError("not-found");
    if (b.label !== undefined) {
      const said = accountLabel(b.label);
      if (!said) throw new BanksError("bad-label");
      const label = knownAccount(store, said) ?? said;
      if (label !== a.label && s.type && bankType(store, s.type))
        relabelLines(store, s.type, key, label);
      a.label = label;
    }
    if (b.from !== undefined) {
      const day = isoToDay(b.from);
      if (day === null || day > todayIn(this.o.tz, this.now())) throw new BanksError("bad-day");
      a.from = dayToIso(day);
    }
    if (b.on !== undefined) a.on = b.on === true;
    saveBankState(store, s);
    if (b.on === true) void this.read(account);
    // Nothing of that bank is read now: whatever failed is no trouble of his.
    const c = s.connections.find((x) => x.id === a.connection);
    if (c && !s.accounts.some((x) => x.connection === c.id && x.on))
      this.o.host.health.drop(account, thing(c).key);
  }

  setAlone(account: number, on: boolean): void {
    this.change(account, (s) => {
      s.alone = on;
    });
    if (!on) return;
    this.enter(account, true);
    this.seen(account);
  }

  /** Which of his collections keeps his movements: from now on. What is entered already stays where it is. */
  setMoney(account: number, type: unknown): void {
    if (typeof type !== "string" || !chooseMoney(this.store(account), type))
      throw new BanksError("not-found");
  }

  /** The lines that wait, into his movements; his is the «Apuntar», `alone` is Boni's own. */
  enter(account: number, alone = false): { created: number; joined: number; run: string } {
    const store = this.store(account);
    const s = bankState(store);
    if (!hasMoney(store)) throw new BanksError("no-money");
    const run = `bancos-${randomUUID()}`;
    if (!s.type || !bankType(store, s.type)) return { created: 0, joined: 0, run };
    const { created, joined } = enterLines(store, s.type, s.accounts, {
      ...this.how(store),
      run,
      alone,
    });
    if (created || joined) this.log(account, `${created} entered and ${joined} joined`);
    if (!alone) this.seen(account);
    return { created, joined, run };
  }
  private how = (store: UserStore) => ({ rules: ruleRows(store) ?? [], today: this.today() });

  settle(account: number, line: string, b: Record<string, unknown>): { run: string } {
    const store = this.store(account);
    const s = bankState(store);
    const say: Say | null =
      typeof b.movement === "string"
        ? { movement: b.movement }
        : b.new === true
          ? { new: true }
          : typeof b.skip === "boolean"
            ? { skip: b.skip }
            : null;
    if (!say || !s.type || !bankType(store, s.type)) throw new BanksError("not-found");
    const run = `bancos-${randomUUID()}`;
    try {
      settleLine(store, s.type, s.accounts, line, say, { ...this.how(store), run });
    } catch (e) {
      throw e instanceof LineError ? new BanksError(e.code) : e;
    }
    this.seen(account);
    return { run };
  }

  /** Takes back what «Apuntar», or a choice of his, did: the lines wait again. */
  undo(account: number, run: unknown, device: string): void {
    if (typeof run !== "string" || !run.startsWith("bancos-")) throw new BanksError("not-found");
    try {
      this.store(account).undoRun(run, { actor: "user", device });
    } catch (e) {
      // He changed one of them since, or it was taken back already.
      throw e instanceof StoreError ? new BanksError("settled") : e;
    }
    this.seen(account);
  }

  /** A bank no longer read: its consent taken back there too, when it answers. What it gave stays. */
  async disconnect(account: number, id: string): Promise<{ revoked: boolean }> {
    const s = bankState(this.store(account));
    const c = s.connections.find((x) => x.id === id);
    if (!c) throw new BanksError("not-found");
    const secrets = this.secrets(account);
    const session = secrets?.sessions[id]?.session;
    let revoked = c.expired || !session;
    if (secrets && session && !revoked)
      revoked = await this.provider(account, secrets)
        .revoke(session)
        .then(() => true)
        .catch((e) => bankCode(e) === "expired");
    const now = this.secrets(account);
    if (now) {
      delete now.sessions[id];
      this.saveSecrets(account, now);
    }
    this.change(account, (x) => {
      const mine = x.accounts.filter((a) => a.connection === id);
      x.left = [
        ...x.left.filter((l) => !mine.some((a) => a.key === l.key)),
        ...mine.map(({ key, label, on, from }) => ({ key, label, on, from })),
      ].slice(-50);
      x.connections = x.connections.filter((y) => y.id !== id);
      x.accounts = x.accounts.filter((a) => a.connection !== id);
    });
    this.o.host.health.drop(account, thing(c).key);
    this.log(account, `a bank disconnected${revoked ? "" : ", its consent not taken back"}`);
    return { revoked };
  }

  /** Everything of the banks but what they gave: each consent taken back, and the key gone. */
  async forget(account: number): Promise<{ revoked: boolean }> {
    let revoked = true;
    for (const c of bankState(this.store(account)).connections)
      revoked = (await this.disconnect(account, c.id)).revoked && revoked;
    this.saveSecrets(account, null);
    this.providers.delete(account);
    return { revoked };
  }

  // ------------------------------------------------------------------ reading

  /** Whether an account is to be read now by itself. */
  private due(a: AccountState, now: number): boolean {
    if (!a.on || now < a.retryAt) return false;
    const last = this.slot(now);
    if (a.slot === last && a.tries >= BANKS.each) return false;
    return a.upTo === null || a.lastCheck < last;
  }
  /** The last of its hours to read at. */
  private slot(now: number): number {
    const today = todayIn(this.o.tz, now);
    const slots = [today - 1, today].flatMap((day) =>
      BANKS.at.map((hm) => {
        const [h, m] = hm.split(":").map(Number) as [number, number];
        return fromLocal(day, h * 60 + m, this.o.tz);
      }),
    );
    return Math.max(...slots.filter((t) => t <= now));
  }

  /** Reads what is due, or everything with `now` (he asked); a second one asked meanwhile is the same one. */
  read(account: number, now = false): Promise<void> {
    const under = this.busy.get(account);
    if (under) return under;
    const job = this.readAll(account, now)
      .catch((e) => this.log(account, `not read (${(e as Error).message.slice(0, 80)})`))
      .finally(() => {
        this.busy.delete(account);
        this.o.host.emit(account, "banks", {});
      });
    this.busy.set(account, job);
    return job;
  }

  private async readAll(account: number, all: boolean): Promise<void> {
    const store = this.store(account);
    let first = false;
    let some = false;
    for (const { id } of bankState(store).connections) {
      // As it is now: he may have renewed or disconnected it while the one before was read.
      const start = bankState(store);
      const c = start.connections.find((x) => x.id === id);
      const secrets = this.secrets(account);
      if (!c || !secrets) continue;
      if (!c.expired && c.validUntil <= this.now()) this.expire(account, c);
      const session = secrets.sessions[c.id];
      if (c.expired || !session) continue;
      const mine = start.accounts.filter(
        (a) =>
          a.connection === c.id &&
          a.on &&
          (all ? a.error !== "rate-limit" || this.now() >= a.retryAt : this.due(a, this.now())),
      );
      let failed: BankCode | null = null;
      let worked = false;
      for (const a of mine) {
        const uid = session.uids[a.key];
        if (!uid) continue;
        const code = await this.readOne(account, secrets, a, { uid, asked: all });
        some = true;
        first ||= code === null && a.upTo === null;
        if (code === null) worked = true;
        // «No more today» is what a bank says when all is well.
        else if (code !== "rate-limit") failed = code;
        if (code === "expired") break;
      }
      // He may have disconnected it, or given it another consent, while it was read.
      if (!this.stands(account, c.id, session.session)) continue;
      if (failed === "expired") this.expire(account, c);
      else if (failed) this.o.host.health.failed(account, thing(c), failed);
      else if (worked) this.o.host.health.works(account, thing(c).key);
    }
    // What came as he connects it, or asks, he sees.
    if (some) this.after(account, first || all);
  }

  private stands = (account: number, id: string, session: string): boolean =>
    this.secrets(account)?.sessions[id]?.session === session;

  private expire(account: number, c: ConnectionState): void {
    c.expired = true;
    this.change(account, (s) => {
      const x = s.connections.find((y) => y.id === c.id);
      if (x) x.expired = true;
    });
    this.o.host.health.failed(account, thing(c), "expired");
  }

  /** One account's new movements into «Banco», a page at a time; why not, when it could not. */
  private async readOne(
    account: number,
    secrets: Secrets,
    a: AccountState,
    o: { uid: string; asked: boolean },
  ): Promise<BankCode | null> {
    const store = this.store(account);
    const today = this.today();
    const day = isoToDay(today) as number;
    const slot = this.slot(this.now());
    // What he asks is not kept from him: the bank says when it gives no more.
    if (!o.asked)
      this.changeAccount(account, a.key, (x) => {
        x.tries = x.slot === slot ? x.tries + 1 : 1;
        x.slot = slot;
      });
    const session = secrets.sessions[a.connection]?.session ?? "";
    let code: BankCode | null = null;
    let added = 0;
    let lost = 0;
    try {
      const type = this.collection(account);
      const upTo = bankState(store).accounts.find((x) => x.key === a.key)?.upTo ?? null;
      const from =
        upTo === null
          ? dayToIso(day - BANKS.back)
          : dayToIso((isoToDay(upTo) as number) - BANKS.again);
      const known = keptRefs(store, type, a.key);
      const pages = this.provider(account, secrets).entries({ key: a.key, uid: o.uid }, from, {
        longest: upTo === null,
      });
      for await (const page of pages) {
        // Disconnected, or turned off, while it was read: nothing more of it is kept.
        const now = bankState(store).accounts.find((x) => x.key === a.key);
        if (!now?.on || now.connection !== a.connection) return null;
        const more = page.entries.some((e) => !known.has(e.ref));
        // Between these and the next page there may be others like them: none is matched until all are here.
        if (more && now.whole)
          this.changeAccount(account, a.key, (x) => {
            x.whole = false;
          });
        added += keepEntries(store, type, now, page.entries, known);
        lost += page.lost;
      }
    } catch (e) {
      code = bankCode(e);
      if (!(e instanceof BankError))
        this.log(account, `a reading broke (${(e as Error).message.slice(0, 80)})`);
    }
    // Renewed or disconnected meanwhile: what the consent from before said of it is nothing now.
    if (code !== null && !this.stands(account, a.connection, session)) return code;
    this.changeAccount(account, a.key, (x) => {
      x.error = code;
      if (code === null) {
        x.whole = true;
        x.lost = lost;
        x.upTo = today;
        x.lastCheck = this.now();
        x.retryAt = 0;
      } else x.retryAt = this.now() + (code === "rate-limit" ? BANKS.limitMs : BANKS.retryMs);
    });
    if (added || lost || code)
      this.log(
        account,
        `${added} new lines${lost ? `, ${lost} not made out` : ""}${code ? ` (${code})` : ""}`,
      );
    return code;
  }

  /**
   * «Banco», back from the trash with its columns if he deleted it. Gone for good, it is made again and each account read
   * from the start; what he had said of its lines went with it, so nothing is entered alone until he says so again.
   */
  private collection(account: number): string {
    const store = this.store(account);
    const { type } = bankState(store);
    const had = type ? mendBankType(store, type) : null;
    if (had) return had.id;
    const made = makeBankType(store, this.now()).id;
    this.change(account, (s) => {
      if (s.type) s.alone = false;
      s.type = made;
      for (const a of s.accounts) a.upTo = null;
    });
    return made;
  }

  /** After a reading: what is in already is tied, and the rest entered alone or told to wait. */
  private after(account: number, sees: boolean): void {
    const store = this.store(account);
    const s = bankState(store);
    if (!s.type || !bankType(store, s.type) || !hasMoney(store)) return;
    try {
      tieKnown(store, s.type, s.accounts);
      if (s.alone) this.enter(account, true);
    } catch (e) {
      this.log(account, `not entered (${(e as Error).message.slice(0, 80)})`);
    }
    if (sees) this.seen(account);
  }

  // ------------------------------------------------------------------ notices

  private plan(store: UserStore, s: BankState): LinesPlan {
    return s.type && bankType(store, s.type)
      ? planLines(store, storedLines(store, s.type), s.accounts)
      : { link: [], join: [], create: [], doubtful: [], repeated: [], called: new Map() };
  }
  /** How many lines wait for him: all of them, or the ones Boni does not enter alone. */
  private waiting(s: BankState, p: LinesPlan): number {
    const his = p.doubtful.length + p.repeated.length;
    return s.alone
      ? his + [...p.join, ...p.create].filter((x) => entersAlone(x.line)).length
      : his + p.join.length + p.create.length;
  }
  /** He has them before him: only more than these are told. */
  private seen(account: number, plan?: LinesPlan): void {
    const store = this.store(account);
    const s = bankState(store);
    const n = this.waiting(s, plan ?? this.plan(store, s));
    if (n !== s.waiting.n)
      this.change(account, (s) => {
        s.waiting = { ...s.waiting, n };
      });
  }

  /** Told in his day: that a consent ends, a week and a day before, whatever he is doing (D-171); and, once a day at most, that more lines wait. */
  private async notices(account: number): Promise<void> {
    const now = this.now();
    const hour = toLocal(now, this.o.tz).minute / 60;
    if (hour < BANKS.hours[0] || hour >= BANKS.hours[1]) return;
    if ((this.noticeAt.get(account) ?? 0) > now) return;
    const store = this.store(account);
    const s = bankState(store);
    const say = async (
      id: string,
      text: string,
      done: (x: BankState) => void,
      how: "must" | null = null,
    ) => {
      const taken = await this.o.host
        .notifyOne(account, text, null, { id, ttl: 12 * 3600 }, undefined, how)
        .catch(() => false);
      if (taken) this.change(account, done);
      else this.noticeAt.set(account, now + NOTICE_RETRY_MS);
      return taken;
    };
    for (const c of s.connections) {
      if (c.expired || c.validUntil <= now) continue;
      const days = todayIn(this.o.tz, c.validUntil) - todayIn(this.o.tz, now);
      const mark = [...BANKS.tell].sort((a, b) => a - b).find((d) => days <= d);
      if (mark === undefined || c.told.some((d) => d <= mark)) continue;
      const text = endsText(c.bank.name, days, languageOf(store));
      const done = (x: BankState) => {
        x.connections.find((y) => y.id === c.id)?.told.push(mark);
      };
      const told = await say(`bank-${c.id}-${mark}`, text, done, "must");
      if (!told) return;
    }
    const today = this.today();
    if (s.waiting.day === today || !s.accounts.some((a) => a.lastCheck > s.waiting.at)) return;
    const n = this.waiting(s, this.plan(store, s));
    const told = n > s.waiting.n;
    if (!told)
      this.change(account, (x) => {
        x.waiting = { ...x.waiting, n, at: now };
      });
    else
      await say(`bank-lines-${today}`, waitText(n, languageOf(store)), (x) => {
        x.waiting = { day: today, n, at: now };
      });
  }

  /** What is due for each account; what it started, for a test to wait for. */
  async tick(accounts: readonly number[]): Promise<void> {
    await Promise.all(
      accounts.map(async (id) => {
        if (!this.o.host.hasData || !this.o.host.hasStore(id)) return;
        try {
          const s = bankState(this.store(id));
          if (!s.connections.length) return;
          const now = this.now();
          const due = s.connections.some(
            (c) =>
              !c.expired &&
              (c.validUntil <= now ||
                s.accounts.some((a) => a.connection === c.id && this.due(a, now))),
          );
          if (due) await this.read(id);
          await this.notices(id);
        } catch (e) {
          this.log(id, `not looked at (${(e as Error).message.slice(0, 80)})`);
        }
      }),
    );
  }

  start(accounts: () => number[], everyMs = 5 * 60_000): void {
    const tick = () => void this.tick(accounts());
    this.timer = setInterval(tick, everyMs);
    this.timer.unref();
    setTimeout(tick, 30_000).unref();
  }

  async close(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await Promise.allSettled(this.busy.values());
  }
}

/** What he calls the bank already among his movements' accounts («revolut»), else the bank's name. */
export function labelFor(store: UserStore, bank: string): string {
  const words = nameKey(bank, "-").split("-");
  const known = accountOptions(store).find((o) => words.includes(nameKey(o.name, "-")));
  return known?.name ?? bank.slice(0, LABEL_MAX);
}
const accountOptions = (store: UserStore) =>
  moneyColumn(store.schema(), moneyIn(store).movements ?? "", "account")?.options ?? [];
/** The account of his movements that is called so, as he writes it. */
const knownAccount = (store: UserStore, said: string) =>
  accountOptions(store).find((o) => nameKey(o.name, "-") === nameKey(said, "-"))?.name;
