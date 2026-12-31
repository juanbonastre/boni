// «Leer valores», «Poner valor» and what an automation may not do by itself (docs/automatizaciones.md §5.9 and §5.11,
// phase F17: AU-116, AU-134) in the engine and in validation. A page kept in memory stands for the server's.
import { join } from "@boni/entities";
import { describe, expect, it } from "vitest";
import { cite, collection, ids, sketch } from "./automation.test-util.ts";
import { type RunDeps, run } from "./engine.ts";
import { ACTION, type Automation } from "./format.ts";
import {
  type ControlsPort,
  type HeldValue,
  PAGE_READ_TYPE,
  PAGE_SET_TYPE,
} from "./pageControls.ts";
import { doesAlone } from "./pageEvents.ts";
import { onlyReads } from "./pageFeed.ts";
import { type BlockShow, PAGE_SHOW_TYPE, type PagesPort } from "./pageShow.ts";
import { clock, deps, OUTSIDE, OWN, store } from "./run.test-util.ts";
import { validate } from "./validate.ts";

const PAGE = "e_pagina";
const next = ids(230);
const moves = collection(next, ["select", "number", "text"]);
const [kind, amount] = moves.fields.map((f) => f.key) as [string, string];
const ROWS = [
  { [kind]: "o_casa", [amount]: 12 },
  { [kind]: "o_ocio", [amount]: 30 },
];

/** A page with two controls, «b_mes» and «b_cat», and a block of text. */
function pages(held: Record<string, HeldValue> = { b_mes: "2026-11", b_cat: "" }) {
  const shown: BlockShow[] = [];
  const asked: { value: unknown; test: boolean; mine?: HeldValue; external: boolean }[] = [];
  const controls: ControlsPort = {
    ids: (p) => (p === PAGE ? Object.keys(held) : undefined),
    read: (p) =>
      p === PAGE
        ? {
            json: Object.fromEntries(Object.entries(held).map(([k, v]) => [k, v || null])),
            label: OWN,
            fields: Object.fromEntries(
              Object.entries(held)
                .filter(([, v]) => v === "")
                .map(([k]) => [k, { label: OWN, derived: false, any: true as const }]),
            ),
            held: { ...held },
          }
        : undefined,
    set({ control, value }, label, o) {
      asked.push({ value, ...o, external: label.integrity === "external" });
      if (!(control in held)) return { refused: "noControl" };
      if (value === "mal") return { refused: "value" };
      if (value === "fuera") return { refused: "outside" };
      if (value === "cerrado") return { refused: "closed" };
      if (value === "suyo") return { held: held[control] as HeldValue, said: "—", kept: true };
      if (!o.test) held[control] = value as HeldValue;
      return { held: value as HeldValue, said: String(value) };
    },
  };
  const port: PagesPort = {
    blocks: (p) => (p === PAGE ? [{ id: "b_texto", as: "text" }] : undefined),
    show: (s) => {
      shown.push(structuredClone(s));
      return true;
    },
    controls,
  };
  return { port, shown, asked, held };
}

type Made = [name: string, type: string, params: Record<string, unknown>];
function flow(...steps: Made[]) {
  const s = sketch(231).step("Inicio", "manual", {} as never);
  let before = "Inicio";
  for (const [name, type, params] of steps) {
    s.step(name, type, params as never).arrow(before, name);
    before = name;
  }
  return { automation: s.build(), id: (name: string) => s.id(name) };
}
const read: Made = ["Leer", PAGE_READ_TYPE, { page: PAGE }];
const put = (value: unknown, name = "Poner", control = "b_mes"): Made => [
  name,
  PAGE_SET_TYPE,
  { page: PAGE, control, ...(value === undefined ? {} : { value }) },
];
const say = (text: unknown): Made => [
  "Decir",
  PAGE_SHOW_TYPE,
  { page: PAGE, block: "b_texto", as: "text", text },
];
const go = (automation: Automation, port: PagesPort, over: Partial<RunDeps> = {}, test = false) =>
  run(
    {
      automation,
      trigger: automation.steps.find((s) => s.type === "manual")?.id as string,
      fields: { json: {}, label: OWN },
      test,
    },
    deps({
      collections: store([moves], { [moves.key]: ROWS }, ids(232)),
      clock: clock(),
      pages: port,
      ...over,
    }),
  );
