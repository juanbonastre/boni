// What waits between his hand on a page and the automation it starts (docs/automatizaciones.md AU-116).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Ask, eventQueue, QUIET_MS } from "./pageEvents.ts";

const ask = (block: string | null, flow = "a_mes", page = "p_gastos", passes = "{}") =>
  ({ page, block, label: "Mes", flow, passes }) as Ask & { block: string };

describe("AU-116 · what a page starts by itself waits for his hand to be still", () => {
  let started: Ask[];
  let end: () => void;
  /** Each start lasts until `end` is called. */
  const queue = () =>
    eventQueue((a) => {
      started.push(a);
      return new Promise((done) => {
        end = done;
      });
    });
  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  beforeEach(() => {
    vi.useFakeTimers();
    started = [];
    end = () => {};
  });
  afterEach(() => vi.useRealTimers());

  it("many changes in a row start it once, when the last has been still", async () => {
    const q = queue();
    for (const [was, now] of [
      ["1", "2"],
      ["2", "3"],
      ["3", "4"],
    ] as const) {
      q.changed(ask("c_mes"), was, now);
      await pass(QUIET_MS - 1);
    }
    expect(started).toEqual([]);
    await pass(1);
    expect(started).toEqual([ask("c_mes")]);
  });

  it("a control left as it was starts nothing, and another changed meanwhile does", async () => {
    const q = queue();
    q.changed(ask("c_mes"), "1", "2");
    q.changed(ask("c_mes"), "2", "1");
    await pass(QUIET_MS);
    expect(started).toEqual([]);
    q.changed(ask("c_mes"), "1", "2");
    q.changed(ask("c_tienda"), "", "x");
    q.changed(ask("c_mes"), "2", "1");
    await pass(QUIET_MS);
    expect(started).toHaveLength(1);
  });

  it("what changes while it runs starts one more at its end, however much it was", async () => {
    const q = queue();
    q.changed(ask("c_mes"), "1", "2");
    await pass(QUIET_MS);
    for (let n = 2; n < 9; n++) {
      q.changed(ask("c_mes"), String(n), String(n + 1));
      await pass(QUIET_MS);
    }
    expect(started).toHaveLength(1);
    end();
    await pass(0);
    expect(started).toHaveLength(2);
    end();
    await pass(10 * QUIET_MS);
    expect(started).toHaveLength(2);
  });

  it("two automations do not wait for each other", async () => {
    const q = queue();
    q.changed(ask("c_mes"), "1", "2");
    q.changed(ask("c_tienda", "a_otra"), "1", "2");
    await pass(QUIET_MS);
    expect(started.map((a) => a.flow).sort()).toEqual(["a_mes", "a_otra"]);
  });

  it("a year half written waits for the rest, also when a run ends meanwhile", async () => {
    const q = queue();
    q.changed(ask("c_mes"), "2026-04", "2026-05");
    await pass(QUIET_MS);
    q.changed(ask("c_mes"), "2026-05", "0002-05", true);
    end();
    await pass(10 * QUIET_MS);
    expect(started).toHaveLength(1);
    q.changed(ask("c_mes"), "0202-05", "2025-05");
    await pass(QUIET_MS);
    expect(started).toHaveLength(2);
  });

  it("a page left before it starts takes its opening back; with a control changed too, it starts once", async () => {
    const q = queue();
    const back = q.opened(ask(null));
    await pass(QUIET_MS - 1);
    back();
    await pass(QUIET_MS);
    expect(started).toEqual([]);
    q.opened(ask(null));
    q.changed(ask("c_mes"), "1", "2");
    q.changed(ask("c_mes"), "2", "1");
    await pass(QUIET_MS);
    expect(started).toHaveLength(1);
  });

  it("two pages, or two controls that pass other values, start the same automation once each, one after another", async () => {
    const q = queue();
    // One page left at once for another that starts the same.
    q.opened(ask(null, "a_mes", "p_uno"))();
    q.opened(ask(null, "a_mes", "p_dos"));
    await pass(QUIET_MS);
    expect(started.map((a) => a.page)).toEqual(["p_dos"]);
    q.changed(ask("c_mes", "a_mes", "p_dos", "mes"), "1", "2");
    q.changed(ask("c_dia", "a_mes", "p_dos", "dia"), "1", "2");
    await pass(QUIET_MS);
    expect(started).toHaveLength(1);
    end();
    await pass(0);
    expect(started.map((a) => a.block)).toEqual([null, "c_mes"]);
    end();
    await pass(0);
    expect(started.map((a) => a.block)).toEqual([null, "c_mes", "c_dia"]);
    end();
    await pass(10 * QUIET_MS);
    expect(started).toHaveLength(3);
  });

  it("a year left half written does not keep the page from starting it as it opens again", async () => {
    const q = queue();
    q.changed(ask("c_mes"), "2026-04", "0002-05", true);
    await pass(10 * QUIET_MS);
    expect(started).toEqual([]);
    q.opened(ask(null));
    await pass(QUIET_MS);
    expect(started).toHaveLength(1);
  });
});
