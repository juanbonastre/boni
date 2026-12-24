/** The merge of a page changed in two windows (task 209): by its blocks' ids, against the version both started from. */
import { type PageBlock, type PageSpec, pageErrors } from "@boni/views";
import { describe, expect, it } from "vitest";
import { joinedLines, landed, mergePages, type PageSide, pageMark } from "./pageMerge.ts";

const text = (id: string, t: string, more: object = {}) =>
  ({ id, type: "text", text: t, ...more }) as PageBlock;
const page = (blocks: PageBlock[], title = "Reunión de departamento", more: object = {}) =>
  ({ title, icon: "📝", spec: { version: 1, blocks, ...more } as PageSpec }) as PageSide;
const ids = (p: PageSide) => p.spec.blocks.map((b) => b.id);
const texts = (p: PageSide) => p.spec.blocks.map((b) => (b as { text?: string }).text);
let n = 0;
const newId = () => `nuevo${++n}`;

const base = page([
  text("k3j9x2aa", "Orden del día"),
  text("p0q8w7bb", "Horarios del segundo cuatrimestre"),
  text("z5m1c4cc", "Ruegos y preguntas"),
]);

describe("a page changed in two windows, merged by its blocks (task 209)", () => {
  it("each side's change to its own block stays", () => {
    const local = page([text("k3j9x2aa", "Orden del día (martes)"), ...base.spec.blocks.slice(1)]);
    const server = page([
      ...base.spec.blocks.slice(0, 2),
      text("z5m1c4cc", "Ruegos y preguntas: el aula 2.04"),
    ]);
    const { page: got, merged } = mergePages(base, local, server, newId);
    expect(texts(got)).toEqual([
      "Orden del día (martes)",
      "Horarios del segundo cuatrimestre",
      "Ruegos y preguntas: el aula 2.04",
    ]);
    expect(merged).toBe(true);
  });

  it("a block added or removed on one side follows that side, in its place", () => {
    const local = page([...base.spec.blocks, text("loc1aaaa", "Escrito aquí al final")]);
    const server = page([
      base.spec.blocks[0] as PageBlock,
      text("srv1bbbb", "Escrito en la otra ventana"),
      base.spec.blocks[1] as PageBlock,
    ]);
    const { page: got } = mergePages(base, local, server, newId);
    expect(ids(got)).toEqual(["k3j9x2aa", "srv1bbbb", "p0q8w7bb", "loc1aaaa"]);
  });

  it("its text changed on both: both texts stay, this window's in place and the server's right after", () => {
    const local = page([
      base.spec.blocks[0] as PageBlock,
      text("p0q8w7bb", "Horarios: lunes y miércoles"),
      base.spec.blocks[2] as PageBlock,
    ]);
    const server = page([
      base.spec.blocks[0] as PageBlock,
      text("p0q8w7bb", "Horarios: martes y jueves", { at: { row: "r1", col: 0, w: 6 } }),
      base.spec.blocks[2] as PageBlock,
    ]);
    const { page: got } = mergePages(base, local, server, () => "copia001");
    expect(texts(got)).toEqual([
      "Orden del día",
      "Horarios: lunes y miércoles",
      "Horarios: martes y jueves",
      "Ruegos y preguntas",
    ]);
    // The kept one takes the server's place in the row (its setting changed only there); the copy has none.
    expect(got.spec.blocks[1]).toMatchObject({ id: "p0q8w7bb", at: { row: "r1" } });
    expect(got.spec.blocks[2]).toEqual(text("copia001", "Horarios: martes y jueves"));
  });

  it("a text of several lines changed on both, each its own lines: one block (task 267)", () => {
    const three = "lunes\nmartes\njueves";
    expect(joinedLines(three, "lunes: aula 1\nmartes\njueves", `${three}\nviernes`)).toBe(
      "lunes: aula 1\nmartes\njueves\nviernes",
    );
    // Both added at the same place: this window's first. One took out a line, the other changed another.
    expect(joinedLines("lunes", "lunes\naquí", "lunes\nallí")).toBe("lunes\naquí\nallí");
    expect(joinedLines(three, "lunes\njueves", "lunes\nmartes\njueves, no")).toBe(
      "lunes\njueves, no",
    );
    // The same line on both, or one inside what the other changed: nothing is chosen.
    expect(joinedLines(three, "Lunes\nmartes\njueves", "LUNES\nmartes\njueves")).toBeNull();
    expect(joinedLines(three, "a\nb", "lunes\nnuevo\nmartes\njueves")).toBeNull();
    // Added by both: once.
    expect(joinedLines("Uno", "Uno\nx\ny", "Uno\nx\nz")).toBe("Uno\nx\ny\nz");
    expect(joinedLines("Uno", "Uno\nx\ny", "Uno\nx")).toBe("Uno\nx\ny");
    expect(joinedLines("Uno", "Uno\ny\nx", "Uno\nz\nx")).toBe("Uno\ny\nz\nx");
    const at = (t: string) => page([text("k3j9x2aa", t)]);
    // Too long together for a block, which would keep the page from being saved: each in its own.
    const [a, b] = ["a".repeat(3000), "b".repeat(3000)];
    const long = mergePages(at("Uno"), at(`Uno\n${a}`), at(`Uno\n${b}`), newId).page;
    expect(texts(long)).toEqual([`Uno\n${a}`, `Uno\n${b}`]);
    const { page: got } = mergePages(at("lunes"), at("lunes, no"), at("lunes\nmartes"), newId);
    expect(texts(got)).toEqual(["lunes, no\nmartes"]);
  });

  it("its settings changed on one side and its text on the other: both", () => {
    const todo = (t: string, done: boolean, indent?: number) =>
      ({ id: "t0d0aaaa", type: "todo", text: t, done, ...(indent ? { indent } : {}) }) as PageBlock;
    const b = page([todo("Enviar las actas", false)]);
    const l = page([todo("Enviar las actas firmadas", false)]);
    const s = page([todo("Enviar las actas", true, 1)]);
    expect(mergePages(b, l, s, newId).page.spec.blocks).toEqual([
      todo("Enviar las actas firmadas", true, 1),
    ]);
  });

  it("changed on one side and removed on the other: it stays, changed", () => {
    const edited = text("p0q8w7bb", "Horarios: lunes y miércoles");
    const local = page([
      base.spec.blocks[0] as PageBlock,
      edited,
      base.spec.blocks[2] as PageBlock,
    ]);
    const server = page([base.spec.blocks[0] as PageBlock, base.spec.blocks[2] as PageBlock]);
    expect(texts(mergePages(base, local, server, newId).page)).toEqual([
      "Orden del día",
      "Horarios: lunes y miércoles",
      "Ruegos y preguntas",
    ]);
    // The other way round too.
    expect(texts(mergePages(base, server, local, newId).page)).toEqual(texts(local));
    // Unchanged and removed: it goes.
    expect(ids(mergePages(base, base, server, newId).page)).toEqual(["k3j9x2aa", "z5m1c4cc"]);
  });

  it("the order is this window's, unless only the server moved blocks", () => {
    const [a, b, c] = base.spec.blocks as [PageBlock, PageBlock, PageBlock];
    const serverMoved = page([c, a, b]);
    expect(
      ids(mergePages(base, page([a, b, c, text("loc1aaaa", "x")]), serverMoved, newId).page),
    ).toEqual([
      "z5m1c4cc",
      "loc1aaaa", // after the block it follows here
      "k3j9x2aa",
      "p0q8w7bb",
    ]);
    const localMoved = page([b, a, c]);
    expect(ids(mergePages(base, localMoved, serverMoved, newId).page)).toEqual([
      "p0q8w7bb",
      "k3j9x2aa",
      "z5m1c4cc",
    ]);
  });

  it("the name and the page's settings merge as a block's do; nothing of the server's new: no merge to say", () => {
    const local = page(base.spec.blocks, "Reunión del 12 de enero");
    const server = page(base.spec.blocks, "Reunión de departamento", { full: true });
    const { page: got } = mergePages(base, local, server, newId);
    expect(got.title).toBe("Reunión del 12 de enero");
    expect(got.spec.full).toBe(true);
    expect(mergePages(base, local, base, newId)).toEqual({ page: local, merged: false });
  });

  it("two rows of a grid that do not fit together: the server's block goes full width, and the page stays valid", () => {
    const at = (col: number, w: number) => ({ at: { row: "fila1", col, w } });
    const b = page([text("aaaa0001", "Izquierda", at(0, 6))]);
    const l = page([...b.spec.blocks, text("loc00001", "Mía", at(6, 6))]);
    const s = page([...b.spec.blocks, text("srv00001", "Suya", at(6, 4))]);
    const got = mergePages(b, l, s, newId).page.spec.blocks;
    expect(got.map((x) => x.id)).toEqual(["aaaa0001", "srv00001", "loc00001"]);
    expect(got[1]).not.toHaveProperty("at");
    expect(got[2]).toHaveProperty("at");
  });
});

