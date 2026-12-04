// The move of §6.1 at the real store's size (docs/datos.md, D1): ~800 files, ~400 MB, records with history, each stage its own process under a memory cap like the container's; the times are measured and bounded, a cut move goes on, and the way back gives every blob back.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TIMED, under } from "@boni/pace";
import { afterAll, describe, expect, it } from "vitest";

/** The container's memory (512 MB): Node's heap is half of it (DT-07) and no stage may need more than all of it. */
const LIMIT_MB = 512;
const FILES = 800;
const BYTES = 400_000_000;
const runner = join(import.meta.dirname, "files.volume.run.ts");
const dir = mkdtempSync(join(tmpdir(), "boni-files-volume-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

interface Stage {
  rssMB: number;
  [k: string]: unknown;
}
const said: string[] = [];
function stage(cmd: string, arg = "", killed = false): Stage {
  const r = spawnSync(
    process.execPath,
    [
      `--max-old-space-size=${LIMIT_MB / 2}`,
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
  // Each stage fits in the container with its heap capped: files go through a part at a time, never whole.
  expect(out.rssMB, `${cmd} used ${out.rssMB} MB`).toBeLessThan(LIMIT_MB);
  return out;
}

describe("the move of a real-size store (docs/datos.md §6.1)", () => {
  it("DT-05 · moves, checks, empties and compacts ~800 files of ~400 MB under the container's memory, goes on after a cut, and comes back", {
    ...TIMED,
    timeout: 900_000,
  }, () => {
    try {
      const seeded = stage("seed", `${FILES},${BYTES}`);
      const first = stage("verify", "db");
      const whole = {
        files: (first.verified as { files: number }).files,
        bytes: (first.verified as { bytes: number }).bytes,
      };
      // Step 1: the whole copy before the move.
      const copy = stage("copy");
      under(copy.copyMs as number, 10_000, "clock", "the copy of step 1");
      // Step 2 cut after a few batches (a stop of the server, SIGKILL: nothing closed), then taken up again.
      const cut = stage("move", "4", true);
      expect(cut.cutAt).toMatchObject({ phase: "moving", files: FILES });
      const done = stage("move");
      const from = done.from as { onDisk: number };
      expect(from.onDisk).toBeGreaterThan(0);
      expect(from.onDisk).toBeLessThan(FILES);
      expect(done.to).toMatchObject({
        phase: "compact",
        files: FILES,
        onDisk: FILES,
        checked: FILES,
        inside: 0,
        bad: [],
      });
      const ms = done.ms as Record<"moving" | "checking" | "emptying", number>;
      under(ms.moving, 30_000, "clock", "the move (step 2)");
      under(ms.checking, 15_000, "clock", "the check (step 3)");
      under(ms.emptying, 10_000, "clock", "the emptying (step 4)");
      // Step 4's compaction, as at a start: the database loses the files' weight and keeps its rows' order.
      const compacted = stage("compact").compact as { before: number; after: number; ms: number };
      expect(compacted.before).toBeGreaterThan(BYTES);
      expect(compacted.after).toBeLessThan(BYTES / 10);
      under(compacted.ms, 10_000, "clock", "the compaction");
      const after = stage("verify");
      expect(after).toMatchObject({ phase: "disk", verified: whole });
      expect(after.order).toBe(first.order);
      // The way back after step 4: every file inside SQLite again, read with the files on disk gone.
      const back = stage("reverse");
      expect(back.to).toMatchObject({
        phase: "blobs",
        files: FILES,
        inside: FILES,
        onDisk: 0,
        bad: [],
      });
      under(back.reverseMs as number, 30_000, "clock", "the way back");
      const inside = stage("verify", "db");
      expect(inside).toMatchObject({ phase: "blobs", verified: whole });
      expect(inside.order).toBe(first.order);
      expect(seeded.seedMs).toBeGreaterThan(0);
      expect(whole.bytes).toBeGreaterThan(BYTES * 0.99);
    } finally {
      // The times measured, in the run's output (the PR and docs/datos.md quote them).
      process.stdout.write(`${said.join("\n")}\n`);
    }
  });
});
