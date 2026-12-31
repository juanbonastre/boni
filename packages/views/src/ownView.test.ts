import { describe, expect, it } from "vitest";
import {
  barPart,
  calcSlots,
  fillSlots,
  keepSlots,
  OWN_LIMITS,
  type OwnViewSpec,
  ownColumns,
  ownUseOk,
  ownViewErrors,
  ownViewOf,
  ownViewWritten,
  slotTakes,
  useErrors,
  withoutButtons,
} from "./ownView.ts";
import { databaseViewOk, savedViewsOf } from "./page.ts";

// D-170 (docs/vistas.md §2): a view the owner builds is data from a closed list, and names slots, never columns.
const CARD: OwnViewSpec = {
  version: 1,
  shape: "cards",
  size: "m",
  slots: [
    { id: "portada", name: "Portada", kind: "image" },
    { id: "nota", name: "Nota", kind: "number" },
    { id: "leido", name: "Leído", kind: "number" },
    { id: "total", name: "Páginas", kind: "number" },
    { id: "abajo", name: "Línea de abajo", kind: "any" },
  ],
  pieces: [
    { type: "image", slot: "portada", height: "l" },
    { type: "title" },
    {
      type: "row",
      pieces: [
        { type: "stars", slot: "nota" },
        { type: "note", text: "de cinco" },
      ],
    },
    { type: "bar", slot: "leido", of: "total", color: "green" },
    { type: "line" },
    { type: "value", slot: "abajo", look: "small" },
  ],
};
const BOOKS = [
  { id: "f_t", name: "Título", type: "text", title: true },
  { id: "f_foto", name: "Foto de la tapa", type: "file" },
  { id: "f_nota", name: "nota", type: "number" },
  { id: "f_pag", name: "Paginas", type: "number" },
  { id: "f_autor", name: "Autor", type: "text" },
];

