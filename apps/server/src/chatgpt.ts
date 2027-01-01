/**
 * The owner's own ChatGPT plan as models of the chat (docs/suscripciones.md, D-185), by «Sign in with ChatGPT»: what OpenAI
 * offers for open-source apps on a machine only their user controls. Unlike Claude's plan (subscription.ts) there is no program
 * beside the server: the sign-in is an OAuth one that this file does, and its tokens are kept sealed with the user's
 * data key, as the keys of «Modelos» are, and never go to a device, a log or a model.
 *
 * The plan is for its subscriber's own use, so who may spend it is decided here and not on the screen: an account that
 * keeps the server (D-125), signed in by itself, its switch on, a personal device, and a message written in the chat. Its models are
 * of no connection of «Modelos» (`chatgpt:…` is no choice `parseChoice` reads), and its provider answers no role but
 * the planner's (packages/agent/src/chatgpt.ts). No other model stands in for it: when OpenAI ends the sign-in, or no longer
 * has the model a conversation chose, its turns say so until he signs in or picks another.
 *
 * Signing in: OpenAI sends the browser back to an address of the computer that runs it (`127.0.0.1`), never to a server, and
 * nothing answers there. The owner copies that address and pastes it in Ajustes: it carries a code of one use, good
 * only with the secret this server kept (PKCE) and for the sign-in this account began (`state`).
 */
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import {
  boundedFetch,
  CHATGPT,
  ChatGptProvider,
  chatGptCode,
  chatGptNamed,
  type ModelProvider,
  ProviderError,
  tokenRefused,
} from "@boni/agent";
import { open, seal, type UserStore } from "@boni/store";

const SWITCH = "models/chatgpt";
const SESSION = "models/chatgpt-session";
/** What this server is called at OpenAI, the same for good: they ask for one per machine, and it says nothing of it. */
const HOST = "models/chatgpt-host";

const ISSUER = "https://auth.openai.com";
const API = "https://api.openai.com/v1";
const SPENDS = "chatgpt.tokens.use.direct";
const SCOPES = `openid profile email offline_access resource.invoke ${SPENDS}`;
/** The client of an app that has not signed anybody in yet: the sign-in gives back one of its own. */
const NEW_CLIENT = "dynamic_agent_client";
/** Where OpenAI sends the browser back. Nobody listens there. */
export const BACK = "http://127.0.0.1:43117/auth/callback";
/** How long a sign-in begun waits for its address. */
const WAIT_MS = 15 * 60_000;
/** A token this near its end is changed before it is used. */
const SPARE_MS = 60_000;
const ASK_MS = 15_000;
/** Longer for a token: one that came and was not waited for is spent all the same. */
const TOKEN_MS = 30_000;
const MODELS_MAX = 20;
const SLUG = /^[a-z0-9][a-z0-9._-]{0,79}$/i;
/** What the refresh says when the sign-in is over: signed out, too old, or used from a copy. */
const OVER = new Set([
  "invalid_grant",
  "invalid_refresh_token",
  "token_expired",
  "refresh_token_expired",
  "refresh_token_invalidated",
  "refresh_token_reused",
]);

interface Session {
  client: string;
  /** Whose it is, as OpenAI says: a renewal never changes it. */
  subject: string;
  email: string;
  access: string;
  refresh: string;
  until: number;
  /** When these tokens came, and since when they may be changed (0: whenever). */
  at: number;
  notBefore: number;
  models: GptModel[];
  /** OpenAI ended it: only signing in again brings it back. */
  over?: true;
}
interface GptModel {
  slug: string;
  name: string;
}
interface Begun {
  state: string;
  nonce: string;
  verifier: string;
  client: string | null;
  at: number;
}
interface Endpoints {
  authorize: string;
  token: string;
  revoke: string | null;
}

