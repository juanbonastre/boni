import { createConversation, ensureSystemTypes, recordTurn } from "@boni/agent";
import { cpu, TIMED, under } from "@boni/pace";
import { BODY, openUserStore, type UserStore } from "@boni/store";
import { readShow, showSaid } from "@boni/views";
import { afterEach, describe, expect, it } from "vitest";
import { createByName } from "./byName.ts";
import {
  addFile,
  changedRows,
  copyRow,
  DataError,
  FILES_INTO,
  fileInline,
  listRows,
  rowUiOf,
  setRowUi,
} from "./data.ts";
import { createPage, updatePage } from "./pages.ts";
import {
  foundRows,
  namedNow,
  relatedReads,
  relatedTo,
  titledRows,
  titlesLearnt,
} from "./related.ts";
import { seed, type TypeSpec, typeId } from "./seed.test-util.ts";

/** Invented collections: people, projects that name one, and money under a mother (a payment names her branch). */
const TYPES: TypeSpec[] = [
  { key: "persona", name: "Persona", folder: "personas/" },
  {
    key: "proyecto",
    name: "Proyecto",
    folder: "proyectos/",
    fields: { Persona: { type: "relation", to: "persona" }, Inicio: "date" },
  },
  { key: "finanzas", name: "Finanzas", folder: "finanzas/" },
  { key: "deuda", name: "Deuda", folder: "finanzas/deudas/", parent: "finanzas" },
  {
    key: "movimiento",
    name: "Movimiento",
    folder: "finanzas/movimientos/",
    parent: "finanzas",
    fields: {
      "Con quién": { type: "relation", to: "persona", many: true },
      Paga: { type: "relation", to: "finanzas" },
    },
  },
  { key: "archivos", name: "Archivos", folder: "", files: true },
];
const NOTES: Record<string, string | Uint8Array> = {
  "personas/ana.md": "# Ana Ejemplo\n",
  "proyectos/a.md": '---\nPersona: "[[ana]]"\nInicio: "2026-09-01"\n---\n# Proyecto A\n',
  "proyectos/b.md": '---\nPersona: "[[ana]]"\nInicio: "2026-10-01"\n---\n# Proyecto B\n',
  "finanzas/deudas/d.md": "# Deuda de Ana\n",
  "finanzas/movimientos/m.md": '---\nCon quién: ["[[ana]]"]\nPaga: "[[d]]"\n---\n# Bizum de Ana\n',
  "adjuntos/foto.png": new Uint8Array([137, 80, 78, 71, 1, 2, 3]),
  "adjuntos/rubrica.pdf": "%PDF-1.4 inventado",
};

const own = { integrity: "user", sensitivity: "normal", sources: [] } as never;
const fieldOf = (store: UserStore, type: string, name: string) =>
  store.schema().types[type]?.fields.find((f) => f.name === name)?.id as string;

const stores: UserStore[] = [];
afterEach(() => {
  for (const s of stores.splice(0)) s.close();
});
function fresh() {
  const store = openUserStore(":memory:");
  stores.push(store);
  const ids = seed(store, TYPES, NOTES);
  return { store, id: (path: string) => ids.get(path) as string };
}

