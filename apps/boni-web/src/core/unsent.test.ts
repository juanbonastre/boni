import { measure, TIMED, under } from "@boni/pace";
import { emptyPage } from "@boni/views";
import { describe, expect, it } from "vitest";
import type { DataRow, Page } from "./agent.ts";
import {
  answered,
  carries,
  creating,
  FAILING_AFTER,
  FAILING_RETRY_MS,
  type Failing,
  failedAgain,
  made,
  merged,
  newPageWrite,
  ofAccount,
  overPage,
  overRow,
  pageWrite,
  parseUnsent,
  partsOf,
  refused,
  renamed,
  rowWrite,
  stillKept,
  type UnsentWrite,
  withoutFields,
} from "./unsent.ts";

const page: Page = {
  id: "p_01",
  title: "Del servidor",
  icon: "",
  parent: null,
  position: 1,
  spec: emptyPage(),
};
const row: DataRow = {
  id: "r_01",
  values: { titulo: "Nota", lugar: "Sala 1" },
  updated: 1,
  body: "Uno",
};

describe("what was typed and has no answer yet (task 100)", () => {
  it("keeps one write per page or row, the later one's fields over the earlier's", () => {
    let list: UnsentWrite[] = [];
    list = merged(list, rowWrite("r_01", { lugar: "Sala 2" }, undefined, 10));
    list = merged(list, rowWrite("r_01", {}, "Dos", 20));
    list = merged(list, pageWrite("p_01", { title: "Mía" }, 30));
    expect(list).toEqual([
      {
        path: "api/data/rows/r_01",
        at: 20,
        id: "r_01",
        kind: "row",
        values: { lugar: "Sala 2" },
        body: "Dos",
      },
      { path: "api/pages/p_01", at: 30, id: "p_01", kind: "page", patch: { title: "Mía" } },
    ]);
  });

  it("an answer takes out what was written before its request left, not what came after", () => {
    const list = [rowWrite("r_01", {}, "Dos", 20), pageWrite("p_01", { title: "Mía" }, 30)];
    expect(answered(list, "api/data/rows/r_01", 25)).toEqual([list[1]]);
    expect(answered(list, "api/data/rows/r_01", 15)).toEqual(list);
    expect(answered(list, "api/pages/p_01", 30)).toEqual([list[0]]);
  });

  it("an answer to another part of the app writing the same note takes out only what it carried (task 106)", () => {
    const list = [
      rowWrite("r_01", { lugar: "Sala 2" }, "Dos", 20),
      pageWrite("p_01", { title: "Mía", icon: "📄" }, 30),
    ];
    // A task ticked: its field alone.
    expect(
      answered(list, "api/data/rows/r_01", 25, rowWrite("r_01", { hecha: true }, undefined, 25)),
    ).toEqual(list);
    expect(
      answered(
        list,
        "api/data/rows/r_01",
        25,
        rowWrite("r_01", { lugar: "Sala 3" }, undefined, 25),
      ),
    ).toEqual([rowWrite("r_01", {}, "Dos", 20), list[1]]);
    expect(
      answered(list, "api/data/rows/r_01", 25, rowWrite("r_01", { lugar: "X" }, "Tres", 25)),
    ).toEqual([list[1]]);
    expect(answered(list, "api/pages/p_01", 35, pageWrite("p_01", { icon: "📁" }, 35))).toEqual([
      list[0],
      pageWrite("p_01", { title: "Mía" }, 30),
    ]);
    // Written here after that request left: all of it stays.
    expect(
      answered(list, "api/data/rows/r_01", 15, rowWrite("r_01", { lugar: "X" }, "Tres", 15)),
    ).toEqual(list);
  });

  it(`a write the server fails ${FAILING_AFTER} times in a row is said once and tried once an hour (task 106)`, () => {
    let f: Failing | undefined;
    const said: number[] = [];
    for (let i = 1; i <= FAILING_AFTER + 3; i++) {
      const r = failedAgain(f, i * 60_000);
      f = r.failing;
      if (r.say) said.push(i);
      expect(f.next).toBe(i < FAILING_AFTER ? 0 : i * 60_000 + FAILING_RETRY_MS);
    }
    expect(said).toEqual([FAILING_AFTER]);
    expect(f?.times).toBe(FAILING_AFTER + 3);
  });

  it("a page or a note is shown with what was kept over the server's or the device's copy", () => {
    const list = [
      pageWrite("p_01", { title: "Mía" }, 30),
      rowWrite("r_01", { lugar: "Sala 2" }, "Dos", 20),
    ];
    expect(overPage(page, list)).toEqual({ ...page, title: "Mía" });
    expect(overRow(row, list)).toEqual({
      ...row,
      values: { titulo: "Nota", lugar: "Sala 2" },
      body: "Dos",
    });
    expect(overPage({ ...page, id: "p_02" }, list)).toEqual({ ...page, id: "p_02" });
  });

  it("reads what the device kept, and nothing from a broken file", () => {
    const list = [pageWrite("p_01", { title: "Mía" }, 30)];
    expect(parseUnsent(JSON.stringify(list))).toEqual(list);
    expect(parseUnsent(null)).toEqual([]);
    expect(parseUnsent("{roto")).toEqual([]);
    expect(parseUnsent(JSON.stringify([{ path: "api/pages/x" }, 3, null]))).toEqual([]);
  });

  it("a long note's text is merged at once (nothing runs on every key; this is once per pause)", {
    ...TIMED,
    timeout: 120_000,
  }, () => {
    const body = Array.from({ length: 5000 }, (_, i) => `Línea ${i}`).join("\n\n");
    const merging = measure(
      () => {
        let list: UnsentWrite[] = [];
        for (let i = 0; i < 100; i++) list = merged(list, rowWrite("r_01", {}, `${body} ${i}`, i));
        return list;
      },
      { on: "cpu" },
    );
    under(merging, 200, "a note of 5,000 lines merged 100 times");
    expect(merging.value).toHaveLength(1);
  });

  it("a page made here waits for the server to make it; then what was typed in it goes (task 109)", () => {
    const id = "e_01kaaaaaaaaaaaaaaaaaaaaaaa";
    let list: UnsentWrite[] = [newPageWrite(id, "e_01kpadreaaaaaaaaaaaaaaaaa", 10)];
    list = merged(list, pageWrite(id, { title: "Plan" }, 20));
    list = merged(list, pageWrite(id, { spec: emptyPage() }, 30));
    expect(creating(list, id)).toBe(true);
    // Kept on the device and read back as it was: the create first, then one write with every field.
    expect(parseUnsent(JSON.stringify(list))).toEqual(list);
    expect(list.map((w) => w.path)).toEqual([`api/pages#${id}`, `api/pages/${id}`]);
    const after = made(list, id);
    expect(creating(after, id)).toBe(false);
    expect(after).toEqual([pageWrite(id, { title: "Plan", spec: emptyPage() }, 30)]);
    // Two pages made here are two creates.
    const other = "e_01kcccccccccccccccccccccccc";
    expect(merged(list, newPageWrite(other, null, 40))).toHaveLength(3);
  });

  it("a page a server before task 109 made with its own id takes what was typed for it, no field lost", () => {
    const id = "e_01kaaaaaaaaaaaaaaaaaaaaaaa";
    const real = "e_01kbbbbbbbbbbbbbbbbbbbbbbb";
    const list = [pageWrite(id, { title: "Plan", icon: "📄" }, 20), rowWrite("r_01", {}, "Uno", 5)];
    expect(renamed(list, id, real)).toEqual([
      rowWrite("r_01", {}, "Uno", 5),
      pageWrite(real, { title: "Plan", icon: "📄" }, 20),
    ]);
    // A write to the real id already there (the window renamed first): the later fields win, none is lost.
    const both = [...list, pageWrite(real, { title: "Plan de ejemplo" }, 30)];
    expect(renamed(both, id, real)).toEqual([
      rowWrite("r_01", {}, "Uno", 5),
      pageWrite(real, { title: "Plan de ejemplo", icon: "📄" }, 30),
    ]);
    expect(renamed(list, "otra", real)).toEqual(list);
  });

  it("back on a phone, what the app sent with the page hidden is forgotten, field by field (task 109)", () => {
    const id = "e_01kaaaaaaaaaaaaaaaaaaaaaaa";
    const list = [
      newPageWrite(id, null, 10),
      pageWrite(id, { title: "Plan", icon: "📄" }, 20),
      rowWrite("r_01", { lugar: "Sala 2", hora: "10:00" }, "Dos", 30),
      pageWrite("p_02", { title: "Otra" }, 40),
    ];
    // Kept at 50; the worker made the page and sent its title, the row's place and the other page; then the
    // device's list holds this.
    const kept = [
      pageWrite(id, { icon: "📄" }, 20),
      rowWrite("r_01", { hora: "10:00" }, "Dos", 30),
    ];
    expect(stillKept(list, kept, 50)).toEqual([
      pageWrite(id, { icon: "📄" }, 20),
      rowWrite("r_01", { hora: "10:00" }, "Dos", 30),
    ]);
    // What was typed after it was kept stays, whole: the device never held it.
    const later = pageWrite("p_02", { title: "Otra más" }, 60);
    expect(stillKept([...list.slice(0, 3), later], [], 50)).toEqual([later]);
    // Nothing sent: the same list.
    expect(stillKept(list, list, 50)).toEqual(list);
    // A row's text sent, its values not.
    expect(
      stillKept(
        [list[2] as UnsentWrite],
        [rowWrite("r_01", { lugar: "Sala 2", hora: "10:00" }, undefined, 30)],
        50,
      ),
    ).toEqual([rowWrite("r_01", { lugar: "Sala 2", hora: "10:00" }, undefined, 30)]);
  });
});

