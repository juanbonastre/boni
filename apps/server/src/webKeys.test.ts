import { randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Automation, type ParamValue, type WebPart, webPrint } from "@boni/automations";
import { WEB_KEYS, type WebKeyInfo } from "@boni/entities";
import { readZip } from "@boni/export";
import { issueSession, setTrust } from "@boni/identity";
import { type WebAnswer, WebError, type WebKeyHeader } from "@boni/net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { exportPackage, type PackageMade } from "./automations/packageExport.ts";
import {
  CREATE,
  cite,
  made,
  OWNER,
  ok,
  ran,
  SCHEDULE,
  type StepSpec,
  scheduler,
  seeded,
} from "./automations/run.test-util.ts";
import { runsOf, runView } from "./automations/runs.ts";
import { duplicateAutomation, testAutomation } from "./automations/service.ts";
import { setWebTools, type WebConnection } from "./automations/web.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { type App, makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";

/**
 * The keys of webs over HTTP and in a run (docs/internet.md §12, D-183), with an invented service and an invented key:
 * who may write one, where it goes, and that it is found nowhere else. No test reaches a site (`setWebTools`).
 */
const PASSWORD = "una contraseña larga de ejemplo";
const SECRET = "clave+inventada/2026==";
const SITE = "api.contador.example";
const ADDRESS: WebPart[] = [`https://${SITE}/consumo`];

let dir: string;
let db: Db;
let app: App;
let host: AgentHost;
let server: Server;
let base: string;
let token: string;
let shared: string;
let mcp: string;

