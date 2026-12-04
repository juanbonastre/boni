// One stage of the move of a real-size store (docs/datos.md §6.1), run as its own process under a memory cap like the container's by files.volume.test.ts; prints what it took as one JSON line.
import { createHash, randomBytes } from "node:crypto";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { label, type TypeDef } from "@boni/entities";
import { compactStore, filesDirOf, STEP_BYTES } from "./files.ts";
import { type OpMeta, openUserStore, type UserStore } from "./store.ts";

/** Invented data only (the repo is public). */
const OWN = label("user", "public", [{ kind: "turn", id: "t1" }]);
const me: OpMeta = { actor: "user", device: "portatil" };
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

const [cmd = "", dir = "", arg = "0"] = process.argv.slice(2);
const path = join(dir, "1.db");
/** The cache the server derives from a 512 MB container: a fifth (DT-07). */
const CACHE = Math.floor((512 * 1024 * 1024) / 5);
const out: Record<string, unknown> = {};
const t = () => performance.now();
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const id = (i: number) =>
  `e_${createHash("md5").update(`ejemplo-${i}`).digest("hex").slice(0, 20)}`;

/** Every file read back a part at a time and its hash compared; the records' order (A-48) as a hash of their ids. */
function verify(s: UserStore) {
  const t0 = t();
  let files = 0;
  let bytes = 0;
  for (const e of s.list("t_nota")) {
    const h = e.entity.values.f_adjunto;
    if (typeof h !== "string") continue;
    const hash = createHash("sha256");
    for (const c of s.fileChunks(h)) {
      hash.update(c);
      bytes += c.byteLength;
    }
    if (hash.digest("hex") !== h) throw new Error(`file ${h} does not read back whole`);
    files++;
  }
  out.verified = { files, bytes, ms: Math.round(t() - t0) };
  out.order = sha(
    Buffer.from(
      s
        .list("t_nota")
        .map((e) => e.entity.id)
        .join(),
    ),
  );
}

if (cmd === "seed") {
  // A store from before D1: ~800 files inside SQLite (a tenth of them large, written in parts), each cited by a note
  // with history, and a few thousand notes more; ids generated, as his are.
  const [n, total] = arg.split(",").map(Number) as [number, number];
  const s = openUserStore(path, { files: "db", cacheBytes: CACHE });
  const db = new DatabaseSync(path);
  db.exec("UPDATE file_store SET v = 'blobs'");
  db.close();
  s.applySchema({ op: "create_type", type: nota }, me);
  const big = Math.floor((total * 0.6) / Math.ceil(n / 10));
  const small = Math.floor((total * 0.4) / (n - Math.ceil(n / 10)));
  const t0 = t();
  for (let i = 0; i < n; i++) {
    let h: string;
    if (i % 10 === 0) {
      const w = s.fileWriter("application/pdf");
      for (let left = big; left > 0; left -= 256 * 1024)
        w.write(randomBytes(Math.min(left, 256 * 1024)));
      h = w.finish();
    } else h = s.putFile(randomBytes(small), "image/jpeg");
    const e = id(i);
    s.create(
      "t_nota",
      { f_titulo: { value: `Nota ${i}`, label: OWN }, f_adjunto: { value: h, label: OWN } },
      me,
      e,
    );
    for (let v = 1; v <= 3; v++)
      s.update(e, { f_titulo: { value: `Nota ${i} v${v} ${"x".repeat(200)}`, label: OWN } }, me);
  }
  for (let i = n; i < n + 4000; i++)
    s.create(
      "t_nota",
      { f_titulo: { value: `Texto ${i} ${"y".repeat(400)}`, label: OWN } },
      me,
      id(i),
    );
  s.close();
  out.seedMs = Math.round(t() - t0);
} else if (cmd === "copy") {
  // Step 1's copy (`VACUUM INTO`), as the server makes it before the move.
  const s = openUserStore(path, { cacheBytes: CACHE });
  const t0 = t();
  s.copyTo(join(dir, "before.db"));
  out.copyMs = Math.round(t() - t0);
  s.close();
  rmSync(join(dir, "before.db"), { force: true });
} else if (cmd === "move") {
  // Steps 2 to 4 (until `compact`), a step of the server's budget at a time; with a count, killed after it (a cut).
  const cut = Number(arg);
  const s = openUserStore(path, { cacheBytes: CACHE });
  s.files.begin();
  out.from = s.files.status();
  const ms: Record<string, number> = {};
  let steps = 0;
  let phase = s.files.phase();
  let t0 = t();
  while (phase !== "compact") {
    const p = s.files.step(STEP_BYTES);
    steps++;
    if (p.phase !== phase) {
      ms[phase] = Math.round(t() - t0);
      phase = p.phase;
      t0 = t();
    }
    if (cut && steps === cut) {
      out.cutAt = p;
      out.rssMB = Math.round(process.resourceUsage().maxRSS / 1024);
      process.stdout.write(`${JSON.stringify(out)}\n`);
      process.kill(process.pid, "SIGKILL");
    }
    if (steps > 100_000) throw new Error("the move does not end");
  }
  out.ms = ms;
  out.steps = steps;
  out.to = s.files.status();
  s.close();
} else if (cmd === "compact") {
  out.compact = compactStore(path);
} else if (cmd === "verify") {
  const s = openUserStore(path, { cacheBytes: CACHE, files: arg === "db" ? "db" : "disk" });
  out.phase = s.files.phase();
  verify(s);
  s.close();
} else if (cmd === "reverse") {
  // The way back after step 4: every file inside SQLite again; then read with no files on disk at all.
  const s = openUserStore(path, { cacheBytes: CACHE, files: "db" });
  const t0 = t();
  let steps = 0;
  while (s.files.phase() !== "blobs" && steps++ < 100_000) {
    const p = s.files.step(STEP_BYTES);
    if (p.bad.length) throw new Error(`damaged on the way back: ${p.bad.join()}`);
  }
  out.reverseMs = Math.round(t() - t0);
  out.to = s.files.status();
  s.close();
  rmSync(filesDirOf(path), { recursive: true, force: true });
} else throw new Error(`unknown stage ${cmd}`);

out.rssMB = Math.round(process.resourceUsage().maxRSS / 1024);
process.stdout.write(`${JSON.stringify(out)}\n`);