describe("what points to a record («Relacionado»)", () => {
  it("by collection and field, newest first, with the titles of what the record itself points to", () => {
    const { store, id } = fresh();
    const r = relatedTo(store, id("personas/ana.md"));
    expect(r.groups.map((g) => [g.collection, g.fieldName, g.count])).toEqual([
      ["Movimiento", "Con quién", 1],
      ["Proyecto", "Persona", 2],
    ]);
    expect(r.groups[1]?.rows).toEqual([
      { id: id("proyectos/b.md"), title: "Proyecto B", date: "2026-10-01" },
      { id: id("proyectos/a.md"), title: "Proyecto A", date: "2026-09-01" },
    ]);
    expect(relatedTo(store, id("finanzas/movimientos/m.md")).titles).toEqual({
      [id("personas/ana.md")]: "Ana Ejemplo",
      [id("finanzas/deudas/d.md")]: "Deuda de Ana",
    });
  });

  it("one deleted for good is told from one with no title; one in the trash keeps its name (task 245)", () => {
    const { store, id } = fresh();
    const by = { actor: "user", device: "prueba" } as const;
    const [ana, movement] = [id("personas/ana.md"), id("finanzas/movimientos/m.md")];
    expect(relatedTo(store, movement)).not.toHaveProperty("purged");
    store.remove(ana, by);
    expect(relatedTo(store, movement).titles[ana]).toBe("Ana Ejemplo");
    store.purge([ana], by);
    const r = relatedTo(store, movement);
    expect(r).toMatchObject({ purged: [ana] });
    // Its title stays empty, which is all an app from before reads.
    expect(r.titles[ana]).toBe("");
    // The table's rows say it the same way.
    const type = store.get(movement)?.entity.type as string;
    expect(listRows(store, type)).toMatchObject({ purged: [ana] });
  });

  it("a relation to a mother counts for the records of her branch (D-18); an archived one does not", () => {
    const { store, id } = fresh();
    const debt = id("finanzas/deudas/d.md");
    expect(relatedTo(store, debt).groups.map((g) => [g.collection, g.fieldName])).toEqual([
      ["Movimiento", "Paga"],
    ]);
    const paga = store.schema().types.t_movimiento?.fields.find((f) => f.name === "Paga");
    store.applySchema(
      { op: "archive_field", type: "t_movimiento", field: paga?.id as string, archived: true },
      { actor: "user" },
    );
    expect(relatedTo(store, debt).groups).toEqual([]);
  });

  it("one moved to a collection its relations are not to keeps its links, seen from both ends (task 334)", () => {
    const { store, id } = fresh();
    const ana = id("personas/ana.md");
    const by = { actor: "user", device: "prueba" } as const;
    store.retype(ana, "t_deuda", by);
    // «Con quién» and «Persona» are to people: the links are there, and «Relacionado» says them.
    expect(relatedTo(store, ana).groups.map((g) => [g.fieldName, g.count])).toEqual([
      ["Con quién", 1],
      ["Persona", 2],
    ]);
    expect(relatedTo(store, id("proyectos/a.md")).titles).toEqual({ [ana]: "Ana Ejemplo" });
    // And what changes in any of them asks for it again: also one that does not point to it yet.
    expect(relatedReads(store, ana)).toEqual(
      expect.arrayContaining(["t_deuda", "t_movimiento", "t_proyecto"]),
    );
    expect(relatedReads(store, id("proyectos/a.md"))).toEqual(
      expect.arrayContaining(["t_proyecto", "t_persona", "t_deuda"]),
    );
  });

  it("«Duplicar» leaves out what a relation no longer takes, and copies the rest (task 334)", () => {
    const { store, id } = fresh();
    const ana = id("personas/ana.md");
    const by = { actor: "user", device: "prueba" } as const;
    const title = store.schema().types.t_persona?.titleField as string;
    const bea = store.create("t_persona", { [title]: { value: "Bea Ejemplo", label: own } }, by)
      .entity.id;
    const movement = id("finanzas/movimientos/m.md");
    const who = fieldOf(store, "t_movimiento", "Con quién");
    store.update(movement, { [who]: { value: [ana, bea], label: own } }, by);
    store.retype(ana, "t_deuda", by);
    const copy = copyRow(store, "t_movimiento", movement, "Bizum (copia)");
    expect(copy.values[who]).toEqual([bea]);
    // The one it was made from keeps both.
    expect(store.get(movement)?.entity.values[who]).toEqual([ana, bea]);
    const project = copyRow(store, "t_proyecto", id("proyectos/a.md"), "Proyecto A (copia)");
    expect(project.values[fieldOf(store, "t_proyecto", "Persona")]).toBeUndefined();
  });

  it("a collection's changes say the new title of what its rows point to (task 334)", () => {
    const { store, id } = fresh();
    const ana = id("personas/ana.md");
    const since = store.version();
    const title = store.schema().types.t_persona?.titleField as string;
    store.update(ana, { [title]: { value: "Ana Nueva", label: own } }, { actor: "user" });
    const got = changedRows(store, ["t_proyecto", "t_deuda"], since);
    expect(got.types.t_proyecto).toMatchObject({ rows: [], titles: { [ana]: "Ana Nueva" } });
    // One with nothing that points to it hears only that it is not among its rows.
    expect(got.types.t_deuda?.titles).toEqual({});
  });

  it("task 344 · more than the first fifty of a group when it is asked for, in the same order; the others as they were", () => {
    const { store, id } = fresh();
    const ana = id("personas/ana.md");
    const by = { actor: "user", device: "prueba" } as const;
    const f = (name: string) => fieldOf(store, "t_proyecto", name);
    const title = store.schema().types.t_proyecto?.titleField as string;
    store.batch(() => {
      for (let i = 0; i < 300; i++)
        store.create(
          "t_proyecto",
          {
            [title]: { value: `Obra ${String(i).padStart(3, "0")}`, label: own },
            [f("Persona")]: { value: ana, label: own },
          },
          by,
        );
    });
    const key = `t_proyecto:${f("Persona")}`;
    const group = (said: string | null) =>
      relatedTo(store, ana, readShow(said)).groups.find((g) => `${g.type}:${g.field}` === key);
    const first = group(null);
    expect([first?.count, first?.rows.length]).toEqual([302, 50]);
    const more = group(showSaid({ [key]: 200 }));
    expect([more?.count, more?.rows.length]).toEqual([302, 200]);
    expect(more?.rows.slice(0, 50)).toEqual(first?.rows);
    expect(group(`${key}:999999`)?.rows).toHaveLength(302);
    expect(readShow(`${key}:999999`)).toEqual({ [key]: 20_000 });
    // Never fewer than the first fifty, and what says nothing is passed over.
    for (const said of [`${key}:3`, "nada", `${key}:`, `${key}:-4`, `:::,,${key}:x`])
      expect(group(said)?.rows).toHaveLength(50);
  });

  it("a record in the trash has nothing to show", () => {
    const { store, id } = fresh();
    store.remove(id("personas/ana.md"), { actor: "user" });
    expect(() => relatedTo(store, id("personas/ana.md"))).toThrow(DataError);
  });
});

