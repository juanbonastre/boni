// One stage of the move of a real-size history (docs/datos.md §6.2), run as its own process under a memory cap like the container's by history.volume.test.ts; prints what it took as one JSON line.
import { statSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import { label, type TypeDef } from "@boni/entities";
import { cpu } from "@boni/pace";
import { checkpointOnce } from "./checkpoint.ts";
import { compactStore } from "./files.ts";
import { BODY, type OpMeta, openUserStore, type UserStore } from "./store.ts";

/** Invented data only (the repo is public). */
const OWN = label("user", "personal", [{ kind: "turn", id: "t1" }]);
const MODEL = label("model", "personal", [{ kind: "model", id: "ejemplo" }]);
const me: OpMeta = { actor: "user", device: "portatil" };
const nota: TypeDef = {
  id: "t_nota",
  key: "nota",
  name: "Nota",
  fields: [
    { id: "f_titulo", key: "titulo", name: "Título", type: "text", label: OWN },
    { id: "f_estado", key: "estado", name: "Estado", type: "text", label: OWN },
    { id: "f_notas", key: "notas", name: "Notas", type: "text", label: OWN },
  ],
  titleField: "f_titulo",
  sensitivity: "personal",
  schemaVersion: 1,
  label: OWN,
};
/** As his store on the day it was measured (task 176): 25,000 changes, of them 4,000 of long notes, 235 MB of log. */
const RECORDS = 3000;
const PLAN_EDITS = 400;
const LONG_NOTES = 40;
const LONG_EDITS = 3600;
const SMALL = 18_000;

const [cmd = "", dir = "", arg = "0"] = process.argv.slice(2);
const path = join(dir, "1.db");
/** The cache the server derives from a 512 MB container: a fifth (DT-07). */
const cacheBytes = Math.floor((512 * 1024 * 1024) / 5);
const out: Record<string, unknown> = {};
const t = () => performance.now();
const id = (i: number) => `e_ejemplo${String(i).padStart(11, "0")}`;
let a = 176;
const dice = (n: number) => {
  a = (Math.imul(a, 1103515245) + 12345) & 0x7fffffff;
  return (a >> 8) % n;
};
const WORDS =
  "la reunión del lunes con el equipo revisar niño café factura luz agua piso contrato".split(" ");
const line = () => Array.from({ length: 9 + dice(8) }, () => WORDS[dice(WORDS.length)]).join(" ");
const text = (bytes: number) => {
  const lines: string[] = [];
  for (let n = 0; n < bytes; n += (lines.at(-1)?.length ?? 0) + 1) lines.push(line());
  return lines;
};
const w = (value: string, l = OWN) => ({ value, label: l });
const open = (o: { history?: "ops"; autoCheckpoint?: false } = {}) =>
  openUserStore(path, { cacheBytes, ...o });
/** Steps between two checkpoints of the move: the server's worker makes them apart from its steps (checkpoint.ts). */
const CHECKPOINT_EVERY = 25;
/** The middle of five times of a reading, in ms. */
const timed = (f: () => unknown) =>
  [0, 1, 2, 3, 4]
    .map(() => {
      const t0 = t();
      f();
      return t() - t0;
    })
    .sort((x, y) => x - y)[2] as number;

/** What the apps and the assistant ask of the history (DT-14): a row's, the most edited note's, the last ones by hand. */
function reads(s: UserStore) {
  out.reads = {
    rowMs: timed(() => s.log({ target: id(1500) })),
    planMs: timed(() => s.log({ target: id(0) })),
    handMs: timed(() => s.handOps({ limit: 50 })),
    getMs: timed(() => s.get(id(0), { body: true })),
  };
}
const size = () => {
  const db = new DatabaseSync(path, { readOnly: true });
  const mb = (sql: string) => Number((db.prepare(sql).get() as { b: number | null }).b ?? 0) / 1e6;
  const table = (...names: string[]) =>
    mb(
      `SELECT sum(pgsize) AS b FROM dbstat WHERE name IN (SELECT name FROM sqlite_master WHERE tbl_name IN (${names.map((n) => `'${n}'`).join()}))`,
    );
  const r = {
    file: statSync(path).size / 1e6,
    ops: table("ops"),
    provenance: table("field_prov", "prov"),
    facts: table("facts", "facts_base", "changes", "fact_labels"),
  };
  db.close();
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Math.round(v * 10) / 10]));
};

