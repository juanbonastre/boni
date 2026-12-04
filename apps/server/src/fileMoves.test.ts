// The server's side of the move of the files (docs/datos.md §6.1, DT-05) and of its memory (DT-07): the copy before, its 30 days, the move in steps that give the loop back, the compaction at a start and the line the start logs.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { label, type TypeDef } from "@boni/entities";
import { openFile, openUserStore, type UserStore } from "@boni/store";
import { afterEach, describe, expect, it } from "vitest";
import { compactStores, copyBefore, type FileMoves, moveFiles, pruneBefore } from "./fileMoves.ts";
import { memoryFrom, memoryLine } from "./memory.ts";

/** Invented data only (the repo is public). */
const OWN = label("user", "public", [{ kind: "turn", id: "t1" }]);
const me = { actor: "user", device: "portatil" } as const;
const nota: TypeDef = {
  id: "t_nota",
  key: "nota",
  name: "Nota",
  fields: [
    { id: "f_titulo", key: "titulo", name: "Título", type: "text", label: OWN },
    { id: "f_adjunto", key: "adjunto", name: "Adjunto", type: "text", label: OWN },
  ],
  titleField: "f_titulo",
  sensitivity: "personal",
  schemaVersion: 1,
  label: OWN,
};
const MiB = 1024 * 1024;