describe("D-170: an own view is drawn from a closed list of pieces", () => {
  it("a whole one is accepted, kept and read back; anything it does not have is refused with why", () => {
    expect(ownViewErrors(CARD)).toEqual([]);
    expect(ownViewOf(JSON.stringify(CARD))).toEqual(CARD);
    const put = (over: object) => ownViewErrors({ ...CARD, ...over });
    const piece = (p: unknown) => put({ pieces: [...CARD.pieces, p] });
    for (const errors of [
      put({ version: 2 }),
      put({ shape: "map" }),
      put({ css: "color: red" }),
      put({ script: "fetch('/api')" }),
      piece({ type: "html", text: "<b>x</b>" }),
      piece({ type: "constructor" }),
      piece({ type: "note", text: "x", href: "https://example.org" }),
      piece({ type: "note", text: "x".repeat(OWN_LIMITS.note + 1) }),
      piece({ type: "image", slot: "nota" }),
      piece({ type: "image", slot: "portada", src: "https://example.org/x.png" }),
      piece({ type: "stars", slot: "portada" }),
      piece({ type: "stars", slot: "nota", of: 11 }),
      piece({ type: "bar", slot: "nota", of: 0 }),
      piece({ type: "bar", slot: "nota", of: "portada" }),
      piece({ type: "bar", slot: "nota", of: 5, color: "url(x)" }),
      piece({ type: "value", slot: "nadie" }),
      piece({ type: "row", pieces: [{ type: "row", pieces: [{ type: "line" }] }] }),
      piece({ type: "row", pieces: Array(OWN_LIMITS.inRow + 1).fill({ type: "line" }) }),
      put({ pieces: Array(OWN_LIMITS.pieces + 1).fill({ type: "line" }) }),
      put({ pieces: [] }),
      // What opens the row: one, and only one, wherever it is.
      put({ pieces: CARD.pieces.filter((p) => p.type !== "title") }),
      piece({ type: "title" }),
      piece({ type: "row", pieces: [{ type: "title" }] }),
      put({ slots: [...CARD.slots, { id: "de_mas", name: "De más", kind: "any" }] }),
      put({ slots: [...CARD.slots, CARD.slots[0]] }),
      put({ slots: [{ id: "__proto__", name: "x", kind: "any" }] }),
    ])
      expect(errors).not.toEqual([]);
    for (const bad of ["", "{", "null", JSON.stringify({ ...CARD, version: 2 })])
      expect(ownViewOf(bad)).toBeNull();
  });

  it("its slots are filled by name and by kind, what does not fit is said, and what is left is empty", () => {
    const filled = fillSlots(CARD.slots, BOOKS);
    // «Leído» is a number too, but none is left that is surely it; «any» is never guessed.
    expect(filled).toEqual({ portada: "f_foto", nota: "f_nota", total: "f_pag" });
    expect(useErrors(CARD, filled, BOOKS)).toEqual([]);
    expect(fillSlots(CARD.slots, BOOKS, { abajo: "f_autor", nota: "f_autor" })).toEqual({
      ...filled,
      abajo: "f_autor",
    });
    expect(useErrors(CARD, { portada: "f_nota" }, BOOKS)[0]).toContain("does not fit");
    expect(useErrors(CARD, { portada: "f_ida" }, BOOKS)[0]).toContain("names no column");
    expect(useErrors(CARD, { otro: "f_foto" }, BOOKS)[0]).toContain("no slot");
  });

  it("a photo may be a file of the row or of a record it points to, and the title fills nothing by itself", () => {
    const text = { id: "x", name: "Autora", kind: "text" } as const;
    const types: Record<string, { type: string; archived?: boolean }[]> = {
      t_fotos: [{ type: "text" }, { type: "file" }],
      t_gente: [{ type: "text" }, { type: "file", archived: true }],
    };
    const columns = ownColumns(
      {
        titleField: "f_t",
        fields: [
          { id: "f_t", name: "Título", type: "text" },
          { id: "f_foto", name: "Foto", type: "relation", relation: { target: "t_fotos" } },
          { id: "f_quien", name: "Quién", type: "relation", relation: { target: "t_gente" } },
          { id: "f_ida", name: "Portada", type: "file", archived: true },
        ],
      },
      (id) => types[id],
    );
    expect(columns.map((c) => c.id)).toEqual(["f_t", "f_foto", "f_quien"]);
    expect(columns.filter((c) => slotTakes("image", c)).map((c) => c.id)).toEqual(["f_foto"]);
    expect(fillSlots([...CARD.slots, text], columns)).toEqual({ portada: "f_foto" });
    // Told so, the title is a column as any other.
    expect(fillSlots([text], columns, { x: "f_t" })).toEqual({ x: "f_t" });
  });

  it("a collection's view takes it as one more layout, and only with its view and its slots", () => {
    const own = { view: "e_vista", slots: { nota: "f_nota" } };
    expect(databaseViewOk({ layout: "own", own, sort: { field: "f_nota" } })).toBe(true);
    expect(databaseViewOk({ layout: "gallery" })).toBe(true);
    expect(databaseViewOk({ layout: "own" })).toBe(false);
    expect(ownUseOk({ ...own, html: "x" })).toBe(false);
    expect(databaseViewOk({ layout: "own", own: { ...own, slots: { nota: 3 } } })).toBe(false);
    // Another layout chosen for a moment keeps what it had, to come back to it.
    expect(databaseViewOk({ layout: "table", own })).toBe(true);
    expect(savedViewsOf([{ id: "v_1", name: "Fichas", layout: "own", own }])).toHaveLength(1);
  });

  it("a calculation goes where a slot does, and a button changes slots: each names what is there", () => {
    const spec = {
      version: 1,
      shape: "cards",
      slots: [
        { id: "leido", name: "Leído", kind: "number" },
        { id: "fin", name: "Fin", kind: "date" },
        { id: "hecho", name: "Hecho", kind: "check" },
      ],
      calcs: [
        { id: "mas", name: "Diez más", code: "$json.leido + 10" },
        { id: "quedan", name: "Días", code: "$date($json.fin).diff($today, 'days')" },
      ],
      pieces: [
        { type: "title" },
        { type: "value", slot: "quedan", named: true },
        { type: "button", label: "+10", set: { leido: { calc: "mas" } } },
        { type: "button", label: "Hoy", set: { fin: { today: true }, hecho: true } },
      ],
    };
    expect(ownViewErrors(spec)).toEqual([]);
    expect(calcSlots(spec as OwnViewSpec)).toEqual(["leido", "fin"]);
    const wrong = (more: object) => ownViewErrors({ ...spec, ...more }).join("; ");
    const button = (set: unknown, label = "B") =>
      wrong({ pieces: [...spec.pieces, { type: "button", label, set }] });
    expect(button({})).toContain("set is");
    expect(button({ otro: 1 })).toContain("names no slot");
    expect(button({ leido: { calc: "otro" } })).toContain("names no calc");
    expect(button({ leido: { today: false } })).toContain("a button puts");
    expect(button({ leido: { html: "x" } })).toContain("a button puts");
    expect(button({ leido: 1 }, "x".repeat(31))).toContain("label");
    expect(wrong({ calcs: [] })).toContain("names no slot");
    const [mas, quedan] = spec.calcs;
    expect(wrong({ calcs: [mas, quedan, { id: "z", name: "Z", code: "1" }] })).toContain(
      'uses the slot or calc "z"',
    );
    expect(wrong({ calcs: [mas, { ...quedan, id: "fin" }] })).toContain(
      'two slots or calcs are "fin"',
    );
    expect(wrong({ calcs: [mas, { ...quedan, code: "x".repeat(1001) }] })).toContain("a calc is");
    expect(wrong({ calcs: Array(7).fill(mas) })).toContain("at most 6");
    // An image is never worked out.
    expect(wrong({ pieces: [...spec.pieces, { type: "image", slot: "mas" }] })).toContain("image");
  });

  it("a button may start an automation instead: only a button names that slot, only his hand fills it, and no column does", () => {
    const spec = {
      version: 1 as const,
      shape: "cards" as const,
      slots: [
        { id: "prepara", name: "Preparar", kind: "automation" as const },
        { id: "algo", name: "Algo", kind: "any" as const },
      ],
      pieces: [
        { type: "title" as const },
        { type: "value" as const, slot: "algo" },
        { type: "button" as const, label: "Preparar", run: "prepara" },
      ],
    };
    expect(ownViewErrors(spec)).toEqual([]);
    const wrong = (p: object) => ownViewErrors({ ...spec, pieces: [...spec.pieces, p] }).join("; ");
    expect(wrong({ type: "value", slot: "prepara" })).toContain("only a button's run");
    expect(wrong({ type: "stars", slot: "prepara" })).toContain('kind "number"');
    expect(wrong({ type: "button", label: "B", run: "algo" })).toContain('kind "automation"');
    expect(wrong({ type: "button", label: "B", run: "algo", set: { algo: 1 } })).toContain("both");
    expect(wrong({ type: "button", label: "B", set: { prepara: 1 } })).toContain("with run");
    const columns = [{ id: "f_x", name: "Preparar", type: "text" }];
    expect(fillSlots(spec.slots, columns)).toEqual({});
    expect(fillSlots(spec.slots, columns, { prepara: "a_una", algo: "f_x" })).toEqual({
      prepara: "a_una",
      algo: "f_x",
    });
    expect(useErrors(spec, { prepara: "a_una" }, columns)).toEqual([]);
    expect(useErrors(spec, { prepara: "f_x" }, columns)[0]).toContain("he picks");
    expect(useErrors(spec, { algo: "a_una" }, columns)[0]).toContain("names no column");
  });

  it("a place keeps the columns of the slots a drawing took away, never more than it may have", () => {
    const spec = { ...CARD, slots: [{ id: "a", name: "A", kind: "any" as const }] };
    expect(keepSlots(spec, { a: "f_1", vieja: "f_2" }, { a: "f_3" })).toEqual({
      vieja: "f_2",
      a: "f_3",
    });
    // Left with no column by his hand, it has none.
    expect(keepSlots(spec, { a: "f_1" }, {})).toEqual({});
    const many = Object.fromEntries(Array.from({ length: 12 }, (_, n) => [`s${n}`, "f_1"]));
    const kept = keepSlots(spec, many, { a: "f_3" });
    expect(kept.a).toBe("f_3");
    expect(ownUseOk({ view: "e_vista", slots: kept })).toBe(true);
  });

  it("what a model wrote that means one thing is put right, and anything else is left to be refused", () => {
    const note = { type: "note", text: "Hola" };
    const calc = (code: string) => ({
      ...CARD,
      calcs: [{ id: "mas", name: "Más", code }],
      pieces: [...CARD.pieces, { type: "value", slot: "mas" }],
    });
    const codeOf = (code: string) =>
      (ownViewWritten(calc(code)).view as OwnViewSpec).calcs?.[0]?.code;
    expect(codeOf("$json.leido ?? 0 + 10")).toBe("($json.leido ?? 0) + 10");
    for (const code of ["($json.leido ?? 0) + 10", "$json.leido ?? 0", "$json.total - 1"])
      expect(codeOf(code)).toBe(code);
    // Left as it is said: what is right, and what is wrong in another way, with its slots.
    expect(ownViewWritten(CARD)).toEqual({ view: CARD, dropped: [] });
    const odd = { ...CARD, pieces: [{ type: "title" }, note, { type: "html" }] };
    expect(ownViewWritten(odd)).toEqual({ view: odd, dropped: [] });
    expect(ownViewErrors(ownViewWritten(odd).view)[0]).toContain('no piece "html"');
    const bare = { ...CARD, pieces: [{ type: "row", pieces: [{ type: "title" }, note] }] };
    expect(ownViewWritten(bare)).toEqual({
      view: { ...bare, slots: [] },
      dropped: CARD.slots.map((s) => s.id),
    });
  });

  it("where it is only looked at it has no buttons, nor what only they work out", () => {
    const run = { type: "button" as const, label: "Más", set: { leido: { calc: "mas" } } };
    const calc = (id: string) => ({ id, name: id, code: "$json.leido + 1" });
    const spec: OwnViewSpec = {
      ...CARD,
      calcs: [calc("mas"), calc("otra")],
      pieces: [
        { type: "title" },
        run,
        { type: "row", pieces: [run] },
        { type: "row", pieces: [run, { type: "value", slot: "otra" }] },
      ],
    };
    const looked = withoutButtons(spec);
    expect(looked.pieces).toEqual([
      { type: "title" },
      { type: "row", pieces: [{ type: "value", slot: "otra" }] },
    ]);
    expect(looked.calcs).toEqual([calc("otra")]);
    expect(withoutButtons(CARD)).toEqual(CARD);
  });

  it("a bar is a part of its whole: never less than none nor more than all, and none without both", () => {
    expect(barPart(150, 300)).toBe(0.5);
    expect(barPart(400, 300)).toBe(1);
    expect(barPart(-5, 300)).toBe(0);
    expect(barPart({ amount: 25, currency: "EUR" }, 100)).toBe(0.25);
    for (const [n, all] of [
      [null, 300],
      [5, 0],
      [5, null],
      ["5", 10],
    ] as const)
      expect(barPart(n, all)).toBeNull();
  });
});