describe("a write that says what each field had (task 211, problem 22)", () => {
  const cell = (values: Record<string, string>, was: Record<string, string[]>, at: number) =>
    rowWrite("r_01", values, undefined, at, was);
  const wasOf = (list: readonly UnsentWrite[]) => (list[0]?.kind === "row" ? list[0].was : null);

  it("a field changed twice knows what it had first and what was written between", () => {
    let list = merged([], cell({ titulo: "B" }, { titulo: ["A"] }, 10));
    list = merged(list, cell({ titulo: "C" }, { titulo: ["B"] }, 20));
    list = merged(list, cell({ lugar: "Sala 2" }, { lugar: ["Sala 1"] }, 30));
    expect(wasOf(list)).toEqual({ titulo: ["A", "B"], lugar: ["Sala 1"] });
    // One kept by an app from before, which says nothing, is still written over anything.
    const old = merged([rowWrite("r_01", { titulo: "B" }, undefined, 10)], list[0] as UnsentWrite);
    expect(wasOf(old)).toEqual({ lugar: ["Sala 1"] });
  });

  it("the fields the server refused leave the write; the rest goes on", () => {
    const w = cell({ titulo: "B", lugar: "Sala 2" }, { titulo: ["A"], lugar: ["Sala 1"] }, 10);
    expect(withoutFields(w, ["titulo"])).toEqual(
      cell({ lugar: "Sala 2" }, { lugar: ["Sala 1"] }, 10),
    );
    expect(withoutFields(w, ["titulo", "lugar"])).toBeNull();
    expect(withoutFields({ ...w, body: "Uno" } as UnsentWrite, ["titulo", "lugar"])).toEqual(
      rowWrite("r_01", {}, "Uno", 10),
    );
  });
});

