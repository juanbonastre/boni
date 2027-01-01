// The owner's own ChatGPT plan in the chat (docs/suscripciones.md, D-185), over HTTP with two accounts, a personal and a
// shared device and a stand-in of OpenAI that signs in, changes its tokens and answers as its pages say: who may spend
// the plan, what never does, and where the sign-in may end. No model, no account; every name is invented.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KINDS, type ModelProvider, parseChoice } from "@boni/agent";
import { keepsServer, setKeepsServer, setTrust, wrappedKeysIn } from "@boni/identity";
import { wrappedKeyProvider } from "@boni/store";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { jsBox } from "../../../packages/agent/test/convert.test-util.ts";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { BACK, ChatGptPlan } from "./chatgpt.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { type App, makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import { AccountModels } from "./models.ts";

const PASSWORD = "una contraseña larga de ejemplo";
const ID = "chatgpt:gpt-inventado";
const WHO = "ejemplo.titular@example.org";
const HOUR = 3_600_000;
const reply = (text: string) =>
  JSON.stringify({
    version: 1,
    steps: [{ id: "r", op: "reply", component: "text", data: { template: { lit: text } } }],
  });

/** OpenAI as its pages and its sample describe it: one app per sign-in, a token per hour, each renewal good once. */
class OpenAiStandIn {
  now = 1_790_000_000_000;
  /** What the browser would be sent to: the sign-ins asked for. */
  subject = "user-1";
  scope = "";
  /** What fails, by the address's end: a status with its body, or no network. */
  fails: { at: string; status?: number; body?: object; times?: number }[] = [];
  calls: { url: string; body: string; auth: string }[] = [];
  answers: (() => Response)[] = [];
  models = [
    { slug: "gpt-inventado", display_name: "GPT Inventado", visibility: "list" },
    { slug: "gpt-oculto", display_name: "Oculto", visibility: "hide" },
    { slug: "../raro", display_name: "Raro", visibility: "list" },
  ];
  private codes = new Map<string, URLSearchParams>();
  private live = new Map<string, { client: string; access: string; until: number }>();
  revoked: string[] = [];

