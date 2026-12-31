import { execFile } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { label } from "@boni/entities";
import { issueSession, keepsServer, wrappedKeysIn } from "@boni/identity";
import { timeouts } from "@boni/pace";
import { openUserStore, type UserStore, wrappedKeyProvider } from "@boni/store";
import { afterAll, beforeAll, expect, it } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser, login } from "./auth.ts";
import {
  backupNow,
  backupStoresNow,
  CopiesSeen,
  openSystemCopy,
  type StoreBackups,
  sealSystemCopy,
} from "./backups.ts";
import { CopiesOut } from "./copiesOut.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { makeApp, serve } from "./http.ts";
import { loadKey } from "./secret.ts";

/**
 * D-115: the account's sealed copies, as its desktop app takes them to another computer. The app's own code
 * (apps/boni-desktop/mirror.cjs) brings them here, from the real server over HTTP.
 */
const { bringAll } = createRequire(import.meta.url)("../../boni-desktop/mirror.cjs") as {
  bringAll(o: {
    dir: string;
    get(path: string): Promise<Response>;
    wanted(): boolean;
    progress(): void;
    now(): number;
    sleep(): Promise<void>;
    spare: number;
  }): Promise<{ id: string; day: string; error: string }>;
};

const PASSWORD = "una contraseña larga de ejemplo";
const DEVICE = "portatil-de-ejemplo";
const own = label("user", "personal", []);
let dir: string;
let backups: string;
let db: Db;
let host: AgentHost;
let store: UserStore;
let seen: CopiesSeen;
let o: StoreBackups;
let tailnet: string;
let pub: string;
let token: string;
let app: ReturnType<typeof makeApp>;
const servers: ReturnType<typeof serve>[] = [];

const listen = async (entry: "tailnet" | "public", over = app) => {
  const s = serve(over, entry);
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
};
const get = (path: string, as = token, base = tailnet) =>
  fetch(`${base}/${path}`, { headers: { authorization: `Bearer ${as}` } });
