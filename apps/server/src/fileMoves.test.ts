// The server's side of the move of the files (docs/datos.md §6.1, DT-05) and of its memory (DT-07): the copy before, its 30 days, the move in steps that give the loop back, the compaction at a start and the line the start logs.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { label, type TypeDef } from "@boni/entities";
import {
  openFile,
  openUserStore,
  pruneBackupFiles,
  restoreBackup,
  type UserStore,
} from "@boni/store";
import { afterEach, describe, expect, it } from "vitest";
import { diagnose } from "./diagnose.ts";
import {
  beforeCopies,
  compactStores,
  copyBefore,
  type FileMoves,
  indexAgain,
  moveFiles,
  moveHistory,
  pruneBefore,
  startFileMoves,
} from "./fileMoves.ts";
import { measureStore } from "./measures.ts";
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
    // Nor while the day's copy or an export is being made by its thread (DT-36, A-59).
    const release = o.store(1).files.hold();
    expect(copyBefore(o, 1, o.now?.())).toBeNull();
    expect(lines.at(-1)).toMatch(/^files 1: not moved yet: a copy or an export is being made/);
    release();
    const sealed = copyBefore(o, 1, o.now?.()) as string;
    expect(sealed).toBe(join(o.backupsDir, "user-1-before-d1-2026-12-02.db.sealed"));
    // Only the sealed copy, its list and its time are left: no plain copy, no file of the check.
    expect(readdirSync(o.backupsDir).sort()).toEqual([
      "before-copies.json",
      "user-1-before-d1-2026-12-02.db.sealed",
      "user-1-before-d1-2026-12-02.db.sealed.files",
    ]);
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
      "user-1-before-d2-2026-11-10.db.sealed",
      "user-1-2026-11-01.db.sealed",
    ];
    for (const n of names) writeFileSync(join(dir, n), "x");
    writeFileSync(join(dir, `${names[0]}.files`), "x");
    // From before their time was counted: the age their name says, but a day left at least.
    const day = (n: number) => pruneBefore(dir, Date.UTC(2026, 11, n, 12));
    expect(day(2)).toEqual([]);
    expect(day(3)).toEqual([names[0]]);
    expect(readdirSync(dir).sort()).toEqual(["before-copies.json", names[2], names[1]].sort());
    for (let n = 4; n < 10; n++) expect(day(n)).toEqual([]);
    expect(day(10)).toEqual([names[1]]);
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
    expect(lines.at(-1)).toMatch(/^store 1: compacted [\d.]+ MB -> [\d.]+ MB in [\d.]+ s$/);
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
      /^store 1: not compacted \(.+\); served as it is, tried again at the next start$/,
    );
    const s = o.store(1);
    expect(s.files.phase()).toBe("compact");
    for (const e of s.list("t_nota"))
      expect(s.fileInfo(e.entity.values.f_adjunto as string)).not.toBeNull();
    reopen();
    rmSync(`${path}.compact`, { recursive: true });
    compactStores(o.usersDir, [1], (l) => lines.push(l));
    expect(lines.at(-1)).toMatch(/^store 1: compacted /);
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

/** A server's folders with account 1's store from before D2: its history whole in `ops`. */
function serverOfBefore(now: { t: number }) {
  const root = mkdtempSync(join(tmpdir(), "boni-history-moves-"));
  dirs.push(root);
  const usersDir = join(root, "users");
  mkdirSync(usersDir);
  const path = join(usersDir, "1.db");
  const clock = { now: () => now.t };
  const old = openUserStore(path, { ...clock, history: "ops" });
  old.applySchema({ op: "create_type", type: nota }, me);
  const w = (value: string) => ({ value, label: OWN });
  const id = old.create("t_nota", { f_titulo: w("Uno"), $body: w("Línea.\n".repeat(100)) }, me)
    .entity.id;
  for (let i = 0; i < 30; i++)
    old.update(id, { f_titulo: w(`Uno ${i}`), $body: w(`${"Línea.\n".repeat(100)}${i}`) }, me);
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
        store = openUserStore(path, clock);
        open.push(store);
      }
      return store;
    },
    keyOf: () => key,
    log: (l) => lines.push(l),
    now: clock.now,
  };
  const reopen = () => {
    if (store) {
      open.splice(open.indexOf(store), 1);
      store.close();
    }
    store = null;
  };
  return { o, path, id, key, lines, reopen };
}

