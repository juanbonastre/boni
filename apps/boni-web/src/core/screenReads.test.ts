// What on the screen is asked again as something changes elsewhere, and how often (task 279).
import { describe, expect, it } from "vitest";
import { ChartRepository } from "./charts.ts";
import { type MadeOf, madeIn, type OnScreen, remade, ScreenReads } from "./screenReads.ts";

/** Something on the screen whose answers the test gives. */
function thing(parts: Record<string, MadeOf>) {
  const made = new Map(Object.entries(parts));
  const asked: string[][] = [];
  let end: { ok(): void; fail(): void } | null = null;
  const screen: OnScreen = {
    parts: () => made,
    again: (p) => {
      asked.push(p);
      return new Promise<void>((resolve, reject) => {
        end = { ok: resolve, fail: () => reject(new Error("no")) };
      });
    },
  };
  /** The answer comes, read at `version`. */
  const come = async (version: number) => {
    for (const p of asked.at(-1) ?? [])
      made.set(p, { version, reads: (made.get(p) as MadeOf).reads });
    end?.ok();
    await new Promise((r) => setTimeout(r));
  };
  const fail = async () => {
    end?.fail();
    await new Promise((r) => setTimeout(r));
  };
  return { screen, made, asked, come, fail };
}
const at = (version: number, ...reads: string[]): MadeOf => ({ version, reads });

describe("A-63 · what is on the screen and changes elsewhere (task 279)", () => {
  it("asks again only for the parts made of what changed after they were read", async () => {
    const all = new ScreenReads(() => 0);
    const page = thing({ gasto: at(10, "t_mov", "t_cat"), libros: at(12, "t_libro") });
    all.add(page.screen);
    expect(all.since()).toBe(10);
    all.heard({ version: 14, full: false, touched: { t_otra: 14, t_libro: 11 } });
    all.ask();
    // One of another collection, and one the figure has already.
    expect(page.asked).toEqual([]);
    expect(all.since()).toBe(14);
    all.heard({ version: 15, full: false, touched: { t_cat: 15 } });
    all.ask();
    all.ask();
    expect(page.asked).toEqual([["gasto"]]);
    await page.come(15);
    all.ask();
    expect(page.asked).toHaveLength(1);
  });

  it("one read before a change and answered after it is asked again", async () => {
    let now = 0;
    const all = new ScreenReads(() => now);
    const page = thing({ a: at(10, "t_mov") });
    all.add(page.screen);
    all.heard({ version: 11, full: false, touched: { t_mov: 11 } });
    all.ask();
    all.heard({ version: 13, full: false, touched: { t_mov: 13 } });
    await page.come(11);
    now += 60_000;
    all.ask();
    expect(page.asked).toHaveLength(2);
  });

  it("asks a slow server a tenth of the time at most, and less each time it fails, up to a minute", async () => {
    let now = 0;
    const all = new ScreenReads(() => now);
    const page = thing({ a: at(1, "t_mov") });
    all.add(page.screen);
    let version = 1;
    const change = () => {
      version++;
      all.heard({ version, full: false, touched: { t_mov: version } });
      all.ask();
    };
    change();
    now += 2000;
    await page.come(version);
    now += 19_999;
    change();
    expect(page.asked).toHaveLength(1);
    now += 1;
    all.ask();
    expect(page.asked).toHaveLength(2);
    const waits: number[] = [];
    for (let i = 0; i < 5; i++) {
      await page.fail();
      const n = page.asked.length;
      let waited = 0;
      while (page.asked.length === n) {
        now += 1000;
        waited += 1000;
        all.ask();
      }
      waits.push(waited);
    }
    expect(waits).toEqual([8000, 16_000, 32_000, 60_000, 60_000]);
  });

  it("a collection itself changed: everything is asked again once, also from a server gone back to a copy", async () => {
    let now = 0;
    const all = new ScreenReads(() => now);
    const page = thing({ a: at(50, "t_mov"), b: at(50, "t_libro"), own: at(50) });
    all.add(page.screen);
    all.heard({ version: 20, full: true });
    all.ask();
    // Boni's own records say nothing of when they change.
    expect(page.asked).toEqual([["a", "b"]]);
    await page.come(20);
    now += 60_000;
    all.ask();
    expect(page.asked).toHaveLength(1);
    expect(all.since()).toBe(20);
  });

  it("with nothing on the screen nothing is asked, and what comes next starts again", () => {
    const all = new ScreenReads(() => 0);
    const off = all.add(thing({ a: at(5, "t_mov") }).screen);
    all.heard({ version: 9000, full: false, touched: { t_mov: 9000 } });
    off();
    expect(all.since()).toBeNull();
    const next = thing({ a: at(7, "t_mov") });
    all.add(next.screen);
    expect(all.since()).toBe(7);
    all.ask();
    expect(next.asked).toEqual([]);
  });

  it("reads what an answer was made of, and nothing of one from a server before", () => {
    const answer = { version: 3, reads: { b: ["t_mov"] } };
    expect(madeIn(answer, "b")).toEqual(at(3, "t_mov"));
    expect(madeIn(answer, "c")).toBeNull();
    expect(madeIn({ version: 3, reads: ["t_mov"] })).toEqual(at(3, "t_mov"));
    expect(madeIn({ results: {} }, "b")).toBeNull();
    expect(madeIn(null)).toBeNull();
  });

  it("a part whose new answer does not say what it was made of is not asked for for ever", () => {
    const reads = new ScreenReads(() => 0);
    const page = thing({ b: at(1, "t_mov"), c: at(1, "t_mov") });
    reads.add(page.screen);
    remade(page.made, ["b", "c"], new Map([["c", at(2, "t_mov")]]));
    reads.heard({ version: 2, full: false, touched: { t_mov: 2 } });
    reads.ask();
    expect(page.asked).toEqual([]);
    expect([...page.made.keys()]).toEqual(["c"]);
  });

  it("the cards of one chart share the request for what changed, and a failed one leaves what they show", async () => {
    let version = 1;
    let broken = false;
    let slow: Promise<void> | null = null;
    const files = new Map<string, string>();
    const api = {
      chartData: async () => {
        if (broken) throw new Error("no");
        const got = { chart_id: "c", title: "", kind: "bar", series: [], computed_at: "", version };
        await slow;
        return got;
      },
    };
    const charts = new ChartRepository(() => api as never, {
      read: async (f: string) => files.get(f) ?? null,
      write: async (f: string, text: string) => void files.set(f, text),
      remove: async (f: string) => void files.delete(f),
    } as never);
    await charts.load("c", null, 1);
    version = 2;
    const both = await Promise.all([charts.newer("c", null, 1), charts.newer("c", null, 1)]);
    expect(both.map((s) => s.data?.version)).toEqual([2, 2]);
    expect(charts.requests).toBe(2);
    // One that comes later has it, and so does whoever opens the chart now.
    expect((await charts.newer("c", null, 1)).data?.version).toBe(2);
    expect((await charts.load("c", null, 1)).data?.version).toBe(2);
    expect(charts.requests).toBe(2);
    // A quiet one that a refresh overtook leaves what the refresh got.
    let go = () => undefined as void;
    slow = new Promise((r) => (go = r));
    const quiet = charts.newer("c", null, 2);
    slow = null;
    version = 3;
    await charts.load("c", null, 2);
    go();
    expect((await quiet).data?.version).toBe(3);
    expect((await charts.load("c", null, 2)).data?.version).toBe(3);
    broken = true;
    await expect(charts.newer("c", null, 3)).rejects.toThrow();
    expect((await charts.load("c", null, 1)).data?.version).toBe(3);
  });
});