describe("how a collection's rows show «Relacionado»", () => {
  it("open or not, and its groups folded one by one, kept for the collection; anything else is refused", () => {
    const { store } = fresh();
    expect(rowUiOf(store, "t_proyecto")).toMatchObject({ related: false, folded: [] });
    expect(
      setRowUi(store, "t_proyecto", { related: true, folded: ["t_tarea:f_proyecto"] }),
    ).toMatchObject({
      related: true,
      folded: ["t_tarea:f_proyecto"],
    });
    expect(rowUiOf(store, "t_proyecto")).toMatchObject({
      related: true,
      folded: ["t_tarea:f_proyecto"],
    });
    expect(setRowUi(store, "t_proyecto", { related: "sí" })).toEqual({
      status: 400,
      error: "bad-related",
    });
    expect(setRowUi(store, "t_proyecto", { folded: ["<script>"] })).toEqual({
      status: 400,
      error: "bad-folded",
    });
  });
});

describe("an image in a note's text", () => {
  it("comes as data a page can paint; any other file does not", () => {
    const { store, id } = fresh();
    const sha = (path: string) => store.get(id(path))?.entity.values.f_boni_file as string;
    expect(fileInline(store, sha("adjuntos/foto.png"))).toEqual({
      mime: "image/png",
      data: Buffer.from([137, 80, 78, 71, 1, 2, 3]).toString("base64"),
    });
    expect(fileInline(store, sha("adjuntos/rubrica.pdf"))).toBeNull();
    expect(fileInline(store, "../../etc")).toBeNull();
  });

  it("paints an image whose bytes first came under a name that did not say what they are, or from a mail that called them something else (task 274)", () => {
    const { store } = fresh();
    const images: Record<string, string> = {
      "image/png": "\x89PNG\r\n\x1a\n1",
      "image/jpeg": "\xff\xd8\xff\xe01",
      "image/gif": "GIF89a1",
      "image/webp": "RIFF1234WEBPVP8 ",
      "image/avif": "\0\0\0\x1cftypavif1",
    };
    for (const [mime, bytes] of Object.entries(images))
      for (const came of ["application/octet-stream", "image/jpg", "application/pdf"]) {
        const data = Buffer.from(`${bytes}${came}`, "latin1");
        expect(fileInline(store, store.putFile(data, came)), `${mime} ${came}`).toEqual({
          mime,
          data: data.toString("base64"),
        });
      }
    for (const other of ["%PDF-1.7", "RIFF1234WAVE", "<svg onload='x'>", "G"])
      expect(fileInline(store, store.putFile(Buffer.from(other), "text/plain"))).toBeNull();
  });
});