/** Why a sign-in was not begun or finished, as the app says it. */
export type SignInNo =
  | "chatgpt-address"
  | "chatgpt-late"
  | "chatgpt-denied"
  | "chatgpt-no-permission"
  | "chatgpt-other"
  | "chatgpt-network"
  | "chatgpt-provider"
  | "chatgpt-already"
  | "chatgpt-refused";

/** A sign-in that did not finish: why, and the code to look it up by, OpenAI's own or what was missing in its answer. */
export interface SignInFailed {
  error: SignInNo;
  code?: string;
}

export interface GptState {
  on: boolean;
  state: "ready" | "signed-out" | "expired" | "network" | "refused" | "empty" | "failed";
  /** The account of ChatGPT it is signed in with. */
  who: string;
}
export interface GptChoice {
  id: string;
  model: string;
  name: string;
}

export interface ChatGptPlanOptions {
  /** Whether an account keeps the server (D-125): OpenAI allows a machine only its user controls. */
  keepsServer: (account: number) => boolean;
  store: (account: number) => UserStore;
  dataKey: (account: number) => Buffer;
  now?: () => number;
  /** Tests only: a stand-in for OpenAI. */
  fetch?: typeof fetch;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const secret = () => randomBytes(32).toString("base64url");
const text = (v: unknown, max: number): string =>
  typeof v === "string" && v.length <= max ? v : "";
/** Words of OpenAI's that a screen shows: one line, with nothing that hides or turns round what is beside it. */
const shown = (v: unknown, max: number): string =>
  text(v, max)
    .replace(/[\p{Cc}\p{Cs}\u200b-\u200f\u2028-\u202e\u2060-\u2069]/gu, "")
    .trim();
const same = (a: string, b: string) => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * Who an ID token is of. It came straight from OpenAI's token address over TLS, which is what vouches for it (OpenID
 * Connect Core, 3.1.3.7, 6), so what is looked at is that it is for this app, this sign-in and now.
 */