const call = async (method: string, path: string, body?: unknown, by = token) => {
  const r = await fetch(`${base}${path}`, {
    method,
    headers: { authorization: `Bearer ${by}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await r.text();
  return { status: r.status, text, json: JSON.parse(text || "null") };
};
const keyPath = (id: string) => `/api/agent/webs/keys/${id}`;
const KEY_ID = "k_01jcontador000000000001";
const KEY = { name: "Contador", site: SITE, bearer: true, key: SECRET };

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-web-keys-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "elena", PASSWORD);
  addUser(db, "marta", PASSWORD);
  host = new AgentHost({ dataDir: dir, providers: null });
  app = makeApp({
    db,
    key: randomBytes(32),
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
    agent: host,
  });
  server = serve(app, "tailnet");
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const session = (device: string) =>
    issueSession(db, "elena", device, { listener: "tailnet" })?.token as string;
  token = session("portatil-ejemplo");
  shared = session("salon-ejemplo");
  const { id } = db.prepare("SELECT id FROM devices WHERE name = ?").get("salon-ejemplo") as {
    id: string;
  };
  setTrust(db, id, "shared", { admin: true });
  mcp = session("claude-code");
  seeded(host.store(1));
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const json = (v: unknown, status = 200): WebAnswer =>
  ({
    status,
    type: "application/json",
    body: Buffer.from(JSON.stringify(v)),
  }) as WebAnswer;
/** The invented service: what it was asked, with which header; `answer` may throw. */
function service(answer: (n: number) => WebAnswer = () => json([{ dia: "2026-11-17", kwh: 3 }])) {
  const asked: { address: string; page: boolean; key: WebKeyHeader | undefined }[] = [];
  const waited: number[] = [];
  setWebTools(host.store(1), {
    ask: async (address, page, key) => {
      asked.push({ address, page, key });
      return answer(asked.length);
    },
    wait: async (ms) => void waited.push(ms),
  });
  return { asked, waited };
}
const WEB = (more: Record<string, ParamValue> = {}, key: string | null = KEY_ID): StepSpec => [
  "Contador",
  "web",
  {
    address: ADDRESS as ParamValue,
    ...(key === null ? {} : { key }),
    allowed: webPrint(ADDRESS, key),
    ...more,
  },
];
const PRESSED: StepSpec = ["Inicio", "manual", {}];
const errorOf = (id: string, step: string) => {
  const s = host.store(1);
  const [r] = ok(runsOf(s, id, {})).runs;
  return ok(runView(s, id, r?.id as string)).steps[step]?.error?.web;
};

describe("IN-30 · IN-34 · D-183 · a key is written and never said back", () => {
  it("its name, its site and how it is sent come back, to a personal device alone; sent twice it is one", async () => {
    const r = await call("PUT", keyPath(KEY_ID), KEY);
    expect(r.status).toBe(200);
    const info: WebKeyInfo = {
      id: KEY_ID,
      name: "Contador",
      site: SITE,
      header: "Authorization",
      bearer: true,
    };
    expect(r.json.keys).toEqual([info]);
    expect((await call("PUT", keyPath(KEY_ID), KEY)).json.keys).toEqual([info]);
    const seen = await call("GET", "/api/agent/webs", undefined, shared);
    expect([seen.status, seen.json.keys, seen.json.connections]).toEqual([
      200,
      undefined,
      undefined,
    ]);
  });

  it("a shared device neither writes nor deletes one; another account has none of it", async () => {
    for (const [method, body] of [
      ["PUT", KEY],
      ["DELETE", undefined],
    ] as const)
      expect((await call(method, keyPath(KEY_ID), body, shared)).json).toEqual({
        error: "personal-device-only",
      });
    const other = issueSession(db, "marta", "movil-ejemplo", { listener: "tailnet" })?.token;
    expect((await call("GET", "/api/agent/webs", undefined, other)).json.keys).toEqual([]);
    expect((await call("GET", "/api/agent/webs")).json.keys).toHaveLength(1);
  });

  it("what may not be one is refused by its name, and changes nothing", async () => {
    const id = "k_01jotra0000000000000001";
    for (const [body, error, status] of [
      [{ ...KEY, name: " " }, "web-key-name", 400],
      [{ ...KEY, name: "x".repeat(WEB_KEYS.name + 1) }, "web-key-name", 400],
      [{ ...KEY, site: "nas.local" }, "web-key-site", 400],
      [{ ...KEY, site: `${SITE}/otra` }, "web-key-site", 400],
      [{ ...KEY, site: SITE.toUpperCase() }, "web-key-site", 400],
      [{ ...KEY, header: "Host" }, "web-key-header", 400],
      [{ ...KEY, header: "X\r\nY" }, "web-key-header", 400],
      [{ ...KEY, bearer: "yes" }, "bad-request", 400],
      [{ ...KEY, key: "corta" }, "web-key-shape", 400],
      [{ ...KEY, key: "con espacio dentro" }, "web-key-shape", 400],
      [{ ...KEY, key: undefined }, "not-found", 404],
    ] as const) {
      const r = await call("PUT", keyPath(id), body);
      expect([r.status, r.json]).toEqual([status, { error }]);
      expect(r.text).not.toContain(SECRET);
    }
    expect((await call("PUT", keyPath("otra"), KEY)).json).toEqual({ error: "bad-request" });
    // The site of one that is there never changes: it was given to that one.
    expect((await call("PUT", keyPath(KEY_ID), { ...KEY, site: "b.example.org" })).json).toEqual({
      error: "web-key-site",
    });
    expect((await call("GET", "/api/agent/webs")).json.keys).toHaveLength(1);
  });

  it("another name without writing the key again leaves the one there was; and no more than 50", async () => {
    const net = service();
    const renamed = { name: "Mi contador", site: SITE, bearer: false, header: "X-API-Key" };
    expect((await call("PUT", keyPath(KEY_ID), renamed)).json.keys[0].name).toBe("Mi contador");
    const a = made(host.store(1), [PRESSED, WEB()]);
    a.publish();
    await ran(host.store(1), a.id, a.step("Inicio"));
    expect(net.asked[0]?.key).toEqual({ name: "X-API-Key", value: SECRET });
    await call("PUT", keyPath(KEY_ID), KEY);
    for (let i = 1; i < WEB_KEYS.max; i++) {
      const r = await call("PUT", keyPath(`k_01jtope00000000000000${i}`), KEY);
      expect(r.status).toBe(200);
    }
    expect((await call("PUT", keyPath("k_01jsobra00000000000000"), KEY)).json).toEqual({
      error: "web-key-many",
    });
    for (let i = 1; i < WEB_KEYS.max; i++)
      await call("DELETE", keyPath(`k_01jtope00000000000000${i}`));
    // One deleted already is deleted.
    expect((await call("DELETE", keyPath("k_01jtope000000000000001"))).status).toBe(200);
    expect((await call("GET", "/api/agent/webs")).json.keys).toHaveLength(1);
  });
});

describe("IN-35 · IN-36 · IN-40 · D-183 · a request with a key", () => {
  it("goes in its header to its own site, and nowhere when it is not there or is of another", async () => {
    const s = host.store(1);
    const net = service();
    const a = made(s, [PRESSED, WEB(), CREATE(cite("$json.dia"))]);
    expect(a.publish()).toMatchObject({ version: 1 });
    await ran(s, a.id, a.step("Inicio"));
    expect(net.asked).toEqual([
      {
        address: `https://${SITE}/consumo`,
        page: false,
        key: { name: "Authorization", value: `Bearer ${SECRET}` },
      },
    ]);
    const other = "k_01jajena0000000000000001";
    await call("PUT", keyPath(other), { ...KEY, site: "www.api.contador.example" });
    const b = made(s, [PRESSED, WEB({}, other)]);
    expect(JSON.stringify(b.publish())).toContain("web.key");
    // Published while it was there, and deleted after: it runs, asks nothing and says what it lacks.
    await call("DELETE", keyPath(KEY_ID));
    await ran(s, a.id, a.step("Inicio"));
    expect(errorOf(a.id, a.step("Contador"))).toEqual({ code: "web.noKey", param: "key" });
    expect(net.asked).toHaveLength(1);
    // The id of the one it had, now of another site: the address is not that one's, so it does not go.
    await call("PUT", keyPath(KEY_ID), { ...KEY, site: "otro.example.org" });
    await ran(s, a.id, a.step("Inicio"));
    expect(errorOf(a.id, a.step("Contador"))).toMatchObject({
      code: "web.keySite",
      detail: { host: "otro.example.org" },
    });
    expect(net.asked).toHaveLength(1);
    for (const id of [KEY_ID, other]) await call("DELETE", keyPath(id));
    await call("PUT", keyPath(KEY_ID), KEY);
  });

  it("a key the site does not take is said by its name and not asked again; without one, it is the site's answer", async () => {
    const s = host.store(1);
    for (const status of [401, 403]) {
      const net = service(() => json({}, status));
      const a = made(s, [PRESSED, WEB()]);
      a.publish();
      await ran(s, a.id, a.step("Inicio"));
      expect(errorOf(a.id, a.step("Contador"))).toEqual({
        code: "web.key",
        param: "key",
        detail: { status },
      });
      expect([net.asked.length, net.waited]).toEqual([1, []]);
      const view = (await call("GET", "/api/agent/webs")).json.connections as WebConnection[];
      expect(view.find((c) => c.id === a.id)).toMatchObject({
        hosts: [SITE],
        published: true,
        enabled: true,
        keys: [KEY_ID],
        last: { state: "failed", why: { code: "web.key" } },
      });
    }
    service(() => json({}, 401));
    const open = made(s, [PRESSED, WEB({}, null)]);
    open.publish();
    await ran(s, open.id, open.step("Inicio"));
    expect(errorOf(open.id, open.step("Contador"))).toMatchObject({ code: "web.status" });
  });

  it("one that sends elsewhere fails saying where, and is not tried again", async () => {
    const s = host.store(1);
    const net = service(() => {
      throw new WebError("keyed", "x", "otro.example.org");
    });
    const a = made(s, [PRESSED, WEB()]);
    a.publish();
    await ran(s, a.id, a.step("Inicio"));
    expect(errorOf(a.id, a.step("Contador"))).toMatchObject({
      code: "web.keyMoved",
      detail: { host: "otro.example.org" },
    });
    expect([net.asked.length, net.waited]).toEqual([1, []]);
  });

  it("IN-38 · a draft never published is there as unfinished, and one without webs is not", async () => {
    const s = host.store(1);
    const a = made(s, [SCHEDULE(), WEB()]);
    const none = made(s, [PRESSED, CREATE("x")]);
    const { connections } = (await call("GET", "/api/agent/webs")).json as {
      connections: WebConnection[];
    };
    expect(connections.find((c) => c.id === a.id)).toMatchObject({
      published: false,
      hosts: [SITE],
      keys: [KEY_ID],
      last: null,
    });
    expect(connections.some((c) => c.id === none.id)).toBe(false);
  });
});