describe("a file pasted or dropped into a page", () => {
  const png = Buffer.from([137, 80, 78, 71, 9, 9, 9]).toString("base64");
  it("goes to the only collection of files, as a row titled by its name", () => {
    const { store } = fresh();
    const r = addFile(store, { name: "captura.png", data: png }, "portatil");
    expect(r).toMatchObject({ name: "captura.png", type: "t_archivos" });
    const row = store.get((r as { id: string }).id)?.entity;
    expect(fileInline(store, row?.values.f_boni_file as string)?.mime).toBe("image/png");
    expect(addFile(store, { name: "../x.png", data: png })).toEqual({
      status: 400,
      error: "bad-name",
    });
    expect(addFile(store, { name: "x.png", data: "no es base64!" })).toEqual({
      status: 400,
      error: "bad-data",
    });
  });

  it("problem 334 · two files of one name are told apart, and neither is written over", () => {
    const { store } = fresh();
    const other = Buffer.from([137, 80, 78, 71, 5]).toString("base64");
    const add = (name: string, data = png) =>
      addFile(store, { name, data }, "portatil") as { id: string; name: string };
    const names = [add("captura.png"), add("captura.png", other), add("captura.png")];
    expect(names.map((x) => x.name)).toEqual(["captura.png", "captura (2).png", "captura (3).png"]);
    const bytes = (id: string) =>
      fileInline(store, store.get(id)?.entity.values.f_boni_file as string)?.data;
    expect(names.map((x) => bytes(x.id))).toEqual([png, other, png]);
    expect([add("LEEME"), add("LEEME")].map((x) => x.name)).toEqual(["LEEME", "LEEME (2)"]);
  });

  it("with several, the app asks once and the account keeps the answer", () => {
    const store = openUserStore(":memory:");
    stores.push(store);
    seed(
      store,
      [
        { key: "adjuntos", name: "Adjuntos", folder: "adjuntos/", files: true },
        { key: "fotos", name: "Fotos", folder: "fotos/", files: true },
      ],
      { "adjuntos/a.pdf": "%PDF inventado", "fotos/b.png": "png inventado" },
    );
    expect(addFile(store, { name: "c.png", data: png })).toEqual({
      status: 409,
      error: "choose",
      options: [
        { type: "t_adjuntos", name: "Adjuntos" },
        { type: "t_fotos", name: "Fotos" },
      ],
    });
    expect(addFile(store, { name: "c.png", data: png, into: "t_nada" })).toEqual({
      status: 400,
      error: "bad-into",
    });
    expect(
      addFile(store, { name: "c.png", data: png, into: "t_fotos", remember: true }),
    ).toMatchObject({
      type: "t_fotos",
    });
    expect(store.setting(FILES_INTO)).toBe("t_fotos");
    expect(addFile(store, { name: "d.png", data: png })).toMatchObject({ type: "t_fotos" });
  });
});