function identity(token: unknown, client: string, nonce: string | null, now: number) {
  let p: unknown;
  try {
    p = JSON.parse(Buffer.from(String(token).split(".")[1] ?? "", "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!isObj(p)) return null;
  const { aud, azp, exp } = p;
  const mine = aud === client || (Array.isArray(aud) && aud.includes(client));
  const subject = text(p.sub, 300);
  if (p.iss !== ISSUER || !mine || (azp !== undefined && azp !== client) || !subject) return null;
  if (typeof exp !== "number" || exp * 1000 < now - SPARE_MS) return null;
  if (nonce !== null && p.nonce !== nonce) return null;
  return { subject, email: shown(p.email, 200) };
}

export class ChatGptPlan {
  private o: ChatGptPlanOptions;
  private begun = new Map<number, Begun>();
  /** By the token that is being changed. */
  private renewing = new Map<string, Promise<Session>>();
  /** How many times the account signed out, turned it off or began again: what was under way before is over. */
  private since = new Map<number, number>();
  /** The app a sign-in that failed was given: the next try is the same app's, and asks for his permission again. */
  private tried = new Map<number, string>();
  /** The models that are asked with less (packages/agent/src/chatgpt.ts). */
  private bare = new Set<string>();
  private endpoints: Endpoints | null = null;

  constructor(o: ChatGptPlanOptions) {
    this.o = o;
  }
  private now = () => (this.o.now ?? Date.now)();

  /** The account may have one here (asked each time). One that no longer keeps the server is signed out. */
  has(account: number): boolean {
    const keeps = this.o.keepsServer(account);
    if (!keeps && this.o.store(account).setting(SESSION) !== null)
      this.leave(account).catch(() => {}); // What could not be deleted now is tried the next time it is asked.
    return keeps;
  }
  /** Turned on: signing in does it, and only he turns it off, or signs out. */
  on(account: number): boolean {
    return this.has(account) && this.o.store(account).setting(SWITCH) === "on";
  }
  private past(account: number): number {
    return this.since.get(account) ?? 0;
  }
  private step(account: number): void {
    this.since.set(account, this.past(account) + 1);
  }

  /** What a conversation may be answered with, from this device. */
  choices(account: number, trust: string): GptChoice[] {
    if (trust !== "personal" || !this.on(account)) return [];
    return (this.session(account)?.models ?? []).map((m) => ({
      id: `${CHATGPT}:${m.slug}`,
      model: m.slug,
      name: m.name,
    }));
  }

  /**
   * The planner of a message written now, from this device, in a conversation that has `id`; null: none of these, or it is
   * turned off. Signed out by OpenAI, or with a model it no longer lists, it is still this one, which says so: the
   * account's model would answer without a word, and cost.
   */
  provider(account: number, trust: string, id: string): ModelProvider | null {
    const model = id.startsWith(`${CHATGPT}:`) ? id.slice(CHATGPT.length + 1) : "";
    return trust === "personal" && SLUG.test(model) && this.on(account)
      ? new ChatGptProvider({
          model,
          bare: this.bare,
          // Turned off or signed out while the turn went on: it is not used again.
          token: async (refused) => {
            if (!this.on(account)) throw new ProviderError("plan-gpt-off");
            return (await this.fresh(account, refused)).access;
          },
          ...(this.o.fetch ? { fetch: this.o.fetch } : {}),
        })
      : null;
  }

  // -------------------------------------------------------------- What is kept

  private session(account: number): Session | null {
    const v = this.o.store(account).setting(SESSION);
    if (!v) return null;
    try {
      const s = JSON.parse(
        open(this.o.dataKey(account), Buffer.from(v, "base64"), SESSION).toString("utf8"),
      ) as Session;
      return typeof s.client === "string" && Array.isArray(s.models) ? s : null;
    } catch {
      return null;
    }
  }
  private save(account: number, s: Session | null): void {
    this.o
      .store(account)
      .setSetting(
        SESSION,
        s &&
          seal(this.o.dataKey(account), Buffer.from(JSON.stringify(s), "utf8"), SESSION).toString(
            "base64",
          ),
      );
  }
  /** Changes what is kept only if it is still the sign-in `was`: it may have been left, or made again, meanwhile. */
  private change(account: number, was: Session, to: Partial<Session>): Session | null {
    const s = this.session(account);
    if (!s || s.refresh !== was.refresh || s.client !== was.client) return null;
    const next = { ...s, ...to };
    this.save(account, next);
    return next;
  }
  private hostId(account: number): string {
    const store = this.o.store(account);
    const had = store.setting(HOST);
    if (had) return had;
    const id = `urn:uuid:${randomUUID()}`;
    store.setSetting(HOST, id);
    return id;
  }

  // -------------------------------------------------------------- OpenAI

  private async ask(
    url: string,
    init: RequestInit = {},
    ms = ASK_MS,
  ): Promise<{ status: number; body: unknown }> {
    const res = await boundedFetch(this.o.fetch, 1 << 20)(url, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(ms),
    });
    // Read whole before it is said to be there: cut half way, it is no answer.
    const said = await res.text();
    try {
      return { status: res.status, body: JSON.parse(said) };
    } catch {
      return { status: res.status, body: null };
    }
  }
  private form(url: string, fields: Record<string, string>) {
    const init = {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
      },
      body: new URLSearchParams(fields).toString(),
    };
    return this.ask(url, init, TOKEN_MS);
  }
  /** Where OpenAI signs in, as it publishes it; an address that is not its own is none. */
  private async where(): Promise<Endpoints> {
    if (this.endpoints) return this.endpoints;
    const { body } = await this.ask(`${ISSUER}/.well-known/openid-configuration`);
    const own = (v: unknown) =>
      typeof v === "string" && URL.canParse(v) && new URL(v).origin === ISSUER ? v : null;
    const d = isObj(body) && body.issuer === ISSUER ? body : {};
    const [authorize, token] = [own(d.authorization_endpoint), own(d.token_endpoint)];
    if (!authorize || !token) throw new Error("no endpoints");
    this.endpoints = { authorize, token, revoke: own(d.revocation_endpoint) };
    return this.endpoints;
  }

  /** The session with a token good for a call; `refused`: the token OpenAI did not take, though it was not over. */
  private async fresh(account: number, refused?: string): Promise<Session> {
    const s = this.session(account);
    if (!s || s.over) throw new ProviderError("plan-gpt-signed-out");
    const now = this.now();
    // Refused as soon as it came: it is not the token, and changing it each time would change nothing.
    if (s.access === refused ? now - s.at < SPARE_MS : s.until - SPARE_MS > now) return s;
    if (s.notBefore > now && s.until > now) return s;
    // One renewal at a time: each uses up the one before, and two at once would end the sign-in.
    let going = this.renewing.get(s.refresh);
    if (!going) {
      going = this.renew(account, s).finally(() => this.renewing.delete(s.refresh));
      this.renewing.set(s.refresh, going);
    }
    return going;
  }
  private async renew(account: number, was: Session): Promise<Session> {
    let r: { status: number; body: unknown };
    try {
      const { token } = await this.where();
      r = await this.form(token, {
        grant_type: "refresh_token",
        client_id: was.client,
        refresh_token: was.refresh,
        resource: API,
      });
    } catch {
      throw new ProviderError("plan-gpt-network");
    }
    const b = isObj(r.body) ? r.body : {};
    if (r.status !== 200) {
      const why = isObj(b.error) ? b.error.code : b.error;
      if (typeof why === "string" && OVER.has(why)) {
        this.change(account, was, { over: true, access: "", refresh: "" });
        throw new ProviderError("plan-gpt-signed-out");
      }
      throw new ProviderError(r.status >= 500 ? "plan-gpt-provider" : "plan-gpt-failed");
    }
    const got = this.tokens(b);
    if (!got) throw new ProviderError("plan-gpt-failed");
    // The one used is spent: what came is kept before anything else can fail.
    const next = this.change(account, was, got);
    if (!next) {
      // Signed out meanwhile: what came is not kept, and is not left open there either.
      void this.revoke(was.client, got.refresh);
      throw new ProviderError("plan-gpt-off");
    }
    if (b.id_token !== undefined) {
      // It may be the one of before, no longer in date: whose it is, is all that is asked of it.
      const who = identity(b.id_token, was.client, null, 0);
      if (who?.subject !== was.subject) {
        this.change(account, next, { over: true, access: "", refresh: "" });
        throw new ProviderError("plan-gpt-signed-out");
      }
    }
    return next;
  }
  private tokens(
    b: Record<string, unknown>,
  ): Pick<Session, "access" | "refresh" | "until" | "at" | "notBefore"> | null {
    const access = text(b.access_token, 20_000);
    const refresh = text(b.refresh_token, 20_000);
    const life = b.expires_in;
    if (!access || !refresh || typeof life !== "number" || !(life > 0)) return null;
    if (String(b.token_type).toLowerCase() !== "bearer") return null;
    const first = b.earliest_refresh_at;
    const notBefore = typeof first === "number" ? first * 1000 : Date.parse(text(first, 40));
    const at = this.now();
    return { access, refresh, until: at + life * 1000, at, notBefore: notBefore || 0 };
  }

  /** The models his plan answers with, asked now and kept; else the code of why not. */
  private async look(account: number): Promise<GptModel[]> {
    let s = await this.fresh(account);
    const list = (access: string) =>
      this.ask(`${API}/models`, {
        headers: { authorization: `Bearer ${access}`, accept: "application/json" },
      }).catch(() => {
        throw new ProviderError("plan-gpt-network");
      });
    let r = await list(s.access);
    if (tokenRefused(r.status, r.body)) {
      const was = s.access;
      s = await this.fresh(account, was);
      if (s.access !== was) r = await list(s.access);
    }
    if (r.status !== 200) throw new ProviderError(chatGptCode(r.status, r.body));
    if (!isObj(r.body) || !Array.isArray(r.body.models)) throw new ProviderError("plan-gpt-failed");
    const models = r.body.models
      .filter(isObj)
      .filter((m) => m.visibility === "list" && SLUG.test(text(m.slug, 80)))
      .slice(0, MODELS_MAX)
      .map((m) => ({
        slug: m.slug as string,
        name: shown(m.display_name, 80) || (m.slug as string),
      }));
    this.change(account, s, { models });
    return models;
  }

  // -------------------------------------------------------------- What the owner does in Ajustes

  /** What is known of it here, with nothing asked. */
  kept(account: number): GptState {
    const s = this.session(account);
    return {
      on: this.on(account),
      state: !s ? "signed-out" : s.over ? "expired" : "ready",
      who: s?.email ?? "",
    };
  }

  /** Whether it is signed in and OpenAI takes it, asked now. */
  async state(account: number): Promise<GptState> {
    const said = (state: GptState["state"]): GptState => ({ ...this.kept(account), state });
    if (this.kept(account).state !== "ready") return this.kept(account);
    try {
      return said((await this.look(account)).length ? "ready" : "empty");
    } catch (e) {
      if (this.kept(account).state !== "ready") return this.kept(account);
      const code = (e as { code?: unknown }).code;
      return said(
        code === "plan-gpt-network"
          ? "network"
          : code === "plan-gpt-refused"
            ? "refused"
            : "failed",
      );
    }
  }

  /** On only while it is signed in and OpenAI takes it; off always. Null: done; else why not. */
  async turn(account: number, on: boolean): Promise<string | null> {
    if (!on) this.step(account);
    const now = this.past(account);
    if (on) {
      const { state } = await this.state(account);
      if (state !== "ready") return `chatgpt-${state}`;
      // Turned off from another device while OpenAI was asked: that is the last he said.
      if (this.past(account) !== now) return null;
    }
    this.o.store(account).setSetting(SWITCH, on ? "on" : null);
    return null;
  }

  /** Begins a sign-in: the address of OpenAI to open. The one begun before is over. */
  async begin(account: number): Promise<{ url: string } | SignInNo> {
    const had = this.session(account);
    if (had && !had.over) return "chatgpt-already";
    let authorize: string;
    try {
      authorize = (await this.where()).authorize;
    } catch {
      return "chatgpt-network";
    }
    this.step(account);
    const b: Begun = {
      state: secret(),
      nonce: secret(),
      verifier: secret(),
      // Signed in before and ended by OpenAI, or not finished: the same app, asked again.
      client: had?.client ?? this.tried.get(account) ?? null,
      at: this.now(),
    };
    this.begun.set(account, b);
    // Once: an app OpenAI no longer knows would be asked for again and again.
    this.tried.delete(account);
    const url = new URL(authorize);
    url.search = new URLSearchParams({
      client_id: b.client ?? NEW_CLIENT,
      response_type: "code",
      redirect_uri: BACK,
      scope: SCOPES,
      resource: API,
      state: b.state,
      nonce: b.nonce,
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(b.verifier).digest("base64url"),
      ext_agent_host_id: this.hostId(account),
      ...(b.client ? { prompt: "consent" } : { agent_name_hint: "Boni" }),
      ...(had?.email ? { login_hint: had.email } : {}),
    }).toString();
    return { url: url.toString() };
  }

  /** Ends it with the address the browser was sent back to. Null: signed in, and on; else why not. */
  async finish(account: number, address: string): Promise<SignInFailed | null> {
    const no = (error: SignInNo, code = ""): SignInFailed => ({ error, ...(code && { code }) });
    const b = this.begun.get(account);
    if (!b || this.now() - b.at > WAIT_MS) {
      this.begun.delete(account);
      return no("chatgpt-late");
    }
    const at = address.trim();
    const url = URL.canParse(at) ? new URL(at) : null;
    const q = url?.searchParams;
    const one = (k: string) => (q?.getAll(k).length === 1 ? (q.get(k) as string) : "");
    // Another page's address, or that of another sign-in (somebody else's): this one goes on waiting.
    if (!url || `${url.origin}${url.pathname}` !== BACK || !same(one("state"), b.state))
      return no("chatgpt-address");
    // Its code is good once: whoever comes second finds nothing begun.
    this.begun.delete(account);
    if (q?.has("error"))
      return no("chatgpt-denied", chatGptNamed(null, { error: one("error_code") || one("error") }));
    const client = q?.has("client_id") ? one("client_id") : (b.client ?? "");
    const code = one("code");
    if (!code || !/^[\w-]{1,200}$/.test(client) || client === NEW_CLIENT)
      return no("chatgpt-refused", code ? "client_id" : "code");
    if (b.client && b.client !== client) return no("chatgpt-refused", "client_id");
    const now = this.past(account);
    this.tried.set(account, client);
    let r: { status: number; body: unknown } | null = null;
    try {
      const { token } = await this.where();
      r = await this.form(token, {
        grant_type: "authorization_code",
        client_id: client,
        code,
        code_verifier: b.verifier,
        redirect_uri: BACK,
        resource: API,
      });
    } catch {
      // Said below.
    }
    // Signed out, or begun again, while OpenAI answered: that is the last he said.
    const over = this.past(account) !== now;
    if (!r || r.status >= 500) {
      if (over) return no("chatgpt-late");
      // It may not have got there: the same address can be given again.
      this.begun.set(account, b);
      return r ? no("chatgpt-provider", chatGptNamed(r.status, r.body)) : no("chatgpt-network");
    }
    const got = over ? no("chatgpt-late") : this.signedIn(account, b, client, r);
    if ("error" in got || !this.has(account)) {
      // Nothing it gave is left open there.
      const given = text(isObj(r.body) ? r.body.refresh_token : "", 20_000);
      if (given) void this.revoke(client, given);
      return "error" in got ? got : no("chatgpt-refused");
    }
    this.save(account, got);
    this.tried.delete(account);
    // He has just asked for it: it is on, and the chat offers what OpenAI says his plan has.
    this.o.store(account).setSetting(SWITCH, "on");
    return null;
  }
  /** Who came in with what OpenAI gave for his code; or why it does not do. */
  private signedIn(
    account: number,
    b: Begun,
    client: string,
    r: { status: number; body: unknown },
  ): Session | SignInFailed {
    const body = isObj(r.body) ? r.body : {};
    const got = r.status === 200 ? this.tokens(body) : null;
    const who = identity(body.id_token, client, b.nonce, this.now());
    if (r.status === 200 && !text(body.scope, 2000).split(/\s+/).includes(SPENDS))
      return { error: "chatgpt-no-permission" };
    if (r.status !== 200) return { error: "chatgpt-refused", code: chatGptNamed(r.status, r.body) };
    // It said yes, and what it gave does not do: which part of it.
    if (!got || !who) return { error: "chatgpt-refused", code: got ? "id_token" : "access_token" };
    const had = this.session(account);
    if (had && had.subject !== who.subject) return { error: "chatgpt-other" };
    return { client, ...who, ...got, models: had?.models ?? [] };
  }

  /** Signs out: nothing of it stays here, whatever OpenAI says. False: it may still be open there. */
  async leave(account: number): Promise<boolean> {
    const store = this.o.store(account);
    const s = this.session(account);
    const unread = !s && store.setting(SESSION) !== null;
    this.step(account);
    this.begun.delete(account);
    this.tried.delete(account);
    store.setSetting(SWITCH, null);
    this.save(account, null);
    return s?.refresh ? this.revoke(s.client, s.refresh) : !unread;
  }
  private async revoke(client: string, refresh: string): Promise<boolean> {
    try {
      const { revoke } = await this.where();
      if (!revoke) return false;
      const r = await this.form(revoke, {
        token: refresh,
        token_type_hint: "refresh_token",
        client_id: client,
      });
      return r.status === 200;
    } catch {
      return false;
    }
  }
}
