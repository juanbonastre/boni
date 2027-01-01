// «Conexión nueva» as data (docs/internet.md §12): what an answer brings, the table and the automation it makes, and the
// form read back from its draft. Invented services.
import { type Cell, webAllowed } from "@boni/automations";
import { describe, expect, it } from "vitest";
import {
  answerOf,
  askingDraft,
  type ConnectionForm,
  dataIn,
  emptyConnection,
  formOf,
  idOf,
  inNewTable,
  kindOf,
  lacks,
  likelyBy,
  likelyList,
  lostColumn,
  mayTell,
  misfit,
  momentOf,
  newTable,
  repeats,
  rowsOr,
  savingDraft,
  type Target,
  valueAt,
  withData,
} from "./connection.ts";

const NAMES = {
  when: "Programada",
  web: "Consultar una web",
  save: (c: string) => `Guardar en ${c}`,
};
const METER = {
  contrato: "A-1",
  paginas: 1,
  lecturas: [
    { fecha: "2026-12-30", tarifa: "Valle", consumo: { kwh: 3.5, pico: "1,25" }, tramos: [1, 2] },
    { fecha: "2026-12-31", tarifa: "Valle", consumo: { kwh: 4, pico: "2,5" }, tramos: [] },
  ],
  avisos: [{ id: 1, texto: "Nada" }],
};
const meter = () =>
  answerOf(
    [METER as unknown as Record<string, Cell>],
    [
      { path: "$/lecturas", n: 2, fields: ["fecha", "tarifa", "consumo", "tramos"] },
      { path: "$/avisos", n: 1, fields: ["id", "texto"] },
    ],
  );
/** The form as he would have it once the meter answered. */
function asked(change: Partial<ConnectionForm> = {}): {
  form: ConnectionForm;
  rows: Record<string, Cell>[];
} {
  const answer = meter();
  const list = likelyList(answer.lists);
  const rows = answer.rows(list);
  const { data } = dataIn(rows);
  const form = withData(
    {
      ...emptyConnection(),
      name: "Contador",
      address: ["https://api.contador.example/lecturas?dia=", { day: "yesterday", as: "iso" }],
      list,
    },
    [...data, momentOf("Consultado", data, list)],
  );
  return { form: { ...form, by: likelyBy(form, rows, null), ...change }, rows };
}
const made: Target = {
  id: "t_contador",
  key: "contador",
  name: "Contador",
  fields: [
    { key: "tarifa", name: "Tarifa", type: "text" },
    { key: "fecha", name: "Fecha", type: "date" },
    { key: "kwh", name: "Kwh", type: "number" },
    { key: "pico", name: "Pico", type: "number" },
  ],
};

describe("what an answer brings (IN-38, IN-39)", () => {
  it("IN-38 · the lists and the rows of each come from one answer, without asking again", () => {
    const a = meter();
    expect(likelyList(a.lists)).toBe("$/lecturas");
    expect(a.rows("$/lecturas")).toHaveLength(2);
    expect(a.rows("$/avisos")).toEqual([{ id: 1, texto: "Nada" }]);
    expect(a.rows(null)).toEqual([METER]);
    const alone = answerOf([{ value: [{ a: 1 }, { a: 2 }] }], [{ path: "$", n: 2, fields: ["a"] }]);
    expect(alone.rows(likelyList(alone.lists))).toEqual([{ a: 1 }, { a: 2 }]);
    const csv = answerOf([{ dia: "1" }, { dia: "2" }], []);
    expect([likelyList(csv.lists), csv.rows(null)]).toEqual([null, [{ dia: "1" }, { dia: "2" }]]);
    // A list with nothing in it, or gone: the step's own fault, never rows made up.
    expect(rowsOr(a, "$/nada").fault?.web.code).toBe("web.list");
  });

  it("IN-39 · each datum with the kind it already is, one inside another too; lists are counted, not offered", () => {
    const { data, lists, more } = dataIn(asked().rows);
    expect(data.map((d) => [d.name, d.kind, d.path.length])).toEqual([
      ["Fecha", "date", 1],
      ["Tarifa", "text", 1],
      ["Kwh", "number", 2],
      ["Pico", "text", 2],
    ]);
    expect([lists, more]).toEqual([1, false]);
    const many = Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`c${i}`, i]));
    expect([dataIn([many]).data.length, dataIn([many]).more]).toEqual([50, true]);
    // Two alike: the second says what it is inside of.
    const two = dataIn([{ kwh: 1, pico: { kwh: 2 }, "Pico kwh": 3 }]).data.map((d) => d.name);
    expect(two).toEqual(["Kwh", "Pico kwh", "Pico kwh 2"]);
  });

  it("IN-39 · a text of figures is a text, and what is mixed or doubtful too", () => {
    expect(kindOf(["123,45", "7"])).toBe("text");
    expect(kindOf([1, "2"])).toBe("text");
    expect(kindOf([null, ""])).toBe("text");
    expect(kindOf([1, null, 2.5])).toBe("number");
    expect(kindOf([true, false])).toBe("checkbox");
    expect(kindOf(["2026-02-30"])).toBe("text");
    expect(kindOf(["2026-12-31T10:00:00Z"])).toBe("datetime");
    // Without its zone nobody knows which instant it is.
    expect(kindOf(["2026-12-31T10:00:00"])).toBe("text");
    expect(kindOf(["https://a.example/1"])).toBe("url");
    expect(kindOf(["a\nb"])).toBe("longtext");
  });
});