describe("the records a mention names (task 110, D-71)", () => {
  it("by the whole title, case and outer spaces aside, in any collection, never one in the trash", () => {
    const { store, id } = fresh();
    expect(titledRows(store, "  proyecto a ")).toEqual({
      rows: [
        {
          id: id("proyectos/a.md"),
          type: "t_proyecto",
          collection: "Proyecto",
          title: "Proyecto A",
          updated: expect.any(Number),
        },
      ],
      count: 1,
    });
    expect(titledRows(store, "Proyecto").rows).toEqual([]);
    expect(titledRows(store, "Ana Ejemplo").rows.map((r) => r.collection)).toEqual(["Persona"]);
    store.remove(id("proyectos/b.md"), { actor: "user", device: "portatil" });
    expect(titledRows(store, "Proyecto B")).toEqual({ rows: [], count: 0 });
  });

  it("a page of that title too, beside a record of the same title", () => {
    const { store, id } = fresh();
    ensureSystemTypes(store);
    const page = createPage(store, { title: "Proyecto A" }, "portatil");
    const r = titledRows(store, "proyecto a");
    expect(r.count).toBe(2);
    expect(r.rows.map((x) => [x.id, x.type])).toEqual([
      [id("proyectos/a.md"), "t_proyecto"],
      [page.id, "page"],
    ]);
  });

  it("several of one title, the oldest first; at most twenty, with how many there are", () => {
    const { store } = fresh();
    for (let i = 0; i < 25; i++)
      createByName(store, "t_proyecto", { title: "Reunión", values: {} }, "portatil");
    const r = titledRows(store, "reunión");
    expect(r.count).toBe(25);
    expect(r.rows).toHaveLength(20);
    expect(new Set(r.rows.map((x) => x.id)).size).toBe(20);
  });

  it("several of one title each say something of their own: what their fields say and how their text starts (problem 383)", () => {
    const { store, id } = fresh();
    const make = (body: string) =>
      createByName(store, "t_proyecto", { title: "Reunión", values: {}, body }, "portatil");
    make("# Reunión\n\n- Presupuesto del **viaje**\n- Horarios\n");
    make("");
    store.update(
      make("Orden del día"),
      { [fieldOf(store, "t_proyecto", "Persona")]: { value: id("personas/ana.md"), label: own } },
      { actor: "user", device: "portatil" },
    );
    expect(titledRows(store, "reunión").rows.map((r) => [r.says?.words, r.start])).toEqual([
      [undefined, "Presupuesto del **viaje**"],
      [undefined, undefined],
      ["Ana Ejemplo", "Orden del día"],
    ]);
  });

  it("a title empty or too long is refused", () => {
    const { store } = fresh();
    expect(() => titledRows(store, "  ")).toThrow(DataError);
    expect(() => titledRows(store, "x".repeat(301))).toThrow(DataError);
  });

  it("is quick with the owner's volume: thousands of records with their texts (A-15)", {
    ...TIMED,
    timeout: 120_000,
  }, () => {
    const store = openUserStore(":memory:");
    stores.push(store);
    const types: TypeSpec[] = [
      { key: "agenda", name: "Agenda", folder: "agenda/" },
      { key: "tarea", name: "Tarea", folder: "agenda/tareas/", parent: "agenda" },
      { key: "evento", name: "Evento", folder: "agenda/eventos/", parent: "agenda" },
      { key: "movimiento", name: "Movimiento", folder: "finanzas/" },
      { key: "correos", name: "Correos", folder: "correos/" },
      { key: "nota", name: "Nota", folder: "" },
    ];
    const text = (i: number) =>
      `Reunión de seguimiento ${i} con ejemplo.persona${i % 90}@example.org sobre el proyecto Boni.\n`;
    seed(store, types, {});
    const label = { integrity: "user", sensitivity: "normal", sources: [] } as never;
    const meta = { actor: "import" as const, device: "seed" };
    const schema = store.schema();
    const add = (key: string, title: string, body?: string) => {
      const t = typeId(key);
      const f = schema.types[t]?.titleField as string;
      store.create(
        t,
        { [f]: { value: title, label }, ...(body ? { [BODY]: { value: body, label } } : {}) },
        meta,
      );
    };
    // His Agenda's size (2,805 tasks and about 1,150 events), a few long texts besides.
    const s0 = cpu();
    store.batch(() => {
      for (let i = 0; i < 2800; i++)
        add("tarea", `${i}. Revisar el proyecto Boni${i % 7 ? "" : " y la reunión"}`, text(i));
      for (let i = 0; i < 1150; i++) add("evento", i % 40 ? `Reunión de equipo ${i}` : "Reunión");
      for (let i = 0; i < 30; i++) add("correos", `Reunión del proyecto ${i}`, text(i).repeat(40));
      for (let i = 0; i < 20; i++) add("nota", `Plan de diseño ${i}`, text(i).repeat(40));
      for (let i = 0; i < 20; i++) add("movimiento", `Bizum ${i}`);
    });
    const seeded = cpu() - s0;
    const asked = [
      "Reunión",
      "Plan de diseño 7",
      "1234. Revisar el proyecto Boni",
      "No existe ninguna",
      "Bizum 3",
    ];
    titledRows(store, "Reunión");
    const times: number[] = [];
    for (let round = 0; round < 10; round++)
      for (const t of asked) {
        const t0 = cpu();
        titledRows(store, t);
        times.push(cpu() - t0);
      }
    times.sort((a, b) => a - b);
    expect(titledRows(store, "Reunión").count).toBe(29);
    expect(titledRows(store, "Plan de diseño 7").rows).toHaveLength(1);
    console.log(
      `seeded in ${seeded.toFixed(0)} ms of CPU; titledRows: median ${times[25]?.toFixed(2)} ms, worst ${times.at(-1)?.toFixed(2)} ms of CPU`,
    );
    under(times[25] ?? Number.POSITIVE_INFINITY, 15, "cpu", "titledRows, median");
  });
});