const found = (text: string) =>
  [SECRET, encodeURIComponent(SECRET)].some((x) => text.toLowerCase().includes(x.toLowerCase()));

describe("IN-37 · D-183 · the key is found nowhere it should not be", () => {
  it("where what it says is cut, or is a figure, no piece of it is left", async () => {
    const s = host.store(1);
    const cut = (max: number) => "a".repeat(max - SECRET.length + 1);
    const entities = [...SECRET].map((c) => `&#${c.charCodeAt(0)};`).join("");
    const html = (title: string, text: string) => ({
      ...json(0),
      type: "text/html",
      body: Buffer.from(`<title>${title}</title><p>${text}</p>`),
    });
    for (const [answer, read] of [
      [
        () => {
          throw new WebError("keyed", "x", `${cut(100)}${SECRET}.example.org`);
        },
        "data",
      ],
      [() => html(`${cut(200)}${entities}`, "hola"), "page"],
      [() => html("hola", `${cut(60_000)}${entities}`), "page"],
      [() => html("hola", `${cut(60_000)}${entities.replace(";", ";<b></b>")}`), "page"],
    ] as const) {
      service(answer);
      const a = made(s, [PRESSED, WEB({ read }), CREATE(cite("$json.title"))]);
      a.publish();
      await ran(s, a.id, a.step("Inicio"));
      const [r] = ok(runsOf(s, a.id, {})).runs;
      const said = (await call("GET", `/api/agent/automations/${a.id}/runs/${r?.id}`)).text;
      expect(said).not.toContain(SECRET.slice(0, 12));
      expect((await call("GET", "/api/agent/webs")).text).not.toContain(SECRET.slice(0, 12));
    }
  });

  it("a service that gives it back in everything it says: not in runs, tests, errors, rows, exports, the log nor what an assistant reads", async () => {
    const s = host.store(1);
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const logged = vi.spyOn(console, "log").mockImplementation(() => {});
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const echo = {
      error: `no: ${SECRET}`,
      [SECRET]: encodeURIComponent(SECRET),
      cabeceras: [{ valor: `Bearer ${SECRET}`, mayus: SECRET.toUpperCase() }],
    };
    const answers: (() => WebAnswer)[] = [
      () => json(echo),
      () => ({ ...json(0), type: "text/csv", body: Buffer.from(`a,${SECRET}\n${SECRET},2`) }),
      () => ({ ...json(0), type: "text/plain", body: Buffer.from(`hola ${SECRET}`) }),
      () => ({ ...json(0), type: `image/${SECRET}` }),
      () => json(echo, 500),
      () => {
        throw new Error(`se rompió con ${SECRET}`);
      },
      () => {
        throw new WebError("keyed", `a ${SECRET}`, `${SECRET}.example.org`);
      },
    ];
    const ids: string[] = [];
    for (const answer of answers)
      for (const read of ["data", "page"]) {
        service(answer);
        const a = made(s, [SCHEDULE(), WEB({ read }), CREATE(cite("$json"))]);
        ids.push(a.id);
        expect(a.publish()).toMatchObject({ version: 1 });
        const t = await testAutomation(
          s,
          a.id,
          { trigger: a.step("A su hora"), fields: {} },
          OWNER,
        );
        expect(found(JSON.stringify(t))).toBe(false);
      }
    await scheduler(s).at(Date.UTC(2026, 10, 17, 10, 1));
    const everything: string[] = [];
    for (const id of ids) {
      for (const r of ok(runsOf(s, id, {})).runs) {
        everything.push((await call("GET", `/api/agent/automations/${id}/runs/${r.id}`)).text);
        everything.push(JSON.stringify(ok(runView(s, id, r.id))));
      }
      everything.push((await call("GET", `/api/agent/automations/${id}`)).text);
      everything.push((await call("GET", `/api/agent/automations/${id}/publish`)).text);
      const copy = ok(duplicateAutomation(s, id, "Copia", OWNER)) as {
        automation: Automation;
      };
      expect(JSON.stringify(copy)).not.toContain(KEY_ID);
    }
    expect(everything.length).toBeGreaterThan(ids.length * 3);
    const pack = ok(
      exportPackage(
        s,
        {
          name: "Contador",
          about: "",
          automations: [{ id: ids[0] as string }],
          pages: [],
          views: [],
        },
        OWNER,
      ),
    ) as PackageMade;
    // Neither the key nor which one it was.
    expect(pack.text).not.toContain(KEY_ID);
    expect(pack.left).toContainEqual({ what: "key", name: "Revisar pedidos" });
    everything.push(pack.text, (await call("GET", "/api/agent/webs")).text);
    for (const [name, args] of [
      ["automations_describe", {}],
      ["automations_runs", { id: ids[0] }],
    ] as const)
      everything.push(
        (
          await call(
            "POST",
            "/api/mcp",
            { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
            mcp,
          )
        ).text,
      );
    for (const spy of [said, logged, warned]) {
      everything.push(
        ...spy.mock.calls.map((c) =>
          c.map((x) => (x instanceof Error ? x.stack : String(x))).join(" "),
        ),
      );
      spy.mockRestore();
    }
    const zip = await fetch(`${base}/api/export?log=1`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(zip.status).toBe(200);
    for (const [name, bytes] of Object.entries(
      Object.fromEntries(readZip(Buffer.from(await zip.arrayBuffer()))),
    ))
      everything.push(`${name}\n${bytes.toString("latin1")}`);
    expect(everything.filter(found).map((t) => t.slice(0, 200))).toEqual([]);
    // Nor in any file of the server: what it keeps is sealed.
    const inFiles = (at: string): string[] =>
      readdirSync(at).flatMap((f) => {
        const path = join(at, f);
        return statSync(path).isDirectory()
          ? inFiles(path)
          : found(readFileSync(path).toString("latin1"))
            ? [path]
            : [];
      });
    expect(inFiles(dir)).toEqual([]);
  });
});