describe("a write the server refuses (task 211)", () => {
  it("only an answer about the write itself refuses it", () => {
    expect([400, 404, 409, 410, 413, 422].every(refused)).toBe(true);
    expect([200, 401, 403, 408, 429, 500, 503].some(refused)).toBe(false);
  });

  it("its parts go alone, each with what its field had", () => {
    const w = rowWrite("r_01", { a: "1", b: "2" }, "Texto", 10, { a: ["0"] });
    const [a, b, body] = partsOf(w) as [UnsentWrite, UnsentWrite, UnsentWrite];
    expect([a, b, body]).toEqual([
      rowWrite("r_01", { a: "1" }, undefined, 10, { a: ["0"] }),
      rowWrite("r_01", { b: "2" }, undefined, 10),
      rowWrite("r_01", {}, "Texto", 10),
    ]);
    expect(partsOf(pageWrite("p_01", { title: "Plan", icon: "📄" }, 10))).toHaveLength(2);
    const typed = rowWrite("r_01", { b: "2" }, undefined, 10);
    expect([a, b, body].map((x) => carries(typed, x))).toEqual([false, true, false]);
  });

  it("what another account typed on the device is put apart", () => {
    const mine = pageWrite("p_01", { title: "Plan" }, 10);
    const theirs = { ...pageWrite("p_02", { title: "Otra" }, 10), by: "ejemplo.dos" };
    const list = [{ ...mine, by: "ejemplo.uno" }, theirs, newPageWrite("e_01", null, 5)];
    const got = ofAccount(list, "ejemplo.uno");
    expect(got.mine).toEqual([mine, newPageWrite("e_01", null, 5)]);
    expect(got.others).toEqual([theirs]);
  });
});