const codes = (a: Automation, over: object = {}) =>
  validate(a, {
    collection: (k: string) => (k === moves.key ? moves : undefined),
    pages: (p: string) => (p === PAGE ? [{ id: "b_texto", as: "text" as const }] : undefined),
    controls: (p: string) => (p === PAGE ? ["b_mes", "b_cat"] : undefined),
    ...over,
  }).map((p) => `${p.code}${p.param ? `:${p.param}` : ""}`);

describe("«Leer valores» (F17)", () => {
  it("AU-134 · gives one row with what each control holds as the step runs; one with nothing is everything in a search", async () => {
    const { port, shown } = pages();
    const { automation, id } = flow(
      read,
      [
        "Buscar",
        "collection",
        {
          collection: moves.key,
          [ACTION]: "find",
          limit: 50,
          where: [{ field: kind, op: "is", value: cite("$json.b_cat") }],
        },
      ],
      say(cite("$('Leer').first().b_mes")),
    );
    expect(codes(automation)).toEqual([]);
    const e = await go(automation, port);
    expect(e.state).toBe("done");
    expect(e.steps[id("Leer")]?.out.main?.map((r) => r.json)).toEqual([
      { b_mes: "2026-11", b_cat: null },
    ]);
    expect(e.steps[id("Buscar")]?.out.main).toHaveLength(2);
    expect(shown[0]).toMatchObject({
      content: { text: "2026-11" },
      held: { b_mes: "2026-11", b_cat: "" },
    });
  });

  it("AU-134 · a page or a control that is not there is a problem before it runs, and so is a field no control gives", async () => {
    const { port } = pages();
    const gone = flow(["Leer", PAGE_READ_TYPE, { page: "e_nada" }]);
    expect(codes(gone.automation)).toEqual(["page.unknown:page"]);
    expect(codes(flow(put("2026-12", "Poner", "b_ido")).automation)).toEqual([
      "control.unknown:control",
    ]);
    // Not known yet (the editor is still asking), or a server of before: not said to be gone.
    expect(codes(flow(put("x")).automation, { controls: () => null })).toEqual([]);
    const { automation } = flow(read, [
      "Filtrar",
      "filter",
      { where: [{ field: "b_nada", op: "is", value: "x" }] },
    ]);
    expect(codes(automation)).toContain("field.unknown:where.0.field");
    // The page goes once the run began.
    const { automation: ok } = flow(read);
    const e = await go(ok, {
      ...port,
      controls: { ...(port.controls as ControlsPort), read: () => undefined },
    });
    expect(e.error?.people).toEqual({ code: "values.noPage", param: "page" });
  });
});