describe("a data block's settings changed in one window, text in the other (task 209)", () => {
  /** A chart of a collection, half the row wide, counting this month: «Periodo» is `period`, «Ancho» is `at.w`. */
  const chart = (more: object = {}, at: object = {}) =>
    ({
      id: "g7h2v9dd",
      type: "graph",
      collection: "t_01m6gastos",
      measure: "count",
      groupBy: "f_categoria",
      period: "month",
      shape: "bar",
      at: { row: "r8k2m4qz", col: 0, w: 6, ...at },
      ...more,
    }) as PageBlock;
  const start = page([text("k3j9x2aa", "Gastos del viaje"), chart()]);
  const setting = (p: PageSide) =>
    p.spec.blocks.find((b) => b.id === "g7h2v9dd") as unknown as {
      period: string;
      shape: string;
      at: { w: number };
    };

  it("the period and the width changed there and a paragraph written here: both stay", () => {
    const local = page([text("k3j9x2aa", "Gastos del viaje a Lisboa"), chart()]);
    const server = page([
      text("k3j9x2aa", "Gastos del viaje"),
      chart({ period: "12m" }, { w: 12 }),
    ]);
    const { page: got, merged } = mergePages(start, local, server, newId);
    expect(texts(got)[0]).toBe("Gastos del viaje a Lisboa");
    expect(setting(got).period).toBe("12m");
    expect(setting(got).at.w).toBe(12);
    expect(ids(got)).toEqual(["k3j9x2aa", "g7h2v9dd"]);
    expect(pageErrors(got.spec)).toEqual([]);
    expect(merged).toBe(true);
  });

  it("the same chart's period changed here and its width there: both settings are kept, no copy of the block", () => {
    const local = page([text("k3j9x2aa", "Gastos del viaje"), chart({ period: "year" })]);
    const server = page([text("k3j9x2aa", "Gastos del viaje"), chart({}, { w: 4 })]);
    const { page: got } = mergePages(start, local, server, newId);
    expect(setting(got).period).toBe("year");
    expect(setting(got).at.w).toBe(4);
    expect(ids(got)).toEqual(["k3j9x2aa", "g7h2v9dd"]);
    expect(pageErrors(got.spec)).toEqual([]);
  });

  it("the same setting changed on both sides: this window's wins, and the other settings of either side stay", () => {
    const local = page([text("k3j9x2aa", "Gastos del viaje"), chart({ period: "year" })]);
    const server = page([
      text("k3j9x2aa", "Gastos del viaje"),
      chart({ period: "30d", shape: "line" }),
    ]);
    const { page: got } = mergePages(start, local, server, newId);
    expect(setting(got).period).toBe("year");
    expect(setting(got).shape).toBe("line");
    expect(ids(got)).toEqual(["k3j9x2aa", "g7h2v9dd"]);
  });
});

