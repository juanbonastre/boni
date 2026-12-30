import { randomBytes } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { label } from "@boni/entities";
import { wrappedKeysIn } from "@boni/identity";
import { checkBackup, openUserStore, restoreBackup, wrappedKeyProvider } from "@boni/store";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser, SESSION_IDLE_MS } from "./auth.ts";
import {
  backupNow,
  backupStoresNow,
  backupsKept,
  type CheckCopy,
  CopiesSeen,
  type StoreBackups,
  startBackups,
} from "./backups.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { AT_ONCE } from "./health.ts";
import { makeServer } from "./http.ts";
import { clientAddress, LoginGuard } from "./limits.ts";
import { calendarDef, seed } from "./seed.test-util.ts";

/** Phase 6: what the server needs before it is reachable from the internet. */
const PASSWORD = "una contraseña larga de ejemplo";
let dir: string;
let db: Db;
let host: AgentHost;
let base: string;
let server: ReturnType<typeof makeServer>;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-server-hardening-"));
  mkdirSync(join(dir, "web"));
  mkdirSync(join(dir, "web2"));
  writeFileSync(join(dir, "web", "index.html"), "<!doctype html><title>Boni Calendar</title>");
  writeFileSync(join(dir, "web2", "secreto.txt"), "no");
  db = openDb(join(dir, "db.sqlite"));
  addUser(db, "elena", PASSWORD);
  addUser(db, "otra", PASSWORD);
  // Each account with a calendar of its own (its data apart from the backups' test below).
  host = new AgentHost({ dataDir: join(dir, "data"), providers: null });
  for (const account of [1, 2])
    seed(
      host.store(account),
      [
        {
          key: "docencia",
          name: "Docencia",
          folder: "agenda/docencia/",
          calendar: calendarDef("docencia", "Docencia", "agenda/docencia"),
        },
      ],
      {},
    );
  server = makeServer({
    db,
    agent: host,
    key: randomBytes(32),
    feeds: new Feeds(async () => ""),
    webDir: join(dir, "web"),
    guard: new LoginGuard({ perUser: 3, perAddress: 6, windowMs: 60_000, perMinute: 100 }),
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  host.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const login = (user: string, password: string, from = "203.0.113.7") =>
  fetch(`${base}/api/login`, {
    method: "POST",
    headers: { "x-forwarded-for": from },
    body: JSON.stringify({ user, password, device: "prueba" }),
  });

describe("logging in from the internet", () => {
  it("a user locked after failed attempts keeps the sessions it has; other users are not affected", async () => {
    const token = ((await (await login("elena", PASSWORD)).json()) as { token: string }).token;
    for (let i = 0; i < 3; i++)
      expect((await login("elena", "mal", `198.51.100.${i}`)).status).toBe(401);
    const locked = await login("elena", PASSWORD, "198.51.100.9");
    expect(locked.status).toBe(429);
    expect(locked.headers.get("retry-after")).toBe("900");
    // The phone already logged in goes on working; another account can log in.
    expect(
      (await fetch(`${base}/api/me`, { headers: { authorization: `Bearer ${token}` } })).status,
    ).toBe(200);
    expect((await login("otra", PASSWORD, "198.51.100.10")).status).toBe(200);
  });

  it("one address guessing several names is stopped too", async () => {
    for (let i = 0; i < 6; i++) await login(`nadie${i}`, "mal", "192.0.2.50");
    expect((await login("otra", PASSWORD, "192.0.2.50")).status).toBe(429);
    expect((await login("otra", PASSWORD, "192.0.2.51")).status).toBe(200);
  });

  it("trusts X-Forwarded-For only from the local proxy (Tailscale serve)", () => {
    expect(clientAddress("127.0.0.1", "203.0.113.7, 10.0.0.1")).toBe("203.0.113.7");
    expect(clientAddress("100.64.1.2", "203.0.113.7")).toBe("100.64.1.2");
    // The public node's sidecar over an internal network, when it is named as a proxy.
    const proxies = new Set(["172.31.250.2"]);
    expect(clientAddress("::ffff:172.31.250.2", "203.0.113.7", proxies)).toBe("203.0.113.7");
    expect(clientAddress("172.31.250.3", "203.0.113.7", proxies)).toBe("172.31.250.3");
    expect(clientAddress("::1", undefined)).toBe("::1");
  });

  it("forgets failures after the window, and counts attempts overall", () => {
    let now = 0;
    const g = new LoginGuard(
      { perUser: 2, perAddress: 99, windowMs: 1000, perMinute: 3 },
      () => now,
    );
    g.failed("elena", "a");
    g.failed("elena", "a");
    expect(g.allow("elena", "a")).toBe(false);
    now = 1500;
    expect(g.allow("elena", "a")).toBe(true);
    expect(g.allow("otra", "b")).toBe(true);
    expect(g.allow("otra", "b")).toBe(false); // the 4th attempt in a minute (3 allowed)
  });

  it("a session not used for months ends", async () => {
    const token = (
      (await (await login("otra", PASSWORD, "192.0.2.60")).json()) as { token: string }
    ).token;
    db.prepare("UPDATE sessions SET last_seen = ?").run(Date.now() - SESSION_IDLE_MS - 1000);
    expect(
      (await fetch(`${base}/api/me`, { headers: { authorization: `Bearer ${token}` } })).status,
    ).toBe(401);
  });
});

describe("answers", () => {
  it("the web app comes with security headers and nothing outside its folder is served", async () => {
    const page = await fetch(`${base}/`);
    expect(page.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(page.headers.get("x-content-type-options")).toBe("nosniff");
    expect(page.headers.get("strict-transport-security")).toContain("max-age=");
    expect((await fetch(`${base}/api/me`)).headers.get("x-content-type-options")).toBe("nosniff");
    // A sibling folder whose name starts like the web app's.
    expect((await fetch(`${base}/..%2Fweb2%2Fsecreto.txt`)).status).toBe(404);
    expect((await fetch(`${base}/%2e%2e/web2/secreto.txt`)).status).toBe(404);
  });
});

describe("backups", () => {
  it("one consistent copy a day, keeping the last ones", () => {
    const out = join(dir, "backups");
    for (let d = 1; d <= 5; d++) backupNow(db, out, 3, new Date(Date.UTC(2026, 9, d)));
    expect(readdirSync(out).sort()).toEqual([
      "boni-calendar-2026-10-03.db",
      "boni-calendar-2026-10-04.db",
      "boni-calendar-2026-10-05.db",
    ]);
    expect(backupNow(db, out, 3, new Date(Date.UTC(2026, 9, 5)))).toBeNull(); // already made today
    const copy = openDb(join(out, "boni-calendar-2026-10-05.db"));
    expect((copy.prepare("SELECT COUNT(*) AS n FROM accounts").get() as { n: number }).n).toBe(2);
    copy.close();
    expect(existsSync(join(out, "secret.key"))).toBe(false);
  });

  it("each account's store, encrypted with the account's key", () => {
    const users = join(dir, "users");
    mkdirSync(users, { recursive: true });
    const store = openUserStore(join(users, "1.db"));
    const own = label("user", "personal", []);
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
    store.create("t_libro", { f_titulo: { value: "MARCA-LIBRO", label: own } }, { actor: "user" });
    const out = join(dir, "backups-stores");
    const master = randomBytes(32);
    const o = { usersDir: users, accounts: () => [1, 2], store: () => store, master };
    for (let d = 1; d <= 4; d++) backupStoresNow(db, out, 2, o, new Date(Date.UTC(2026, 9, d)));
    expect(readdirSync(out).sort()).toEqual([
      "user-1-2026-10-03.db.sealed",
      "user-1-2026-10-03.db.sealed.files",
      "user-1-2026-10-04.db.sealed",
      "user-1-2026-10-04.db.sealed.files",
    ]);
    const sealed = readFileSync(join(out, "user-1-2026-10-04.db.sealed"));
    expect(sealed.includes(Buffer.from("MARCA-LIBRO"))).toBe(false);
    // Opened with the account's own key (kept wrapped in system.db), and only with it.
    const key = wrappedKeyProvider(master, wrappedKeysIn(db)).dataKey("1");
    restoreBackup(join(out, "user-1-2026-10-04.db" + ".sealed"), key, join(dir, "back.db"));
    const back = openUserStore(join(dir, "back.db"));
    expect(back.list("t_libro").map((s) => s.entity.values.f_titulo)).toEqual(["MARCA-LIBRO"]);
    back.close();
    const other = wrappedKeyProvider(master, wrappedKeysIn(db)).dataKey("2");
    expect(() =>
      restoreBackup(join(out, "user-1-2026-10-04.db.sealed"), other, join(dir, "x.db")),
    ).toThrow();
    store.close();
  });

  it("DT-04 · a copy seals only the files the copies lack, a file no kept copy lists goes, and restoring one gives the whole store", () => {
    const users = join(dir, "users-files");
    mkdirSync(users, { recursive: true });
    let day = Date.UTC(2026, 9, 1);
    const store = openUserStore(join(users, "1.db"), { now: () => day });
    const out = join(dir, "backups-files");
    const master = randomBytes(32);
    db.exec("DELETE FROM data_keys"); // the test above wrapped them with another master key
    const o = { usersDir: users, accounts: () => [1], store: () => store, master };
    const files = join(out, "user-1-files");
    const first = store.putFile(new Uint8Array(300_000).fill(1), "image/png");
    backupStoresNow(db, out, 2, o, new Date(day));
    expect(readdirSync(files)).toHaveLength(1);
    // Sealed: neither its bytes nor its hash are in the folder's names.
    expect(readdirSync(files)[0]).not.toBe(first);
    // The next day's copy adds only the new file.
    day += 86_400_000;
    const second = store.putFile(new Uint8Array(200_000).fill(2), "application/pdf");
    expect(backupStoresNow(db, out, 2, o, new Date(day))[0]).toMatch(/files: 2, 1 new\)$/);
    expect(readdirSync(files)).toHaveLength(2);
    // The first file is no longer cited and swept away after 30 days (DT-03); once no kept copy lists it, it goes.
    day += 31 * 86_400_000;
    store.files.sweep(day - 31 * 86_400_000);
    expect(store.files.sweep(day).removed).toBe(2);
    for (let d = 0; d < 2; d++) backupStoresNow(db, out, 2, o, new Date(day + d * 86_400_000));
    expect(readdirSync(files)).toHaveLength(0);
    // A copy that names a file gives it back whole into the restored store's own folder.
    const again = store.putFile(new Uint8Array(250_000).fill(3), "image/png");
    backupStoresNow(db, out, 2, o, new Date(day + 2 * 86_400_000));
    const key = wrappedKeyProvider(master, wrappedKeysIn(db)).dataKey("1");
    const sealed = join(
      out,
      `user-1-${new Date(day + 2 * 86_400_000).toISOString().slice(0, 10)}.db.sealed`,
    );
    const back = join(dir, "restored", "1.db");
    mkdirSync(join(dir, "restored"));
    expect(restoreBackup(sealed, key, back, files)).toEqual({ files: 1, missing: [] });
    const restored = openUserStore(back);
    expect(restored.getFile(again)?.data).toEqual(new Uint8Array(250_000).fill(3));
    expect(restored.getFile(second)).toBeNull();
    restored.close();
    store.close();
  });

  /** A server's folder with one account that has a store and a file, and rounds of copies run on it. */
  const copying = () => {
    const root = mkdtempSync(join(tmpdir(), "boni-copies-"));
    const users = join(root, "users");
    mkdirSync(users);
    const sys = openDb(join(root, "system.db"));
    addUser(sys, "ejemplo", "ejemplo-largo-1234");
    const store = openUserStore(join(users, "1.db"));
    const sha = store.putFile(new Uint8Array(200_000).fill(7), "image/png");
    const out = join(root, "backups");
    const master = randomBytes(32);
    const o: StoreBackups = { usersDir: users, accounts: () => [1], store: () => store, master };
    /** Copies made here from now on, not by their thread: for a disk that refuses, and for a clock that is not real. */
    const copyHere = () => {
      o.copy = async (_, ...to) => store.backupTo(...to);
    };
    /** The store as a newer server leaves it: with one migration more than this one knows. */
    const newer = () => {
      const file = new DatabaseSync(join(users, "1.db"));
      const v = file.prepare("PRAGMA user_version").get() as { user_version: number };
      file.exec(`CREATE TABLE later (id TEXT); PRAGMA user_version = ${v.user_version + 1}`);
      file.close();
    };
    const today = new Date().toISOString().slice(0, 10);
    /** One round, as the server's start runs it: its code once every copy is made and opened. */
    const round = (keep = 14, check?: CheckCopy) =>
      new Promise<string | null>((done) => {
        const stop = startBackups(
          sys,
          out,
          keep,
          o,
          (code) => {
            setImmediate(() => stop());
            done(code);
          },
          check,
        );
      });
    const names = {
      system: join(out, `boni-calendar-${today}.db`),
      sealed: join(out, `user-1-${today}.db.sealed`),
      files: join(out, "user-1-files"),
    };
    const keyIn = (db: ReturnType<typeof openDb>) =>
      wrappedKeyProvider(master, wrappedKeysIn(db)).dataKey("1");
    /** The day's copy opened with the key in the day's system.db, as from nothing. */
    let n = 0;
    const back = () => {
      const copy = openDb(names.system);
      try {
        return restoreBackup(names.sealed, keyIn(copy), join(root, `back-${n++}.db`), names.files);
      } finally {
        copy.close();
      }
    };
    const close = () => {
      store.close();
      sys.close();
      rmSync(root, { recursive: true, force: true });
    };
    return { sys, store, sha, out, users, names, o, copyHere, newer, round, back, close };
  };

  const whole = { records: 0, files: 0, missing: [] };

  it("DT-36 · a store's copy is made by a thread of its own: the server's connection does none of it, goes on writing, and keeps the files it has to read", async () => {
    const c = copying();
    try {
      const here = vi.spyOn(c.store, "backupTo");
      const hold = vi.spyOn(c.store.files, "hold");
      const going = c.round();
      expect(c.store.files.held()).toBe(true);
      // Written while it is copied: what the copy has is whole either way.
      c.store.putFile(new Uint8Array(100_000).fill(9), "image/png");
      expect(await going).toBeNull();
      expect(here).not.toHaveBeenCalled();
      expect(hold).toHaveBeenCalledTimes(1);
      expect(c.store.files.held()).toBe(false);
      expect(c.back().missing).toEqual([]);
      // What the disk refuses its thread is told as what it is, and holds nothing afterwards.
      rmSync(c.names.sealed);
      rmSync(c.names.files, { recursive: true });
      writeFileSync(c.names.files, "not a folder");
      expect(await c.round()).toBe("failed");
      expect(existsSync(c.names.sealed)).toBe(false);
      expect(c.store.files.held()).toBe(false);
    } finally {
      c.close();
    }
  });

  it("A-58 · the first day's copies open with that day's system.db; an account made later that day has its key in it too", async () => {
    const c = copying();
    try {
      expect(await c.round()).toBeNull();
      expect(c.back()).toEqual({ files: 1, missing: [] });
      const n = () => {
        const d = openDb(c.names.system);
        const r = (d.prepare("SELECT count(*) AS n FROM data_keys").get() as { n: number }).n;
        d.close();
        return r;
      };
      expect(n()).toBe(1);
      addUser(c.sys, "otra", "ejemplo-largo-1234");
      wrappedKeyProvider(randomBytes(32), wrappedKeysIn(c.sys)).dataKey("2");
      await c.round();
      expect(n()).toBe(2);
    } finally {
      c.close();
    }
  });

  it("A-58 · a copy cut half way, or whose file is damaged, is not taken as the day's: it is opened, made again whole, and what a stop left is cleared", async () => {
    const c = copying();
    try {
      await c.round();
      truncateSync(c.names.sealed, 5000);
      rmSync(`${c.names.sealed}.files`);
      truncateSync(c.names.system, 5000);
      for (const f of [".tmp-99", ".tmp-99-journal"]) writeFileSync(c.names.sealed + f, "plain");
      for (const f of [".copying", ".copying-journal", ".checking", ".checking.partial"])
        writeFileSync(join(c.users, `1.db${f}`), "plain");
      writeFileSync(`${c.names.sealed}.partial`, "half");
      expect(await c.round()).toBeNull();
      expect(c.back()).toEqual({ files: 1, missing: [] });
      expect(readdirSync(c.out).filter((n) => /tmp|partial/.test(n))).toEqual([]);
      expect(readdirSync(c.users).filter((n) => /copying|checking/.test(n))).toEqual([]);
      // Cut short, and with one byte changed and its size the same: sealed again from the server's own file.
      const one = join(c.names.files, readdirSync(c.names.files)[0] as string);
      for (const hurt of [
        () => truncateSync(one, 5000),
        () => {
          const b = readFileSync(one);
          b[5000] = (b[5000] as number) ^ 1;
          writeFileSync(one, b);
        },
      ]) {
        hurt();
        expect(await c.round()).toBeNull();
        expect(c.back()).toEqual({ files: 1, missing: [] });
      }
    } finally {
      c.close();
    }
  });

  it("A-58 · A-59 · a server from before still makes the day's copy of a store that a newer one has opened", async () => {
    const c = copying();
    try {
      c.newer();
      expect(await c.round()).toBeNull();
      expect(c.back()).toEqual({ files: 1, missing: [] });
    } finally {
      c.close();
    }
  });

  it("A-58 · A-56 · every copy kept is opened once and said, the older ones too, without another made for them or a notice", async () => {
    const c = copying();
    try {
      await c.round();
      const at = (name: string) => join(c.out, `user-1-${name}.db.sealed`);
      for (const name of ["2026-01-02", "2026-01-03", "before-d2-2026-01-03"]) {
        copyFileSync(c.names.sealed, at(name));
        copyFileSync(`${c.names.sealed}.files`, `${at(name)}.files`);
      }
      truncateSync(at("2026-01-02"), 100);
      const seen = new CopiesSeen(c.out);
      expect(seen.of(1).map((x) => x.state)).toEqual([null, null, null, null]);
      const codes: (string | null)[] = [];
      const opened: string[] = [];
      const check: CheckCopy = async (file, key, files, tmp) => {
        opened.push(file);
        return checkBackup(file, key, files, tmp);
      };
      const stop = startBackups(c.sys, c.out, 14, c.o, (x) => codes.push(x), check, seen);
      await vi.waitFor(() => expect(seen.left(1)).toEqual([]));
      stop();
      expect(codes).toEqual([null]);
      expect(opened).toEqual([
        c.names.sealed,
        at("before-d2-2026-01-03"),
        at("2026-01-03"),
        at("2026-01-02"),
      ]);
      expect(seen.of(1).slice(1)).toEqual([
        { day: "2026-01-03", before: false, state: "whole", lost: 0 },
        { day: "2026-01-03", before: true, state: "whole", lost: 0 },
        { day: "2026-01-02", before: false, state: "damaged", lost: 0 },
      ]);
      // One made again over it is another copy; a disk with no room to open it calls it nothing.
      copyFileSync(at("2026-01-03"), at("2026-01-02"));
      const full: CheckCopy = async (file, key, files, tmp) => {
        if (file === at("2026-01-02")) throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" });
        return checkBackup(file, key, files, tmp);
      };
      const again: (string | null)[] = [];
      const end = startBackups(c.sys, c.out, 14, c.o, (x) => again.push(x), full, seen);
      await vi.waitFor(() => expect(again).toEqual([null]));
      await new Promise((r) => setImmediate(r));
      end();
      expect(seen.left(1)).toEqual(["user-1-2026-01-02.db.sealed"]);
      // One that went is not said.
      rmSync(at("before-d2-2026-01-03"));
      expect(seen.of(1).map((x) => x.state)).toEqual(["whole", "whole", null]);
      expect(seen.of(2)).toEqual([]);
    } finally {
      c.close();
    }
  });

  it("A-58 · a disk that fills while a copy is made leaves none with the day's name; one that never opens, or lacks a file the server lost, is said; and no older copy goes until a new one opens", async () => {
    const c = copying();
    try {
      await c.round();
      // Two earlier days, whole.
      const day = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
      const older = [-2, -1].map((d) => join(c.out, `user-1-${day(d)}.db.sealed`));
      for (const f of older) {
        renameSync(c.names.sealed, f);
        renameSync(`${c.names.sealed}.files`, `${f}.files`);
        await c.round();
      }
      rmSync(c.names.sealed);
      c.copyHere();
      const full = vi.spyOn(c.store, "backupTo").mockImplementation(() => {
        throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" });
      });
      expect(await c.round(1)).toBe("disk-full");
      expect([existsSync(c.names.sealed), ...older.map((f) => existsSync(f))]).toEqual([
        false,
        true,
        true,
      ]);
      full.mockRestore();
      const never: CheckCopy = async () => {
        throw new Error("Unsupported state or unable to authenticate data");
      };
      expect(await c.round(1, never)).toBe("damaged");
      expect(older.map((f) => existsSync(f))).toEqual([true, true]);
      // No room to open it: that says nothing of the copy, and it is told as what it is.
      const noRoom: CheckCopy = async () => {
        throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" });
      };
      expect(await c.round(1, noRoom)).toBe("disk-full");
      expect(older.map((f) => existsSync(f))).toEqual([true, true]);
      expect(await c.round(1)).toBeNull();
      expect(older.map((f) => existsSync(f))).toEqual([false, false]);
      // The file gone from the server's disk and from the copies: nothing can mend it, and it is said.
      rmSync(join(c.store.files.dir, c.sha.slice(0, 2), c.sha));
      rmSync(c.names.files, { recursive: true });
      expect(await c.round()).toBe("incomplete");
    } finally {
      c.close();
    }
  });

  it("A-58 · with several accounts the worst is what is said, whoever has it; what cannot be mended is said again within the hour, so that it is told", async () => {
    const c = copying();
    try {
      const other = openUserStore(join(c.users, "2.db"));
      addUser(c.sys, "otra", "ejemplo-largo-1234");
      c.o.accounts = () => [1, 2];
      c.o.store = (a?: number) => (a === 2 ? other : c.store);
      const lacks: CheckCopy = async (file) => {
        if (file.includes("user-1-")) throw new Error("Unsupported state");
        return { records: 0, files: 1, missing: [{ sha256: "0".repeat(64), damaged: null }] };
      };
      expect(await c.round(14, lacks)).toBe("damaged");
      expect(
        await c.round(14, async (f, ...r) => (f.includes("user-1-") ? whole : lacks(f, ...r))),
      ).toBe("incomplete");
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
      const codes: (string | null)[] = [];
      const stop = startBackups(
        c.sys,
        c.out,
        14,
        c.o,
        (x) => codes.push(x),
        async (f, ...r) => (f.includes("user-1-") ? whole : lacks(f, ...r)),
      );
      try {
        await vi.advanceTimersByTimeAsync(66 * 60_000);
        expect(codes).toEqual(["incomplete", "incomplete"]);
      } finally {
        stop();
        vi.useRealTimers();
      }
      other.close();
    } finally {
      vi.useRealTimers();
      c.close();
    }
  });

  it("A-58 · a store that the disk does not let be looked at is not said to be gone", async () => {
    const c = copying();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    try {
      await c.round();
      const db = join(c.users, "1.db");
      renameSync(db, `${db}.away`);
      // A link to itself: it is there, and looking at it is an error.
      symlinkSync(db, db);
      const codes: (string | null)[] = [];
      const stop = startBackups(
        c.sys,
        c.out,
        1,
        c.o,
        (x) => codes.push(x),
        async () => whole,
      );
      await vi.waitFor(() => expect(codes).toHaveLength(1));
      stop();
      expect(codes).not.toContain("store-gone");
      rmSync(db);
      renameSync(`${db}.away`, db);
    } finally {
      vi.useRealTimers();
      c.close();
    }
  });

  it("A-58 · an account with copies whose store is gone is said at once and until the next start, and the copies of the empty one opened in its place push none out meanwhile", async () => {
    const c = copying();
    c.copyHere();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    try {
      await c.round();
      const good = join(c.out, "user-1-2026-01-02.db.sealed");
      renameSync(c.names.sealed, good);
      renameSync(`${c.names.sealed}.files`, `${good}.files`);
      const db = join(c.users, "1.db");
      renameSync(db, `${db}.away`);
      const codes: (string | null)[] = [];
      const stop = startBackups(
        c.sys,
        c.out,
        1,
        c.o,
        (x) => codes.push(x),
        async () => whole,
      );
      // As main.ts does right after: the store is opened, and it is a new one.
      renameSync(`${db}.away`, db);
      await vi.advanceTimersByTimeAsync(3 * 66 * 60_000);
      stop();
      expect(codes.length).toBeGreaterThanOrEqual(3);
      expect(new Set(codes)).toEqual(new Set(["store-gone"]));
      expect(AT_ONCE.has("store-gone")).toBe(true);
      expect([existsSync(c.names.sealed), existsSync(good)]).toEqual([true, true]);
    } finally {
      vi.useRealTimers();
      c.close();
    }
  });

  it("A-58 · a damaged file that cannot be sealed again now (a full disk) stays, and is mended once there is room; one the server has damaged too is never thrown away; a copy that lacks a file lets a whole one stay", async () => {
    const c = copying();
    c.copyHere();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    try {
      await c.round();
      const one = join(c.names.files, readdirSync(c.names.files)[0] as string);
      truncateSync(one, 5000);
      const real = c.store.backupTo.bind(c.store);
      let full = true;
      vi.spyOn(c.store, "backupTo").mockImplementation((...a) => {
        if (full) throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" });
        return real(...a);
      });
      const codes: (string | null)[] = [];
      const until = async (n: number) => {
        while (codes.length < n) await new Promise((r) => setImmediate(r));
      };
      const stop = startBackups(c.sys, c.out, 1, c.o, (x) => codes.push(x));
      await until(1);
      expect(codes).toEqual(["disk-full"]);
      expect(readdirSync(c.names.files)).toHaveLength(1);
      full = false;
      vi.advanceTimersByTime(66 * 60_000);
      await until(2);
      stop();
      expect(codes).toEqual(["disk-full", null]);
      expect(c.back()).toEqual({ files: 1, missing: [] });

      const older = join(c.out, "user-1-2026-01-02.db.sealed");
      renameSync(c.names.sealed, older);
      renameSync(`${c.names.sealed}.files`, `${older}.files`);
      truncateSync(one, 5000);
      const own = join(c.store.files.dir, c.sha.slice(0, 2), c.sha);
      truncateSync(own, 5000);
      vi.useRealTimers();
      expect(await c.round(1)).toBe("incomplete");
      expect([existsSync(one), existsSync(older)]).toEqual([true, true]);
    } finally {
      vi.useRealTimers();
      c.close();
    }
  });

  it("A-58 · a copy that never opens is made again once a day, not every hour", async () => {
    const c = copying();
    c.copyHere();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    try {
      const made = vi.spyOn(c.store, "backupTo");
      const codes: (string | null)[] = [];
      const stop = startBackups(
        c.sys,
        c.out,
        14,
        c.o,
        (x) => codes.push(x),
        async () => {
          throw new Error("Unsupported state");
        },
      );
      await vi.advanceTimersByTimeAsync(4 * 66 * 60_000);
      stop();
      expect(codes.length).toBeGreaterThanOrEqual(4);
      expect(new Set(codes)).toEqual(new Set(["damaged"]));
      expect(made).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
      c.close();
    }
  });

  it("A-58 · a restore stopped by a full disk leaves no store that looks finished, and asked again it ends", async () => {
    const c = copying();
    try {
      await c.round();
      const to = join(c.out, "..", "again", "1.db");
      mkdirSync(join(to, ".."));
      const key = wrappedKeyProvider(c.o.master, wrappedKeysIn(c.sys)).dataKey("1");
      // Where its file goes, something that is not a folder: the disk refuses, as a full one does.
      mkdirSync(join(to, "..", "1", "files", c.sha.slice(0, 2), `${c.sha}.partial`), {
        recursive: true,
      });
      expect(() => restoreBackup(c.names.sealed, key, to, c.names.files)).toThrow();
      expect(existsSync(to)).toBe(false);
      expect(readdirSync(join(to, ".."))).toEqual(["1"]);
      rmSync(join(to, "..", "1"), { recursive: true });
      expect(restoreBackup(c.names.sealed, key, to, c.names.files)).toEqual({
        files: 1,
        missing: [],
      });
    } finally {
      c.close();
    }
  });

  it("A-58 · a copy kept apart from the daily ones keeps its files, whatever the daily ones name", async () => {
    const c = copying();
    try {
      await c.round();
      const apart = join(c.out, "user-1-before-d9-2026-01-01.db.sealed");
      renameSync(c.names.sealed, apart);
      renameSync(`${c.names.sealed}.files`, `${apart}.files`);
      c.store.files.sweep(Date.now() - 40 * 86_400_000);
      expect(c.store.files.sweep(Date.now()).removed).toBe(1);
      expect(await c.round()).toBeNull();
      expect(readdirSync(c.names.files)).toHaveLength(1);
      rmSync(`${apart}.files`);
      expect(await c.round()).toBeNull();
      expect(readdirSync(c.names.files)).toHaveLength(0);
    } finally {
      c.close();
    }
  });

  it("A-58 · BONI_BACKUPS empty or mistyped keeps the 14 copies; only 0 turns them off, and it is said", () => {
    const said: string[] = [];
    const kept = [undefined, "", " ", "7", "0", "siete", "-1"].map((v) =>
      backupsKept(v, (l) => said.push(l)),
    );
    expect(kept).toEqual([14, 14, 14, 7, 0, 14, 14]);
    expect(said).toHaveLength(3);
  });
});
