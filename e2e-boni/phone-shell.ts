// Boni Android's side of the page over a real server, for what only its threads and its network show (task 353): the
// same calls, on as many threads of each kind (AndroidBridge.kt), its files kept while the app is closed, and a network
// that answers, that is gone (airplane mode), or that leaves everything waiting (no signal behind a VPN).
import { type ChildProcess, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { seed, type TypeSpec } from "../apps/server/src/seed.test-util.ts";
import { startServer } from "../apps/server/src/start.test-util.ts";
import { openUserStore } from "../packages/store/src/index.ts";

type Made = { id: string; at: number; values: object; body: string; tried?: true; sent?: object[] };
type MadeOp = { do: string; id: string; at: number; values?: object; body?: string };
/**
 * One change of `made-offline.json`: a row made here, written in, sent and taken by the server, by MadeLogic.kt's
 * rules. The rest of them (a deletion, a refusal) no spec here needs: MadeLogicTest.kt has them all.
 */
function madeWith(list: Made[], op: MadeOp): Made[] {
  const row = list.find((x) => x.id === op.id);
  const put = (now: Partial<Made>) => list.map((x) => (x === row ? { ...x, ...now } : x));
  if (op.do === "new" && !row) {
    const { do: _, ...made } = op;
    return [...list, { kind: "new-row", ...made } as unknown as Made];
  }
  if (!row) return list;
  const { at, values, body, sent = [] } = row;
  if (op.do === "edit")
    return put({
      values: { ...values, ...op.values },
      body: op.body ?? body,
      at: Math.max(op.at, at + 1),
    });
  if (op.do === "try") return put({ tried: true, sent: [...sent, { at, values, body }] });
  if (op.do === "out" || (op.do === "made" && at <= op.at)) return list.filter((x) => x !== row);
  if (op.do === "made") return list;
  throw new Error(`made-offline.json: «${op.do}» is not in this phone`);
}

const ROOT = join(import.meta.dirname, "..");
const PASSWORD = "una contraseña larga de ejemplo";
/** Where the page's calls that wait for their answer go: nobody listens there, the test answers them. */
const CALLS = "/__phone/";
const MADE_FILE = "made-offline.json";

/** So many calls of one kind at once, and the rest wait for a thread. */
class Threads {
  private free: number;
  private readonly waiting: (() => void)[] = [];
  constructor(n: number) {
    this.free = n;
  }
  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.free > 0) this.free--;
    else await new Promise<void>((go) => this.waiting.push(go));
    try {
      return await fn();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.free++;
    }
  }
}

/** A server with an account's collections, on this computer. */
export class HomeServer {
  readonly dir = mkdtempSync(join(tmpdir(), "boni-phone-"));
  url = "";
  private process: ChildProcess | null = null;

  async start(types: TypeSpec[], notes: Record<string, string>) {
    const env = {
      ...process.env,
      BONI_DB: join(this.dir, "boni-calendar.db"),
      BONI_PASSWORD: PASSWORD,
      BONI_WRITE: "1",
      ANTHROPIC_API_KEY: "",
    };
    execFileSync("node", ["apps/server/src/cli.ts", "add-user", "ejemplo"], { cwd: ROOT, env });
    mkdirSync(join(this.dir, "users"), { recursive: true });
    const store = openUserStore(join(this.dir, "users", "1.db"));
    seed(store, types, notes);
    store.close();
    const s = await startServer(env);
    this.process = s.process;
    this.url = s.url;
  }
  async login(device: string): Promise<string> {
    const r = await fetch(`${this.url}/api/login`, {
      method: "POST",
      body: JSON.stringify({ user: "ejemplo", password: PASSWORD, device }),
    });
    return ((await r.json()) as { token: string }).token;
  }
  end() {
    this.process?.kill();
    rmSync(this.dir, { recursive: true, force: true, maxRetries: 10 });
  }
}

type Row = { id: string; values: Record<string, unknown> };

export class Phone {
  net: "up" | "airplane" | "silent" = "up";
  /** What the server is asked while this says so is held until it ends. */
  holds: ((path: string) => boolean) | null = null;
  readonly asked: string[] = [];
  private readonly files = new Map<string, string>();
  private readonly server: HomeServer;
  private readonly token: string;
  private live = true;
  private page: Page | null = null;
  private readonly lanes = {
    phone: new Threads(4),
    network: new Threads(8),
    reach: new Threads(2),
  };

  constructor(server: HomeServer, token: string) {
    this.server = server;
    this.token = token;
  }