if (cmd === "seed") {
  // A store from before D2: every change whole in `ops`, before and after.
  const s = open({ history: "ops" });
  const t0 = t();
  s.applySchema({ op: "create_type", type: nota }, me);
  const notes = new Map<number, string[]>();
  s.batch(() => {
    for (let i = 0; i < RECORDS; i++) {
      if (i <= LONG_NOTES) notes.set(i, text(i ? 18_000 : 95_000));
      const body = notes.get(i)?.join("\n") ?? (i % 3 ? null : line());
      s.create(
        "t_nota",
        { f_titulo: w(`Nota ${i}`), f_estado: w("nueva"), ...(body ? { [BODY]: w(body) } : {}) },
        me,
        id(i),
      );
    }
  });
  // A person's edits of a long text and a model's, a line or two each; the rest, values of the other records.
  const kinds = [
    ...Array<"plan">(PLAN_EDITS).fill("plan"),
    ...Array<"long">(LONG_EDITS).fill("long"),
    ...Array<"small">(SMALL).fill("small"),
  ].map((k, i) => ({ k, at: dice(1_000_000), i }));
  kinds.sort((x, y) => x.at - y.at);
  for (let i = 0; i < kinds.length; i += 500)
    s.batch(() => {
      for (const { k, i: n } of kinds.slice(i, i + 500)) {
        const meta: OpMeta = n % 4 ? me : { actor: "agent", run: `r${Math.floor(n / 40)}` };
        const from = n % 4 ? OWN : MODEL;
        if (k === "small") {
          const r = LONG_NOTES + 1 + dice(RECORDS - LONG_NOTES - 1);
          s.update(
            id(r),
            n % 3 ? { f_estado: w(`estado ${dice(9)}`, from) } : { f_notas: w(line(), from) },
            meta,
          );
          continue;
        }
        const r = k === "plan" ? 0 : 1 + dice(LONG_NOTES);
        const lines = notes.get(r) as string[];
        lines.splice(dice(lines.length), dice(3), line());
        s.update(id(r), { [BODY]: w(lines.join("\n"), from) }, meta);
      }
    });
  // The last run before the move, on ten records and a long note: undone after it.
  const last: OpMeta = { actor: "agent", run: "r-antes" };
  for (let i = 100; i < 110; i++) s.update(id(i), { f_estado: w("antes", MODEL) }, last);
  s.update(id(1), { [BODY]: w("Otro texto", MODEL) }, last);
  out.changes = s.version();
  s.close();
  out.seedMs = Math.round(t() - t0);
  out.size = size();
} else if (cmd === "read") {
  const s = open(arg === "ops" ? { history: "ops" } : {});
  out.phase = s.history.phase();
  reads(s);
  s.close();
} else if (cmd === "move") {
  // Steps 2 and 3 of the move, or its emptying (step 5); with a count, killed after that many steps (a cut).
  // As the server opens it: a commit that pays the automatic checkpoint waits for the disk, which is no step's time.
  const cut = Number(arg);
  const s = open({ autoCheckpoint: false });
  const aside = new DatabaseSync(path);
  if (s.history.phase() === "both") s.history.beginEmptying();
  else s.history.begin();
  out.from = s.history.status();
  const ms: Record<string, number> = {};
  let steps = 0;
  // A step's own time is bounded on the clock, and in this thread's CPU time for every step. The first commit after a
  // checkpoint that moved everything starts the WAL over and waits for the disk (checkpoint.ts, A-60): that wait is as
  // long as the disk is slow, and here it comes every 25 steps, not every some 16 MB. Its clock is told apart.
  let longest = 0;
  let longestCpu = 0;
  let longestWait = 0;
  let startsOver = false;
  let phase = s.history.phase();
  let t0 = t();
  while (phase !== "both" && phase !== "compact") {
    const t1 = t();
    const c1 = cpu();
    const p = s.history.step();
    longestCpu = Math.max(longestCpu, cpu() - c1);
    if (startsOver) longestWait = Math.max(longestWait, t() - t1);
    else longest = Math.max(longest, t() - t1);
    startsOver = false;
    steps++;
    if (steps % CHECKPOINT_EVERY === 0) {
      const c = checkpointOnce(path, aside);
      startsOver = c.frames > 0 && c.moved === c.frames;
    }
    if (p.phase !== phase) {
      ms[phase] = Math.round(t() - t0);
      phase = p.phase;
      t0 = t();
    }
    if (p.stopped || steps > 100_000) throw new Error(`the move stops: ${p.bad.join("; ")}`);
    if (steps !== cut) continue;
    out.cutAt = p;
    out.rssMB = Math.round(process.resourceUsage().maxRSS / 1024);
    process.stdout.write(`${JSON.stringify(out)}\n`);
    process.kill(process.pid, "SIGKILL");
  }
  Object.assign(out, {
    ms,
    steps,
    longestMs: Math.round(longest),
    longestCpuMs: Math.round(longestCpu),
    longestWaitMs: Math.round(longestWait),
    to: s.history.status(),
  });
  aside.close();
  s.close();
  out.size = size();
} else if (cmd === "compact") {
  out.compact = compactStore(path);
  out.size = size();
} else if (cmd === "verify") {
  // Every record made again from its facts, the chains, and a run from before the move undone.
  const s = open();
  out.phase = s.history.phase();
  let t0 = t();
  let same = 0;
  for (const e of s.entities("t_nota", { deep: true, body: true })) {
    const r = s.history.remade(e.id);
    if (!isDeepStrictEqual([r?.values, r?.body], [e.values, e.body ?? null]))
      throw new Error(`${e.id} is not remade from its facts`);
    same++;
  }
  Object.assign(out, { remade: same, remadeMs: Math.round(t() - t0) });
  t0 = t();
  out.chains = s.audit.verify();
  out.verifyMs = Math.round(t() - t0);
  t0 = t();
  out.undone = s.undoRun("r-antes", me).length;
  if ((s.get(id(1), { body: true })?.entity.body?.length ?? 0) < 10_000)
    throw new Error("the undo did not bring its text back");
  out.undoMs = Math.round(t() - t0);
  s.close();
} else throw new Error(`unknown stage ${cmd}`);

out.rssMB = Math.round(process.resourceUsage().maxRSS / 1024);
process.stdout.write(`${JSON.stringify(out)}\n`);
