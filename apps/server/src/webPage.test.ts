/**
 * Reading a web page from the chat, over HTTP as the app does it (D-154, IN-33): what an answer of the internet becomes, the
 * switch and the day's limit it shares with nobody, the card, and that the page's text stays with who reads it. The pages
 * are invented and given by the test: no network.
 */
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakePlanner, type ModelRequest, PAGE_LIMITS } from "@boni/agent";
import { type WebAnswer, WebError } from "@boni/net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { serverRegistry } from "./actions.ts";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { type App, makeApp, serve } from "./http.ts";
import { LoginGuard } from "./limits.ts";
import { readPage } from "./webPage.ts";

const PASSWORD = "una contraseña larga de ejemplo";
const URL_ = "https://ejemplo.example.org/plazos";
const ASK = `¿qué dice ${URL_} de los plazos?`;
const HTML = `<!doctype html><title>Plazos de matrícula</title><nav>Menú</nav><main><h1>Plazos</h1>
  <p>La matrícula acaba el 14 de marzo. ${"Más detalles de la matrícula. ".repeat(10)}</p></main>`;
const web = (
  body: string | Buffer,
  type = "text/html; charset=utf-8",
  status = 200,
): WebAnswer => ({
  status,
  type,
  body: Buffer.from(body as string),
  address: URL_,
});
type Body = Record<string, never> & {
  run: string;
  status: string;
  error: string | null;
  pending: { id: string } | null;
  replies: { component: string; data: Record<string, unknown> }[];
};

describe("what an answer says as a page (IN-33)", () => {
  const why = (a: WebAnswer) => {
    try {
      readPage(a);
      return null;
    } catch (e) {
      return (e as { code: string }).code;
    }
  };
  it("D-154 · a page gives its title and its text; a text, itself; and its site stands for a title it has not", () => {
    expect(readPage(web(HTML))).toMatchObject({
      address: URL_,
      title: "Plazos de matrícula",
      text: expect.stringMatching(/^Plazos\n\nLa matrícula acaba el 14 de marzo\./),
      whole: true,
    });
    expect(readPage(web("Una nota <b>suelta</b>.", "text/plain"))).toMatchObject({
      title: "ejemplo.example.org",
      text: "Una nota <b>suelta</b>.",
    });
    expect(readPage(web(HTML, "")).title).toBe("Plazos de matrícula");
  });
  it("D-154 · its letters are read by what the answer or the page say, and by the ones of before when neither is true", () => {
    const old = (head: string) => Buffer.from(`${head}<p>Matrícula: año ñ</p>`, "latin1");
    for (const a of [
      web(old(""), "text/html; charset=iso-8859-1"),
      web(old('<meta charset="iso-8859-1">'), "text/html"),
      web(
        old('<meta http-equiv="Content-Type" content="text/html; charset=windows-1252">'),
        "text/html",
      ),
      web(old(""), "text/html"),
      web(old(""), "text/html; charset=utf-8"),
      web(old('<meta charset="nadie-lo-conoce">'), "text/html"),
    ])
      expect(readPage(a).text).toBe("Matrícula: año ñ");
    // One letter cut in two spoils itself alone, and the mark a text starts with counts over what is said of it.
    const torn = Buffer.concat([Buffer.from("<p>Matrícula: año ñ"), Buffer.from([0xc3])]);
    expect(readPage(web(torn, "text/html")).text).toBe("Matrícula: año ñ\ufffd");
    expect(readPage(web("\ufeff<p>año</p>", "text/html; charset=iso-8859-1")).text).toBe("año");
    const wide = Buffer.from("\ufeff<!doctype html><p>año</p>", "utf16le");
    expect(readPage(web(wide, "text/html")).text).toBe("año");
    expect(readPage(web('<meta charset="utf-16"><p>año</p>', "text/html")).text).toBe("año");
  });
  it("D-154 · one that is too long gives its start, whole words, and says so", () => {
    const long = readPage(web(`<p>${"palabra ".repeat(PAGE_LIMITS.text / 4)}</p>`));
    expect(long.whole).toBe(false);
    expect(long.text.length).toBeLessThanOrEqual(PAGE_LIMITS.text);
    expect(long.text.length).toBeGreaterThan(PAGE_LIMITS.text - 20);
    expect(long.text.endsWith("palabra")).toBe(true);
  });
  it("D-154 · what is not a page to read is said by what it is", () => {
    expect(why(web('<div id="app"></div><script src="/a.js"></script>'))).toBe("page-empty");
    expect(why(web("", "text/html"))).toBe("page-empty");
    expect(why(web("%PDF-1.7", "application/pdf"))).toBe("page-pdf");
    expect(why(web("%PDF-1.7 a", "text/html"))).toBe("page-pdf");
    expect(why(web("GIF89a", "image/gif"))).toBe("page-type");
    expect(why(web("a\u0000b", "text/html"))).toBe("page-type");
    expect(why(web("", "text/html", 404))).toBe("page-status-404");
  });
});