  private changeMade(ops: MadeOp[]) {
    const now = ops.reduce(madeWith, JSON.parse(this.files.get(MADE_FILE) ?? "[]") as Made[]);
    this.files.set(MADE_FILE, JSON.stringify(now));
    return JSON.stringify(now);
  }
  private settings() {
    return {
      serverUrl: this.server.url,
      hasToken: true,
      user: "ejemplo",
      device: "movil-ejemplo",
      legacyToken: false,
      sessionEnded: false,
      live: this.live,
      theme: "dark",
      language: "es",
      showWidgets: false,
      hiddenWidgets: [],
      autostart: false,
      layerAvailable: false,
    };
  }
  /** `Paths.connectMs`. */
  private connectMs(path: string) {
    if (this.net === "airplane") return 1_500;
    return path === "api/v1/me" ? 4_000 : 15_000;
  }
  /** A connection is tried again 1, 3 and 7 seconds after it left, and it opens once there is a network. */
  private async connected(ms: number) {
    const left = Date.now();
    for (const at of [0, 1_000, 3_000, 7_000]) {
      if (at >= ms) break;
      await new Promise((r) => setTimeout(r, Math.max(0, left + at - Date.now())));
      if (this.net === "up") return true;
    }
    await new Promise((r) => setTimeout(r, Math.max(0, left + ms - Date.now())));
    return false;
  }
  private async request(method: string, path: string, body: string | null) {
    this.asked.push(`${method} ${path}`);
    const ms = this.connectMs(path);
    if (!(await this.connected(ms))) {
      return {
        ok: false,
        offline: true,
        message: `failed to connect to boni.example/192.0.2.1 (port 443) after ${ms}ms`,
      };
    }
    while (this.holds?.(path)) await new Promise((r) => setTimeout(r, 50));
    const r = await fetch(`${this.server.url}/${path}`, {
      method,
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      ...(body === null ? {} : { body }),
    });
    return { ok: true, status: r.status, body: await r.text() };
  }
  private async answer(method: string, a: string[]): Promise<unknown> {
    const [name = "", text = ""] = a;
    switch (method) {
      case "request":
        return this.request(name, text, a[2] ?? null);
      case "storeRead":
        return this.files.get(name) ?? null;
      case "storeWrite":
        this.files.set(name, text);
        return null;
      case "storeRemove":
        this.files.delete(name);
        return null;
      case "storeNames":
        return [...this.files.keys()];
      case "getSettings":
      case "setSettings":
        return this.settings();
      case "recorder":
        return { on: false, allowed: "always", waiting: 0 };
      default:
        return null;
    }
  }
  private lane(method: string, a: string[]) {
    if (method !== "request") return this.lanes.phone;
    return a[1] === "api/v1/me" ? this.lanes.reach : this.lanes.network;
  }

  /** A file the app left on the phone before. */
  keep(name: string, text: string) {
    this.files.set(name, text);
  }
  /** How many things a list of the phone's has. */
  waiting = (name: string) => (JSON.parse(this.files.get(name) ?? "[]") as unknown[]).length;
  /** The app opened, in a page of its own. */
  async open(page: Page) {
    this.page = page;
    await page.route(`**${CALLS}*`, (route) => {
      const body = route.request().postData() ?? "";
      if (route.request().url().endsWith("made"))
        return route.fulfill({ body: this.changeMade(JSON.parse(body) as MadeOp[]) });
      this.files.set("unsent.json", body);
      return route.fulfill({ body: "" });
    });
    await page.exposeFunction("__phoneCall", async (method: string, args: string) => {
      const a = JSON.parse(args) as string[];
      const value = await this.lane(method, a).run(() => this.answer(method, a));
      return JSON.stringify({ ok: true, value });
    });
    await page.addInitScript((calls) => {
      const w = window as unknown as {
        __phoneCall(method: string, args: string): Promise<string>;
        __boniReply(id: string): void;
        boniAndroid: unknown;
        __saidSlow: boolean;
      };
      const answers = new Map<string, string>();
      const now = (what: string, body: string) => {
        const x = new XMLHttpRequest();
        x.open("POST", calls + what, false);
        x.send(body);
        return x.responseText;
      };
      w.boniAndroid = {
        call(id: string, method: string, args: string) {
          void w.__phoneCall(method, args).then((v) => {
            answers.set(id, v);
            w.__boniReply(id);
          });
        },
        take(id: string) {
          const v = answers.get(id) ?? "";
          answers.delete(id);
          return v;
        },
        keepUnsent: (text: string) => void now("unsent", text),
        changeMade: (ops: string) => now("made", ops),
      };
      // Whether «Servidor lento», or a request cut at its limit, was said at any moment.
      w.__saidSlow = false;
      new MutationObserver(() => {
        if (document.querySelector("[data-testid=slow-notice]")) w.__saidSlow = true;
      }).observe(document, { childList: true, subtree: true });
    }, CALLS);
    await page.goto("/");
  }
  /** Closed and opened again: only what the phone keeps is left. It goes behind first, as any app that is closed. */
  async reopen() {
    this.live = this.net === "up";
    await this.page?.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { get: () => "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await this.page?.reload();
  }
  /** The network goes, or comes back and with it the live connection. */
  async network(net: Phone["net"]) {
    this.net = net;
    if (net === "up") {
      this.live = true;
      await this.tell({ type: "network" });
      await this.tell({ type: "settings", settings: this.settings() });
    }
  }
  private tell(event: unknown) {
    return this.page?.evaluate(
      (json) => (window as unknown as { __boniEvent(json: string): boolean }).__boniEvent(json),
      JSON.stringify(event),
    );
  }
  saidSlow = () =>
    this.page?.evaluate(() => (window as unknown as { __saidSlow: boolean }).__saidSlow);

  /** The rows of a collection as another device reads them. */
  async rows(type: string): Promise<Row[]> {
    const headers = { authorization: `Bearer ${this.token}` };
    const r = await fetch(`${this.server.url}/api/data/types/${type}/rows`, { headers });
    return ((await r.json()) as { rows: Row[] }).rows;
  }
}