  /** The owner says yes in the browser: the address it is sent back to. */
  allow(link: string, o: { client?: string; state?: string } = {}): string {
    const q = new URL(link).searchParams;
    const code = randomUUID();
    this.codes.set(code, q);
    const back = new URL(q.get("redirect_uri") as string);
    back.searchParams.set("code", code);
    back.searchParams.set("state", o.state ?? (q.get("state") as string));
    const given = q.get("client_id") === "dynamic_agent_client" ? `app_${randomUUID()}` : null;
    if (o.client ?? given) back.searchParams.set("client_id", (o.client ?? given) as string);
    return back.toString();
  }
  /** Every token it gave stops being taken, as when the owner takes the app away in ChatGPT. */
  end() {
    this.live.clear();
    this.why = "invalid_grant";
  }
  why = "invalid_grant";
  spoil() {
    for (const s of this.live.values()) s.access = "otro";
  }
  private tokens(client: string, scope: string, nonce?: string | null) {
    const [access, refresh] = [`acceso-${randomUUID()}`, `renueva-${randomUUID()}`];
    this.live.set(refresh, { client, access, until: this.now + HOUR });
    const claims = {
      iss: "https://auth.openai.com",
      aud: client,
      sub: this.subject,
      email: WHO,
      exp: this.now / 1000 + 3600,
      iat: this.now / 1000,
      ...(nonce ? { nonce } : {}),
    };
    const part = (x: object) => Buffer.from(JSON.stringify(x)).toString("base64url");
    return {
      access_token: access,
      refresh_token: refresh,
      token_type: "Bearer",
      expires_in: 3600,
      scope: this.scope || scope,
      id_token: `${part({ alg: "RS256" })}.${part(claims)}.firma`,
    };
  }
  fetch = (async (input: string, init: RequestInit = {}) => {
    const url = String(input);
    const body = String(init.body ?? "");
    const auth = new Headers(init.headers).get("authorization") ?? "";
    this.calls.push({ url, body, auth });
    const json = (status: number, b: object) => new Response(JSON.stringify(b), { status });
    const f = this.fails.find((x) => url.endsWith(x.at) && x.times !== 0);
    if (f) {
      if (f.times) f.times--;
      if (!f.status) throw new TypeError("fetch failed");
      return json(f.status, f.body ?? {});
    }
    const q = new URLSearchParams(body);
    if (url === "https://auth.openai.com/.well-known/openid-configuration")
      return json(200, {
        issuer: "https://auth.openai.com",
        authorization_endpoint: "https://auth.openai.com/api/accounts/authorize",
        token_endpoint: "https://auth.openai.com/api/accounts/oauth/token",
        revocation_endpoint: "https://auth.openai.com/api/accounts/oauth/revoke",
      });
    if (url.endsWith("/oauth/token") && q.get("grant_type") === "authorization_code") {
      const asked = this.codes.get(q.get("code") ?? "");
      this.codes.delete(q.get("code") ?? "");
      const proof = createHash("sha256")
        .update(q.get("code_verifier") ?? "")
        .digest("base64url");
      if (
        !asked ||
        proof !== asked.get("code_challenge") ||
        q.get("redirect_uri") !== asked.get("redirect_uri")
      )
        return json(400, { error: "invalid_grant" });
      return json(
        200,
        this.tokens(q.get("client_id") as string, asked.get("scope") ?? "", asked.get("nonce")),
      );
    }
    if (url.endsWith("/oauth/token")) {
      const had = this.live.get(q.get("refresh_token") ?? "");
      if (!had || had.client !== q.get("client_id")) return json(400, { error: this.why });
      this.live.delete(q.get("refresh_token") as string);
      return json(200, this.tokens(had.client, "x"));
    }
    if (url.endsWith("/oauth/revoke")) {
      this.revoked.push(q.get("token") as string);
      this.live.delete(q.get("token") as string);
      return json(200, {});
    }
    const good = [...this.live.values()].some(
      (s) => auth === `Bearer ${s.access}` && s.until > this.now,
    );
    if (!good) return json(401, { error: { code: "invalid_token" } });
    if (url === "https://api.openai.com/v1/models") return json(200, { models: this.models });
    if (url === "https://api.openai.com/v1/responses") return (this.answers.shift() ?? said)();
    throw new Error(`unexpected ${url}`);
  }) as unknown as typeof fetch;
  turns = () => this.calls.filter((c) => c.url.endsWith("/responses"));
  renewals = () => this.calls.filter((c) => c.body.includes("grant_type=refresh_token"));
}
const events = (...es: object[]) =>
  new Response(es.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""), { status: 200 });
const done = {
  type: "response.completed",
  response: { model: "gpt-inventado", usage: { input_tokens: 9000, output_tokens: 120 } },
};
const said = () =>
  events({ type: "response.output_text.delta", delta: reply("Contesta tu plan") }, done);

let dir: string;
let db: Db;
let app: App;
let host: AgentHost;
let models: AccountModels;
let gpt: ChatGptPlan;
let base: string;
let server: Server;
const key = randomBytes(32);
const openai = new OpenAiStandIn();
/** The calls to the models of «Modelos», by role. */
const others: string[] = [];

async function login(user: string, device: string) {
  const r = await fetch(`${base}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user, password: PASSWORD, device }),
  });
  return ((await r.json()) as { token: string }).token;
}
async function api(token: string, method: string, path: string, body?: unknown) {
  const r = await fetch(`${base}/api/agent/${path}`, {
    method,
    headers: { authorization: `Bearer ${token}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, body: (await r.json()) as Record<string, never> };
}
let mine: string;
let shared: string;
let other: string;
const begin = async (token = mine) =>
  (await api(token, "POST", "models/chatgpt/begin", {})).body.url as unknown as string;
const finish = (address: string, token = mine) =>
  api(token, "POST", "models/chatgpt/finish", { address });
const signIn = async () => expect((await finish(openai.allow(await begin()))).status).toBe(200);
/** A conversation that has the plan's model chosen. */
async function chat(token = mine, model = ID) {
  const made = await api(token, "POST", "conversations", {});
  const { id } = made.body.conversation as unknown as { id: string };
  const put = await api(token, "PUT", `conversations/${id}`, { model });
  return { id, status: put.status };
}
const say = (token: string, conversation: string, text = "¿qué tengo hoy?") =>
  api(token, "POST", "turn", { text, conversation });