const DAY = 86_400_000;
/** `days` gone by with the server looking each day, as its hourly round does; the time left over at the end, unseen. */
const pass = (o: FileMoves, now: { t: number }, days: number, left = 0) => {
  for (let i = 0; i < days; i++) {
    now.t += DAY;
    o.store(1).history.keptBoth(now.t, DAY);
  }
  now.t += left;
};

const sealedIn = (o: FileMoves) =>
  readdirSync(o.backupsDir)
    .filter((n) => n.endsWith(".sealed"))
    .sort();

describe("the server's move of the history (docs/datos.md §6.2)", () => {
  it("DT-13 · copies the store, moves it to facts, keeps both forms seven days, copies it again and empties the old one at night, and the next start compacts", async () => {
    const now = { t: Date.UTC(2026, 11, 25, 12) };
    const { o, path, id, key, lines, reopen } = serverOfBefore(now);
    const quiet = (t: number) => new Date(t).getUTCHours() < 6;
    const log = o.store(1).log();
    // No room for the copy of before: nothing starts.
    expect(await moveHistory({ ...o, free: () => 1000 }, 1)).toBe("ops");
    expect(lines.at(-1)).toMatch(/^history 1: not moved yet: 0\.0 MB free/);
    expect(await moveHistory({ ...o, quiet }, 1)).toBe("both");
    expect(sealedIn(o)).toEqual(["user-1-before-d2-2026-12-25.db.sealed"]);
    expect(lines.at(-1)).toMatch(
      /^history 1: checking done in [\d.]+ s; now both; 32 changes: 32 are facts, 0 emptied; 0 records/,
    );
    // Written meanwhile, in both; the day before nothing goes, nor by day.
    o.store(1).update(id, { f_titulo: { value: "Durante el plazo", label: OWN } }, me);
    const kept = o.store(1).log();
    expect(kept.slice(0, 32)).toEqual(log);
    pass(o, now, 6);
    expect(await moveHistory({ ...o, quiet }, 1)).toBe("both");
    now.t += DAY;
    expect(await moveHistory({ ...o, quiet }, 1)).toBe("both");
    now.t += 14 * 3_600_000;
    expect(await moveHistory({ ...o, quiet, free: () => 1000 }, 1)).toBe("both");
    expect(await moveHistory({ ...o, quiet }, 1)).toBe("compact");
    expect(o.store(1).log()).toEqual(kept);
    expect(lines.at(-1)).toBe("history 1: emptied; the database is compacted at the next start");
    // The copy made just before still has both forms: the way back for thirty days.
    const [, sealed] = sealedIn(o) as [string, string];
    expect(sealed).toBe("user-1-before-d2-2027-01-02.db.sealed");
    const back = join(o.usersDir, "..", "back.db");
    openFile(key, join(o.backupsDir, sealed), back, "boni-backup");
    const was = openUserStore(back, { history: "ops" });
    open.push(was);
    expect(was.log()).toEqual(kept);
    reopen();
    compactStores(o.usersDir, [1], (l) => lines.push(l));
    expect(lines.at(-1)).toMatch(/^store 1: compacted /);
    expect(o.store(1).history.phase()).toBe("facts");
    expect(o.store(1).log()).toEqual(kept);
    expect(o.store(1).audit.verify().ok).toBe(true);
    expect(await moveHistory(o, 1)).toBe("facts");
    expect(path).toContain("1.db");
  });

  it("DT-13 · what does not agree stops it, said, with both forms in their place, and it is looked at again at the next start; asked to stay with the old form, it does not move", async () => {
    const now = { t: Date.UTC(2026, 11, 25, 2) };
    const { o, path, lines, reopen } = serverOfBefore(now);
    const stay = openUserStore(path, { history: "ops" });
    expect(await moveHistory({ ...o, store: () => stay }, 1)).toBe("ops");
    stay.close();
    expect(await moveHistory(o, 1)).toBe("both");
    pass(o, now, 8);
    const change = (sql: string) => {
      const db = new DatabaseSync(path);
      db.exec(sql);
      db.close();
    };
    change("UPDATE facts SET value = '\"Otra\"' WHERE field = 'f_titulo' AND change = 9");
    expect(await moveHistory(o, 1)).toBe("emptying");
    expect(lines.at(-1)).toBe(
      "history 1: stopped while emptying, nothing is lost: 1 do not agree: change 9 says another f_titulo",
    );
    const said = lines.length;
    expect(await moveHistory(o, 1)).toBe("emptying");
    expect(lines.length).toBe(said);
    // Both the diagnosis and the measures say so.
    const said1 = await diagnose(o.store(1), { now: now.t, tz: "Europe/Madrid", usdToEur: 1 });
    expect(said1.find((l) => l.startsWith("historial"))).toMatch(
      /^historial \(emptying\): .*; no cuadran change 9 says another f_titulo$/,
    );
    expect(measureStore(o.store(1), now.t, "Europe/Madrid").history).toMatchObject({
      phase: "emptying",
      changes: 32,
      converted: 32,
      bad: 1,
      stopped: true,
    });
    change("UPDATE facts SET value = '\"Uno 6\"' WHERE field = 'f_titulo' AND change = 9");
    reopen();
    // The server's own round, at its start.
    const stop = startFileMoves(o);
    await expect.poll(() => o.store(1).history.phase()).toBe("compact");
    stop();
  });
});

