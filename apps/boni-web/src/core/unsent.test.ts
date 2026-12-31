import { measure, TIMED, under } from "@boni/pace";
import { emptyPage, PAGE_LIMITS, textMark } from "@boni/views";
import { describe, expect, it } from "vitest";
import type { DataRow, DataValue, Page } from "./agent.ts";
import { blocksSent } from "./noteMerge.ts";
import {
  alsoSent,
  answered,
  type BodyMade,
  baseOf,
  blankBase,
  carries,
  creating,
  FAILING_AFTER,
  FAILING_RETRY_MS,
  type Failing,
  failedAgain,
  made,
  merged,
  named,
  newPageWrite,
  ofAccount,
  overPage,
  overRow,
  type PageBase,
  pageOver,
  pageWrite,
  parseUnsent,
  partsOf,
  type RowWrite,
  refused,
  refusedPage,
  renamed,
  rowWrite,
  seenAs,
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
  it("D-12 · each field goes as its column was seen the last time it was written in", () => {
    const t = (seq: number) => ({ id: "t_x", seq });
    const write = (values: Record<string, string>, seq?: number) =>
      seenAs(rowWrite("e_01", values, undefined, 10), seq === undefined ? undefined : t(seq));
    let list = merged([], write({ a: "1", b: "1" }, 4));
    list = merged(list, write({ b: "2" }, 7));
    expect(list).toMatchObject([{ seen: { a: "t_x~4", b: "t_x~7" } }]);
    // Written with none said (a server of before), it is not taken for the earlier one's.
    list = merged(list, write({ a: "3" }));
    expect(list[0]).toHaveProperty("seen", { b: "t_x~7" });
    expect(partsOf(list[0] as UnsentWrite)).toHaveLength(2);
  });

  it("D-170 · a button's values refused are not sent again one by one", () => {
    const pressed = {
      ...rowWrite("e_01", { a: "1", b: "2" }, undefined, 10),
      whole: true as const,
    };
    expect(partsOf(pressed)).toEqual([pressed]);
  });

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
    list = merged(list, { ...pageWrite(id, { spec: emptyPage() }, 30), base: blankBase(1) });
    expect(creating(list, id)).toBe(true);
    // Kept on the device and read back as it was: the create first, then one write with every field.
    expect(parseUnsent(JSON.stringify(list))).toEqual(list);
    expect(list.map((w) => w.path)).toEqual([`api/pages#${id}`, `api/pages/${id}`]);
    const after = made(list, id);
    expect(creating(after, id)).toBe(false);
    expect(after).toEqual([
      { ...pageWrite(id, { title: "Plan", spec: emptyPage() }, 30), base: blankBase(1) },
    ]);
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
    // Deleted for good (task 244), it still says so: no «Restaurar» is offered for it.
    const lost = { ...(list[0] as UnsentWrite), gone: true, purged: true } as UnsentWrite;
    expect(stillKept([lost], [lost], 50)).toEqual([lost]);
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

describe("a page's save past a limit, or refused (task 209)", () => {
  const spec = (text: string) => ({
    version: 1 as const,
    blocks: [{ id: "q7w8e9r0", type: "text" as const, text }],
  });
  it("past a limit of PAGE_LIMITS it is not sent, and says which in which block; at the limit it goes", () => {
    const at = pageWrite("p_01", { spec: spec("a".repeat(PAGE_LIMITS.text)) }, 1);
    expect(pageOver(at)).toEqual([]);
    const over = pageWrite("p_01", { spec: spec("a".repeat(PAGE_LIMITS.text + 1)) }, 2);
    expect(pageOver(over)).toEqual([
      { limit: "text", block: "q7w8e9r0", max: PAGE_LIMITS.text, length: PAGE_LIMITS.text + 1 },
    ]);
    // Kept, the next change within the limit takes its place and goes.
    const list = merged(merged([], over), at);
    expect(list).toHaveLength(1);
    expect(pageOver(list[0] as UnsentWrite)).toEqual([]);
    expect(pageOver(rowWrite("r_01", { f_nota: "a".repeat(9000) }, undefined, 3))).toEqual([]);
  });

  it("refused, what is on the screen stays; only a page gone from the server is read again", () => {
    for (const status of [400, 409, 413, 422]) expect(refusedPage(status)).toBe("held");
    expect(refusedPage(404)).toBe("gone");
  });
});

describe("what a page's kept write was made on, and its saves with no answer (task 209)", () => {
  const spec = (text: string) => ({
    version: 1 as const,
    blocks: [{ id: "q7w8e9r0", type: "text" as const, text }],
  });
  const base = (version: number): PageBase => ({
    version,
    title: "Plan",
    icon: "",
    spec: spec("Uno"),
  });
  const kept = (over: object = {}): UnsentWrite =>
    ({
      ...pageWrite("p_01", { spec: spec("Uno y dos") }, 10),
      base: base(3),
      sent: ["spec:1a2b3c"],
      ...over,
    }) as UnsentWrite;

  it("typed on, a write keeps the base and the marks it had; a later one that says its own takes its place", () => {
    expect(merged([kept()], pageWrite("p_01", { title: "Plan B" }, 20))).toEqual([
      kept({ at: 20, patch: { spec: spec("Uno y dos"), title: "Plan B" } }),
    ]);
    const own = { ...pageWrite("p_01", { title: "Plan B" }, 20), base: base(5) } as UnsentWrite;
    expect(merged([kept()], own)[0]).toMatchObject({ base: { version: 5 } });
    // In the trash (task 211) until something else is typed in it; its base stays, to be joined once it is back.
    const gone = kept({ gone: true });
    expect(merged([gone], pageWrite("p_01", { title: "Plan B" }, 20))).toEqual([
      kept({ at: 20, patch: { spec: spec("Uno y dos"), title: "Plan B" } }),
    ]);
    expect(merged([kept()], gone)).toEqual([gone]);
    // The first write of a page takes its own; a row has none.
    expect(merged([], own)).toEqual([own]);
  });

  it("read back from the device as they were kept; a base not of its shape is an empty page's, so the text is joined with the server's and never written over it", () => {
    const back = (over: object) => parseUnsent(JSON.stringify([kept(over)]))[0];
    expect(back({})).toEqual(kept());
    const bare = pageWrite("p_01", { spec: spec("Uno y dos") }, 10);
    const { spec: _s, ...noSpec } = base(3);
    for (const broken of [
      3,
      null,
      "3",
      { ...base(3), version: "3" },
      { ...base(3), version: 1.5 },
      { ...base(3), title: 1 },
      { ...base(3), icon: null },
      { ...base(3), spec: {} },
      noSpec,
    ])
      expect(back({ base: broken }), JSON.stringify(broken)).toEqual({
        ...bare,
        base: blankBase(0),
        sent: ["spec:1a2b3c"],
      });
    for (const broken of ["spec:1a2b3c", [1], { 0: "x" }, null])
      expect(back({ sent: broken }), JSON.stringify(broken)).toEqual({ ...bare, base: base(3) });
    // Neither (a write kept before task 209): the same. A name alone replaces only itself, and needs none.
    expect(parseUnsent(JSON.stringify([bare]))).toEqual([{ ...bare, base: blankBase(0) }]);
    const name = pageWrite("p_01", { title: "Plan B" }, 10);
    expect(parseUnsent(JSON.stringify([name]))).toEqual([name]);
    // A page made here and not yet on the server is made empty there, at version 1.
    const made = newPageWrite("p_01", null, 5);
    expect(parseUnsent(JSON.stringify([made, bare]))).toEqual([
      made,
      { ...bare, base: blankBase(1) },
    ]);
  });

  it("a page's copy with no version is a base no page of the server has: refused as stale, and joined", () => {
    const { title, icon, spec } = page;
    expect(baseOf({ ...page, version: 4 })).toEqual({ version: 4, title, icon, spec });
    expect(baseOf(page)).toEqual({ version: 0, title, icon, spec });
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

describe("the names of a row's writes (D-119, task 368)", () => {
  let n = 0;
  const name = () => `n${++n}`;
  const mark = (v: unknown) => `.${textMark(typeof v === "string" ? v : JSON.stringify(v))}`;
  const row = (values: Record<string, DataValue>, at: number) =>
    rowWrite("e_1", values, undefined, at);

  it("sent again it keeps its name; saying something else it gets another, in front of those it takes the place of", () => {
    n = 0;
    const one = named(row({ a: "x", b: 1 }, 1), name);
    expect(one.ids).toEqual({ a: [`n1${mark('"x"')}`], b: [`n1${mark(1)}`] });
    expect(named(one, name)).toBe(one);
    const [both] = merged([one], row({ a: "y" }, 2)) as RowWrite[];
    const two = named(both as RowWrite, name);
    expect(two.ids).toEqual({ a: [`n2${mark('"y"')}`, `n1${mark('"x"')}`], b: one.ids?.b });
  });

  it("a field answered loses its names with its value: written again, though it says the same, it is another write", () => {
    n = 0;
    const one = named(row({ a: "x", b: 1 }, 1), name);
    const [left] = answered([one], one.path, 1, row({ a: "x" }, 1)) as RowWrite[];
    const [again] = merged([left as RowWrite], row({ a: "x" }, 2)) as RowWrite[];
    expect(named(again as RowWrite, name).ids?.a).toEqual([`n2${mark('"x"')}`]);
  });

  it("names that are none, on the device, are left out, and the write is kept", () => {
    const w = row({ a: "x" }, 1);
    for (const ids of [3, { a: "x" }, { a: [1] }])
      expect(parseUnsent(JSON.stringify([{ ...w, ids }]))).toEqual([w]);
    const ok = { ...w, ids: { a: ["n"] } };
    expect(parseUnsent(JSON.stringify([ok]))).toEqual([ok]);
  });

  it("what is Boni's own, which stands for something else, has none", () => {
    expect(named(rowWrite("data:t_x", { a: "x" }, undefined, 1), name).ids).toBeUndefined();
  });
});

describe("what a note's kept text was made on (task 245)", () => {
  const made = { base: "Cero", was: [textMark("Cero")] };
  const text = (body: string | undefined, at: number, m: typeof made | null = made) =>
    rowWrite("r_01", body === undefined ? { a: "1" } : {}, body, at, undefined, m ?? undefined);
  const madeIn = (list: readonly UnsentWrite[]) =>
    list[0]?.kind === "row" ? list[0].bodyMade : null;

  it("typed again, it is still made on the first, over any sent from here", () => {
    const list = merged(merged([], text("Uno", 1)), text("Dos", 2, alsoSent(made, "Uno")));
    expect(madeIn(list)).toEqual({
      base: "Cero",
      was: [textMark("Cero"), textMark("Uno")],
      own: blocksSent("Cero", "Uno"),
    });
    // A cell's write leaves it; one written over anything (an app from before) stays so.
    expect(madeIn(merged(list, text(undefined, 3)))).toEqual(madeIn(list));
    expect(madeIn(merged(list, text("Tres", 3, null)))).toBeUndefined();
  });

  it("goes with the text, and comes back from the device only as it should be", () => {
    const both = merged(merged([], text(undefined, 1)), text("Uno", 2))[0] as UnsentWrite;
    expect(partsOf(both).map((p) => "bodyMade" in p)).toEqual([false, true]);
    expect(parseUnsent(JSON.stringify([both]))).toEqual([both]);
    for (const bad of [null, 3, { base: 1, was: [] }, { base: "", was: [2] }, { base: "" }])
      expect(madeIn(parseUnsent(JSON.stringify([{ ...both, bodyMade: bad }])))).toBeUndefined();
  });

  it("knows the last twenty texts sent, no more", () => {
    let m = made;
    for (let i = 0; i < 30; i++) m = alsoSent(m, `Texto ${i}`);
    expect(m.was).toHaveLength(20);
    expect(m.was.at(-1)).toBe(textMark("Texto 29"));
  });

  it("knows the paragraphs those had and the first did not, on the device too (task 248)", () => {
    const base = "Uno\n\nDos\n\nTres";
    const m = alsoSent({ base, was: [textMark(base)] }, "Uno\n\nDos, más\n\nTres\n\nCuatro");
    expect(m.own).toEqual([
      ...blocksSent("", "Dos, más\n\nCuatro"),
      ...blocksSent("", "Dos").map((x) => `-${x}`),
    ]);
    const kept = text("Uno", 1, m);
    expect(madeIn(parseUnsent(JSON.stringify([kept])))).toEqual(m);
    const bad = { ...kept, bodyMade: { ...m, own: [3] } };
    expect(madeIn(parseUnsent(JSON.stringify([bad])))).toEqual({ base: m.base, was: m.was });
    let many: BodyMade = m;
    for (let i = 0; i < 300; i++) many = alsoSent(many, `${base}\n\nTexto ${i}`);
    expect(many.own).toHaveLength(200);
  });
});