describe("D-71 · a mention of a record that was renamed (task 341)", () => {
  /** The invented records, with a clock put on three minutes at each step. */
  function renaming() {
    let at = Date.UTC(2026, 11, 26, 10);
    const store = openUserStore(":memory:", { now: () => at });
    stores.push(store);
    const ids = seed(store, TYPES, NOTES);
    ensureSystemTypes(store);
    const later = () => {
      at += 180_000;
    };
    later();
    const me = { actor: "user" as const, device: "portatil" };
    return {
      store,
      later,
      a: ids.get("proyectos/a.md") as string,
      b: ids.get("proyectos/b.md") as string,
      rename(id: string, title: string) {
        const def = store.schema().types[store.get(id)?.entity.type ?? ""];
        store.update(id, { [def?.titleField ?? ""]: { value: title, label: own } }, me);
        later();
      },
      make: (title: string, body = "") =>
        createByName(store, "t_proyecto", { title, values: {}, body }, "portatil"),
      async titled(title: string) {
        await titlesLearnt(store);
        const r = titledRows(store, title);
        return { ...r, rows: r.rows.map((x) => [x.id, x.title, x.was === true]) };
      },
      async now(...titles: string[]) {
        await titlesLearnt(store);
        return namedNow(store, { titles }).now;
      },
    };
  }

  it("names that one, by its title of now, and says so for the note to show it; the note is not written", async () => {
    const { store, a, rename, titled, now, make } = renaming();
    const note = make("Notas", "Ver [[Proyecto A]] antes del lunes.");
    const was = store.get(note)?.entity;
    rename(a, "Proyecto Aurora");
    expect(await titled("proyecto a")).toEqual({
      rows: [[a, "Proyecto Aurora", true]],
      count: 1,
    });
    expect(await now("Proyecto A", "Proyecto B", "Nada")).toEqual({
      "Proyecto A": { id: a, type: "t_proyecto", title: "Proyecto Aurora" },
    });
    expect(store.get(note)?.entity).toEqual(was);
    expect(store.log().filter((o) => o.target === note)).toHaveLength(1);
  });

  it("a page renamed too", async () => {
    const { store, later, now } = renaming();
    const page = createPage(store, { title: "Casa" }, "portatil");
    later();
    updatePage(store, page.id, { title: "Casa nueva" }, "portatil");
    later();
    expect(await now("Casa")).toEqual({ Casa: { id: page.id, type: "page", title: "Casa nueva" } });
  });

  it("two that had that title are both given to choose, and the note says nothing of its own", async () => {
    const { a, b, rename, titled, now } = renaming();
    rename(b, "Proyecto A");
    rename(a, "Uno");
    rename(b, "Dos");
    expect(await titled("Proyecto A")).toEqual({
      rows: [
        [b, "Dos", true],
        [a, "Uno", true],
      ],
      count: 2,
    });
    expect(await now("Proyecto A")).toEqual({});
  });

  it("another that takes the old title does not keep its mentions in silence: which of the two is asked, whenever the note is from", async () => {
    const { store, a, rename, titled, now, make, later } = renaming();
    rename(a, "Proyecto Aurora");
    const other = make("Proyecto A");
    later();
    // A note is told by the server's clock, and one written with no network may be from before: it is no way to know.
    make("Notas de después", "Ver [[Proyecto A]].");
    expect(await titled("Proyecto A")).toEqual({
      rows: [
        [other, "Proyecto A", false],
        [a, "Proyecto Aurora", true],
      ],
      count: 2,
    });
    expect(await now("Proyecto A")).toEqual({});
    // The app keeps which ones may be of two, for when it has no network.
    expect(namedNow(store, { titles: ["Proyecto A", "Nada", "Proyecto B"] }).either).toEqual([
      "Proyecto A",
    ]);
  });

  it("with another of that title in the trash it is not sure, and says so", async () => {
    const { store, a, rename, titled, now, make, later } = renaming();
    const other = make("Proyecto A");
    later();
    rename(a, "Proyecto Aurora");
    store.remove(other, { actor: "user", device: "portatil" });
    expect(await titled("Proyecto A")).toEqual({
      rows: [[a, "Proyecto Aurora", true]],
      count: 1,
      unsure: true,
    });
    expect(await now("Proyecto A")).toEqual({});
  });

  it("the renaming undone, or the record in the trash, it is as before", async () => {
    const { store, a, rename, titled, now, later } = renaming();
    const me = { actor: "user" as const, device: "portatil" };
    rename(a, "Proyecto Aurora");
    store.undo(store.lastChange(a)?.seq as number, me);
    expect(await titled("Proyecto A")).toEqual({ rows: [[a, "Proyecto A", false]], count: 1 });
    expect(await now("Proyecto A")).toEqual({});
    later();
    rename(a, "Proyecto Aurora");
    store.remove(a, me);
    expect(await titled("Proyecto A")).toEqual({ rows: [], count: 0 });
    expect(await now("Proyecto A")).toEqual({});
  });

  it("what is asked is a list of titles; one that is none is passed over", () => {
    const { store } = renaming();
    expect(() => namedNow(store, {})).toThrow(DataError);
    expect(() => namedNow(store, null)).toThrow(DataError);
    expect(namedNow(store, { titles: [1, "", "x".repeat(400), "__proto__"] }).now).toEqual({});
  });
});

