import { execFile } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dayToIso, todayIn } from "@boni/calendar";
import { label } from "@boni/entities";
import { SCOPES, sessionOf } from "@boni/identity";
import { timeouts } from "@boni/pace";
import { openUserStore } from "@boni/store";
import { expect, it } from "vitest";
import { login } from "./auth.ts";
import { backupNow, backupStoresNow } from "./backups.ts";
import { openDb } from "./db.ts";
import { loadKey } from "./secret.ts";

/**
 * How long a command may take: vitest's limit for a whole test, for each of them. A test here waits for as many
 * processes as it runs, one after another, about a second each on a free machine, and one limit for all of them was
 * gone over by a loaded one (task 304). A command that hangs still fails, and says which.
 */
const LIMIT = timeouts().testTimeout;
const commands = (n: number) => ({ timeout: n * LIMIT });
/** Runs a command to its end: its code of exit and all it said. */
const command = (env: Record<string, string>, ...args: string[]) =>
  new Promise<{ code: number; said: string }>((ok, no) =>
    execFile(
      process.execPath,
      [join(import.meta.dirname, "cli.ts"), ...args],
      { env: { ...process.env, ...env }, timeout: LIMIT },
      (e, out, err) =>
        e?.killed
          ? no(new Error(`${args[0]} did not end in ${LIMIT} ms: ${out}${err}`))
          : ok({ code: e ? Number(e.code) : 0, said: out + err }),
    ),
  );

/**
 * The console's commands as they are run, `node src/cli.ts <command>`, in a data folder of their own. That no other
 * command of the file cuts the UTC day out of an instant is T-26's count of it, which stays at none.
 */
