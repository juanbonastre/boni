// D-170 (docs/vistas.md §4): a view's calculations are worked out in the real code box, over the values of one row alone.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startBox } from "@boni/sandbox-runner/src/server.ts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sandboxBox } from "./automations/box.ts";
import { calcErrors, calculate } from "./ownCalcs.ts";

const dir = mkdtempSync(join(tmpdir(), "boni-calculos-"));
const socket = join(dir, "box.sock");
let door: Awaited<ReturnType<typeof startBox>>;
beforeAll(async () => {
  door = await startBox(socket);
});
afterAll(async () => {
  await door.close();
  rmSync(dir, { recursive: true, force: true });
});
const NOW = Date.parse("2026-03-02T12:00:00Z");
const work = (calcs: unknown, rows: unknown, account = {}, at = socket) =>
  calculate(account, { calcs, rows, tz: "Europe/Madrid" }, sandboxBox({ socket: at }), NOW);

describe("D-170: the calculations of a view", () => {
  it("each gives its value for each row, a day counted in his time zone, and a row with nothing to read gives nothing", async () => {
    const rows = [
      { title: "Uno", leido: 50, total: 200, fin: "2026-03-12" },
      { title: "Dos", leido: 5, total: null, fin: null },
    ];
    const got = await work(
      [
        "$json.total - $json.leido",
        "$date($json.fin).diff($today, 'days')",
        "`${$json.title}: ${$json.leido > 10 ? 'va bien' : 'empieza'}`",
        "$json.leido > 10",
      ],
      rows,
    );
    expect(got).toEqual({
      values: [
        [150, null],
        [10, null],
        ["Uno: va bien", "Dos: empieza"],
        [true, false],
      ],
      failed: [],
    });
  });

  it("a row with an empty value it reads gives nothing, unless the code says what then", async () => {
    const codes = [
      "$json.n + 10",
      "Math.ceil($json.n / 40)",
      "($json.n ?? 0) + 10",
      "$json.n ? 'Sí' : 'Falta'",
    ];
    const got = await work(codes, [{ n: null }, { n: 80 }]);
    expect(got).toEqual({
      values: [
        [null, 90],
        [null, 2],
        [10, 90],
        ["Falta", "Sí"],
      ],
      failed: [],
    });
  });

  it("one that fails says why and in which rows, and leaves the others as they are; what is no value is none", async () => {
    const rows = [{ n: 1 }, { n: 2 }];
    const got = await work(
      ["$json.n.toUpperCase()", "$json.n * 2", "[$json.n]", "$json.n / 0", "'x'.repeat(999)"],
      rows,
    );
    expect(got.failed).toMatchObject([{ calc: 0, rows: [0, 1] }]);
    expect(got.failed[0]?.message).toMatch(/function/);
    expect(got.values.slice(1, 4)).toEqual([
      [2, 4],
      [null, null],
      [null, null],
    ]);
    expect(String(got.values[4]?.[0])).toHaveLength(200);
  });

  it("it reaches nothing outside its row, nor another collection, and one without end is stopped", async () => {
    const out = [
      "fetch('https://ejemplo.example')",
      "process.env",
      "$col('Diario').find()",
      "$json['leido']['constructor']('return this')().process.env",
      "(() => { for (;;); })()",
    ];
    const got = await work(out, [{ leido: 1 }]);
    expect(got.values).toEqual(out.map(() => [null]));
    expect(got.failed.map((f) => f.calc)).toEqual([0, 1, 2, 3, 4]);
  }, 30_000);

  it("one stopped for taking too much says so, is not tried again for a while, and the others are worked out; too many waiting are refused", async () => {
    const account = {};
    const never = "(() => { for (;;); })()";
    const first = await work([never, "$json.n + 1"], [{ n: 1 }], account);
    expect(first.failed).toMatchObject([{ calc: 0, rows: [0], limit: true }]);
    expect(first.values[1]).toEqual([2]);
    // The box is not given it: only the other.
    const real = sandboxBox({ socket });
    let given = 0;
    const box: typeof real = {
      ...real,
      run: (job, ...rest) => {
        given++;
        return real.run(job, ...rest);
      },
    };
    const asked = { calcs: [never, "$json.n + 1"], rows: [{ n: 1 }], tz: "Europe/Madrid" };
    const again = await calculate(account, asked, box, NOW);
    expect(again).toMatchObject({ failed: [{ calc: 0, limit: true }], values: [[null], [2]] });
    expect(given).toBe(1);
    const many = Array.from({ length: 30 }, () => work(["1"], [{}], account));
    expect(() => work(["1"], [{}], account)).toThrow("busy");
    expect((await Promise.all(many)).every((x) => x.values[0]?.[0] === 1)).toBe(true);
    expect((await work(["1"], [{}], account)).values).toEqual([[1]]);
  }, 30_000);

  it("what is not asked as it should be is refused, and with no box it says so", async () => {
    for (const [calcs, rows] of [
      [[], [{}]],
      [["1"], []],
      [["1"], [3]],
      [[1], [{}]],
      [["1", "1", "1", "1", "1", "1", "1"], [{}]],
      [["1"], Array.from({ length: 201 }, () => ({}))],
    ])
      expect(() => work(calcs, rows)).toThrow("bad-body");
    await expect(work(["1"], [{}], {}, join(dir, "nadie.sock"))).rejects.toThrow("no-box");
  });

  it("its code is looked at before it is saved: an expression, over slots that are there, that reads nothing else", () => {
    const slots = [{ id: "fin", name: "Fin", kind: "date" as const }];
    const wrong = (code: string) =>
      calcErrors({ slots, calcs: [{ id: "x", name: "X", code }] }).join();
    expect(wrong("$date($json.fin).diff($today, 'days')")).toBe("");
    expect(wrong("$json.title.length")).toBe("");
    expect(wrong("const a = 1")).toContain("no expression");
    expect(wrong("$json.final")).toContain('there is no slot "final"');
    expect(wrong("$col('Diario').count()")).toContain("reads only");
    expect(wrong("$fn('otra', {})")).toContain("reads only");
    expect(wrong("Object.keys($json)")).toContain("names each value");
    const flow = { id: "prepara", name: "Preparar", kind: "automation" as const };
    const its = { slots: [flow], calcs: [{ id: "x", name: "X", code: "$json.prepara" }] };
    expect(calcErrors(its).join()).toContain("there is no slot");
    for (const code of [
      "$input.all().length",
      "$input.first().fin",
      "globalThis['$input']",
      "eval('1')",
    ])
      expect(wrong(code), code).toContain("reads only");
  });
});
