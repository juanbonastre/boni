/** «Pedir a Boni» and «Escribir con IA» as data and words (asking.ts; docs/automatizaciones.md AU-141, AU-39, D-112). */
import { ARROWS, type Automation, FORMAT, type Step } from "@boni/automations";
import { describe, expect, it } from "vitest";
import { translator } from "../i18n.ts";
import {
  type AskedNames,
  askedLines,
  askedLook,
  askedPlaces,
  askedTaken,
  askRefusedWords,
  type Proposal,
  sameSteps,
  withoutYes,
} from "./asking.ts";
import type { Opened } from "./client.ts";
import type { ConditionField } from "./panel.ts";
import { openedEditor, undo } from "./state.ts";
import { summaryWords } from "./words.ts";

const t = translator("es");
const ID = "a_01jejemplo0001";
const step = (id: string, name: string, type: string, params: Step["params"] = {}): Step => ({
  id,
  name,
  type,
  params,
});
const arrow = (from: string, to: string) => ({
  from: { step: from, output: "main" },
  to: { step: to, input: "main" },
});
const doc = (steps: Step[], arrows: Automation["arrows"]): Automation => ({
  format: FORMAT,
  id: ID,
  version: 0,
  name: "Revisar pedidos",
  steps,
  arrows,
  settings: {},
});
const inicio = step("s_inicio", "Inicio", "manual");
const primeros = step("s_primeros", "Primeros", "limit", { count: 5, from: "first" });
const avisar = step("s_avisar", "Avisar", "notify", { text: "Hola" });
const base = doc(
  [inicio, primeros, avisar],
  [arrow("s_inicio", "s_primeros"), arrow("s_primeros", "s_avisar")],
);
/** «Primeros» goes, «Avisar» says something else and a new step comes between. */
const proposed = doc(
  [
    inicio,
    { ...avisar, name: "Contar", params: { text: "Listo" } },
    step("s_nuevo", "Últimos", "limit", { count: 3, from: "last" }),
  ],
  [arrow("s_inicio", "s_nuevo"), arrow("s_nuevo", "s_avisar")],
);
const p: Proposal = { id: ID, text: "cambia eso", base, proposed, outside: [] };
const all = new Set(["s_primeros", "s_avisar", "s_nuevo", ARROWS]);

const pedido: ConditionField[] = [
  { key: "importe", name: "Importe", type: "number" },
  {
    key: "estado",
    name: "Estado",
    type: "select",
    options: [{ id: "o_abierto", name: "Abierto" }],
  },
  { key: "fecha", name: "Fecha", type: "date" },
];
const names: AskedNames = {
  say: (_doc, s) =>
    summaryWords(
      t,
      { pedido: "Pedidos" },
      s,
      () => undefined,
      "es",
      () => undefined,
    ),
  fields: (key) => (key === "pedido" ? pedido : undefined),
  collection: (key) => (key === "pedido" ? "Pedidos" : key),
};
const lines = (x: Pick<Proposal, "base" | "proposed">) => askedLines(t, x, names, "es-ES");
/** What the list says of one step changed from `was` to `is`. */
const values = (was: Partial<Step>, is: Partial<Step>, type = "collection") => {
  const of = (s: Partial<Step>) => doc([inicio, { ...step("s_x", "Uno", type), ...s }], []);
  return lines({ base: of(was), proposed: of(is) })[0]?.values;
};
const editor = () =>
  openedEditor({
    id: ID,
    rev: 4,
    automation: base,
    places: [{ step: "s_inicio", x: 10, y: 20 }],
    tests: {},
    tested: {},
  } as unknown as Opened);