it(
  "sandbox-check gives the box the day of the server's zone, not the UTC day (task 234)",
  commands(2),
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "boni-cli-"));
    const days: string[] = [];
    // A box that keeps the day each request says.
    const box = createServer((s) => {
      let buf = "";
      s.setEncoding("utf8");
      s.on("data", (d: string) => {
        buf += d;
        if (!buf.includes("\n")) return;
        const { id, day } = JSON.parse(buf) as { id: string; day: string };
        days.push(day);
        s.end(`${JSON.stringify({ id, ok: true, output: {}, steps: 0, ms: 0 })}\n`);
      });
    });
    try {
      await new Promise<void>((r) => box.listen(join(dir, "box.sock"), () => r()));
      // At any instant it is another day than UTC's in one of the two: at UTC+14 from 10:00 on, at UTC-12 until 12:00.
      for (const zone of ["Pacific/Kiritimati", "Etc/GMT+12"]) {
        const env = {
          BONI_DB: join(dir, "boni.db"),
          BONI_SANDBOX_SOCKET: join(dir, "box.sock"),
          BONI_TZ: zone,
        };
        const today = () => dayToIso(todayIn(zone));
        // The day before and after it runs: the same but over that zone's midnight.
        const own = [today()];
        const { said } = await command(env, "sandbox-check");
        own.push(today());
        expect(said).toContain("La caja contesta");
        expect(own).toContain(days.at(-1));
      }
      expect(days).toHaveLength(2);
    } finally {
      box.close();
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

it(
  "A-58 · from nothing but the copies and secret.key, the steps of docs/servidor.md give the whole server back, and check-backups says beforehand whether they would",
  commands(9),
  async () => {
    const root = mkdtempSync(join(tmpdir(), "boni-cli-"));
    const run = (data: string, ...args: string[]) =>
      command(
        { BONI_DB: join(data, "boni-calendar.db"), BONI_PASSWORD: "ejemplo-largo-1234" },
        ...args,
      );
    try {
      // A server with an account, a record, its history and two files; its copies, made as the server makes them.
      const was = join(root, "was");
      mkdirSync(join(was, "users"), { recursive: true });
      expect((await run(was, "add-user", "ejemplo")).code).toBe(0);
      const db = openDb(join(was, "system.db"));
      const store = openUserStore(join(was, "users", "1.db"));
      const own = label("user", "personal", []);
      const bytes = [1, 2].map((n) => new Uint8Array(200_000).fill(n));
      const shas = bytes.map((b) => store.putFile(b, "image/png"));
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
      const backups = join(was, "backups");
      const o = {
        usersDir: join(was, "users"),
        accounts: () => [1],
        store: () => store,
        master: loadKey(join(was, "system.db")),
      };
      backupStoresNow(db, backups, 14, o);
      backupNow(db, backups, 14);
      db.close();
      store.close();
      const sealed = readdirSync(backups).find((n) => n.endsWith(".sealed")) as string;
      const system = readdirSync(backups).find((n) => /^boni-calendar-.*\.db$/.test(n)) as string;
      const whole = await run(was, "check-backups");
      expect(whole).toMatchObject({ code: 0, said: expect.stringContaining("2 copies, 0 that") });
      expect(whole.said).toMatch(/ok {2}account 1: its newest whole copy is of \d{4}-/);
      expect(readdirSync(backups)).toHaveLength(4); // nothing of the check is left

      // Another machine: the folder of copies and the key.
      const fresh = (name: string) => {
        const d = join(root, name);
        mkdirSync(d);
        cpSync(backups, join(d, "backups"), { recursive: true });
        copyFileSync(join(was, "secret.key"), join(d, "secret.key"));
        return d;
      };
      const now = fresh("now");
      const at = (d: string) => join(d, "users", "1.db");
      const restore = (d: string) =>
        run(d, "restore", "ejemplo", join(d, "backups", sealed), at(d));
      // system.db first; before it, the command says so and makes no store.
      const early = await restore(now);
      expect(early).toMatchObject({ code: 1, said: expect.stringContaining("first put the day") });
      expect([at(now), join(now, "system.db")].map((f) => existsSync(f))).toEqual([false, false]);
      copyFileSync(join(now, "backups", system), join(now, "system.db"));
      expect(await restore(now)).toMatchObject({
        code: 0,
        said: expect.stringContaining("restored, 2 files"),
      });
      const back = openUserStore(at(now));
      expect(back.list("t_libro").map((s) => s.entity.values.f_titulo)).toEqual(["Ejemplo"]);
      expect(shas.map((s) => back.getFile(s)?.data)).toEqual(bytes);
      back.close();
      expect((await run(now, "users")).said).toBe("ejemplo\t1\n");
      // Never over what is there, nor beside the log of another store.
      expect((await restore(now)).said).toContain("exists");
      renameSync(at(now), join(root, "aside.db"));
      writeFileSync(`${at(now)}-wal`, "x");
      expect((await restore(now)).said).toContain("1.db-wal exists");

      // Each on a machine of its own, all at once: every command starts a process, about a second each.
      await Promise.all([
        (async () => {
          // A damaged file: the rest comes back, and it is said, with a code of failure; before a restore, too.
          const hurt = fresh("hurt");
          copyFileSync(join(hurt, "backups", system), join(hurt, "system.db"));
          const folder = join(hurt, "backups", "user-1-files");
          const one = join(folder, readdirSync(folder)[0] as string);
          const b = readFileSync(one);
          b[5000] = (b[5000] as number) ^ 1;
          writeFileSync(one, b);
          expect(await run(hurt, "check-backups")).toMatchObject({
            code: 1,
            said: expect.stringMatching(/BAD user-1-.*1 of them would not come back/),
          });
          expect(await restore(hurt)).toMatchObject({
            code: 1,
            said: expect.stringMatching(/restored, 1 files[\s\S]*1 files did not come back/),
          });
        })(),
        (async () => {
          // An account whose copies stopped weeks ago, or that has none, is said however good the rest are.
          const old = fresh("old");
          for (const n of [sealed, `${sealed}.files`])
            renameSync(
              join(old, "backups", n),
              join(old, "backups", n.replace(/\d{4}-\d{2}-\d{2}/, "2026-01-02")),
            );
          expect(await run(old, "check-backups")).toMatchObject({
            code: 1,
            said: expect.stringMatching(/BAD account 1: its newest whole copy is of 2026-01-02/),
          });
          for (const n of readdirSync(join(old, "backups")))
            if (n.startsWith("user-1-2026")) rmSync(join(old, "backups", n));
          expect(await run(old, "check-backups")).toMatchObject({
            code: 1,
            said: expect.stringContaining("BAD account 1: no whole copy"),
          });
        })(),
        (async () => {
          // The folder of copies alone, on another machine with the key: looked at, and nothing made.
          const alone = join(root, "alone");
          mkdirSync(alone);
          copyFileSync(join(was, "secret.key"), join(alone, "secret.key"));
          expect((await run(alone, "check-backups", backups)).code).toBe(0);
          expect(readdirSync(alone)).toEqual(["secret.key"]);
        })(),
        (async () => {
          // Its folder forgotten, a copy cut short, no key: each says what it is.
          const none = fresh("none");
          copyFileSync(join(none, "backups", system), join(none, "system.db"));
          rmSync(join(none, "backups", "user-1-files"), { recursive: true });
          expect(await restore(none)).toMatchObject({
            code: 1,
            said: expect.stringContaining("2 files did not come back"),
          });
        })(),
        (async () => {
          const cut = fresh("cut");
          copyFileSync(join(cut, "backups", system), join(cut, "system.db"));
          truncateSync(join(cut, "backups", sealed), 5000);
          expect(await restore(cut)).toMatchObject({
            code: 1,
            said: expect.stringContaining("damaged or cut short"),
          });
          rmSync(join(cut, "secret.key"));
          expect((await restore(cut)).said).toContain("put back the one the copies were made with");
          expect(existsSync(join(cut, "secret.key"))).toBe(false);
        })(),
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
);

it(
  "A-61 · from the console, a device is signed out by a name that is there or it fails, and a forgotten password is changed (task 328)",
  commands(8),
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "boni-cli-revoke-"));
    const file = join(dir, "system.db");
    const run = (password: string, ...args: string[]) =>
      command({ BONI_DB: file, BONI_PASSWORD: password }, ...args);
    const inDb = <T>(read: (db: ReturnType<typeof openDb>) => T) => {
      const db = openDb(file);
      try {
        return read(db);
      } finally {
        db.close();
      }
    };
    const enter = (password: string) =>
      inDb((db) => login(db, "ejemplo", password, "Movil")?.token ?? null);
    const signedIn = (token: string | null) => inDb((db) => sessionOf(db, token) !== null);
    try {
      await run("ejemplo-largo-1234", "add-user", "ejemplo");
      const phone = enter("ejemplo-largo-1234");
      const wrong = await run("", "revoke", "ejemplo", "telefono");
      expect([wrong.code, wrong.said]).toEqual([
        1,
        expect.stringContaining('No device "telefono" of ejemplo; there is: Movil'),
      ]);
      expect(signedIn(phone)).toBe(true);
      expect((await run("", "revoke", "ejemplo", "movil")).said).toContain("1 sessions ended");
      expect(signedIn(phone)).toBe(false);

      const again = enter("ejemplo-largo-1234");
      expect((await run("otra-frase-larga-1", "password", "nadie")).code).toBe(1);
      expect((await run("corta", "password", "ejemplo")).code).toBe(1);
      expect(signedIn(again)).toBe(true);
      const changed = await run("otra-frase-larga-1", "password", "ejemplo");
      expect([changed.code, changed.said]).toEqual([
        0,
        expect.stringContaining("Password changed; 1 sessions ended"),
      ]);
      expect([signedIn(again), enter("ejemplo-largo-1234")]).toEqual([false, null]);
      expect(signedIn(enter("otra-frase-larga-1"))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

it(
  "a key made for an assistant is for the MCP alone, whatever it is let do there; one for a script is said to be so",
  commands(5),
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "boni-cli-token-"));
    const file = join(dir, "system.db");
    const run = async (...args: string[]) =>
      (await command({ BONI_DB: file, BONI_PASSWORD: "ejemplo-largo-1234" }, ...args)).said;
    const scopeOf = async (...more: string[]) => {
      const said = await run("token", "ejemplo", "asistente", ...more);
      const token = said.trim().split("\n").at(-1);
      const db = openDb(file);
      try {
        return sessionOf(db, token)?.scope;
      } finally {
        db.close();
      }
    };
    try {
      await run("add-user", "ejemplo");
      expect(await scopeOf()).toEqual([...SCOPES]);
      expect(await scopeOf("--scope", "read")).toEqual(["read"]);
      expect(await scopeOf("--app")).toBeNull();
      expect(await run("token", "ejemplo", "asistente", "--app", "--scope", "read")).toContain(
        "--app:",
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