describe("a save refused as stale, told apart from this window's own save whose answer was lost (task 209)", () => {
  it("the page as the app holds it (its id, place and version) with nothing new of the server's: no merge to say", () => {
    const held = { ...base, id: "e_01jfx3k9w2m4n6p8q0r2s4t6v8", parent: null, version: 7 };
    // Only the version moved on the server (a move from the list): what is shown is the same.
    expect(mergePages(base, held as PageSide, base, newId).merged).toBe(false);
  });

  const sent = page([text("k3j9x2aa", "Orden del día: actas"), ...base.spec.blocks.slice(1)]);
  // Typed on after the save that timed out: the same block, further on.
  const local = page([
    text("k3j9x2aa", "Orden del día: actas y horarios"),
    ...base.spec.blocks.slice(1),
  ]);
  const marks = [pageMark({ spec: sent.spec })];

  it("the server's page is a save of this window taken with its answer lost: its text once", () => {
    const got = mergePages(landed(base, sent, marks), local, sent, newId);
    expect(got).toEqual({ page: local, merged: false });
    // Without the mark it is taken for a change made elsewhere: the text twice.
    expect(texts(mergePages(landed(base, sent, []), local, sent, newId).page)).toEqual([
      "Orden del día: actas y horarios",
      "Orden del día: actas",
      "Horarios del segundo cuatrimestre",
      "Ruegos y preguntas",
    ]);
  });

  it("a mark speaks only for what its save carried: a name changed elsewhere since is another's, and stays", () => {
    const now = { ...sent, title: "Reunión del jueves" };
    // The text is this window's own, the name is not: the start of both is the old name with the text taken.
    expect(landed(base, now, marks)).toEqual({ ...sent, title: base.title });
    const got = mergePages(landed(base, now, marks), local, now, newId);
    expect(got.page).toEqual({ ...local, title: "Reunión del jueves" });
    expect(got.merged).toBe(true);
    // A text that is not the one sent, and what no save carried, stay as they were here.
    expect(landed(base, { ...now, spec: local.spec }, marks)).toEqual(base);
    // The name is kept by the server trimmed: so is it read.
    expect(landed(base, now, [pageMark({ title: "Reunión del jueves " })]).title).toBe(now.title);
  });

  it("its save was taken with the answer lost and another device moved or added blocks since: its text once (task 267)", () => {
    const from = base.spec;
    const added = text("n1n1n1n1", "Traer las actas");
    const [first, , last] = from.blocks as [PageBlock, PageBlock, PageBlock];
    // Sent: a block changed, one new, one cut.
    const save = page([text("k3j9x2aa", "Orden del día: actas"), added, last]);
    const mark = [pageMark({ spec: save.spec }, from)];
    const now = page([last, text("otro1111", "De fuera"), ...save.spec.blocks.slice(0, 2)]);
    const here = page([
      text("k3j9x2aa", "Orden del día: actas y horarios"),
      text("n1n1n1n1", "Traer las actas firmadas"),
      last,
    ]);
    const got = mergePages(landed(base, now, mark), here, now, newId).page;
    expect([...texts(got)].sort()).toEqual([
      "De fuera",
      "Orden del día: actas y horarios",
      "Ruegos y preguntas",
      "Traer las actas firmadas",
    ]);
    // What was cut there comes back when it is brought back here (Undo).
    expect(texts(mergePages(landed(base, now, mark), base, now, newId).page)).toContain(
      "Horarios del segundo cuatrimestre",
    );
    // A block of the server's that no save of here carried is another's.
    const other = page([text("k3j9x2aa", "Orden del día: otro"), ...from.blocks.slice(1)]);
    expect(landed(base, other, mark).spec.blocks[0]).toEqual(first);
  });

  it("a space at the end of the name is no change of it: another device's rename stays", () => {
    const typing = { ...base, title: `${base.title} ` };
    const renamed = { ...base, title: "Reunión del jueves" };
    expect(mergePages(base, typing, renamed, newId).page.title).toBe("Reunión del jueves");
    // Alone, it stays as it is being typed.
    expect(mergePages(base, typing, base, newId)).toEqual({ page: typing, merged: false });
  });
});