describe("«Poner valor» (F17)", () => {
  it("AU-134 · puts its value with the label of what it was made of, the rows pass on, and what is shown after is of it", async () => {
    const { port, shown, held, asked } = pages();
    const { automation, id } = flow(
      read,
      put(cite("$('Leer').first().b_mes"), "Copiar", "b_cat"),
      put("2026-12"),
      say("Listo"),
    );
    expect(codes(automation)).toEqual([]);
    const e = await go(automation, port);
    expect(e.state).toBe("done");
    expect(held).toEqual({ b_mes: "2026-12", b_cat: "2026-11" });
    expect(e.steps[id("Poner")]?.out.main).toHaveLength(1);
    expect(e.steps[id("Poner")]?.pageSet).toEqual({
      page: PAGE,
      control: "b_mes",
      held: "2026-12",
      said: "2026-12",
      set: true,
    });
    expect(shown[0]).toMatchObject({
      held: { b_mes: "2026-12", b_cat: "2026-11" },
      put: { b_mes: "2026-12", b_cat: "2026-11" },
    });
    expect(asked.every((a) => !a.external)).toBe(true);
  });

  it("AU-134 · with no value the control is left with nothing, a second one knows what the run put before, and a test changes nothing", async () => {
    const { port, held, asked } = pages();
    const { automation, id } = flow(put("2026-12", "Uno"), put(undefined, "Dos"));
    expect(codes(automation)).toEqual([]);
    const t = await go(automation, port, {}, true);
    expect(held.b_mes).toBe("2026-11");
    expect(t.steps[id("Uno")]?.pageSet).toMatchObject({ held: "2026-12", set: false });
    asked.length = 0;
    await go(automation, port);
    expect(asked).toMatchObject([
      { value: "2026-12", test: false },
      { value: null, mine: "2026-12" },
    ]);
    expect(asked[0]).not.toHaveProperty("mine");
    expect(asked[0]).not.toHaveProperty("read");
    // What it read there first goes with it: he may have changed it since.
    asked.length = 0;
    held.b_mes = "2026-08";
    await go(flow(["Leer", PAGE_READ_TYPE, { page: PAGE }], put("2026-12")).automation, port);
    expect(asked).toMatchObject([{ value: "2026-12", read: "2026-08" }]);
  });

  it("AU-134 · a value that is none of the control's fails the step and says why; one he changed meanwhile stays, and the run goes on", async () => {
    for (const [value, code, param] of [
      ["mal", "set.value", "value"],
      ["fuera", "set.outside", "value"],
      ["cerrado", "set.closed", "value"],
    ] as const) {
      const { port } = pages();
      const e = await go(flow(put(value)).automation, port);
      expect(e.state).toBe("failed");
      expect(e.error?.people).toEqual({ code, param });
    }
    const { port, held, shown } = pages();
    const { automation, id } = flow(put("suyo"), say("Listo"));
    const e = await go(automation, port);
    expect(e.state).toBe("done");
    expect(held.b_mes).toBe("2026-11");
    expect(e.steps[id("Poner")]?.pageSet).toMatchObject({ kept: true, set: false });
    expect(shown[0]).not.toHaveProperty("put");
  });

  it("AU-134 · a value from outside goes with its label, and with nothing to reach the pages it fails", async () => {
    const { port, asked } = pages();
    const outside = store([moves], { [moves.key]: ROWS }, ids(233), join(OWN, OUTSIDE));
    const { automation } = flow(
      ["Buscar", "collection", { collection: moves.key, [ACTION]: "find", limit: 1, where: [] }],
      put(cite(`$('Buscar').first().${amount}`)),
    );
    await go(automation, port, { collections: outside });
    expect(asked[0]?.external).toBe(true);
    const { controls: _c, ...without } = port;
    const e = await go(flow(put("x")).automation, without);
    expect(e.error?.people?.code).toBe("show.unavailable");
  });
});

describe("what a page may not start by itself without his word (F17)", () => {
  const none = { collectionNamed: () => undefined };
  it("AU-116 · reading, calculating and showing need no word; writing, the AI, telling and asking do", () => {
    const does = (...steps: Made[]) => doesAlone(flow(...steps).automation, none);
    expect(does(read, put("x"), say("x"), ["Sumar", "group", { by: [], measures: [] }])).toEqual(
      [],
    );
    const create: Made = ["Crear", "collection", { collection: moves.key, [ACTION]: "create" }];
    const find: Made = ["Buscar", "collection", { collection: moves.key, [ACTION]: "find" }];
    expect(does(find)).toEqual([]);
    // «Preguntar» leaves a proposal in his Bandeja: it is no less a write for asking.
    expect(does(create)).toEqual(["writes"]);
    expect(does(["Clasificar", "classify", {}])).toEqual(["ai"]);
    expect(does(["Agente", "agent", {}])).toEqual(["ai"]);
    expect(does(["Avisar", "notify", {}], create)).toEqual(["writes", "tells"]);
    expect(does(["Preguntar", "ask", {}])).toEqual(["tells"]);
    // What the other one does is its own: calling one always needs his word.
    expect(does(["Llamar", "call", {}])).toEqual(["writes", "ai", "tells"]);
    expect(does(["Esperar", "wait", {}], ["Tandas", "batch", {}])).toEqual([]);
    // What he is doing decides who may interrupt him (D-180): no block feeds from one that says it either.
    const says = flow([
      "Situación",
      "situationSet",
      { situation: "s_1", when: "began" },
    ]).automation;
    expect(doesAlone(says, none)).toEqual(["writes"]);
    expect(onlyReads(says, none)).toBe(false);
    // One it does not know may do anything.
    expect(does(["Nuevo", "loQueVenga", {}])).toEqual(["writes", "ai"]);
  });

  it("AU-116 · a step that is off does nothing, so it needs no word", () => {
    const { automation } = flow(["Avisar", "notify", {}]);
    const off = {
      ...automation,
      steps: automation.steps.map((s) =>
        s.type === "notify" ? { ...s, settings: { ...s.settings, off: true } } : s,
      ),
    } as Automation;
    expect(doesAlone(off, none)).toEqual([]);
  });
});