describe("the search after a change of what it finds", () => {
  it("D-93 · the records of before are indexed again by the server's round in a thread of its own, saves going on, and once only", async () => {
    const now = { t: Date.UTC(2026, 11, 25, 12) };
    const { o, path, id, lines } = serverOfBefore(now);
    const s = o.store(1);
    s.applySchema(
      {
        op: "add_field",
        type: "t_nota",
        field: {
          id: "f_area",
          key: "area",
          name: "Área",
          type: "select",
          label: OWN,
          options: [{ id: "o_01doc", name: "Docencia", label: OWN }],
        },
      },
      me,
    );
    const w = (value: string) => ({ value, label: OWN });
    const ids = Array.from(
      { length: 400 },
      (_, i) =>
        s.create("t_nota", { f_titulo: w(`Nota ${i}`), f_area: w("o_01doc") }, me).entity.id,
    );
    expect(await indexAgain(o, 1)).toBeUndefined();
    expect(lines).toEqual([]);
    // As a server of before indexed them.
    const db = new DatabaseSync(path);
    db.exec("UPDATE entities_fts SET text = ''; UPDATE fts_rows SET said = NULL");
    db.close();
    expect(s.search("docencia", { limit: 1000 })).toEqual([]);
    const mark = s.version();
    const stop = startFileMoves(o);
    let saved = 0;
    await expect
      .poll(
        () => {
          s.update(ids[saved % 400] as string, { f_titulo: w(`Nueva ${saved++}`) }, me);
          return lines.some((l) => /^search 1: \d+ of \d+ records indexed again in/.test(l));
        },
        { interval: 5, timeout: 20_000 },
      )
      .toBe(true);
    stop();
    expect(s.toIndexAgain()).toBe(0);
    expect(s.search("docencia", { limit: 1000 }).sort()).toEqual([...ids].sort());
    expect(s.search("línea")).toEqual([id]);
    // Nothing of it is a change of a record.
    expect(s.version()).toBe(mark + saved);
  });
});