describe("two pages the server takes make one it takes, with every text of both (task 209)", () => {
  const valid = (p: PageSide) => expect(pageErrors(p.spec)).toEqual([]);

  it("a bullet turned to-do and ticked there, turned bullet here: this window's block, the other's text after it", () => {
    const b = page([text("aaaa0001", "Enviar las actas")]);
    const l = page([{ id: "aaaa0001", type: "bullet", text: "Enviar las actas" }]);
    const s = page([
      { id: "aaaa0001", type: "todo", text: "Enviar las actas ya", done: true } as PageBlock,
    ]);
    const got = mergePages(b, l, s, () => "copia001").page;
    valid(got);
    expect(got.spec.blocks).toEqual([
      { id: "aaaa0001", type: "bullet", text: "Enviar las actas" },
      { id: "copia001", type: "todo", text: "Enviar las actas ya", done: true },
    ]);
  });

  it("a column's width changed here and a block added to it there: one width", () => {
    const at = (col: number, w: number) => ({ at: { row: "fila1", col, w } });
    const b = page([
      text("aaaa0001", "Izquierda", at(0, 6)),
      text("aaaa0002", "Derecha", at(6, 6)),
    ]);
    const l = page([
      text("aaaa0001", "Izquierda", at(0, 4)),
      text("aaaa0002", "Derecha", at(6, 8)),
    ]);
    const s = page([...b.spec.blocks, text("srv00001", "Suya", at(6, 6))]);
    const got = mergePages(b, l, s, newId).page;
    valid(got);
    expect(texts(got)).toEqual(["Izquierda", "Derecha", "Suya"]);
    // As this window has them; the block it did not have, the whole width.
    expect(got.spec.blocks.slice(0, 2)).toEqual(l.spec.blocks);
    expect(got.spec.blocks[2]).not.toHaveProperty("at");
  });

  it("a control removed here and named there comes back; one of another kind on each side stays with each one's block", () => {
    const control = (kind: string) =>
      ({ id: "c0nt0001", type: "control", name: "Mes", kind }) as PageBlock;
    const number = (id: string, more: object = {}) =>
      ({ id, type: "number", collection: "t_01gastos", measure: "count", ...more }) as PageBlock;
    const b = page([control("month"), number("n0000001")]);
    const named = page([control("month"), number("n0000001", { period: "$c0nt0001" })]);
    const got = mergePages(b, page([number("n0000001")]), named, newId).page;
    valid(got);
    expect(ids(got)).toEqual(["c0nt0001", "n0000001"]);
    const other = page([control("text"), number("n0000001")]);
    const both = mergePages(b, other, named, () => "copia001").page;
    valid(both);
    expect(both.spec.blocks).toEqual([
      control("text"),
      { ...control("month"), id: "copia001" },
      number("n0000001", { period: "$copia001" }),
    ]);
  });

  /** Numbers from a seed (mulberry32): the same edits on every run, and the seed names the one that fails. */
  function numbers(seed: number) {
    let a = seed;
    const next = () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const below = (max: number) => Math.floor(next() * max);
    return { below, pick: <T>(list: readonly T[]) => list[below(list.length)] as T };
  }

  /** A page edited at random as the editor lets it be: every step leaves one the server takes. */
  function edited(start: PageSide, r: ReturnType<typeof numbers>, who: string, steps: number) {
    let blocks = structuredClone(start.spec.blocks) as unknown as Record<string, unknown>[];
    let made = 0;
    const words = () => `${who} ${++made}`;
    const kinds: (() => object)[] = [
      () => ({ type: "text", text: words() }),
      () => ({ type: "heading", text: words(), level: r.pick([1, 2, 3]) }),
      () => ({ type: "bullet", text: words() }),
      () => ({ type: "todo", text: words(), done: r.pick([true, false]) }),
      () => ({ type: "toggle", text: words(), open: r.pick([true, false]) }),
      () => ({ type: "callout", text: words(), icon: "💡" }),
      () => ({ type: "code", text: words(), lang: "sql" }),
      () => ({ type: "divider" }),
      () => ({ type: "page", page: "e_01destino" }),
      () => ({
        type: "control",
        name: "Valor",
        ...r.pick([
          { kind: "month" },
          { kind: "text" },
          { kind: "option", collection: "t_01gastos", field: "f_categoria" },
        ]),
      }),
      () => ({ type: "number", collection: "t_01gastos", measure: "count", ...named() }),
      () => ({ type: "link", to: "e_01destino", pass: { c_mes: `$${control()}` } }),
      () => ({
        type: "database",
        source: "t_01gastos",
        view: { layout: "table", filter: [{ field: "f_categoria", op: "is", from: control() }] },
      }),
    ];
    const control = () => r.pick(blocks.filter((b) => b.type === "control"))?.id ?? "ninguno";
    const named = () =>
      r.pick<() => object>([
        () => ({}),
        () => ({ period: `$${control()}` }),
        () => ({ filterField: "f_categoria", filterValue: `$${control()}` }),
      ])();
    const at = () =>
      r.pick([
        {},
        {
          at: { row: r.pick(["fila1", "fila2"]), col: r.pick([0, 4, 6]), w: r.pick([3, 4, 6, 8]) },
        },
      ]);
    const step = (list: Record<string, unknown>[]) => {
      const i = r.below(list.length + 1);
      const b = list[i];
      const how = r.below(b ? 6 : 1);
      if (how === 0) list.splice(i, 0, { id: `${who}${++made}`, ...r.pick(kinds)(), ...at() });
      else if (how === 1) list.splice(i, 1);
      else if (how === 2) list.splice(r.below(list.length), 0, ...list.splice(i, 1));
      else if (how === 3) list[i] = { id: b?.id, ...r.pick(kinds)(), ...at() };
      else if (how === 4) {
        const { at: _at, ...rest } = b as Record<string, unknown>;
        list[i] = { ...rest, ...at() };
      } else if (typeof b?.text === "string") list[i] = { ...b, text: words() };
    };
    for (let n = 0; n < steps; ) {
      const next = structuredClone(blocks);
      step(next);
      n++;
      if (!pageErrors({ version: 1, blocks: next }).length) blocks = next;
    }
    return page(blocks as unknown as PageBlock[]);
  }

  it("over random edits of every kind of block, place and control: valid, each side's texts in it, the same again", () => {
    let kept = 0;
    for (let seed = 1; seed <= 600; seed++) {
      const r = numbers(seed);
      const start = edited(page([]), r, "base", 14);
      const l = edited(start, r, "aqui", 6);
      const s = edited(start, r, "alli", 6);
      const got = mergePages(start, l, s, newId).page;
      expect(pageErrors(got.spec), `seed ${seed}`).toEqual([]);
      // What each side wrote is in it; what neither touched is there once.
      const have = texts(got);
      const wrote = [...texts(l), ...texts(s)].filter((t) => t && !texts(start).includes(t));
      kept += wrote.length;
      expect(
        wrote.filter((t) => !have.includes(t)),
        `seed ${seed}`,
      ).toEqual([]);
      const both = texts(start).filter((t) => t && texts(l).includes(t) && texts(s).includes(t));
      expect(
        both.filter((t) => have.filter((x) => x === t).length !== 1),
        `seed ${seed}`,
      ).toEqual([]);
      // Nothing changed there, or the same on both sides: this window's page.
      expect(mergePages(start, l, start, newId).page, `seed ${seed}`).toEqual(l);
      expect(mergePages(start, l, l, newId).merged, `seed ${seed}`).toBe(false);
    }
    expect(kept).toBeGreaterThan(1500);
  });
});