describe("«Pedir a Boni» as a list (AU-141)", () => {
  it("AU-141 · each change is a line with its mark; a changed one says its name and each value before and after, and a new one what it does", () => {
    const by = new Map(lines(p).map((l) => [l.id, l]));
    expect([...by].map(([id, l]) => [id, l.mark])).toEqual(
      expect.arrayContaining([
        ["s_primeros", "removed"],
        ["s_avisar", "changed"],
        ["s_nuevo", "added"],
      ]),
    );
    expect(by.get("s_avisar")?.values).toEqual([
      { label: "Nombre del paso", before: "Avisar", after: "Contar" },
      { label: "Texto", before: "Hola", after: "Listo" },
    ]);
    expect(by.get("s_nuevo")?.values[0]?.label).toContain("3");
    expect(by.get("s_primeros")?.values).toEqual([]);
  });

  it("AU-141 · arrows that change by themselves are one line, and a code keeps its lines", () => {
    const loose = doc(base.steps, [arrow("s_inicio", "s_avisar")]);
    expect(lines({ base, proposed: loose })).toMatchObject([
      {
        id: ARROWS,
        mark: "arrows",
        values: [
          { label: "Une «Inicio» con «Avisar»" },
          { label: "Separa «Inicio» de «Primeros»" },
          { label: "Separa «Primeros» de «Avisar»" },
        ],
      },
    ]);
    const code = (source: string) =>
      doc([inicio, step("s_codigo", "Código", "code", { source, mode: "all" })], []);
    expect(
      lines({ base: code("return [];"), proposed: code("// una\nreturn [{ a: 1 }];") })[0]?.values,
    ).toEqual([
      expect.objectContaining({
        before: "return [];",
        after: "// una\nreturn [{ a: 1 }];",
        code: true,
      }),
    ]);
  });

  it("AU-141 · D-112 · conditions, fields and rows are said whole, one per line, and never the same words for two values", () => {
    const find = (where: unknown) => ({
      params: { collection: "pedido", action: "find", where } as unknown as Step["params"],
    });
    const more = (value: number) => ({ field: "importe", op: "gt", value });
    expect(
      values(
        find([more(50)]),
        find([
          more(5000),
          {
            join: "or",
            rules: [
              { field: "estado", op: "is", value: "o_abierto" },
              { field: "fecha", op: "before", value: "today" },
            ],
          },
        ]),
      ),
    ).toEqual([
      {
        label: "Solo estas filas",
        before: "Importe mayor que 50",
        after: "Importe mayor que 5000\nEstado es Abierto o Fecha antes de Hoy",
      },
    ]);
    const save = (value: unknown) => ({
      params: {
        collection: "pedido",
        action: "create",
        fields: [
          { field: "estado", value },
          { field: "importe", value: { expr: "{{ 2 * 3 }}" } },
        ],
      } as unknown as Step["params"],
    });
    expect(values(save(""), save("o_abierto"))).toEqual([
      {
        label: "Campos",
        before: "Estado: Vacío\nImporte: {{ 2 * 3 }}",
        after: "Estado: Abierto\nImporte: {{ 2 * 3 }}",
      },
    ]);
    const at = (...hours: string[]) => ({
      params: { rules: hours.map((h, i) => ({ key: `r_${i}`, every: "day", at: h })) },
    });
    expect(values(at("08:00", "09:00"), at("08:00", "21:00"), "schedule")?.[0]).toMatchObject({
      before: "Cada día a las 08:00\nCada día a las 09:00",
      after: "Cada día a las 08:00\nCada día a las 21:00",
    });
    // What the app has no words for is said as it is written: no change is one that says nothing.
    const odd = values(
      find([{ field: "importe", op: "gt" }]),
      find([{ field: "importe", op: "gt", value: "" }]),
    );
    expect(odd?.[0]?.before).not.toBe(odd?.[0]?.after);
  });

  it("AU-141 · D-112 · a permission that widens and a setting that changes say what they were and what they will be", () => {
    const connected = (more: object) => ({
      connections: [
        { collection: "pedido", read: {}, create: false, update: false, remove: false, ...more },
      ] as unknown as NonNullable<Step["connections"]>,
    });
    expect(
      values(
        connected({
          read: { where: [{ field: "importe", op: "lt", value: 10 }], fields: ["importe"] },
        }),
        connected({
          remove: { mode: "ask", limit: 20 },
          update: { mode: "ask", fixed: { estado: "o_abierto" } },
        }),
        "code",
      ),
    ).toEqual([
      {
        label: "Pedidos · Leer",
        before: "Sí\nSolo estas filas: Importe menor que 10\nSolo estos campos: Importe",
        after: "Sí",
      },
      { label: "Pedidos · Modificar", before: "No", after: "Preguntar\nFijo: Estado = Abierto" },
      { label: "Pedidos · Eliminar", before: "No", after: "Preguntar\nComo mucho: 20" },
    ]);
    expect(values({}, connected({}), "code")).toEqual([
      { label: "Pedidos · Leer", before: "No", after: "Sí" },
    ]);
    expect(
      values(
        { settings: { note: "Una" } },
        { settings: { onError: "continue", retry: { times: 2, waitMs: 5000 }, off: true } },
      ),
    ).toEqual([
      { label: "Nota", before: "Una", after: "" },
      { label: "Apagado", before: "No", after: "Sí" },
      { label: "Si falla", before: "Parar", after: "Seguir" },
      { label: "Reintentos", before: "No", after: "Veces: 2\nEspera (s): 5" },
    ]);
  });

  it("AU-141 · D-112 · a new step says its conditions, its fields and its code whole, not how many they are", () => {
    const added = (s: Step) =>
      lines({ base: doc([inicio], []), proposed: doc([inicio, s], []) })[0]?.values;
    expect(
      added(
        step("s_n", "Caros", "collection", {
          collection: "pedido",
          action: "find",
          where: [{ field: "importe", op: "gt", value: 50 }],
        } as unknown as Step["params"]),
      )?.slice(1),
    ).toEqual([{ label: "Solo estas filas", after: "Importe mayor que 50" }]);
    expect(
      added(step("s_n", "Código", "code", { source: "return [];", mode: "all" })),
    ).toContainEqual({
      label: "Código",
      after: "return [];",
      code: true,
    });
  });

  it("AU-141 · D-112 · the canvas shows exactly the draft «Aceptar» leaves, with the steps it takes out still there; a change left out is in neither", () => {
    const some = new Set(["s_avisar"]);
    const look = askedLook(p, some);
    expect(look.marks).toEqual({ s_avisar: "changed" });
    expect(look.result.steps.map((s) => s.name)).toEqual(["Inicio", "Primeros", "Contar"]);
    expect(askedTaken(editor(), p, some).draft.steps).toEqual(look.result.steps);
    const whole = askedLook(p, all);
    expect(whole.doc.steps.map((s) => s.id).sort()).toEqual([
      "s_avisar",
      "s_inicio",
      "s_nuevo",
      "s_primeros",
    ]);
    expect(whole.marks).toEqual({ s_primeros: "removed", s_avisar: "changed", s_nuevo: "added" });
    expect(askedLook(p, new Set()).marks).toEqual({});
  });

  it("AU-141 · D-112 · «Aceptar» is one step of «Deshacer»: the new steps have a place, what he had moved stays, and one «Deshacer» leaves the draft as it was", () => {
    const s = editor();
    const next = askedTaken(s, p, all);
    expect(next.draft.steps.map((x) => x.id).sort()).toEqual(["s_avisar", "s_inicio", "s_nuevo"]);
    expect(next.places.s_inicio).toEqual({ x: 10, y: 20 });
    expect(next.places.s_nuevo).toEqual(askedPlaces(p, s.places).s_nuevo);
    expect(next.selected.sort()).toEqual(["s_avisar", "s_nuevo"]);
    expect(next.past).toHaveLength(1);
    expect(undo(next).draft).toEqual(s.draft);
  });

  it("AU-141 · a proposal stands while the steps and arrows are the ones it was asked with: another name of the automation changes nothing of it", () => {
    expect(sameSteps(base, { ...base, name: "Otra" })).toBe(true);
    expect(sameSteps(base, proposed)).toBe(false);
    expect(sameSteps(base, { ...base, arrows: base.arrows.slice(1) })).toBe(false);
  });
});