const dirs: string[] = [];
const open: UserStore[] = [];
afterEach(() => {
  for (const s of open.splice(0)) s.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A server's folders with account 1's store from before D1: its files inside SQLite. */
function server(n = 5) {
  const root = mkdtempSync(join(tmpdir(), "boni-file-moves-"));
  dirs.push(root);
  const usersDir = join(root, "users");
  mkdirSync(usersDir);
  const path = join(usersDir, "1.db");
  const old = openUserStore(path, { files: "db" });
  const db = new DatabaseSync(path);
  db.exec("UPDATE file_store SET v = 'blobs'");
  db.close();
  old.applySchema({ op: "create_type", type: nota }, me);
  for (let i = 0; i < n; i++) {
    const h = old.putFile(randomBytes(300_000 + i), "image/jpeg");
    old.create(
      "t_nota",
      { f_titulo: { value: `Nota ${i}`, label: OWN }, f_adjunto: { value: h, label: OWN } },
      me,
    );
  }
  old.close();
  const key = randomBytes(32);
  const lines: string[] = [];
  let store: UserStore | null = null;
  const o: FileMoves = {
    usersDir,
    backupsDir: join(root, "backups"),
    accounts: () => [1],
    store: () => {
      if (!store) {
        store = openUserStore(path);
        open.push(store);
      }
      return store;
    },
    keyOf: () => key,
    log: (l) => lines.push(l),
    now: () => Date.UTC(2026, 11, 2, 4),
    budget: 600_000,
  };
  const reopen = () => {
    if (store) {
      open.splice(open.indexOf(store), 1);
      store.close();
    }
    store = null;
  };
  return { o, path, key, lines, reopen };
}

describe("the server's move of the files (docs/datos.md §6.1)", () => {
  it("DT-05 · says it is copying the store and its size before the copy holds the loop, copies it before the move, sealed and counted, and moves nothing while the disk is short of twice the store", async () => {
    const { o, key, lines } = server();
    expect(copyBefore({ ...o, free: () => 1000 }, 1, o.now?.())).toBeNull();
    expect(await moveFiles({ ...o, free: () => 1000 }, 1)).toBe("blobs");
    expect(lines.at(-1)).toMatch(/^files 1: not moved yet: 0\.0 MB free, the copy before needs/);
    const sealed = copyBefore(o, 1, o.now?.()) as string;
    expect(sealed).toBe(join(o.backupsDir, "user-1-before-d1-2026-12-02.db.sealed"));
    // Only the sealed copy is left: no plain copy, no file of the check.
    expect(readdirSync(o.backupsDir)).toEqual(["user-1-before-d1-2026-12-02.db.sealed"]);
    expect(lines.at(-1)).toMatch(/copy before the move .* 5 files, 1500010 file bytes\)$/);
    // Said before the copy holds the loop, with the store's size from its files (task 166).
    expect(lines.at(-2)).toMatch(
      /^files 1: copying the store before the move \(\d+\.\d MB\); the server answers when it ends$/,
    );
    // It is a whole store, its files inside: what a restore of the last resort gives back.
    const back = join(o.usersDir, "..", "back.db");
    openFile(key, sealed, back, "boni-backup");
    const s = openUserStore(back, { files: "db" });
    open.push(s);
    expect(s.files.status()).toMatchObject({ phase: "blobs", files: 5, inside: 5 });
  });

  it("DT-05 · keeps the copy before 30 days, apart from the daily rotation", () => {
    const dir = mkdtempSync(join(tmpdir(), "boni-before-"));
    dirs.push(dir);
    const names = [
      "user-1-before-d1-2026-11-01.db.sealed",
      "user-1-before-d1-2026-11-03.db.sealed",
      "user-1-2026-11-01.db.sealed",
    ];
    for (const n of names) writeFileSync(join(dir, n), "x");
    expect(pruneBefore(dir, Date.UTC(2026, 11, 2, 12))).toEqual([names[0]]);
    expect(readdirSync(dir).sort()).toEqual([names[2], names[1]].sort());
  });

  it("DT-05 · moves the files in steps that give the loop back, logs each phase with its time, and the next start compacts", async () => {
    const { o, path, lines, reopen } = server();
    let turns = 0;
    const ticker = setInterval(() => turns++, 0);
    const phase = await moveFiles(o, 1);
    clearInterval(ticker);
    expect(phase).toBe("compact");
    // The loop ran between the steps (A-47): requests are answered during the move.
    expect(turns).toBeGreaterThan(0);
    expect(
      lines.filter((l) => / done in [\d.]+ s; now /.test(l)).map((l) => l.split(";")[1]?.trim()),
    ).toEqual(["now checking", "now emptying", "now compact"]);
    expect(lines.at(-1)).toBe("files 1: emptied; the database is compacted at the next start");
    // Moved again at the next pass: nothing to do.
    expect(await moveFiles(o, 1)).toBe("compact");
    reopen();
    compactStores(o.usersDir, [1, 2], (l) => lines.push(l));
    expect(lines.at(-1)).toMatch(/^files 1: compacted [\d.]+ MB -> [\d.]+ MB in [\d.]+ s$/);
    const s = o.store(1);
    expect(s.files.phase()).toBe("disk");
    expect(s.files.status()).toMatchObject({ files: 5, inside: 0, checked: 5 });
    expect(existsSync(`${path}.compact`)).toBe(false);
    for (const e of s.list("t_nota"))
      expect(s.fileInfo(e.entity.values.f_adjunto as string)).not.toBeNull();
  });

  it("DT-05 · a compaction that fails at a start leaves the store served as it was and is tried again at the next", async () => {
    const { o, path, lines, reopen } = server(3);
    expect(await moveFiles(o, 1)).toBe("compact");
    reopen();
    // Something in the way of the compacted copy (here a folder where it goes): the start goes on.
    mkdirSync(`${path}.compact`);
    expect(() => compactStores(o.usersDir, [1], (l) => lines.push(l))).not.toThrow();
    expect(lines.at(-1)).toMatch(
      /^files 1: not compacted \(.+\); served as it is, tried again at the next start$/,
    );
    const s = o.store(1);
    expect(s.files.phase()).toBe("compact");
    for (const e of s.list("t_nota"))
      expect(s.fileInfo(e.entity.values.f_adjunto as string)).not.toBeNull();
    reopen();
    rmSync(`${path}.compact`, { recursive: true });
    compactStores(o.usersDir, [1], (l) => lines.push(l));
    expect(lines.at(-1)).toMatch(/^files 1: compacted /);
    expect(o.store(1).files.phase()).toBe("disk");
  });

  it("DT-05 · in mode db the way back after the emptying puts the files inside again", async () => {
    const { o, lines, reopen } = server(3);
    await moveFiles(o, 1);
    reopen();
    compactStores(o.usersDir, [1], () => {});
    const back = {
      ...o,
      store: () => {
        const s = openUserStore(join(o.usersDir, "1.db"), { files: "db" });
        open.push(s);
        return s;
      },
    };
    expect(await moveFiles(back, 1)).toBe("blobs");
    expect(lines.at(-1)).toMatch(
      /disk done in [\d.]+ s; now blobs; 3 files .* 3 inside the database$/,
    );
  });
});

describe("the server's memory (DT-07)", () => {
  it("DT-07 · derives Node's heap and SQLite's cache from the limit it sees, and says when Node runs with another heap", () => {
    const GiB = 1024 * MiB;
    expect(memoryFrom(512 * MiB, 32 * GiB)).toEqual({
      limit: 512 * MiB,
      from: "container",
      heap: 256 * MiB,
      cache: Math.floor((512 * MiB) / 5),
    });
    // No limit (0), or one above the machine (a cgroup without a cap): the machine's memory.
    expect(memoryFrom(0, 8 * GiB)).toMatchObject({
      limit: 8 * GiB,
      from: "machine",
      heap: 4 * GiB,
    });
    expect(memoryFrom(Number.MAX_SAFE_INTEGER, 8 * GiB).from).toBe("machine");
    const m = memoryFrom(512 * MiB, 32 * GiB);
    expect(memoryLine(m, 260 * MiB)).toBe(
      "memory: limit 512 MB (container), heap 256 MB, sqlite cache up to 102 MB a store",
    );
    expect(memoryLine(m, 4 * GiB)).toContain(
      "(node runs with 4096 MB: start it with --max-old-space-size=",
    );
  });
});
