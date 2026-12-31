/**
 * Whole devices over Boni's real server, for the tests of working without network (docs/datos.md §11): each one a real
 * store of the app with the desktop's own lists on the disk (unsent.cjs, made.cjs), its copy in memory, and a network
 * that is cut, or loses an answer, when the test says.
 */
import { randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { type Server as HttpServer, request } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { timeouts } from "@boni/pace";
import { vi } from "vitest";
import { AgentApi } from "../core/agent.ts";
import type { Transport } from "../core/api.ts";
import type { MadeOp } from "../core/made.ts";
import { uploadPath } from "../core/uploads.ts";
import type { ClientSettings, Host, ShellEvent } from "../host.ts";
import { memoryTables } from "./tables.ts";

// The server's own code, by its path: this package does not depend on it, and its types are of another world.
// biome-ignore lint/suspicious/noExplicitAny: see above
const load = (path: string): Promise<any> =>
  import(/* @vite-ignore */ join(import.meta.dirname, "../../../..", path));
const { AgentHost } = await load("apps/server/src/agent.ts");
const { addUser } = await load("apps/server/src/auth.ts");
const { openDb } = await load("apps/server/src/db.ts");
const { Feeds } = await load("apps/server/src/feeds.ts");
const { makeApp, serve } = await load("apps/server/src/http.ts");
const { LoginGuard } = await load("apps/server/src/limits.ts");
const { calendarDef, seed } = await load("apps/server/src/seed.test-util.ts");
const { issueSession } = await load("packages/identity/src/index.ts");
const { label } = await load("packages/entities/src/index.ts");
const shell = createRequire(import.meta.url);
const { createUnsentWindows, taken } = shell("../../../boni-desktop/unsent.cjs");
const { changeMade, noteSent } = shell("../../../boni-desktop/made.cjs");

/** The server's store, the desktop's lists: looked at field by field. */
// biome-ignore lint/suspicious/noExplicitAny: see above
export type Any = any;
export type App = typeof import("../store.ts");

/** Until it holds, half of a test's limit at most: what did not hold is what the failure says. */
export const until = (holds: () => void | Promise<void>) =>
  vi.waitFor(holds, { timeout: timeouts().testTimeout / 2, interval: 15 });

/**
 * What a request meets: the server, nothing, the server with its answer lost on the way, or so slow a network that the app
 * gives it up and the server has it later (`deliver`).
 */
export type Net = "up" | "down" | "lost" | "late" | "over";
/** What the desktop says of a connection that went with the request on its way. */
const CUT = "net::ERR_CONNECTION_RESET";

export interface World {
  store: Any;
  host: Any;
  /** The columns of «Tareas» by their key. */
  F: Record<string, string>;
  T: string;
  /** The label of what an automation writes. */
  byAutomation: Any;
  /** A request as `device` makes it with no app: what another of his devices, always connected, does. */
  call(method: string, path: string, body?: unknown, device?: string): Promise<Any>;
  device(name: string): Device;
  end(): Promise<void>;
}

/**
 * What was going to run later ends with the pages it is of, as in a browser: a page with a request nobody answers asks
 * whether the server is there a second later, and by then its test, and its `document`, may be gone.
 */
function pageTimers(): () => void {
  const real = globalThis.setTimeout;
  const set = new Set<ReturnType<typeof setTimeout>>();
  const mine = ((run: (...a: unknown[]) => void, ms?: number, ...args: unknown[]) => {
    const id = real(() => {
      set.delete(id);
      run(...args);
    }, ms);
    set.add(id);
    return id;
  }) as typeof setTimeout;
  globalThis.setTimeout = Object.assign(mine, real);
  return () => {
    for (const id of set) clearTimeout(id);
    if (globalThis.setTimeout === mine) globalThis.setTimeout = real;
  };
}

/**
 * `providers`: the models of a world where Boni answers in the conversation (talk.test-util.ts); none, he is off.
 * `money`: the account keeps its movements, for what is noted down (captures.test.ts). `calendars`: it has those
 * whose events repeat, one record to each day (in two collections) and one to them all (series.test.ts).
 */
export async function world(
  o: { providers?: Any; money?: boolean; calendars?: boolean } = {},
): Promise<World> {
  const endTimers = pageTimers();
  const dir = mkdtempSync(join(tmpdir(), "boni-devices-"));
  const db = openDb(join(dir, "system.db"));
  addUser(db, "ejemplo", "clave larga de ejemplo");
  const host = new AgentHost({ dataDir: dir, providers: o.providers ?? null });
  const store = host.store(1);
  seed(
    store,
    [
      {
        key: "tarea",
        name: "Tareas",
        folder: "",
        fields: {
          dia: "date",
          lugar: "text",
          nota: "text",
          con: { type: "relation", to: "tarea" },
        },
      },
      { key: "evento", name: "Evento", folder: "", fields: { sala: "text" } },
      ...(o.money ? MONEY : []),
      ...(o.calendars ? CALENDARS : []),
    ],
    o.money ? { "categorias/cafe.md": "---\nnombre: cafe\n---\n\n# cafe\n" } : {},
  );
  const T = "t_tarea";
  const def = store.schema().types[T];
  const F = Object.fromEntries(def.fields.map((f: Any) => [f.key, f.id]));
  F.titulo = def.titleField;
  const app = makeApp({
    db,
    key: randomBytes(32),
    feeds: new Feeds(async () => ""),
    guard: new LoginGuard({ perUser: 50, perAddress: 100, windowMs: 60_000, perMinute: 100 }),
    agent: host,
    ...(o.money || o.calendars ? { write: true } : {}),
  });
  const http: HttpServer = serve(app, "tailnet");
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
  const { port } = http.address() as AddressInfo;
  const tokens = new Map<string, string>();
  const token = (device: string) => {
    const known = tokens.get(device);
    if (known) return known;
    const made = issueSession(db, "ejemplo", device, { listener: "tailnet" }).token as string;
    tokens.set(device, made);
    return made;
  };
  const send = (device: string, method: string, path: string, body?: unknown) =>
    new Promise<{ status: number; text: string }>((done, no) => {
      const r = request(
        {
          port,
          host: "127.0.0.1",
          method,
          path: `/${path}`,
          headers: {
            authorization: `Bearer ${token(device)}`,
            ...(body === undefined ? {} : { "content-type": "application/json" }),
          },
        },
        (a) => {
          const parts: Buffer[] = [];
          a.on("data", (x) => parts.push(x));
          a.on("end", () =>
            done({ status: a.statusCode ?? 0, text: Buffer.concat(parts).toString() }),
          );
        },
      );
      r.on("error", no);
      r.end(body === undefined || Buffer.isBuffer(body) ? body : JSON.stringify(body));
    });
  const devices: Device[] = [];
  return {
    store,
    host,
    F,
    T,
    byAutomation: label("user", "personal", [{ kind: "user-edit", id: "automation:a_ejemplo" }]),
    call: async (method, path, body, device = "otro") => {
      const a = await send(device, method, `api/${path}`, body);
      return { status: a.status, body: JSON.parse(a.text || "null") };
    },
    device: (name) => {
      const d = new Device(name, mkdtempSync(join(dir, "app-")), send);
      devices.push(d);
      return d;
    },
    end: async () => {
      for (const d of devices) d.close();
      http.closeAllConnections();
      await new Promise((r) => http.close(r));
      app.close();
      host.close();
      db.close();
      endTimers();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

const MONEY = [
  { key: "categoria", name: "Categorias", folder: "categorias/" },
  {
    key: "movimiento",
    name: "Movimiento",
    folder: "movimientos/",
    fields: { date: "date", amount: "number", category: { type: "relation", to: "categoria" } },
  },
];
const EACH = calendarDef("clase", "Clases", "clases");
const CALENDARS = [
  { key: "clase", name: "Clases", folder: "clases/", fields: { aula: "text" }, calendar: EACH },
  {
    key: "taller",
    name: "Talleres",
    folder: "talleres/",
    calendar: calendarDef("taller", "Talleres", "talleres"),
  },
  {
    key: "habito",
    name: "Rutinas",
    folder: "habitos/",
    calendar: {
      ...calendarDef("habito", "Rutinas", "habitos"),
      columns: [...EACH.columns, { id: "sin", name: "Sin", type: "dates" }],
      mapping: { ...EACH.mapping, series: undefined, recurrence: "series_rule", exdates: "sin" },
    },
  },
];
const FAILED = { status: 500, text: JSON.stringify({ error: "internal" }) };
const NO_ROUTE = { status: 404, text: '{"error":"not-found"}' };
type Send = (
  device: string,
  method: string,
  path: string,
  body?: unknown,
) => Promise<{ status: number; text: string }>;

/** One device of his: what it has on the disk stays while its app is closed and opened again. */
export class Device {
  readonly name: string;
  readonly dir: string;
  private readonly send: Send;
  readonly files = new Map<string, string>();
  private readonly tables = memoryTables();
  private lists: Any;
  /** What the next requests meet; a function says it of each. */
  net: Net | ((method: string, path: string) => Net) = "up";
  /** Killed as soon as the page has read the answer to the next request of this method. */
  diesAt: string | null = null;
  /** The answers that are slow to come, as the server read them when it was asked, until `arrive`. */
  holds: ((method: string, path: string) => boolean) | null = null;
  readonly coming: (() => void)[] = [];
  /** What the server answers with an error (500), having done it; `before`: it failed before it did. */
  fails: ((method: string, path: string) => boolean | "before") | null = null;
  /** The server is one of before this: it does not say what it can do. */
  old = false;
  loggedOut = 0;
  readonly asked: string[] = [];
  /** A phone: its picker gives these, and the page never has a file (`chooseFiles`). */
  picks: File[] | null = null;
  /** Boni Android and not the desktop: hidden, it stays there with what it shows (`behind`). */
  phone = false;
  /** What was read of the list of what waits is on its way to the page until this ends. */
  reading: Promise<void> | null = null;
  app: App | null = null;
  private transport: Transport | null = null;
  private settings: ClientSettings | null = null;
  private window: { gone: boolean; tell: (e: ShellEvent) => void } | null = null;
  /** A window of its own beside the main one, with its own list. */
  own: { app: App; close(): void; tell(e: ShellEvent): void } | null = null;
  /** What was given up and the server has not had yet, in order. */
  private readonly late: (() => Promise<unknown>)[] = [];

  constructor(name: string, dir: string, send: Send) {
    this.name = name;
    this.dir = dir;
    this.send = send;
  }

  /** The server gets what was given up: the one at `at`, or all of it. */
  async deliver(at?: number) {
    for (const go of at === undefined ? this.late.splice(0) : this.late.splice(at, 1)) await go();
  }
  get slow() {
    return this.late.length;
  }
  get waiting() {
    return this.coming.length;
  }
  /** What was slow to come is here, and what is asked from now on is not. */
  arrive() {
    this.holds = null;
    for (const go of this.coming.splice(0)) go();
  }

  /** The app opened, with what the device kept; ready with what is on its screens. */
  async open(): Promise<App> {
    this.close();
    this.lists = createUnsentWindows(this.dir);
    const { app, host, window } = await this.start("main", this.lists.shared);
    this.window = window;
    this.app = app;
    this.transport = host.transport;
    await app.init("main", host);
    return app;
  }
  /** «Abrir en una ventana» of a collection. */
  async openOwn(type: string): Promise<App> {
    const list = this.lists.open();
    const { app, host, window } = await this.start("own", list, `collection:${type}`);
    this.own = {
      app,
      tell: (e) => window.tell(e),
      close: () => {
        window.gone = true;
        list.close();
        this.own = null;
        this.window?.tell({ type: "elsewhere", left: true } as ShellEvent);
      },
    };
    await app.init("own", host);
    return app;
  }
  /** A file on its way up, as the shell sends it: its bytes, to the path the page's `place` makes. */
  private async carry(file: File, place = "", name = file.name) {
    const path = uploadPath(name, place);
    if (!path) return { error: "bad-name" as const };
    const net = typeof this.net === "function" ? this.net("POST", path) : this.net;
    const go = async () =>
      this.send(this.name, "POST", path, Buffer.from(await file.arrayBuffer()));
    if (net === "late") this.late.push(go);
    const a = net === "up" || net === "lost" ? await go() : null;
    return a && net === "up" ? { status: a.status, body: a.text } : { error: "offline" as const };
  }
  private async start(kind: "main" | "own", list: Any, launch: string | null = null) {
    const window = { gone: false, tell: (_: ShellEvent) => undefined as void };
    const { files, dir } = this;
    vi.resetModules();
    vi.doMock("./tables.ts", async (real) => ({
      ...(await real<typeof import("./tables.ts")>()),
      deviceTables: () => this.tables,
    }));
    const app: App = await import("../store.ts");
    const settings = {
      serverUrl: "https://boni.example.com",
      hasToken: true,
      user: "ejemplo",
      device: this.name,
      language: "es",
      theme: "dark",
      live: true,
      hiddenWidgets: [],
    } as unknown as ClientSettings;
    this.settings = settings;
    const never = new Promise<never>(() => undefined);
    const host = {
      transport: {
        request: async (method: string, path: string, body?: unknown) => {
          if (window.gone) return never;
          const net = typeof this.net === "function" ? this.net(method, path) : this.net;
          this.asked.push(`${method} ${path}`);
          // The session was closed from elsewhere: the shell says it before the page has the answer (`host.ts`).
          if (net === "over") {
            await new Promise((r) => setTimeout(r, 0));
            // One of the session before says nothing of the one there is now.
            if (this.net === "over")
              window.tell({
                type: "settings",
                settings: { ...settings, sessionEnded: true },
              } as ShellEvent);
            return { ok: true, status: 401, body: '{"error":"unauthorized"}' };
          }
          const ticket = list.sending(method, path, body);
          // One turn at least, as any request.
          await new Promise((r) => setTimeout(r, 0));
          if (net === "late" && method !== "GET") {
            const as = body === undefined ? undefined : JSON.parse(JSON.stringify(body));
            this.late.push(() => this.send(this.name, method, path, as));
          }
          const there = net === "up" || net === "lost" || (net === "late" && method === "GET");
          // One of before reads no `id` in a new row, nor what a capture replaces.
          const { id: _, replaces: _r, ...known } = (body ?? {}) as Record<string, unknown>;
          const asked =
            this.old && method === "POST" && /\/(rows|actions)$/.test(path) ? known : body;
          const before = there && this.fails?.(method, path) === "before";
          const sent = there && !before ? await this.send(this.name, method, path, asked) : null;
          // Asked again once it answered: a test may say so while it was on its way.
          const a = before || (sent && this.fails?.(method, path)) ? FAILED : sent;
          if (this.holds?.(method, path)) await new Promise<void>((go) => this.coming.push(go));
          const got = net === "lost" ? null : this.old && /copy\?can/.test(path) ? NO_ROUTE : a;
          if (window.gone && got && method !== "GET" && taken(got.status)) {
            const text = (body as Any)?.bodyPart ? list.textOf(path) : undefined;
            noteSent(dir, { by: "ejemplo", method, path, body, answer: got.text, text });
          }
          list.answered(ticket, got !== null && taken(got.status), got?.text ?? "");
          if (got && method !== "GET" && taken(got.status))
            (kind === "own" ? this.window : this.own)?.tell({ type: "elsewhere" } as ShellEvent);
          if (window.gone) return never;
          if (got && method === this.diesAt) {
            this.diesAt = null;
            setTimeout(() => this.close(), 0);
          }
          return got
            ? { ok: true, status: got.status, body: got.text }
            : {
                ok: false,
                offline: true,
                message: net === "lost" || net === "late" ? CUT : "refused",
              };
        },
      },
      store: {
        read: async (n: string) => {
          if (n === "unsent.json") {
            const text = kind === "own" ? list.text() : this.lists.give();
            await this.reading;
            return text;
          }
          if (n === "made-offline.json") return this.disk(n);
          return files.get(n) ?? null;
        },
        write: async (n: string, t: string) => void (window.gone || files.set(n, t)),
        remove: async (n: string) => void (window.gone || files.delete(n)),
      },
      ...(this.picks
        ? {
            chooseFiles: async () =>
              (this.picks ?? []).map((f) => ({
                name: f.name,
                size: f.size,
                send: (_: unknown, place?: string, name?: string) => this.carry(f, place, name),
              })),
          }
        : {
            uploadFile: (f: File, _: unknown, place?: string, name?: string) =>
              this.carry(f, place, name),
          }),
      keepUnsent: (text: string) => {
        if (window.gone) return;
        // Android's list is the page's as it gives it, but for what was answered (`Shell.keepUnsent`).
        if (!this.phone) return list.keep(text);
        rmSync(join(dir, "unsent.json"), { force: true });
        const said = list.keep(text);
        // Two entries of one row are not joined there (`Book.left`): the page has to give one.
        const all = (JSON.parse(text) as Any[]).filter((x) => x.kind === "row" && !x.body);
        if (new Set(all.map((x) => x.path)).size < all.length)
          writeFileSync(join(dir, "unsent.json"), text);
        return said;
      },
      everyUnsent: async () => this.lists.every(),
      changeMade: (ops: readonly MadeOp[]) => (window.gone ? null : changeMade(dir, ops)),
      getSettings: async () => settings,
      logout: async () => {
        this.loggedOut++;
        return { ...settings, hasToken: false, user: "" };
      },
      onEvent: (cb: (e: ShellEvent) => void) => {
        window.tell = cb;
        return () => undefined;
      },
      desktop: this.phone
        ? null
        : {
            takeLaunch: async () => launch,
            openMain: () => undefined,
            openWindow: () => undefined,
            closeWindow: () => undefined,
            windowShows: () => undefined,
            tookUnsent: (done: unknown) => kind === "main" && !window.gone && this.lists.took(done),
            setWidgets: () => undefined,
            setLabels: () => undefined,
            broadcastRefresh: () => undefined,
            pageReady: () => undefined,
          },
      phone: this.phone
        ? {
            pin: async () => false,
            setTargets: () => undefined,
            takeLaunch: async () => null,
            pictureReady: () => undefined,
          }
        : null,
      live: true,
    } as unknown as Host;
    return { app, host, window };
  }
  /**
   * The page the app opens unseen with every window closed (DT-51), until it ends: how. `user`: who is in, nobody with
   * "", as the app knows it each time it is asked.
   */
  async unseen(user: () => string = () => "ejemplo"): Promise<string> {
    const { dir, files, name } = this;
    const { copyUnseen } = await import("./unseen.ts");
    const settings = () => ({
      serverUrl: "https://boni.example.com",
      hasToken: user() !== "",
      user: user(),
    });
    let tell = (_: ShellEvent) => undefined as void;
    const told: string[] = [];
    const ended = await copyUnseen(
      {
        transport: {
          request: async (method: string, path: string, body?: unknown) => {
            const net = typeof this.net === "function" ? this.net(method, path) : this.net;
            this.asked.push(`${method} ${path}`);
            const a = net === "down" ? null : await this.send(name, method, path, body);
            tell({ type: "settings", settings: settings() } as ShellEvent);
            if (!a) return { ok: false, offline: true, message: "refused" };
            const { status, text } = this.old && /copy\?/.test(path) ? NO_ROUTE : a;
            return { ok: true, status, body: text };
          },
        },
        store: { read: async (n: string) => files.get(n) ?? null },
        getSettings: async () => settings(),
        onEvent: (cb: (e: ShellEvent) => void) => {
          tell = cb;
          return () => undefined;
        },
        changeMade: (ops: readonly MadeOp[]) => changeMade(dir, ops),
        copied: (how: string) => void told.push(how),
      } as unknown as Host,
      this.tables,
    );
    if (told.join() !== ended) throw new Error(`told ${told}, and it was ${ended}`);
    return ended;
  }
  /** Who was in signs out, and `user` signs in, as the app's window is told of it. */
  signedIn(user: string) {
    const { settings, window } = this;
    if (!settings) return;
    const tell = (s: object) =>
      window?.tell({ type: "settings", settings: { ...settings, ...s } } as ShellEvent);
    tell({ hasToken: false, user: "" });
    tell({ user });
  }
  /** The session closed from elsewhere is open again, for the same account or another. */
  back(user = "ejemplo", net: Net = "up") {
    this.net = net;
    const { settings, window } = this;
    if (settings) window?.tell({ type: "settings", settings: { ...settings, user } } as ShellEvent);
  }
  /** Closed at once: its page does nothing more, and what it was doing has no answer. */
  close() {
    this.own?.close();
    if (this.window) this.window.gone = true;
    this.window = null;
    this.app = null;
  }
  /** A file of the shell's on the disk, as it is; null: none. */
  disk(name: string): string | null {
    try {
      return readFileSync(join(this.dir, name), "utf8");
    } catch {
      return null;
    }
  }
  get state() {
    if (!this.app) throw new Error("closed");
    return this.app.useStore.getState();
  }
  /** Another app is in front of it, or it is again. */
  behind(hidden: boolean) {
    const value = hidden ? "hidden" : "visible";
    Object.defineProperty(document, "visibilityState", { value, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }
  /** Everything of the server's in its copy. */
  async copied() {
    const { app } = this;
    if (!app) throw new Error("closed");
    const from = this.asked.length;
    app.offlineCopy.again();
    await until(() => {
      const passed = this.asked.slice(from).some((a) => a.includes("data/copy"));
      const { ended } = app.offlineCopy.get();
      // Its other window had begun it again.
      if (passed && ended === "stopped") app.offlineCopy.again();
      if (!passed || ended !== "done") throw new Error(`copy: ${passed} ${ended}`);
    });
  }
  /** The shell says this to its window. */
  tell(e: ShellEvent) {
    this.window?.tell(e);
  }
  /** Out of reach, and the app knows it. */
  async out() {
    this.net = "down";
    this.tick();
  }
  /** What the app asks the server, as it reads it. */
  agent = () => new AgentApi(this.transport as Transport);
  /** The minute's turn of the shell's: what waits goes. */
  tick() {
    for (const w of [this.own, this.window])
      w?.tell({ type: "tick", minute: 1, queue: false } as ShellEvent);
  }
  /** How many records its copy has. */
  get kept() {
    return this.tables.count("rows");
  }
  /** What waits here, of both lists. */
  waits() {
    const made = JSON.parse(this.disk("made-offline.json") ?? "[]") as Any[];
    const unsent = readdirSync(this.dir)
      .filter((n) => /^unsent.*\.json$/.test(n))
      .flatMap((n) => JSON.parse(this.disk(n) ?? "[]") as Any[]);
    return [...made.filter((x) => x.kind !== "sent"), ...unsent];
  }
}