describe("«Escribir con IA» (AU-39)", () => {
  it("AU-39 · AU-188 · a code he did not write comes with every «Sí» of its step at «Preguntar», and the same code leaves his as it is", () => {
    const code = (source: string): Automation =>
      doc(
        [
          inicio,
          {
            ...step("s_codigo", "Código", "code", { source, mode: "all" }),
            connections: [
              {
                collection: "pedido",
                read: {},
                create: { mode: "yes" },
                update: false,
                remove: false,
              },
            ],
          } as Step,
        ],
        [arrow("s_inicio", "s_codigo")],
      );
    const before = code("return [];");
    const s = { ...editor(), draft: code("return $input.all();") };
    const r = withoutYes(s, before);
    expect(r.lowered).toBe(true);
    expect(r.state.draft.steps[1]?.connections?.[0]?.create).toEqual({ mode: "ask" });
    expect(withoutYes({ ...s, draft: before }, before)).toMatchObject({ lowered: false });
  });

  it("AU-39 · AU-141 · every reason there is no proposal has its words, in both languages, and one the app does not know the general ones", () => {
    const reasons = ["stale", "too-long", "unfit", "same", "boni-own", "not-personal"];
    for (const lang of ["es", "en"] as const) {
      const say = (r: Parameters<typeof askRefusedWords>[1]) =>
        askRefusedWords(translator(lang), r, lang);
      const told = [
        ...reasons.map((refused) => say({ refused, names: [] })),
        say({ refused: "closed", names: ["Clientes"] }),
        say({ refused: "cannot", names: [], why: "no hay correo" }),
        ...["timeout", "budget", "no-model", "no-key"].map((why) =>
          say({ refused: "model", names: [], why }),
        ),
      ];
      expect(new Set(told).size).toBe(told.length);
      for (const words of told) expect(words).not.toMatch(/auto\.|\{/);
      expect(told).toContainEqual(expect.stringContaining("«Clientes»"));
      expect(told).toContainEqual(expect.stringContaining("no hay correo"));
      expect(say({ refused: "algo-nuevo", names: [] })).toBe(translator(lang)("error.generic"));
    }
  });
});
