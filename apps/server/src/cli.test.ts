import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dayToIso, todayIn } from "@boni/calendar";
import { expect, it } from "vitest";

/**
 * The console's commands as they are run, `node src/cli.ts <command>`, in a data folder of their own. That no other
 * command of the file cuts the UTC day out of an instant is T-26's count of it, which stays at none.
 */
it("sandbox-check gives the box the day of the server's zone, not the UTC day (task 234)", async () => {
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
        ...process.env,
        BONI_DB: join(dir, "boni.db"),
        BONI_SANDBOX_SOCKET: join(dir, "box.sock"),
        BONI_TZ: zone,
      };
      const cli = join(import.meta.dirname, "cli.ts");
      const today = () => dayToIso(todayIn(zone));
      // The day before and after it runs: the same but over that zone's midnight.
      const own = [today()];
      const said = await new Promise<string>((r) =>
        execFile(process.execPath, [cli, "sandbox-check"], { env }, (_, out, err) => r(out + err)),
      );
      own.push(today());
      expect(said).toContain("La caja contesta");
      expect(own).toContain(days.at(-1));
    }
    expect(days).toHaveLength(2);
  } finally {
    box.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