describe("what goes where (IN-38, IN-39)", () => {
  it("IN-39 · «Número» over a text is read as the run would, and one it does not understand is said", () => {
    const { form, rows } = asked();
    const as = (kind: "number") => ({
      ...form,
      data: form.data.map((d) => (d.name === "Pico" ? { ...d, kind } : d)),
    });
    expect(misfit(as("number"), rows, null)).toBeNull();
    const odd = [{ ...rows[0], consumo: { kwh: 1, pico: "1.234" } }] as Record<string, Cell>[];
    expect(misfit(as("number"), odd, null)).toEqual({ name: "Pico", value: "1.234" });
    expect(lacks(as("number"), odd, null)).toBe("misfit");
  });

  it("IN-39 · what tells a row from another is in all of them, and one that repeats is not proposed", () => {
    const { form, rows } = asked();
    expect(mayTell(form, rows, null).map((d) => d.name)).toEqual(["Fecha", "Tarifa"]);
    expect(form.by).toEqual([JSON.stringify(["fecha"])]);
    expect(repeats(rows, [JSON.stringify(["tarifa"])], form.data)).toBe(true);
    expect(repeats(rows, form.by, form.data)).toBe(false);
    const gap = [rows[0], { ...rows[1], fecha: null }] as Record<string, Cell>[];
    expect(mayTell(form, gap, null).map((d) => d.name)).toEqual(["Tarifa"]);
    expect(lacks(form, gap, null)).toBe("tell");
  });

  it("IN-38 · a web that says how something is now is kept with the moment it was asked", () => {
    const rows = [{ saldo: 12.5 }];
    const { data } = dataIn(rows);
    const moment = momentOf("Consultado", data, null);
    const form = { ...emptyConnection(), name: "Saldo", data: [...data, moment] };
    expect(moment.keep).toBe(true);
    expect(likelyBy(form, rows, null)).toEqual([idOf(moment)]);
    // One with its own day needs none.
    const own = dataIn([{ dia: "2026-12-31", saldo: 1 }]).data;
    expect(momentOf("Consultado", own, null).keep).toBe(false);
  });

  it("IN-38 · the first thing that is missing is said, in the order of the form", () => {
    const { form, rows } = asked();
    expect(lacks({ ...form, name: " " }, rows, null)).toBe("name");
    expect(lacks(form, null, null)).toBe("ask");
    expect(lacks({ ...form, into: "t_gone" }, rows, null)).toBe("gone");
    const none = form.data.map((d) => ({ ...d, keep: false }));
    expect(lacks({ ...form, data: none }, rows, null)).toBe("data");
    const called = (name: string) => form.data.map((d, i) => (i === 1 ? { ...d, name } : d));
    expect(lacks({ ...form, data: called(" ") }, rows, null)).toBe("columnName");
    expect(lacks({ ...form, data: called("fecha") }, rows, null)).toBe("columnTwice");
    expect(lacks({ ...form, by: [] }, rows, null)).toBe("tell");
    expect(lacks({ ...form, at: "" }, rows, null)).toBe("time");
    expect(lacks(form, rows, null)).toBeNull();
  });

  it("§12.3 · an answer with no rows does not go on, and a column of his that is gone is said, never left out", () => {
    const answer = answerOf([{ lecturas: [] }], []);
    const empty = answer.rows(null);
    const moment = momentOf("Consultado", dataIn(empty).data, null);
    const f = withData({ ...emptyConnection(), name: "Contador" }, [...dataIn(empty).data, moment]);
    expect(lacks({ ...f, by: [idOf(moment)] }, empty, null)).toBe("empty");
    const { form, rows } = asked();
    const his = (fields: string[]): Target => ({
      ...{ id: "t_mio", key: "mio", name: "Mío" },
      fields: fields.map((key) => ({ key, name: key, type: "text" })),
    });
    const [day, rate] = form.data;
    const into = {
      ...form,
      into: "t_mio",
      data: form.data.map((d) => ({
        ...d,
        field: d === day ? "dia" : d === rate ? "tarifa" : "",
      })),
    };
    expect(lacks(into, rows, his(["dia", "tarifa"]))).toBeNull();
    expect(lacks(into, rows, his(["dia"]))).toBe("column");
    expect(lostColumn(into, his(["dia"]))?.path).toEqual(rate?.path);
  });
});

