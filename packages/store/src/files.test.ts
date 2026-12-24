// The rules of a store's files on disk (docs/datos.md §4.8 and §6.1, DT-01 to DT-07 but DT-04's server side): where a file is kept, how it is written and read, its sweep, the move of the blobs out and back, and the store's weights.
import { createHash, randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { label, type TypeDef } from "@boni/entities";
import { afterEach, describe, expect, it } from "vitest";
import { compactStore, filesDirOf, UNCITED_KEEP_MS } from "./files.ts";
import { cacheKiB, type OpMeta, openUserStore, restoreBackup, type UserStore } from "./store.ts";

/** Invented types and data only (the repo is public). */
const OWN = label("user", "public", [{ kind: "turn", id: "t1" }]);
const me: OpMeta = { actor: "user", device: "portatil" };
const DAY = 86_400_000;
const nota = (): TypeDef => ({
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
});

const dirs: string[] = [];
const stores: UserStore[] = [];
afterEach(() => {
  for (const s of stores.splice(0)) s.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const folder = () => {
  const d = mkdtempSync(join(tmpdir(), "boni-files-test-"));
  dirs.push(d);
  return d;
};
const open = (path: string, o: Parameters<typeof openUserStore>[1] = {}) => {
  const s = openUserStore(path, o);
  stores.push(s);
  return s;
};
const close = (s: UserStore) => {
  stores.splice(stores.indexOf(s), 1);
  s.close();
};
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const raw = (path: string) => new DatabaseSync(path);
const bytesOf = (s: UserStore, h: string) => Buffer.concat([...s.fileChunks(h)]);
const onDisk = (dbPath: string, h: string) => join(filesDirOf(dbPath), h.slice(0, 2), h);

/** A store from before D1: its files inside SQLite, whole and in parts, cited by records (generated ids). */
function preD1(path: string, n = 6, size = 1_500_000) {
  const s = open(path, { files: "db" });
  const db = raw(path);
  db.exec("UPDATE file_store SET v = 'blobs'");
  db.close();
  s.applySchema({ op: "create_type", type: nota() }, me);
  const kept: string[] = [];
  for (let i = 0; i < n; i++) {
    const data = randomBytes(i % 2 ? size : 40_000);
    let h: string;
    if (i % 2) {
      const w = s.fileWriter("application/pdf");
      w.write(data);
      h = w.finish();
    } else h = s.putFile(data, "image/png");
    s.create(
      "t_nota",
      { f_titulo: { value: `Nota ${i}`, label: OWN }, f_adjunto: { value: h, label: OWN } },
      me,
    );
    kept.push(h);
  }
  close(s);
  return kept;
}
/** Every step of the move until it stops in `until` (or the phase it cannot leave). */
const run = (s: UserStore, until: string) => {
  for (let i = 0; i < 10_000 && s.files.phase() !== until; i++) {
    const was = JSON.stringify(s.files.status());
    if (JSON.stringify(s.files.step(1_000_000)) === was) break;
  }
  return s.files.status();
};

describe("files on disk (docs/datos.md, D1)", () => {
  it("DT-01 · a file is kept on disk in its space's folder under its sha256; the database keeps only its row, and no new file enters SQLite", () => {
    const dir = folder();
    const path = join(dir, "7.db");
    const s = open(path);
    const small = randomBytes(30_000);
    const h = s.putFile(small, "Image/PNG");
    expect(h).toBe(sha(small));
    const w = s.fileWriter("video/mp4");
    const big = randomBytes(3 * 1024 * 1024 + 5);
    w.write(big.subarray(0, 100));
    w.write(big.subarray(100));
    const hb = w.finish();
    expect(filesDirOf(path)).toBe(join(dir, "7", "files"));
    for (const [x, b] of [
      [h, small],
      [hb, big],
    ] as const)
      expect(statSync(onDisk(path, x)).size).toBe(b.byteLength);
    const db = raw(path);
    expect(
      db
        .prepare(
          "SELECT sha256, mime, size, at > 0 AS at, octet_length(data) AS data, parts FROM files ORDER BY size",
        )
        .all(),
    ).toEqual([
      { sha256: h, mime: "image/png", size: 30_000, at: 1, data: 0, parts: 0 },
      { sha256: hb, mime: "video/mp4", size: big.byteLength, at: 1, data: 0, parts: 0 },
    ]);
    expect(db.prepare("SELECT count(*) AS n FROM file_parts").get()).toEqual({ n: 0 });
    db.close();
    expect(s.getFile(h)).toEqual({ mime: "image/png", size: 30_000, data: new Uint8Array(small) });
    expect(bytesOf(s, hb).equals(big)).toBe(true);
    expect(s.fileInfo(hb)).toEqual({ mime: "video/mp4", size: big.byteLength });
    // The same bytes again: one file, one row.
    expect(s.putFile(small, "image/png")).toBe(h);
    // Every file under the store's folder, whatever two-character folders their hashes fall in (the two random
    // files share one about once in 256 runs).
    const files = filesDirOf(path);
    expect(
      readdirSync(files)
        .filter((d) => d !== "tmp")
        .flatMap((d) => readdirSync(join(files, d)))
        .sort(),
    ).toEqual([h, hb].sort());
    // A store in memory keeps its files in a folder of its own, gone when it closes.
    const mem = openUserStore(":memory:");
    const hm = mem.putFile(small, "image/png");
    const memDir = mem.files.dir;
    expect(existsSync(join(memDir, hm.slice(0, 2), hm))).toBe(true);
    mem.close();
    expect(existsSync(memDir)).toBe(false);
  });

  it("a file first kept without its type gets it when it comes again under a name that says it, and never loses it (task 274)", () => {
    const s = open(join(folder(), "boni.db"));
    const data = new TextEncoder().encode("inventado");
    const h = s.putFile(data, "application/octet-stream");
    expect(s.putFile(data, "Image/PNG")).toBe(h);
    expect(s.fileInfo(h)?.mime).toBe("image/png");
    s.putFile(data, "application/octet-stream");
    s.putFile(data, "text/plain");
    const w = s.fileWriter("application/octet-stream", data.length);
    w.write(data);
    w.finish(h);
    expect(s.fileInfo(h)?.mime).toBe("image/png");
  });

  it("DT-02 · a file is written to a temporary in its folder, synced and renamed, and its row only after: never a row without its file; it is read a part at a time", () => {
    const dir = folder();
    const path = join(dir, "1.db");
    const s = open(path);
    // The row's insert fails (a stop between the two): the file is there, no row names it, and nothing reads it.
    const db = raw(path);
    db.exec(
      "CREATE TRIGGER no_rows BEFORE INSERT ON files BEGIN SELECT RAISE(ABORT, 'stopped'); END",
    );
    const data = randomBytes(2 * 1024 * 1024 + 1);
    expect(() => s.putFile(data, "application/pdf")).toThrow(/stopped/);
    expect(existsSync(onDisk(path, sha(data)))).toBe(true);
    expect(s.fileInfo(sha(data))).toBeNull();
    expect([...s.fileChunks(sha(data))]).toEqual([]);
    expect(readdirSync(join(filesDirOf(path), "tmp"))).toEqual([]);
    db.exec("DROP TRIGGER no_rows");
    // Once there is a row, its file was in place before it; the file without a row is the sweep's (DT-03).
    expect(s.putFile(data, "application/pdf")).toBe(sha(data));
    // Read a part at a time, never whole: no part over a megabyte, a fresh buffer each.
    const parts = [...s.fileChunks(sha(data))];
    expect(parts.map((p) => p.byteLength)).toEqual([1024 * 1024, 1024 * 1024, 1]);
    expect(parts[0]?.buffer).not.toBe(parts[1]?.buffer);
    // A writer's file goes up as a temporary of the same folder (the rename is atomic: one file system).
    const w = s.fileWriter("application/pdf");
    w.write(randomBytes(10));
    expect(readdirSync(join(filesDirOf(path), "tmp"))).toHaveLength(1);
    w.abort();
    db.close();
  });

  it("DT-36 · no sweep takes a file while a copy or an export still has to read it; the next one does", () => {
    const s = open(join(folder(), "1.db"));
    const h = s.putFile(new Uint8Array(1000).fill(3), "image/png");
    const now = Date.now();
    s.files.sweep(now);
    const late = now + UNCITED_KEEP_MS + DAY;
    const [one, other] = [s.files.hold(), s.files.hold()];
    one();
    one();
    expect(s.files.held()).toBe(true);
    expect(s.files.sweep(late)).toEqual({ uncited: 0, removed: 0, orphans: 0 });
    expect(bytesOf(s, h)).toHaveLength(1000);
    other();
    expect(s.files.held()).toBe(false);
    expect(s.files.sweep(late)).toMatchObject({ removed: 1 });
  });

  it("DT-03 · removing a record keeps its file; a sweep removes files no record cites after 30 days, Undo within them gives it back, and spaces never share a file", () => {
    const dir = folder();
    let now = Date.UTC(2026, 11, 1);
    const s = open(join(dir, "1.db"), { now: () => now });
    const other = open(join(dir, "2.db"), { now: () => now });
    s.applySchema({ op: "create_type", type: nota() }, me);
    const data = randomBytes(50_000);
    const h = s.putFile(data, "image/jpeg");
    expect(other.putFile(data, "image/jpeg")).toBe(h);
    const cite = (id?: string) =>
      s.create(
        "t_nota",
        { f_titulo: { value: "Con adjunto", label: OWN }, f_adjunto: { value: h, label: OWN } },
        me,
        id,
      );
    const e = cite();
    const kept = s.create(
      "t_nota",
      { f_titulo: { value: `Texto con ![](boni-file:${h})`, label: OWN } },
      me,
    );
    expect(s.files.sweep(now)).toEqual({ uncited: 0, removed: 0, orphans: 0 });
    s.remove(kept.entity.id, me);
    s.remove(e.entity.id, me);
    const removed = s.lastChange(e.entity.id)?.seq as number;
    // Removed: its file stays, its 30 days start at the sweep that sees it uncited.
    expect(s.files.sweep(now)).toEqual({ uncited: 1, removed: 0, orphans: 0 });
    expect(bytesOf(s, h).equals(data)).toBe(true);
    // Undo within the 30 days: the record and its file are back, and its clock stops.
    now += 29 * DAY;
    s.undo(removed, me);
    expect(s.files.sweep(now)).toEqual({ uncited: 0, removed: 0, orphans: 0 });
    expect(bytesOf(s, h).equals(data)).toBe(true);
    // Removed again and left 30 days: the file goes, its row too; the other space keeps its own.
    s.remove(e.entity.id, me);
    s.files.sweep(now);
    now += 30 * DAY;
    expect(s.files.sweep(now)).toEqual({ uncited: 1, removed: 1, orphans: 0 });
    expect(s.fileInfo(h)).toBeNull();
    expect(existsSync(join(s.files.dir, h.slice(0, 2), h))).toBe(false);
    expect(bytesOf(other, h).equals(data)).toBe(true);
    expect(other.files.dir).not.toBe(s.files.dir);
    // Kept again after it went: a new row and a new file, cited from then.
    expect(s.putFile(data, "image/jpeg")).toBe(h);
    expect(bytesOf(s, h).equals(data)).toBe(true);
    // A file with no row (a write cut between the two) goes once it is as old as an uncited one; a younger one stays.
    const lost = randomBytes(1000);
    const at = join(s.files.dir, sha(lost).slice(0, 2), sha(lost));
    mkdirSync(join(s.files.dir, sha(lost).slice(0, 2)), { recursive: true });
    writeFileSync(at, lost);
    expect(s.files.sweep(Date.now()).orphans).toBe(0);
    expect(s.files.sweep(Date.now() + UNCITED_KEEP_MS + DAY).orphans).toBe(1);
    expect(existsSync(at)).toBe(false);
  });

  it("DT-05 · the move of §6.1: each blob written to disk and its hash compared, then read again, then emptied in batches and compacted at a start; new files go to both places meanwhile; a cut move goes on", () => {
    const dir = folder();
    const path = join(dir, "1.db");
    const kept = preD1(path);
    let s = open(path);
    expect(s.files.status()).toMatchObject({ phase: "blobs", files: 6, onDisk: 0, inside: 6 });
    // Nothing moves before the copy of step 1 says so (the server's `begin`).
    s.files.step();
    expect(s.files.phase()).toBe("blobs");
    s.files.begin();
    // Step 2, one file per step (a budget of one byte), cut after two by a stop.
    s.files.step(1);
    s.files.step(1);
    expect(s.files.status()).toMatchObject({ phase: "moving", onDisk: 2, inside: 6 });
    // Marked on disk, it is read from there: changed on disk, the read shows it (the blob is no longer read).
    const [first] = s.files.status().onDisk ? kept.filter((h) => existsSync(onDisk(path, h))) : [];
    expect(first).toBeDefined();
    const original = bytesOf(s, first as string);
    // A new file meanwhile goes to both places, marked on disk at once.
    const fresh = randomBytes(70_000);
    const hf = s.putFile(fresh, "image/png");
    expect(existsSync(onDisk(path, hf))).toBe(true);
    const db = raw(path);
    expect(
      db
        .prepare("SELECT disk, inside, octet_length(data) AS n FROM files WHERE sha256 = ?")
        .get(hf),
    ).toEqual({
      disk: 1,
      inside: 1,
      n: 70_000,
    });
    close(s);
    // Opened again (the server restarted): the move goes on from where it was, nothing written twice.
    s = open(path);
    expect(s.files.status()).toMatchObject({ phase: "moving", onDisk: 3 });
    const moved = run(s, "checking");
    expect(moved).toMatchObject({
      phase: "checking",
      files: 7,
      onDisk: 7,
      checked: 0,
      inside: 7,
      bad: [],
    });
    // Step 3: a file damaged on disk since it was written is found, and written again from its blob.
    writeFileSync(onDisk(path, first as string), "not its bytes");
    run(s, "emptying");
    expect(bytesOf(s, first as string).equals(original)).toBe(true);
    expect(s.files.status()).toMatchObject({ phase: "emptying", checked: 7, inside: 7 });
    // Step 4: emptied in batches, then compacted at the next start, before the store is opened.
    const big = statSync(path).size;
    expect(run(s, "compact")).toMatchObject({ phase: "compact", inside: 0, checked: 7 });
    expect(db.prepare("SELECT count(*) AS n FROM file_parts").get()).toEqual({ n: 0 });
    db.close();
    close(s);
    const done = compactStore(path);
    expect(done?.after).toBeLessThan(big / 3);
    expect(compactStore(path)).toBeNull();
    s = open(path);
    expect(s.files.phase()).toBe("disk");
    for (const h of [...kept, hf]) expect(sha(bytesOf(s, h))).toBe(h);
    // A blob whose bytes are not its hash's (damaged inside) is set apart and the move waits for a person.
    const dir2 = folder();
    const path2 = join(dir2, "1.db");
    const [bad] = preD1(path2, 2);
    const db2 = raw(path2);
    db2.prepare("UPDATE files SET data = x'00' WHERE sha256 = ?").run(bad as string);
    db2.close();
    const s2 = open(path2);
    s2.files.begin();
    expect(run(s2, "checking")).toMatchObject({ phase: "moving", bad: [bad] });
  });

  it("DT-05 · the way back: before the blobs are emptied a setting reads them from SQLite again; after, the reverse move puts every file back inside, its hash compared", () => {
    const dir = folder();
    const path = join(dir, "1.db");
    const kept = preD1(path);
    let s = open(path);
    s.files.begin();
    run(s, "emptying");
    close(s);
    // Until step 3 (the blobs still inside), mode `db` reads them from SQLite: the files on disk are not needed.
    rmSync(filesDirOf(path), { recursive: true });
    s = open(path, { files: "db" });
    for (const h of kept) expect(sha(bytesOf(s, h))).toBe(h);
    close(s);
    // Moved again, emptied and compacted; then taken back.
    s = open(path);
    expect(s.files.phase()).toBe("emptying");
    // Their disk copies went: the emptying finds them and gives them back to the move, never empties them.
    s.files.step();
    expect(s.files.status()).toMatchObject({ phase: "moving", inside: 6 });
    run(s, "compact");
    close(s);
    compactStore(path);
    const small = statSync(path).size;
    s = open(path, { files: "db" });
    const back = run(s, "blobs");
    expect(back).toMatchObject({ phase: "blobs", files: 6, inside: 6, bad: [] });
    close(s);
    expect(statSync(path).size).toBeGreaterThan(small + 4_000_000);
    rmSync(filesDirOf(path), { recursive: true });
    s = open(path, { files: "db" });
    for (const h of kept) expect(sha(bytesOf(s, h))).toBe(h);
    // A file lost from disk before it went back inside is told by its hash, never kept empty.
    const dir3 = folder();
    const p3 = join(dir3, "1.db");
    const [lost] = preD1(p3, 2);
    let s3 = open(p3);
    s3.files.begin();
    run(s3, "compact");
    close(s3);
    rmSync(onDisk(p3, lost as string));
    s3 = open(p3, { files: "db" });
    const stuck = run(s3, "blobs");
    expect(stuck).toMatchObject({ files: 2, inside: 1, bad: [lost] });
    expect(stuck.phase).not.toBe("blobs");
  });

  it("A-48 · records made at one instant keep the order they were written after a copy, after the move's compaction and in a restored copy", () => {
    const dir = folder();
    const path = join(dir, "1.db");
    const at = Date.UTC(2026, 10, 30, 9);
    const s = open(path, { now: () => at, files: "db" });
    s.applySchema({ op: "create_type", type: nota() }, me);
    const written = ["e_zz", "e_mm", "e_yy", "e_aa", "e_xx", "e_bb"];
    for (const id of written) {
      const h = s.putFile(randomBytes(20_000), "image/png");
      s.create(
        "t_nota",
        { f_titulo: { value: "Ejemplo", label: OWN }, f_adjunto: { value: h, label: OWN } },
        me,
        id,
      );
      // A gap in the rowids in the middle, as a store with deletions has: a VACUUM renumbering them would show here.
      if (id === "e_yy")
        s.create("t_nota", { f_titulo: { value: "Ido", label: OWN } }, me, "e_gone");
    }
    const order = (x: UserStore) =>
      x
        .list("t_nota")
        .map((e) => e.entity.id)
        .filter((id) => id !== "e_gone");
    const db = raw(path);
    db.exec("UPDATE file_store SET v = 'blobs'");
    db.exec("DELETE FROM entities WHERE id = 'e_gone'");
    db.close();
    s.copyTo(join(dir, "copy.db"));
    const copy = open(join(dir, "copy.db"));
    expect(order(copy)).toEqual(written);
    close(s);
    const moved = open(path, { now: () => at });
    moved.files.begin();
    run(moved, "compact");
    close(moved);
    compactStore(path);
    const compacted = open(path, { now: () => at });
    expect(order(compacted)).toEqual(written);
    const key = randomBytes(32);
    compacted.backupTo(join(dir, "copy.sealed"), key, join(dir, "sealed-files"));
    restoreBackup(join(dir, "copy.sealed"), key, join(dir, "back.db"), join(dir, "sealed-files"));
    const back = open(join(dir, "back.db"));
    expect(order(back)).toEqual(written);
    for (const e of back.list("t_nota"))
      expect(sha(bytesOf(back, e.entity.values.f_adjunto as string))).toBe(
        e.entity.values.f_adjunto,
      );
  });

  it("DT-06 · the store's weights add up to the whole store: the database file and the files on disk", () => {
    const dir = folder();
    const path = join(dir, "1.db");
    const s = open(path);
    s.applySchema({ op: "create_type", type: nota() }, me);
    const h = s.putFile(randomBytes(400_000), "application/pdf");
    for (let i = 0; i < 50; i++)
      s.create(
        "t_nota",
        {
          f_titulo: { value: `Nota ${i} ${"x".repeat(500)}`, label: OWN },
          f_adjunto: { value: h, label: OWN },
        },
        me,
      );
    const st = s.audit.storage();
    const lines =
      st.types.reduce((n, t) => n + t.bytes + t.history, 0) +
      st.files.bytes +
      st.modelCalls.bytes +
      st.audit.bytes +
      st.other;
    expect(lines).toBe(st.total);
    expect(st.files).toEqual({ count: 1, bytes: 400_000 });
    const db = raw(path);
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    db.close();
    expect(st.total).toBe(st.database + 400_000);
    expect(st.other).toBeGreaterThan(0);
    // Before the move the same files weigh the same, inside the database.
    const old = join(dir, "2.db");
    preD1(old, 2, 600_000);
    const o = open(old);
    const st2 = o.audit.storage();
    expect(st2.files.bytes).toBe(640_000);
    expect(st2.total).toBe(st2.database);
  });

  it("DT-07 · SQLite's cache takes the database's size up to the cap it is given, never under its own 2 MB", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(
      "CREATE TABLE t (x); WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 2000) INSERT INTO t SELECT randomblob(4000) FROM n",
    );
    expect(cacheKiB(db, 100 * 1024 * 1024)).toBeGreaterThan(7_000);
    expect(cacheKiB(db, 4 * 1024 * 1024)).toBe(4096);
    expect(cacheKiB(db, 1)).toBe(2000);
    db.close();
    const dir = folder();
    const s = open(join(dir, "1.db"), { cacheBytes: 50 * 1024 * 1024 });
    const db2 = raw(join(dir, "1.db"));
    db2.close();
    expect(s.files.phase()).toBe("disk");
  });
});