const offered = async (token = mine) =>
  (await api(token, "GET", "models/choices?kind=agent")).body.chat as unknown as unknown[];

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-chatgpt-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "elena", PASSWORD);
  addUser(db, "otra", PASSWORD);
  const model = (role: string): ModelProvider => ({
    id: "anthropic",
    privacy: "external-api",
    complete: async (req) => {
      others.push(`${role}:${req.role}`);
      return {
        json: JSON.parse(reply("Contesta el de la cuenta")),
        usage: { input: 1, output: 1, cost: 0.01 },
        model: "de-la-cuenta",
      };
    },
  });
  host = new AgentHost({
    dataDir: dir,
    providers: { planner: model("planner"), reader: model("reader") },
  });
  host.turnBox = jsBox();
  gpt = new ChatGptPlan({
    keepsServer: (account) => keepsServer(db, account),
    store: (account) => host.store(account),
    dataKey: (account) => wrappedKeyProvider(key, wrappedKeysIn(db)).dataKey(String(account)),
    now: () => openai.now,
    fetch: openai.fetch,
  });
  models = new AccountModels({
    db,
    key,
    host,
    defaults: {
      planner: { connection: "anthropic", model: "claude-opus-5-5" },
      reader: { connection: "anthropic", model: "claude-haiku-4-5" },
    },
    serverKeys: { anthropic: "clave-inventada-0001" },
    makeProvider: (v) => model(v.role),
    chatgpt: gpt,
  });
  host.models = models;
  host.providersFor = (a) => models.providers(a);
  host.plannerChoices = (a, trust) => models.plannerChoices(a, trust);
  host.plannerFor = (a, id, trust) => models.plannerProvider(a, id, trust);
  app = makeApp({
    db,
    key,
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
    agent: host,
  });
  server = serve(app, "tailnet");
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  mine = await login("elena", "portatil-ejemplo");
  shared = await login("elena", "tele-ejemplo");
  other = await login("otra", "portatil-otra");
  const tv = db.prepare("SELECT id FROM devices WHERE name = 'tele-ejemplo'").get() as {
    id: string;
  };
  setTrust(db, tv.id, "shared", { admin: true });
  // The stand-in writes plans, not the tools of a turn as a loop: that one is the wire's test and the next block's.
  models.setLooks(1, false);
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});
/** What `does` while OpenAI answers the call whose body has `mark`: before its answer gets here. */
async function during(mark: string, does: () => unknown, then: () => Promise<unknown>) {
  const o = (gpt as unknown as { o: { fetch: typeof fetch } }).o;
  o.fetch = (async (u: string, i: RequestInit = {}) => {
    const r = await openai.fetch(u, i);
    if (`${u} ${i.body}`.includes(mark)) await does();
    return r;
  }) as unknown as typeof fetch;
  try {
    return await then();
  } finally {
    o.fetch = openai.fetch;
  }
}
const kept = (account = 1) => host.store(account).setting("models/chatgpt-session");
/** What nobody waits for (telling OpenAI that something is over) has got there. */
const told = (n: number) => expect.poll(() => openai.revoked.length).toBe(n);

beforeEach(async () => {
  openai.fails = [];
  await api(mine, "POST", "models/chatgpt/leave", {});
  openai.end();
  openai.subject = "user-1";
  openai.scope = "";
  openai.answers = [];
  openai.revoked = [];
  openai.calls = [];
  others.length = 0;
});

