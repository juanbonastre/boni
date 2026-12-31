// The move of §6.2 at the real store's size (docs/datos.md, D2): 25,000 changes, 235 MB of log, each stage its own process under a memory cap like the container's; the times are measured and bounded, a cut move goes on, both ways of reading it, and an old run undone.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { label } from "@boni/entities";
import { cpu, TIMED, under } from "@boni/pace";
import { afterAll, describe, expect, it } from "vitest";
import { openUserStore } from "./store.ts";

/** The container's memory (512 MB): Node's heap is half of it (DT-07) and no stage may need more than all of it. */
const LIMIT_MB = 512;
const runner = join(import.meta.dirname, "history.volume.run.ts");
const dir = mkdtempSync(join(tmpdir(), "boni-history-volume-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

interface Reads {
  rowMs: number;
  planMs: number;
  handMs: number;
  getMs: number;
}
interface Size {
  file: number;
  ops: number;
  provenance: number;
  facts: number;
}
interface Stage {
  rssMB: number;
  size: Size;
  reads: Reads;
  [k: string]: unknown;
}
const said: string[] = [];
function stage(cmd: string, arg = "", { killed = false, heapMB = LIMIT_MB / 2 } = {}): Stage {
  const r = spawnSync(
    process.execPath,
    [
      `--max-old-space-size=${heapMB}`,
      "--disable-warning=ExperimentalWarning",
      runner,
      cmd,
      dir,
      arg,
    ],
    { encoding: "utf8", timeout: 300_000, maxBuffer: 1024 * 1024 },
  );
  if (killed) expect(r.signal).toBe("SIGKILL");
  else expect(r.status, r.stderr).toBe(0);
  const line = r.stdout.trim().split("\n").at(-1) ?? "{}";
  const out = JSON.parse(line) as Stage;
  said.push(`${cmd} ${arg}: ${line}`);
  expect(out.rssMB, `${cmd} used ${out.rssMB} MB`).toBeLessThan(LIMIT_MB);
  return out;
}

/** What is asked of the history while it is used (A-15): a row's, the most edited note's, the last ones by hand. */
function quick(r: Reads, form: string) {
  under(r.rowMs, 10, "clock", `a record's history, ${form}`);
  under(r.planMs, 1000, "clock", `the history of a text of 95 KB edited 400 times, ${form}`);
  under(r.handMs, 50, "clock", `the last 50 changes by hand, ${form}`);
  under(r.getMs, 10, "clock", `a record, ${form}`);
}

describe("the move of a real-size history (docs/datos.md §6.2)", () => {
  it(
    "DT-14 · who has not changed anything is answered at once in every phase, with one record changed 5,000 times",
    TIMED,
    () => {
      const own = label("user", "personal", [{ kind: "turn", id: "t1" }]);
      const s = openUserStore(join(dir, "one.db"), { history: "ops" });
      const field = { id: "f_t", key: "t", name: "Título", type: "text", label: own } as const;
      s.applySchema(
        {
          op: "create_type",
          type: {
            id: "t_nota",
            key: "nota",
            name: "Notas",
            fields: [field],
            titleField: "f_t",
            sensitivity: "personal",
            schemaVersion: 1,
            label: own,
          },
        },
        { actor: "system" },
      );
      const w = (i: number) => ({ f_t: { value: `Uno ${i}`, label: own } });
      const id = s.create("t_nota", w(0), { actor: "user" }).entity.id;
      s.batch(() => {
        for (let i = 1; i <= 5000; i++) s.update(id, w(i), { actor: "user" });
      });
      s.close();
      const moved = openUserStore(join(dir, "one.db"));
      const ask = () => {
        const t = cpu();
        expect(moved.handOps({ limit: 50, by: "user:nadie" })).toEqual([]);
        under(cpu() - t, 100, "cpu", `the changes by hand of nobody, ${moved.history.phase()}`);
      };
      ask();
      moved.history.begin();
      for (let i = 0; i < 10_000 && moved.history.phase() !== "compact"; i++) {
        const p = moved.history.phase();
        if (p === "both") moved.history.beginEmptying();
        moved.history.step(25);
        if (moved.history.phase() !== p) ask();
      }
      expect(moved.history.phase()).toBe("compact");
      moved.close();
    },
  );

  it("DT-13, DT-14 · becomes facts, is checked, emptied and compacted under the container's memory, goes on after a cut, is read as quickly, and undoes a run of before", {
    ...TIMED,
    timeout: 900_000,
  }, () => {
    try {
      const seeded = stage("seed");
      const changes = seeded.changes as number;
      expect(changes).toBeGreaterThan(22_000);
      expect(seeded.size.ops).toBeGreaterThan(200);
      const cut = stage("move", "60", { killed: true }).cutAt as { converted: number };
      expect(cut.converted).toBeGreaterThan(0);
      expect(cut.converted).toBeLessThan(changes);
      const both = stage("move");
      expect(both.to).toMatchObject({ phase: "both", converted: changes, found: 0, bad: [] });
      const ms = both.ms as Record<string, number>;
      under(ms.converting as number, 120_000, "clock", "the conversion (step 2)");
      under(ms.checking as number, 10_000, "clock", "the check (step 3)");
      // The loop is given back between steps (A-47): each is 25 ms, and the change it was in.
      under(both.longestMs as number, 200, "clock", "the longest step");
      under(both.longestCpuMs as number, 200, "cpu", "the longest step, of all");
      quick(stage("read").reads, "from the facts, with both forms");
      // In less than Node's heap, as the server holds more than this: the log of the longest text takes some 110 MB, and
      // took over 200 while each change was held twice, as `ops` has it and as it is given (task 382).
      const before = stage("read", "ops", { heapMB: 160 });
      quick(before.reads, "from the form of before (the way back)");
      const emptied = stage("move");
      expect(emptied.to).toMatchObject({ phase: "compact", emptied: changes, bad: [] });
      under(
        (emptied.ms as { emptying: number }).emptying,
        60_000,
        "clock",
        "the emptying (step 5)",
      );
      under(emptied.longestMs as number, 200, "clock", "the longest step of the emptying");
      under(emptied.longestCpuMs as number, 200, "cpu", "the longest step of the emptying, of all");
      const packed = stage("compact");
      under((packed.compact as { ms: number }).ms, 10_000, "clock", "the compaction");
      expect(packed.size.file).toBeLessThan(seeded.size.file / 5);
      expect(packed.size.facts + packed.size.ops).toBeLessThan(40);
      quick(stage("read").reads, "from the facts alone");
      const last = stage("verify");
      expect(last).toMatchObject({ phase: "facts", remade: 3000, undone: 11 });
      expect(last.chains).toMatchObject({ ok: true, ops: changes });
    } finally {
      // The times measured, in the run's output (the PR and docs/datos.md quote them).
      process.stdout.write(`${said.join("\n")}\n`);
    }
  });
});