describe("what «Buscar» (Ctrl+K) finds among the records and pages (task 169)", () => {
  it("every word anywhere in a title, accents and case aside, the titles first, pages of any depth", () => {
    const { store, id } = fresh();
    ensureSystemTypes(store);
    const top = createPage(store, { title: "Docencia" }, "portatil");
    const deep = createPage(
      store,
      { title: "Tribunal de Ana Ejemplo", parent: top.id },
      "portatil",
    );
    const person = id("personas/ana.md");
    const label = { integrity: "user", sensitivity: "normal", sources: [] } as never;
    const meta = { actor: "import" as const, device: "seed" };
    const schema = store.schema();
    const make = (key: string, title: string, body?: string) => {
      const t = typeId(key);
      const f = schema.types[t]?.titleField as string;
      return store.create(
        t,
        { [f]: { value: title, label }, ...(body ? { [BODY]: { value: body, label } } : {}) },
        meta,
      ).entity.id;
    };
    // The words in the middle of a title, inside brackets; others only in a text.
    const meeting = make("proyecto", "Reunión TFG (Ana María Ejemplo Pérez)");
    const mention = make("proyecto", "Seguimiento", "Hablé con Ana María Ejemplo del capítulo 2.");
    for (const q of ["ana maría", "Ana Maria", "ANA MARÍA", "maria ejemplo", "Ana María"]) {
      const rows = foundRows(store, q).rows;
      expect(rows[0]?.id, q).toBe(meeting);
      expect(rows[0]).toMatchObject({ inTitle: true, collection: "Proyecto" });
      expect(rows.find((r) => r.id === mention)?.inTitle, q).toBe(false);
      expect(rows.findIndex((r) => r.id === mention)).toBeGreaterThan(0);
    }
    // A page under another, by words of its title; a person by hers.
    const pages = foundRows(store, "tribunal ana").rows;
    expect(pages.map((r) => r.id)).toContain(deep.id);
    expect(pages.find((r) => r.id === deep.id)).toMatchObject({ type: "page", inTitle: true });
    expect(foundRows(store, "ana").rows.map((r) => r.id)).toContain(person);
    // The words are never search syntax; nothing typed, nothing found; too long, refused.
    for (const q of ['title" OR 1', "NEAR(a b)", "*", ""])
      expect(() => foundRows(store, q), q).not.toThrow();
    expect(foundRows(store, "  ").rows).toEqual([]);
    expect(() => foundRows(store, "x".repeat(201))).toThrow(DataError);
  });

  it("D-93 · a word said in ninety turns of the conversation still finds the note that has it (task 274)", () => {
    const { store } = fresh();
    ensureSystemTypes(store);
    const conversation = createConversation(store, { title: "Viaje", now: 1 });
    for (let i = 0; i < 90; i++)
      recordTurn(store, {
        id: null,
        conversation,
        request: "Albarracín, Albarracín",
        run: `r${i}`,
        status: "done",
        replies: [],
        pending: null,
        error: null,
        at: i,
      });
    const page = createPage(
      store,
      {
        title: "Verano",
        spec: { version: 1, blocks: [{ id: "a", type: "text", text: "Tres días\nAlbarracín" }] },
      },
      "portatil",
    );
    expect(foundRows(store, "albarracin").rows.map((r) => r.id)).toEqual([page.id]);
  });

  it("says of each record what tells it from another: its amount, a word of it and its day (task 221, 279)", () => {
    const { store } = fresh();
    const cat = { id: "t_cat", key: "cat", name: "Categorías", titleField: "f_c" };
    const text = { type: "text", label: "personal" };
    const base = { sensitivity: "personal", schemaVersion: 1 };
    const types = [
      { ...cat, ...base, fields: [{ id: "f_c", key: "nombre", name: "Nombre", ...text }] },
      {
        ...base,
        id: "t_mov",
        key: "mov",
        name: "Movimientos",
        titleField: "f_t",
        roles: { date: "f_d", amount: "f_a" },
        fields: [
          { id: "f_t", key: "titulo", name: "Título", ...text },
          { id: "f_d", key: "dia", name: "Día", type: "date" },
          { id: "f_a", key: "importe", name: "Importe", type: "number" },
          {
            id: "f_r",
            key: "categoria",
            name: "Categoría",
            type: "relation",
            relation: { target: "t_cat", many: false },
          },
        ],
      },
    ];
    const meta = { actor: "import" as const, device: "seed" };
    for (const def of types)
      store.applySchema(
        { op: "create_type", type: def } as never,
        { ...meta, actor: "user" } as never,
      );
    const label = { integrity: "user", sensitivity: "normal", sources: [] } as never;
    const make = (type: string, values: Record<string, unknown>) =>
      store.create(
        type,
        Object.fromEntries(
          Object.entries(values).map(([k, value]) => [k, { value, label }]),
        ) as never,
        meta,
      ).entity.id;
    const coffee = make("t_cat", { f_c: "bebida/cafe" });
    make("t_mov", { f_t: "2025-12-27-03-303", f_d: "2025-12-27", f_a: -2.4, f_r: coffee });
    expect(foundRows(store, "2025-12-27-03").rows[0]?.says).toEqual({
      amount: { amount: -2.4, currency: "EUR" },
      words: "bebida/cafe",
      date: "2025-12-27",
    });
  });

  it("a title of signs alone, written whole (task 225, 540); a sign that is no title finds nothing", () => {
    const store = openUserStore(":memory:");
    stores.push(store);
    const ids = seed(store, TYPES, { "personas/s.md": "# '; --\n", "personas/ana.md": "# Ana\n" });
    const found = (q: string) => foundRows(store, q).rows.map((r) => r.id);
    expect(found("'; --")).toEqual([ids.get("personas/s.md")]);
    expect(found("%%")).toEqual([]);
  });

  it("two notes of one title say how each begins (task 225, 379); one alone does not", () => {
    const store = openUserStore(":memory:");
    stores.push(store);
    seed(store, TYPES, {
      "personas/uno.md": "# Mismo título\n\n**Lista** de la compra\n",
      "personas/dos.md": `# Mismo título\n\n---\n\n- ${"Ideas ".repeat(40)}\n`,
      "personas/tres.md": "# Otro título\n\nTexto\n",
    });
    const words = (q: string) => foundRows(store, q).rows.map((r) => r.says?.words);
    const two = words("mismo titulo");
    expect(two).toContain("Lista de la compra");
    expect(two.find((w) => w?.startsWith("Ideas"))).toMatch(/^Ideas .{73}…$/);
    expect(words("otro titulo")).toEqual([undefined]);
  });

  it("is quick with the owner's volume, asked as a person types (A-15, T-11)", {
    ...TIMED,
    timeout: 120_000,
  }, () => {
    const store = openUserStore(":memory:");
    stores.push(store);
    const types: TypeSpec[] = [
      { key: "agenda", name: "Agenda", folder: "agenda/" },
      { key: "tarea", name: "Tarea", folder: "agenda/tareas/", parent: "agenda" },
      { key: "evento", name: "Evento", folder: "agenda/eventos/", parent: "agenda" },
      { key: "movimiento", name: "Movimiento", folder: "finanzas/" },
      { key: "correos", name: "Correos", folder: "correos/" },
      { key: "archivos", name: "Archivos", folder: "archivos/" },
    ];
    const text = (i: number) =>
      `Reunión de seguimiento ${i} con ejemplo.persona${i % 90}@example.org sobre la ponencia de Ana Ejemplo.\n`;
    seed(store, types, {});
    const label = { integrity: "user", sensitivity: "normal", sources: [] } as never;
    const meta = { actor: "import" as const, device: "seed" };
    const schema = store.schema();
    const add = (key: string, title: string, body?: string) => {
      const t = typeId(key);
      const f = schema.types[t]?.titleField as string;
      store.create(
        t,
        { [f]: { value: title, label }, ...(body ? { [BODY]: { value: body, label } } : {}) },
        meta,
      );
    };
    // His size: ~1,900 tasks, ~1,150 events, ~770 files, ~540 mails with long texts, ~550 movements.
    store.batch(() => {
      for (let i = 0; i < 1900; i++) add("tarea", `${i}. Revisar el capítulo ${i % 12}`, text(i));
      for (let i = 0; i < 1150; i++)
        add("evento", i % 50 ? `Reunión de equipo ${i}` : `Reunión TFG (Ana Ejemplo ${i})`);
      for (let i = 0; i < 770; i++) add("archivos", `adjuntos/documento-${i}.pdf`);
      for (let i = 0; i < 540; i++) add("correos", `Re: actas ${i}`, text(i).repeat(30));
      for (let i = 0; i < 550; i++) add("movimiento", `Bizum ${i}`);
    });
    // What the box asks while «ana ejemplo» is typed letter by letter: the short words find the most.
    const typed = "ana ejemplo";
    const asked = [...typed].map((_, i) => typed.slice(0, i + 1)).filter((q) => q.trim());
    foundRows(store, "reunión");
    const times: number[] = [];
    for (let round = 0; round < 5; round++)
      for (const q of asked) {
        const t0 = cpu();
        foundRows(store, q);
        times.push(cpu() - t0);
      }
    times.sort((a, b) => a - b);
    const found = foundRows(store, typed).rows;
    expect(found[0]).toMatchObject({ inTitle: true, collection: "Evento" });
    expect(found.filter((r) => r.inTitle)).toHaveLength(23);
    expect(found).toHaveLength(30);
    // The median and the total, never the slowest one: a single sample is one GC pause or one busy neighbour away
    // from any bound (the slowest of 55 took 49.7 ms in a CI run where the median was a few ms), while a search made
    // slow moves both (robust benchmarking: compare medians, not extremes). The total, 12 ms a search on average, is
    // what typing a query costs; one pause of 50 ms adds a sixth to the ~300 ms it takes.
    const median = times[Math.floor(times.length / 2)] ?? Number.POSITIVE_INFINITY;
    const total = times.reduce((a, b) => a + b, 0);
    console.log(
      `foundRows: median ${median.toFixed(2)} ms, total ${total.toFixed(1)} ms, slowest ${(times.at(-1) ?? 0).toFixed(2)} ms of CPU over ${times.length}`,
    );
    under(median, 20, "cpu", "foundRows, median");
    under(total, 12 * times.length, "cpu", "foundRows, all of them");
  });
});