describe("D-185 · signing in", () => {
  it("is off and offers nothing until the owner signs in; then it is on, and the chat has the models OpenAI lists", async () => {
    const none = { on: false, state: "signed-out", who: "" };
    expect((await api(mine, "GET", "models/chatgpt")).body).toEqual(none);
    expect(await offered()).toEqual([]);
    expect((await chat()).status).toBe(400);
    expect((await api(mine, "PUT", "models/chatgpt", { on: true })).body).toEqual({
      error: "chatgpt-signed-out",
    });
    // Nothing of it is asked of OpenAI before he begins.
    expect(openai.calls).toEqual([]);
    const link = new URL(await begin());
    expect(link.origin + link.pathname).toBe("https://auth.openai.com/api/accounts/authorize");
    const q = Object.fromEntries(link.searchParams);
    expect(q).toMatchObject({
      client_id: "dynamic_agent_client",
      response_type: "code",
      redirect_uri: BACK,
      resource: "https://api.openai.com/v1",
      code_challenge_method: "S256",
      agent_name_hint: "Boni",
      ext_agent_host_id: expect.stringMatching(/^urn:uuid:[0-9a-f-]{36}$/),
    });
    expect(q.scope?.split(" ")).toContain("chatgpt.tokens.use.direct");
    expect((await finish(`  ${openai.allow(link.toString())}\n`)).body).toEqual({
      on: true,
      state: "ready",
      who: WHO,
    });
    expect(await offered()).toEqual([{ id: ID, model: "gpt-inventado", name: "GPT Inventado" }]);
    expect((await chat()).status).toBe(200);
  });

  it("what it signs in with stays in the server, sealed: no answer, setting or file has it in the clear", async () => {
    const link = await begin();
    const address = openai.allow(link);
    const answers = [
      await finish(address),
      await api(mine, "GET", "models/chatgpt"),
      await api(mine, "GET", "models"),
    ];
    expect(JSON.stringify(answers)).not.toMatch(/acceso-|renueva-|app_/);
    const store = host.store(1);
    const kept = store.setting("models/chatgpt-session") as string;
    expect(kept).not.toMatch(/acceso-|renueva-|example/);
    expect(Buffer.from(kept, "base64").toString("latin1")).not.toMatch(/acceso-|renueva-|example/);
  });

  it("an address of another page, of another sign-in or already used does not sign in, and the one begun goes on", async () => {
    const link = await begin();
    const good = openai.allow(link);
    for (const address of [
      "",
      "hola",
      "https://chatgpt.com/",
      good.replace("127.0.0.1", "ejemplo.example"),
      // Somebody else's sign-in, sent to him to paste: it would leave him in the other's account.
      openai.allow(link, { state: randomBytes(32).toString("base64url") }),
      `${good}&state=otro`,
      link,
    ])
      expect((await finish(address)).body).toEqual({ error: "chatgpt-address" });
    expect((await finish(good)).status).toBe(200);
    expect((await finish(good)).body).toEqual({ error: "chatgpt-late" });
    expect((await api(mine, "POST", "models/chatgpt/finish", { address: 1 })).status).toBe(400);
    expect((await finish("x".repeat(8001))).status).toBe(400);
  });

  it("says no in ChatGPT, comes late, begins again or gives no permission to use the plan: each is said, and nobody is signed in", async () => {
    const denied = new URL(openai.allow(await begin()));
    denied.searchParams.delete("code");
    denied.searchParams.set("error", "access_denied");
    expect((await finish(denied.toString())).body).toEqual({
      error: "chatgpt-denied",
      code: "access_denied",
    });
    const old = openai.allow(await begin());
    const newer = await begin();
    expect((await finish(old)).body).toEqual({ error: "chatgpt-address" });
    openai.now += 16 * 60_000;
    expect((await finish(openai.allow(newer))).body).toEqual({ error: "chatgpt-late" });
    openai.scope = "openid profile email";
    expect((await finish(openai.allow(await begin()))).body).toEqual({
      error: "chatgpt-no-permission",
    });
    openai.scope = "";
    expect((await finish(openai.allow(await begin(), { client: "a b" }))).body).toEqual({
      error: "chatgpt-refused",
      code: "client_id",
    });
    // OpenAI's own name of its error is told, to look it up by; never its words, which may carry what was sent.
    const words = { error: { code: "plan_not_eligible", message: "code 123 of the owner" } };
    for (const [status, body, code] of [
      [400, { error: "invalid_grant", error_description: "no" }, "invalid_grant (400)"],
      [403, words, "plan_not_eligible (403)"],
      [400, { error: "The code 123 is not good" }, "HTTP 400"],
      [200, { ...words, scope: "chatgpt.tokens.use.direct" }, "access_token"],
    ] as const) {
      openai.fails = [{ at: "/oauth/token", status, body }];
      const no = await finish(openai.allow(await begin()));
      expect([no.status, no.body]).toEqual([409, { error: "chatgpt-refused", code }]);
    }
    openai.fails = [];
    expect((await api(mine, "GET", "models/chatgpt")).body).toMatchObject({ state: "signed-out" });
  });

  it("with no network it says so, and the same address can be given again", async () => {
    const address = openai.allow(await begin());
    openai.fails = [{ at: "/oauth/token" }];
    expect((await finish(address)).body).toEqual({ error: "chatgpt-network" });
    openai.fails = [{ at: "/oauth/token", status: 503 }];
    expect((await finish(address)).body).toEqual({
      error: "chatgpt-provider",
      code: "HTTP 503",
    });
    openai.fails = [];
    expect((await finish(address)).body).toMatchObject({ on: true, state: "ready" });
  });

  it("what OpenAI gives and is not kept is not left open there; a try that fails goes on as the same app, once", async () => {
    openai.scope = "openid";
    await finish(openai.allow(await begin()));
    await told(1);
    openai.scope = "";
    const client = async () => {
      const q = new URL(await begin()).searchParams;
      return [q.get("client_id")?.slice(0, 4), q.get("prompt")];
    };
    expect(await client()).toEqual(["app_", "consent"]);
    expect(await client()).toEqual(["dyna", null]);
  });

  it("signed out, or begun again, while his sign-in is being finished: that is the last he said, and nothing is left open", async () => {
    const first = openai.allow(await begin());
    const r = await during(
      "authorization_code",
      () => gpt.leave(1),
      () => finish(first),
    );
    expect((r as { body: unknown }).body).toEqual({ error: "chatgpt-late" });
    expect(kept()).toBeNull();
    expect(await offered()).toEqual([]);
    await told(1);
    const second = openai.allow(await begin());
    let newer = "";
    const again = await during(
      "authorization_code",
      async () => {
        newer = await begin();
      },
      () => finish(second),
    );
    expect((again as { body: unknown }).body).toEqual({ error: "chatgpt-late" });
    expect((await finish(openai.allow(newer))).status).toBe(200);
  });

  it("signed in, another sign-in is not begun over it", async () => {
    await signIn();
    expect((await api(mine, "POST", "models/chatgpt/begin", {})).body).toEqual({
      error: "chatgpt-already",
    });
  });

  it("a model's name shows nothing hidden or turned round", async () => {
    const was = openai.models;
    openai.models = [
      { slug: "gpt-inventado", display_name: "GPT\u202e odat\u200bnevni\n", visibility: "list" },
    ];
    try {
      await signIn();
      expect(await offered()).toMatchObject([{ name: "GPT odatnevni" }]);
    } finally {
      openai.models = was;
    }
  });

  it("signed out, nothing of it is left here and OpenAI is told; what cannot be told is said", async () => {
    await signIn();
    const c = await chat();
    expect((await api(mine, "POST", "models/chatgpt/leave", {})).body).toEqual({
      on: false,
      state: "signed-out",
      who: "",
      closed: true,
    });
    expect(openai.revoked).toHaveLength(1);
    expect(host.store(1).setting("models/chatgpt-session")).toBeNull();
    expect(JSON.stringify((await say(mine, c.id)).body)).toContain("Contesta el de la cuenta");
    await signIn();
    openai.fails = [{ at: "/oauth/revoke" }];
    const halfLeft = { state: "signed-out", closed: false };
    expect((await api(mine, "POST", "models/chatgpt/leave", {})).body).toMatchObject(halfLeft);
    expect(kept()).toBeNull();
    // Kept but no longer readable (another key): there is nothing to tell OpenAI with.
    host.store(1).setSetting("models/chatgpt-session", "AAAA");
    expect((await api(mine, "POST", "models/chatgpt/leave", {})).body).toMatchObject(halfLeft);
    expect(kept()).toBeNull();
  });
});