const part = (name: string, from = 0, as = token) =>
  get(`api/backups/part?name=${encodeURIComponent(name)}&from=${from}`, as);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-copies-out-"));
  backups = join(dir, "backups");
  db = openDb(join(dir, "system.db"));
  addUser(db, "ejemplo", PASSWORD);
  addUser(db, "otra", PASSWORD);
  token = login(db, "ejemplo", PASSWORD, DEVICE, "tailnet")?.token as string;
  host = new AgentHost({ dataDir: dir, providers: null });
  store = host.store(1);
  store.applySchema(
    {
      op: "create_type",
      type: {
        id: "t_libro",
        key: "libro",
        name: "Libros",
        fields: [{ id: "f_titulo", key: "titulo", name: "Título", type: "text", label: own }],
        titleField: "f_titulo",
        sensitivity: "personal",
        schemaVersion: 1,
        label: own,
      },
    },
    { actor: "user" },
  );
  store.create("t_libro", { f_titulo: { value: "Ejemplo", label: own } }, { actor: "user" });
  host.store(2);
  const master = loadKey(join(dir, "system.db"));
  o = {
    usersDir: join(dir, "users"),
    accounts: () => [1, 2],
    store: (a) => host.store(a),
    master,
  };
  backupStoresNow(db, backups, 14, o);
  backupNow(db, backups, 14);
  sealSystemCopy(backups, master);
  seen = new CopiesSeen(backups);
  for (const n of readdirSync(backups)) if (/^user-.*sealed$/.test(n)) seen.put(n, "whole");
  const keys = wrappedKeyProvider(master, wrappedKeysIn(db));
  const opts = { db, agent: host, key: master, feeds: new Feeds(async () => "") };
  app = makeApp({
    ...opts,
    copies: new CopiesOut(
      seen,
      (a) => keys.dataKey(String(a)),
      (a) => keepsServer(db, a),
    ),
  });
  tailnet = await listen("tailnet");
  pub = await listen("public");
});
afterAll(async () => {
  for (const s of servers) s.close();
  app.close();
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const plain = () => readdirSync(backups).find((n) => /^boni-calendar-.*\.db$/.test(n)) as string;
const sealedOf = (a: number) =>
  readdirSync(backups).find((n) => n.startsWith(`user-${a}-`) && n.endsWith(".sealed")) as string;

it("D-115 · system.db leaves sealed: what the plain copy says in clear, the one given does not", async () => {
  // Names of devices and of accounts are in the plain one, for whoever has the file.
  expect(readFileSync(join(backups, plain())).includes(DEVICE)).toBe(true);
  const name = `${plain()}.sealed`;
  const out = Buffer.from(await (await part(name)).arrayBuffer());
  expect(out).toEqual(readFileSync(join(backups, name)));
  for (const said of [DEVICE, "ejemplo", "scrypt$", "SQLite format"])
    expect(out.includes(said), said).toBe(false);
  expect((await part(plain())).status).toBe(404);
  // Only secret.key opens it.
  const back = join(dir, "back.db");
  expect(() => openSystemCopy(join(backups, name), Buffer.alloc(32), back)).toThrow();
  expect(existsSync(back)).toBe(false);
  openSystemCopy(join(backups, name), o.master, back);
  expect(readFileSync(back)).toEqual(readFileSync(join(backups, plain())));
});

it("D-115 · sealed once a day, again when that day's copy is made again, and gone with it", () => {
  const folder = mkdtempSync(join(dir, "sealing-"));
  const day = (d: number) => backupNow(db, folder, 1, new Date(Date.UTC(2026, 9, d))) as string;
  const first = day(1);
  expect(sealSystemCopy(folder, o.master)).toBe(`${first}.sealed`);
  expect(sealSystemCopy(folder, o.master)).toBeNull();
  const was = readFileSync(`${first}.sealed`);
  copyFileSync(join(backups, plain()), first);
  // Made again after it was sealed, whatever the disk's clock says of the same instant.
  const { atime, mtimeMs } = statSync(`${first}.sealed`);
  utimesSync(first, atime, new Date(mtimeMs + 1000));
  expect(sealSystemCopy(folder, o.master)).toBe(`${first}.sealed`);
  expect(readFileSync(`${first}.sealed`).equals(was)).toBe(false);
  const second = day(2);
  sealSystemCopy(folder, o.master);
  expect(readdirSync(folder).map((n) => join(folder, n))).toEqual([second, `${second}.sealed`]);
  // One made with the clock years ahead does not keep the next ones from being sealed, whatever their instant.
  const ahead = backupNow(db, folder, 9, new Date(Date.UTC(2030, 0, 1))) as string;
  expect(sealSystemCopy(folder, o.master, ahead)).toBe(`${ahead}.sealed`);
  utimesSync(ahead, atime, new Date(Date.UTC(2030, 0, 1)));
  const third = backupNow(db, folder, 9, new Date(Date.UTC(2026, 9, 3))) as string;
  expect(sealSystemCopy(folder, o.master, third)).toBe(`${third}.sealed`);
  expect(sealSystemCopy(folder, o.master, third)).toBe(`${third}.sealed`);
});

it("D-125 DT-54 D-115 · another account has its own copies, and not the one of system.db, which is everybody's", async () => {
  const other = issueSession(db, "otra", "portatil-de-otra", { listener: "tailnet" })?.token;
  const list = await (await get("api/backups", other)).json();
  expect(list).toMatchObject({ copies: [{ name: sealedOf(2) }], system: [], keeps: false });
  expect((await part(sealedOf(2), 0, other)).status).toBe(200);
  expect((await part(`${plain()}.sealed`, 0, other)).status).toBe(404);
  expect((await part(`${plain()}.sealed`)).status).toBe(200);
});

it("D-115 · only the account's own, from a personal device, and never on the public entry", async () => {
  const list = (await (await get("api/backups")).json()) as {
    copies: { name: string }[];
    system: { name: string }[];
  };
  expect(list.copies.map((c) => c.name)).toEqual([sealedOf(1)]);
  expect(list.system.map((c) => c.name)).toEqual([`${plain()}.sealed`]);
  const paths = ["api/backups", `api/backups/part?name=${sealedOf(1)}`];
  const shared = issueSession(db, "ejemplo", "tele-de-ejemplo", { listener: "tailnet" })?.token;
  db.prepare("UPDATE devices SET trust = 'shared' WHERE name = 'tele-de-ejemplo'").run();
  const assistant = issueSession(db, "ejemplo", "asistente", {
    listener: "tailnet",
    scope: ["read"],
  })?.token;
  for (const p of paths) {
    expect((await get(p)).status).toBe(200);
    expect((await get(p, token, pub)).status).toBe(404);
    expect((await get(p, "nadie")).status).toBe(401);
    expect((await get(p, shared)).status).toBe(403);
    expect((await get(p, assistant)).status).toBe(403);
  }
  // Another account's, what is not a copy, and any path that leaves the folder.
  writeFileSync(join(backups, "user-1-notas.txt"), "x");
  for (const name of [
    sealedOf(2),
    `${sealedOf(2)}.files`,
    `user-2-files/${"a".repeat(64)}`,
    "user-1-notas.txt",
    "../secret.key",
    "../system.db",
    "user-1-files/../../secret.key",
    "user-1-files/..",
    `./${sealedOf(1)}`,
    "",
  ])
    expect((await part(name)).status, name).toBe(404);
  for (const from of [-1, 1.5, Number.NaN])
    expect((await part(sealedOf(1), from)).status).toBe(404);
  // A few at once: the parts nobody has read yet are in the server's memory.
  const copies = new CopiesOut(
    seen,
    () => Buffer.alloc(32),
    () => true,
  );
  const rooms = Array.from({ length: 8 }, () => copies.enter());
  expect(copies.enter()).toBeNull();
  rooms[0]?.();
  rooms[0]?.();
  expect(copies.enter()).not.toBeNull();
  expect(copies.enter()).toBeNull();
  // And each request leaves its place when it ends.
  for (let i = 0; i < 20; i++) expect((await get("api/backups")).status).toBe(200);
  // A server that makes no copies says so.
  const none = makeApp({ db, agent: host, key: o.master, feeds: new Feeds(async () => "") });
  const base = await listen("tailnet", none);
  expect((await get("api/backups", token, base)).status).toBe(503);
  none.close();
});

it("D-115 · what the desktop app brought and secret.key give the whole server back, by the steps of docs/servidor.md", {
  timeout: 4 * timeouts().testTimeout,
}, async () => {
  const bytes = [1, 2].map((n) => new Uint8Array(5 * 1024 * 1024).fill(n));
  const shas = bytes.map((b) => store.putFile(b, "image/png"));
  for (const n of [sealedOf(1), `${sealedOf(1)}.files`]) rmSync(join(backups, n));
  backupStoresNow(db, backups, 14, o);
  seen.put(sealedOf(1), "whole");
  const pc = join(dir, "pc");
  mkdirSync(pc);
  writeFileSync(join(pc, "algo.txt"), "");
  const bring = () =>
    bringAll({
      dir: join(pc, "copias"),
      get: async (p) => {
        const r = await get(p);
        expect(r.status).toBe(200);
        return r;
      },
      wanted: () => true,
      progress: () => undefined,
      now: Date.now,
      sleep: async () => undefined,
      spare: 0,
    });
  const { id, error, day } = await bring();
  expect({ error, day }).toEqual({ error: "", day: /\d{4}-\d{2}-\d{2}/.exec(plain())?.[0] });
  const kept = join(pc, "copias", `servidor-${id}`);
  // Everything of the account's folder but system.db in clear, byte by byte; and no key.
  const names = (f: string) =>
    readdirSync(f, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name).slice(f.length + 1))
      .sort();
  expect(names(kept)).toEqual(
    names(backups).filter((n) => n !== plain() && !/^user-(2-|1-notas)/.test(n)),
  );
  for (const n of names(kept))
    expect(readFileSync(join(kept, n)).equals(readFileSync(join(backups, n))), n).toBe(true);

  // The server is lost. Another machine: that folder as `backups/`, and the key from where it is kept.
  const now = join(dir, "now");
  mkdirSync(now);
  cpSync(kept, join(now, "backups"), { recursive: true });
  copyFileSync(join(dir, "secret.key"), join(now, "secret.key"));
  const cli = (...args: string[]) =>
    new Promise<{ code: number; said: string }>((ok) =>
      execFile(
        process.execPath,
        [join(import.meta.dirname, "cli.ts"), ...args],
        { env: { ...process.env, BONI_DB: join(now, "boni-calendar.db") } },
        (e, out, err) => ok({ code: e ? Number(e.code) : 0, said: out + err }),
      ),
    );
  const checked = await cli("check-backups");
  expect(checked.said).toMatch(/ok {2}boni-calendar-.*sealed: the keys of 2 accounts/);
  expect(checked.said).toMatch(/ok {2}account 1: its newest whole copy is of/);
  // Each account's app brings its own copies alone: the other's are said to be missing.
  expect(checked).toMatchObject({ code: 1, said: expect.stringContaining("BAD account 2: no") });
  const system = join(now, "backups", `${plain()}.sealed`);
  expect(await cli("restore-system", system)).toMatchObject({ code: 0 });
  // Never over one that is there.
  expect(await cli("restore-system", system)).toMatchObject({
    code: 1,
    said: expect.stringContaining("exists"),
  });
  const at = join(now, "users", "1.db");
  expect(await cli("restore", "ejemplo", join(now, "backups", sealedOf(1)), at)).toMatchObject({
    code: 0,
    said: expect.stringContaining("restored, 2 files"),
  });
  const back = openUserStore(at);
  expect(back.list("t_libro").map((s) => s.entity.values.f_titulo)).toEqual(["Ejemplo"]);
  // Compared as bytes: `toEqual` walks these 10 MB one by one and took 23 s.
  expect(
    shas.map((s, i) =>
      Buffer.from(bytes[i] ?? []).equals(back.getFile(s)?.data ?? new Uint8Array()),
    ),
  ).toEqual([true, true]);
  back.close();
  const system2 = openDb(join(now, "system.db"));
  // His devices keep their session.
  expect(login(system2, "ejemplo", PASSWORD, DEVICE, "tailnet")).not.toBeNull();
  system2.close();
});