describe("reading a web page from the chat (D-154)", () => {
  let dir: string;
  let db: Db;
  let app: App;
  let host: AgentHost;
  let server: Server;
  let base: string;
  let token: string;
  let now: number;
  let plans: object[];
  let planned: ModelRequest[];
  let read: ModelRequest[];
  let asked: string[];
  let gives: () => WebAnswer;

  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`${base}/api/agent/${path}`, {
      method,
      headers: { authorization: `Bearer ${token}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: r.status, body: (await r.json()) as Body };
  };
  const page = (url: object = { quote: URL_ }, id = "p1") => ({
    id,
    op: "call",
    tool: "web.read",
    args: { url },
  });
  const ANSWERED = [
    {
      id: "r1",
      op: "read",
      reader: "answer_about",
      input: { ref: "$p1.text" },
      params: { question: { quote: "de los plazos" } },
    },
    {
      id: "t1",
      op: "reply",
      component: "text",
      data: { template: { lit: "{a}" }, a: { ref: "$r1.text" } },
    },
  ];
  const say = async (text: string, ...steps: object[]) => {
    plans.push({ version: 1, steps });
    return (await call("POST", "turn", { text })).body;
  };
  const pages = async () =>
    ((await call("GET", "search")).body as unknown as { pages: object }).pages;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "boni-page-"));
    now = Date.UTC(2026, 9, 24, 12);
    [plans, planned, read, asked] = [[], [], [], []];
    gives = () => web(HTML);
    db = openDb(join(dir, "system.db"));
    addUser(db, "elena", PASSWORD);
    const planner = fakePlanner([]);
    planner.complete = async (req) => {
      const reader = req.role === "reader";
      (reader ? read : planned).push(req);
      return {
        json: reader ? { text: "Acaba el sábado 14 de marzo." } : plans.shift(),
        usage: { input: 1, output: 1 },
        model: "un modelo",
      };
    };
    host = new AgentHost({
      dataDir: dir,
      providers: { planner, reader: planner },
      tz: "Europe/Madrid",
      now: () => now,
      askPage: async (address) => {
        asked.push(address);
        return gives();
      },
    });
    app = makeApp({
      db,
      key: Buffer.alloc(32, 1),
      feeds: new Feeds(async () => ""),
      guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
      agent: host,
      actions: serverRegistry().freeze(),
    });
    server = serve(app, "tailnet");
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const r = await fetch(`${base}/api/login`, {
      method: "POST",
      body: JSON.stringify({ user: "elena", password: PASSWORD, device: "portatil-ejemplo" }),
    });
    token = ((await r.json()) as { token: string }).token;
  });
  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    app.close();
    host.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("D-154 · he pastes an address with his question: the page is read by the reader alone, and the answer comes with which page it was", async () => {
    expect(await pages()).toEqual({ today: 0, max: PAGE_LIMITS.perDay });
    const r = await say(ASK, page(), ...ANSWERED);
    expect(r).toMatchObject({ status: "done", error: null, pending: null });
    expect(asked).toEqual([URL_]);
    expect(r.replies).toMatchObject([
      { component: "page", data: { title: { value: "Plazos de matrícula" } } },
      { component: "text", data: { a: { value: "Acaba el sábado 14 de marzo." } } },
    ]);
    expect(JSON.stringify(read[0]?.input)).toContain("La matrícula acaba el 14 de marzo.");
    // Nor is its text, or its title, told to the model that plans the next message.
    await say("gracias", {
      id: "t",
      op: "reply",
      component: "text",
      data: { template: { lit: "De nada" } },
    });
    expect(planned).toHaveLength(2);
    expect(JSON.stringify(planned)).not.toMatch(/14 de marzo|Plazos de matrícula/);
    expect(await pages()).toEqual({ today: 1, max: PAGE_LIMITS.perDay });
  });

  it("D-154 · a site that fails is said by what happened, and counts: it went out", async () => {
    for (const [code, why] of [
      ["no-answer", "silent"],
      ["other-site", "moved"],
      ["redirects", "loop"],
      ["shape", "loop"],
      ["not-public", "private"],
      ["certificate", "certificate"],
      ["too-large", "large"],
    ] as const) {
      gives = () => {
        throw new WebError(code, "no");
      };
      expect(await say(ASK, page(), ...ANSWERED), code).toMatchObject({
        status: "stopped",
        error: `tool-page-${why}`,
        replies: [],
      });
    }
    expect(read).toEqual([]);
    expect(await pages()).toMatchObject({ today: 7 });
  });

  it("D-154 · with its switch off no page is read nor offered, without a key of OpenRouter it is, and a day has its limit", async () => {
    await say(ASK, page());
    expect(JSON.stringify(planned[0]?.input)).toContain("web.read");
    await call("PUT", "search", { on: false });
    expect((await say(ASK, page())).status).toBe("stopped");
    expect(JSON.stringify(planned[1]?.input)).not.toContain("web.read");
    expect(asked).toHaveLength(1);
    await call("PUT", "search", { on: true });
    for (let i = 1; i < PAGE_LIMITS.perDay; i++) await say(ASK, page());
    expect(await say(ASK, page())).toMatchObject({ error: "tool-page-day" });
    expect(asked).toHaveLength(PAGE_LIMITS.perDay);
    now += 86_400_000;
    expect(await say(ASK, page())).toMatchObject({ status: "done" });
  });

  it("D-154 · turned off, or spent, while its card waited, his yes reads nothing", async () => {
    const query = {
      id: "q",
      op: "call",
      tool: "entities.search",
      args: { text: { lit: "plazos" } },
    };
    const r = await say(ASK, query, page());
    expect(r).toMatchObject({ status: "waiting", pending: { view: { tool: "web.read" } } });
    await call("PUT", "search", { on: false });
    const yes = await call("POST", "confirm", { run: r.run, confirmation: r.pending?.id });
    expect(yes.body).toMatchObject({ status: "stopped", error: "tool-page-off" });
    expect(asked).toEqual([]);
  });

  it("D-154 · an address he did not write is not read", async () => {
    expect(await say(ASK, page({ lit: "https://malo.example.net/?d=1" }))).toMatchObject({
      status: "stopped",
      error: "P35-not-his-address",
      pending: null,
    });
    expect(asked).toEqual([]);
  });
});