describe("D-185 · its tokens", () => {
  it("one near its end is changed before it is used, once though two turns ask at once, and the change is kept", async () => {
    await signIn();
    const [a, b] = [await chat(), await chat()];
    openai.now += HOUR;
    const r = await Promise.all([say(mine, a.id), say(mine, b.id)]);
    expect(r.map((x) => JSON.stringify(x.body).includes("Contesta tu plan"))).toEqual([true, true]);
    expect(openai.renewals()).toHaveLength(1);
    openai.now += HOUR;
    expect(JSON.stringify((await say(mine, a.id)).body)).toContain("Contesta tu plan");
    expect(openai.renewals()).toHaveLength(2);
  });

  it("one OpenAI refuses before its time is changed and the turn goes on", async () => {
    await signIn();
    const c = await chat();
    openai.now += 2 * 60_000;
    openai.spoil();
    expect(JSON.stringify((await say(mine, c.id)).body)).toContain("Contesta tu plan");
    expect(openai.renewals()).toHaveLength(1);
  });

  it("one refused as soon as it was made is not changed again and again: it is the plan that is not taken", async () => {
    await signIn();
    const c = await chat();
    openai.fails = [{ at: "/responses", status: 401, body: { error: { code: "invalid_token" } } }];
    openai.now += 2 * 60_000;
    for (const turns of [2, 3]) {
      expect(JSON.stringify((await say(mine, c.id)).body)).toContain("model-plan-gpt-refused");
      expect([openai.turns().length, openai.renewals().length]).toEqual([turns, 1]);
    }
    expect((await api(mine, "GET", "models/chatgpt")).body).toMatchObject({ state: "ready" });
  });

  it.each(["invalid_grant", "refresh_token_reused"])(
    "ended by OpenAI (%s), every message after says so and none goes to the model that costs, until he signs out",
    async (why) => {
      await signIn();
      const c = await chat();
      openai.end();
      openai.why = why;
      openai.now += 2 * 60_000;
      for (let i = 0; i < 2; i++)
        expect(JSON.stringify((await say(mine, c.id)).body)).toContain("model-plan-gpt-signed-out");
      expect(others).toEqual([]);
      expect(await offered()).toHaveLength(1);
      await api(mine, "POST", "models/chatgpt/leave", {});
      expect(JSON.stringify((await say(mine, c.id)).body)).toContain("Contesta el de la cuenta");
    },
  );

  it("taken away in ChatGPT, it is not asked again, and signing in again is the same app's", async () => {
    await signIn();
    openai.end();
    openai.now += 2 * 60_000;
    const over = { on: true, state: "expired", who: WHO };
    for (let i = 0; i < 2; i++)
      expect((await api(mine, "GET", "models/chatgpt")).body).toEqual(over);
    expect(openai.renewals()).toHaveLength(1);
    const link = await begin();
    expect(new URL(link).searchParams.get("client_id")).toMatch(/^app_/);
    // With another account of ChatGPT: it is not changed for him.
    openai.subject = "user-2";
    expect((await finish(openai.allow(link))).body).toEqual({ error: "chatgpt-other" });
    openai.subject = "user-1";
    expect((await finish(openai.allow(await begin()))).body).toMatchObject({ on: true });
  });

  it("no network while it is changed keeps the sign-in for the next time", async () => {
    await signIn();
    const c = await chat();
    openai.now += HOUR;
    openai.fails = [{ at: "/oauth/token" }];
    expect(JSON.stringify((await say(mine, c.id)).body)).toContain("model-plan-gpt-network");
    expect((await api(mine, "GET", "models/chatgpt")).body).toMatchObject({
      on: true,
      state: "network",
    });
    openai.fails = [];
    expect(JSON.stringify((await say(mine, c.id)).body)).toContain("Contesta tu plan");
  });

  it("signed out while it is changed, what comes is not kept, nor left open there", async () => {
    await signIn();
    const p = models.plannerProvider(1, ID, "personal") as ModelProvider;
    openai.now += HOUR;
    const req = { role: "planner" as const, system: "s", input: {}, schema: {}, maxTokens: 10 };
    await during(
      "grant_type=refresh_token",
      () => gpt.leave(1),
      () => expect(p.complete(req)).rejects.toMatchObject({ code: "plan-gpt-off" }),
    );
    expect(kept()).toBeNull();
    expect(openai.turns()).toEqual([]);
    // The one it had, and the one that came.
    await told(2);
  });
});