describe("the table and the automation (IN-38)", () => {
  it("IN-38 · the new table has its title from a text that is saved, or one of its own", () => {
    const { form } = asked();
    expect(newTable(form)).toEqual({
      name: "Contador",
      title: "Tarifa",
      columns: [
        { name: "Fecha", type: "date" },
        { name: "Kwh", type: "number" },
        { name: "Pico", type: "text" },
      ],
    });
    const figures = { ...form, data: form.data.filter((d) => d.kind !== "text") };
    expect(newTable(figures)).not.toHaveProperty("title");
    const own = {
      ...made,
      fields: [{ key: "titulo", name: "Título", type: "text" }, ...made.fields],
    };
    expect(inNewTable(figures, own)?.title).toBe("titulo");
    // One of that name that is another table: not taken for it.
    expect(inNewTable(form, { ...made, fields: made.fields.slice(0, 2) })).toBeNull();
  });

  it("IN-35 · «Consultar» keeps an hour and a web allowed with its key, and nothing that saves", () => {
    const { form } = asked();
    const d = askingDraft(form, NAMES, "k_clave00001");
    expect(d.steps.map((s) => s.type)).toEqual(["schedule", "web"]);
    expect(d.steps[1]?.params.key).toBe("k_clave00001");
    // As many rows as a web gives, over the thousand of a run.
    expect(d.settings).toEqual({ limits: { rowsWritten: 2_000 } });
    expect(webAllowed(d.steps[1] as never)).toBe(true);
    expect(webAllowed({ params: { ...d.steps[1]?.params, key: "k_otra000001" } } as never)).toBe(
      false,
    );
  });

  it("IN-38 · «Crear» adds the list, what every row brings and «Crear o modificar», and the form is read back from it", () => {
    const { form, rows } = asked();
    const number = {
      ...form,
      data: form.data.map((d) => (d.name === "Pico" ? { ...d, kind: "number" as const } : d)),
    };
    const there = inNewTable(number, made);
    if (!there) throw new Error("not its table");
    const doc = savingDraft(there.form, NAMES, null, made, there.title);
    const [when, web, save] = doc.steps;
    expect(when?.params.rules).toEqual([{ key: "r_hora", every: "day", at: "07:00" }]);
    expect(web?.params).toMatchObject({ list: "$/lecturas", required: [{ field: "fecha" }] });
    expect(save?.params).toEqual({
      collection: "contador",
      action: "upsert",
      match: [{ field: "fecha" }],
      fields: [
        { field: "fecha", value: { expr: "{{ $json.fecha }}" } },
        { field: "tarifa", value: { expr: "{{ $json.tarifa }}" } },
        { field: "kwh", value: { expr: "{{ $json.consumo.kwh }}" } },
        { field: "pico", value: { expr: "{{ $json.consumo.pico }}" } },
      ],
      permission: "yes",
    });
    expect(doc.arrows).toHaveLength(2);
    const back = formOf(doc, { id: "a_1", rev: 3 }, [made]);
    expect(back).toMatchObject({
      id: "a_1",
      rev: 3,
      name: "Contador",
      list: "$/lecturas",
      into: "t_contador",
      by: form.by,
      address: form.address,
    });
    expect(back?.data.map((d) => d.field)).toEqual(["fecha", "tarifa", "kwh", "pico"]);
    // With the answer again, what he had chosen of each datum stays, and the rest comes as «No guardar».
    const again = withData(back as ConnectionForm, dataIn(rows).data);
    expect(again.data.map((d) => d.field)).toEqual(["fecha", "tarifa", "kwh", "pico"]);
    expect(valueAt(rows[0] ?? {}, ["consumo", "pico"])).toBe("1,25");
  });

  it("IN-38 · one left at «Consultar» is read back without its table, and one of another shape is not the form's", () => {
    const { form } = asked({ every: "week", day: "friday", at: "09:30" });
    const doc = askingDraft(form, NAMES, "k_clave00001");
    expect(formOf(doc, { id: "a_1", rev: 1 }, [])).toMatchObject({
      key: "k_clave00001",
      every: "week",
      day: "friday",
      at: "09:30",
      into: "",
      data: [],
    });
    const extra = { id: "s_x", name: "Otro", type: "filter", params: {} };
    expect(formOf({ ...doc, steps: [...doc.steps, extra] }, { id: "a", rev: 1 }, [])).toBeNull();
    expect(formOf({ ...doc, steps: doc.steps.slice(1) }, { id: "a", rev: 1 }, [])).toBeNull();
  });
});