describe("the server's move of the history, when something is in its way", () => {
  it("DT-13 · the copy before the emptying brings the files on disk back too, and without one that opens at that moment nothing is emptied", async () => {
    const now = { t: Date.UTC(2026, 11, 25, 2) };
    const { o, path, id, key, lines } = serverOfBefore(now);
    const sha = o.store(1).putFile(Buffer.from("una foto"), "image/png");
    o.store(1).update(id, { f_adjunto: { value: sha, label: OWN } }, me);
    // On disk only, as every file is since D1.
    expect(o.store(1).files.phase()).toBe("disk");
    expect(await moveHistory(o, 1)).toBe("both");
    pass(o, now, 8);
    const change = (value: string) => {
      const db = new DatabaseSync(path);
      db.prepare("UPDATE facts SET value = ? WHERE field = 'f_titulo' AND change = 9").run(value);
      db.close();
    };
    change('"Otra"');
    expect(await moveHistory(o, 1)).toBe("emptying");
    const [, made] = sealedIn(o) as [string, string];
    // The daily copies' prune, which looks after the folder both use, keeps what this one lists.
    expect(
      pruneBackupFiles(join(o.backupsDir, "user-1-files"), beforeCopies(o.backupsDir, 1)),
    ).toBe(0);
    const back = join(o.usersDir, "..", "back.db");
    const files = join(o.backupsDir, "user-1-files");
    expect(restoreBackup(join(o.backupsDir, made), key, back, files)).toEqual({
      files: 1,
      missing: [],
    });
    const was = openUserStore(back);
    open.push(was);
    expect(Buffer.from(was.getFile(sha)?.data ?? []).toString()).toBe("una foto");
    // It is damaged while the move waits, and there is no room for another: it stays where it is.
    change('"Uno 6"');
    const said = () => o.store(1).history.status().emptied;
    const before = said();
    writeFileSync(join(o.backupsDir, made), "roto");
    expect(await moveHistory({ ...o, free: () => 1000 }, 1, () => false, true)).toBe("emptying");
    expect(
      lines.some((l) => l.startsWith(`history 1: ${join(o.backupsDir, made)} does not open: `)),
    ).toBe(true);
    expect(said()).toBe(before);
    // With room it is made again first, and only then emptied.
    expect(await moveHistory(o, 1)).toBe("compact");
    expect(
      restoreBackup(join(o.backupsDir, made), key, join(o.usersDir, "..", "again.db"), files),
    ).toEqual({ files: 1, missing: [] });
  });

  it("DT-13 · a server never awake at night empties two days late, at any hour", async () => {
    const now = { t: Date.UTC(2026, 11, 25, 12) };
    const { o } = serverOfBefore(now);
    const day = { ...o, quiet: () => false };
    expect(await moveHistory(day, 1)).toBe("both");
    pass(o, now, 8, DAY - 1);
    expect(await moveHistory(day, 1)).toBe("both");
    now.t += 1;
    expect(await moveHistory(day, 1)).toBe("compact");
  });

  it("DT-13 · a clock that jumps neither empties the old form nor removes a copy of before, however long it stays wrong; time that goes by does", async () => {
    const now = { t: Date.UTC(2020, 0, 1, 2) };
    const { o } = serverOfBefore(now);
    // The copy is made with the clock years behind, and then it is put right.
    expect(await moveHistory(o, 1)).toBe("both");
    const made = sealedIn(o);
    expect(made).toEqual(["user-1-before-d2-2020-01-01.db.sealed"]);
    now.t = Date.UTC(2026, 11, 25, 2);
    for (let i = 0; i < 5; i++) {
      expect(await moveHistory(o, 1)).toBe("both");
      expect(pruneBefore(o.backupsDir, now.t)).toEqual([]);
      now.t += 3_600_000;
    }
    // What goes by after it, and nothing of the jump.
    const nextDay = () => {
      now.t += DAY;
      return pruneBefore(o.backupsDir, now.t);
    };
    for (let i = 0; i < 29; i++) expect(nextDay()).toEqual([]);
    expect(nextDay()).toEqual(made);
    expect(sealedIn(o)).toEqual([]);
  });

  it("DT-13 · what a copy cut in two left goes at the next one, of another day too, and nothing else does", async () => {
    const now = { t: Date.UTC(2026, 11, 25, 12) };
    const { o } = serverOfBefore(now);
    mkdirSync(o.backupsDir);
    const cut = [
      "user-1-before-d2-2026-12-23.db.sealed.partial",
      "user-1-before-d2-2026-12-23.db.sealed.partial.files",
      "user-1-before-d2-2026-12-23.db.sealed.partial.tmp-77",
      "user-1-before.check.db",
      "user-1-before.check.db.partial",
    ];
    const kept = [
      "user-1-2026-12-24.db.sealed",
      "user-1-before-d1-2026-12-20.db.sealed",
      "user-11-before-d2-2026-12-23.db.sealed.partial",
    ];
    for (const n of [...cut, ...kept]) writeFileSync(join(o.backupsDir, n), "x");
    expect(await moveHistory(o, 1)).toBe("both");
    const left = readdirSync(o.backupsDir);
    expect(left).toEqual(expect.arrayContaining(kept));
    expect(left.filter((n) => cut.includes(n))).toEqual([]);
  });

  it("DT-13 · an account whose history cannot be moved is said, and the others go on", async () => {
    const now = { t: Date.UTC(2026, 11, 25, 12) };
    const { o, lines } = serverOfBefore(now);
    writeFileSync(join(o.usersDir, "2.db"), "");
    const store = (a: number) => {
      const s = o.store(1);
      if (a === 1) return s;
      const history = Object.create(s.history, {
        phase: {
          value: () => {
            throw new Error("disk I/O error");
          },
        },
      });
      return { ...s, history };
    };
    const stop = startFileMoves({ ...o, accounts: () => [2, 1], store });
    await expect.poll(() => o.store(1).history.phase()).toBe("both");
    stop();
    expect(lines).toContain("history 2: move stopped: disk I/O error");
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