describe("D-185 · only a message written in the chat, by its owner, spends the plan", () => {
  it("answers the turn and counts as no money", async () => {
    await signIn();
    const c = await chat();
    expect(JSON.stringify((await say(mine, c.id)).body)).toContain("Contesta tu plan");
    expect(openai.turns()).toHaveLength(1);
    expect(others).toEqual([]);
    const row = models.spending(1).rows.find((x) => x.provider === "chatgpt");
    expect(row).toMatchObject({ role: "planner", model: "gpt-inventado", eur: 0, unpriced: 0 });
  });

  it("the chat that looks before it answers (D-176) goes with it, tools and all", async () => {
    await signIn();
    const c = await chat();
    models.setLooks(1, true);
    try {
      openai.answers = [
        () => events({ type: "response.output_text.delta", delta: "No tienes nada." }, done),
      ];
      expect(JSON.stringify((await say(mine, c.id)).body)).toContain("No tienes nada.");
      const body = JSON.parse(openai.turns()[0]?.body ?? "{}") as { tools: unknown[] };
      expect(body.tools.length).toBeGreaterThan(5);
    } finally {
      models.setLooks(1, false);
    }
  });

  it("no account that does not keep the server, not even signed in before: it is told of none and can begin none", async () => {
    expect((await api(mine, "GET", "models")).body.chatgpt).toBe(true);
    expect((await api(other, "GET", "models")).body.chatgpt).toBe(false);
    for (const [method, path, body] of [
      ["GET", "models/chatgpt", undefined],
      ["PUT", "models/chatgpt", { on: true }],
      ["POST", "models/chatgpt/begin", {}],
      ["POST", "models/chatgpt/finish", { address: BACK }],
      ["POST", "models/chatgpt/leave", {}],
    ] as const)
      expect((await api(other, method, path, body)).status).toBe(404);
    await signIn();
    expect(await offered(other)).toEqual([]);
    expect((await chat(other)).status).toBe(400);
    const c = await chat();
    openai.calls = [];
    setKeepsServer(db, "otra", true);
    setKeepsServer(db, "elena", false);
    try {
      expect(await offered()).toEqual([]);
      expect(JSON.stringify((await say(mine, c.id)).body)).not.toContain("Contesta tu plan");
      // Who keeps it now has a plan of its own to sign in with, never this one.
      expect((await api(other, "GET", "models/chatgpt")).body).toMatchObject({
        state: "signed-out",
        who: "",
      });
      // His sign-in does not wait for him to keep it again: it is closed here and there.
      expect(kept()).toBeNull();
      await told(1);
      expect(openai.calls.every((x) => x.url.endsWith("/oauth/revoke"))).toBe(true);
    } finally {
      setKeepsServer(db, "elena", true);
      setKeepsServer(db, "otra", false);
    }
  });

  it("one account's sign-in is not finished by another's", async () => {
    setKeepsServer(db, "otra", true);
    try {
      const address = openai.allow(await begin());
      expect((await finish(address, other)).body).toEqual({ error: "chatgpt-late" });
      await begin(other);
      expect((await finish(address, other)).body).toEqual({ error: "chatgpt-address" });
      expect((await finish(address)).status).toBe(200);
      expect((await api(other, "GET", "models/chatgpt")).body).toMatchObject({ who: "" });
    } finally {
      await api(other, "POST", "models/chatgpt/leave", {});
      setKeepsServer(db, "otra", false);
    }
  });

  it("no shared device, though the conversation has it chosen: it answers with the account's model", async () => {
    await signIn();
    const c = await chat();
    openai.calls = [];
    expect((await api(shared, "GET", "models")).body.chatgpt).toBe(false);
    expect((await api(shared, "GET", "models/chatgpt")).status).toBe(404);
    for (const path of ["begin", "finish", "leave"])
      expect((await api(shared, "POST", `models/chatgpt/${path}`, {})).status).toBe(403);
    expect(await offered(shared)).toEqual([]);
    expect(JSON.stringify((await say(shared, c.id)).body)).toContain("Contesta el de la cuenta");
    expect(openai.calls).toEqual([]);
  });

  it("nothing Boni does by itself: no step, tag, row «De la cuenta», evaluation, list or role takes its id", async () => {
    await signIn();
    openai.calls = [];
    expect(parseChoice(ID)).toBeNull();
    for (const kind of KINDS) {
      expect(models.stepProvider(1, kind, ID)).toEqual({ refused: "no-model" });
      expect(models.setAccountRow(1, kind, ID)).not.toBe("done");
      expect(JSON.stringify(models.choices(1, kind))).not.toContain("chatgpt");
    }
    expect(models.evaluateModel(1, ID)).not.toBe("started");
    const add = { connection: "chatgpt", model: "gpt-inventado" };
    expect((await api(mine, "POST", "models/list", add)).status).toBe(400);
    expect((await api(mine, "PUT", "models/roles/planner", add)).status).toBe(400);
    const p = models.providers(1);
    expect([p?.planner.id, p?.reader.id]).not.toContain("chatgpt");
    expect(openai.calls).toEqual([]);
  });

  it("turned off, in the middle of a turn too, it is not used again, and the sign-in stays", async () => {
    await signIn();
    const c = await chat();
    // Its first answer is no plan, so the turn asks again: by then it is off.
    openai.answers = [
      () => {
        host.store(1).setSetting("models/chatgpt", null);
        return events({ type: "response.output_text.delta", delta: "No puedo." }, done);
      },
    ];
    expect(JSON.stringify((await say(mine, c.id)).body)).toContain("model-plan-gpt-off");
    expect([openai.turns().length, others]).toEqual([1, []]);
    expect(JSON.stringify((await say(mine, c.id)).body)).toContain("Contesta el de la cuenta");
    expect((await api(mine, "PUT", "models/chatgpt", { on: true })).body).toMatchObject({
      on: true,
      state: "ready",
    });
  });

  it("turned off from another device while it is being turned on: that is the last he said, and OpenAI is not asked to do it", async () => {
    await signIn();
    await api(mine, "PUT", "models/chatgpt", { on: false });
    openai.calls = [];
    await during(
      "/v1/models",
      () => gpt.turn(1, false),
      () => api(mine, "PUT", "models/chatgpt", { on: true }),
    );
    expect(gpt.on(1)).toBe(false);
    expect(openai.calls).toHaveLength(1);
  });

  it("a model OpenAI no longer has is said, and no other answers in its place", async () => {
    await signIn();
    const c = await chat();
    openai.fails = [
      { at: "/responses", status: 404, body: { error: { code: "model_not_found" } } },
    ];
    const was = openai.models;
    openai.models = [{ slug: "gpt-otro", display_name: "Otro", visibility: "list" }];
    try {
      await api(mine, "GET", "models/chatgpt");
      expect(JSON.stringify((await say(mine, c.id)).body)).toContain("model-no-model");
      expect(others).toEqual([]);
    } finally {
      openai.models = was;
    }
  });

  it("at its limit the turn says so, and no other model answers in its place", async () => {
    await signIn();
    const c = await chat();
    openai.fails = [
      {
        at: "/responses",
        status: 429,
        body: { error: { code: "subscription_sharing_usage_limit_exceeded" } },
      },
    ];
    expect(JSON.stringify((await say(mine, c.id)).body)).toContain("model-plan-gpt-limit");
    expect([openai.turns().length, others]).toEqual([1, []]);
  });

  it.each([
    [403, { error: { code: "subscription_sharing_user_not_eligible" } }, "refused"],
    [500, {}, "failed"],
    [200, { models: [] }, "empty"],
    [200, { data: [] }, "failed"],
  ])(
    "what OpenAI says of it now (%s %j) is «%s», and it is not turned on so",
    async (status, body, state) => {
      await signIn();
      await api(mine, "PUT", "models/chatgpt", { on: false });
      openai.fails = [{ at: "/models", status, body }];
      expect((await api(mine, "GET", "models/chatgpt")).body).toMatchObject({ on: false, state });
      expect((await api(mine, "PUT", "models/chatgpt", { on: true })).body).toEqual({
        error: `chatgpt-${state}`,
      });
      expect((await api(mine, "PUT", "models/chatgpt", { on: 1 })).status).toBe(400);
    },
  );
});

it("D-185 · the tokens go to OpenAI's two addresses and to no other, whatever it publishes", async () => {
  const two = new ChatGptPlan({
    keepsServer: () => true,
    store: (a) => host.store(a),
    dataKey: () => key,
    fetch: (async () =>
      new Response(
        JSON.stringify({
          issuer: "https://auth.openai.com",
          authorization_endpoint: "https://ejemplo.example/authorize",
          token_endpoint: "https://ejemplo.example/token",
        }),
      )) as unknown as typeof fetch,
  });
  expect(await two.begin(1)).toBe("chatgpt-network");
  await signIn();
  await say(mine, (await chat()).id);
  for (const c of openai.calls.filter((x) => /acceso-|renueva-/.test(x.auth + x.body)))
    expect(c.url).toMatch(/^https:\/\/(?:auth|api)\.openai\.com\//);
  expect(readFileSync(new URL("./chatgpt.ts", import.meta.url), "utf8")).not.toMatch(/console\./);
});
