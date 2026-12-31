// A package's file (docs/automatizaciones.md AU-145): what a part names and how it is written for another account. What an
// account does with it is the server's test (apps/server/src/automations/packages.test.ts).
import { cpu, TIMED, under } from "@boni/pace";
import { SYS } from "@boni/views";
import { describe, expect, it } from "vitest";
import { AGENT_PARAMS, SAVED_TOOL } from "./agent.ts";
import { AGENT_TYPE, CODE_TYPE } from "./code.ts";
import { type Automation, FORMAT, type Step } from "./format.ts";
import {
  type AutomationPackage,
  type CollectionThere,
  PACKAGE_LIMITS,
  type PackageCollection,
  parsePackage,
  rewritten,
  withoutIds,
} from "./packages.ts";

const ID = (letter: string, end: string) => `${letter}_${end.padStart(26, "0")}`;
const collection = (id: string, key: string, name: string): PackageCollection => ({
  id,
  key,
  name,
  fields: [
    { id: "f_titulo", key: "titulo", name: "Título", type: "text" },
    {
      id: "f_estado",
      key: "estado",
      name: "Estado",
      type: "select",
      options: [{ id: "o_si", name: "Sí" }],
    },
  ],
  titleField: "f_titulo",
  sensitivity: "personal",
});
const step = (
  name: string,
  type: string,
  params: Step["params"],
  more: Partial<Step> = {},
): Step => ({
  id: `s_${name.toLowerCase()}`,
  name,
  type,
  params,
  ...more,
});
const doc = (steps: Step[]): Automation => ({
  format: FORMAT,
  id: ID("a", "1"),
  version: 0,
  name: "Ejemplo",
  steps,
  arrows: [],
  settings: {},
});
const pkg = (over: Partial<AutomationPackage> = {}): AutomationPackage => ({
  boni: "package",
  format: 2,
  name: "Ejemplo",
  about: "",
  automations: [],
  collections: [collection("t_a", "a", "Ana"), collection("t_b", "b", "Bea")],
  functions: [],
  pages: [],
  views: [],
  ...over,
});
const there = (names: [string, string][], ids: Record<string, Record<string, string>> = {}) => ({
  collections: new Map(
    names.map(([from, to]): [string, CollectionThere] => {
      const id = `t_${from}`;
      const key = to.toLowerCase();
      return [id, { id, key, name: to, ids: new Map(Object.entries(ids[from] ?? {})) }];
    }),
  ),
  functions: new Map([
    ["uno", "dos"],
    ["dos", "tres"],
  ]),
  ids: new Map<string, string>(),
});

describe("AU-145: a package written for another account", () => {
  it("AU-145: names that change into each other are changed at once, in code, in expressions and in an «Agente»'s tools, and a text or a comment stays", () => {
    const source =
      "// Ana y uno\nreturn $col('Ana').find().concat($col('Bea').find(), $fn('uno'), $fn('dos', {}));";
    const p = pkg({
      automations: [
        {
          doc: doc([
            step("Código", CODE_TYPE, { source }),
            step("Texto", "notify", { text: { expr: "uno: {{ $fn('uno') }} y {{ $fn('dos') }}" } }),
            step("Agente", AGENT_TYPE, {
              [AGENT_PARAMS.tools]: [
                { name: "uno", inputs: [], code: "return 1;", [SAVED_TOOL]: true },
              ],
            }),
          ]),
          places: [],
        },
      ],
    });
    const [code, text, agent] = rewritten(
      p,
      there([
        ["a", "Bea"],
        ["b", "Ana"],
      ]),
    ).automations.flatMap((a) => a.doc.steps) as [Step, Step, Step];
    expect(code.params.source).toBe(
      "// Ana y uno\nreturn $col('Bea').find().concat($col('Ana').find(), $fn('dos'), $fn('tres', {}));",
    );
    expect(text.params.text).toEqual({ expr: "uno: {{ $fn('dos') }} y {{ $fn('tres') }}" });
    expect(agent.params[AGENT_PARAMS.tools]).toMatchObject([{ name: "dos" }]);
  });

  it("AU-145: an option two collections share is changed only in the steps that name the collection it changes in", () => {
    const search = (key: string) =>
      step(key, "collection", {
        collection: key,
        action: "find",
        where: [{ field: "estado", op: "is", value: "o_si" }],
      });
    const p = pkg({ automations: [{ doc: doc([search("a"), search("b")]), places: [] }] });
    const steps = rewritten(
      p,
      there(
        [
          ["a", "Ana"],
          ["b", "Bea"],
        ],
        { a: { o_si: "o_yes" } },
      ),
    ).automations[0]?.doc.steps;
    expect(steps?.map((s) => [s.params.collection, (s.params.where as never[])[0]])).toEqual([
      ["ana", { field: "estado", op: "is", value: "o_yes" }],
      ["bea", { field: "estado", op: "is", value: "o_si" }],
    ]);
  });

  it("AU-145: the ids of what does not go are taken out wherever they are written, a mention left as its title", () => {
    const [row, page] = [ID("e", "7"), ID("e", "8")];
    const got = withoutIds(
      {
        a: row,
        b: `x = '${row}';`,
        c: `ve a [Plan|10](boni:${row}) o [Casa](boni:${page})`,
        d: "e_corto",
      },
      new Set([page]),
    );
    expect(got).toEqual({
      gone: 3,
      value: { a: "", b: "x = '';", c: `ve a Plan o [Casa](boni:${page})`, d: "e_corto" },
    });
  });

  it("AU-145: its shape is closed: a relation to no collection of it, two of one name or an unknown key is no package", () => {
    const why = (over: Partial<AutomationPackage>) => {
      const r = parsePackage(JSON.stringify(pkg(over)));
      return "pkg" in r ? "read" : r;
    };
    const one = collection("t_a", "a", "Ana");
    const lost = { id: "f_r", key: "r", name: "R", type: "relation" as const };
    expect(why({})).toBe("read");
    expect(why({ collections: [one, collection("t_b", "b", "ana")] })).toMatchObject({
      why: "broken",
      where: "collections",
    });
    expect(
      why({
        collections: [
          {
            ...one,
            fields: [...one.fields, { ...lost, relation: { target: "t_z", many: false } }],
          },
        ],
      }),
    ).toEqual({ why: "broken", where: "collections" });
    expect(why({ collections: [{ ...one, rows: [] } as never] })).toEqual({
      why: "broken",
      where: "collections.0",
    });
    expect(why({ collections: [{ ...one, titleField: "f_estado" }] })).toMatchObject({
      why: "broken",
    });
  });
});

describe("AU-145 · D-91 · a hostile file", () => {
  const why = (over: Partial<AutomationPackage>) => {
    const r = parsePackage(JSON.stringify(pkg(over)));
    return "pkg" in r ? "read" : "where" in r ? r.where : r.why;
  };
  const found = (steps: Step[]) => why({ automations: [{ doc: doc(steps), places: [] }] });
  const page = (blocks: object[], more: object = {}) =>
    why({
      pages: [
        { id: ID("e", "1"), title: "P", icon: "", spec: { version: 1, blocks, ...more } as never },
      ],
    });

  it("AU-145 · D-91 · names no collection and no automation that is not in it, in a step, a connection, a function or a page", () => {
    const find = (collection: string) =>
      step("Buscar", "collection", { collection, action: "find", where: [] });
    expect(found([find("a")])).toBe("read");
    // Still to choose, as a step just added.
    expect(found([find("")])).toBe("read");
    expect(found([find("gasto")])).toBe("automations.0");
    const joined = { collection: "gasto", read: {}, create: false, update: false, remove: false };
    const code = step(
      "Código",
      CODE_TYPE,
      { source: "return [];" },
      { connections: [joined as never] },
    );
    expect(found([code])).toBe("automations.0");
    expect(found([step("Llamar", "call", { automation: ID("a", "1") })])).toBe("read");
    expect(found([step("Llamar", "call", { automation: "leer-correo" })])).toBe("automations.0");
    const reads = (name: string) =>
      why({
        functions: [
          {
            name: "lee",
            inputs: [],
            code: `return $col('${name}').find({});`,
            about: "",
            tests: [],
          },
        ],
      });
    expect(reads("Ana")).toBe("read");
    expect(reads("Gasto")).toBe("functions.0");

    const table = (source: string, also?: string[]) => ({
      id: "b1",
      type: "database",
      source,
      view: { layout: "calendar", ...(also ? { also } : {}) },
    });
    expect(page([table("t_a", ["t_b"])])).toBe("read");
    // Boni's own records are in every account.
    expect(page([table(SYS.runs.id)])).toBe("read");
    expect(page([table("t_gasto")])).toBe("pages.0");
    expect(page([table("t_a", ["t_gasto"])])).toBe("pages.0");
    const count = { id: "n1", type: "number", measure: "count", period: "all" };
    expect(page([{ ...count, collection: "t_a" }])).toBe("read");
    expect(page([{ ...count, collection: "t_gasto" }])).toBe("pages.0");
    const flow = "leer-correo";
    expect(page([{ ...count, collection: "t_a", feed: { flow } }])).toBe("pages.0");
    expect(page([{ id: "c1", type: "chat", flow }])).toBe("pages.0");
    expect(page([{ id: "a1", type: "action", label: "Ver", does: "flow", flow }])).toBe("pages.0");
    expect(page([], { onOpen: { flow } })).toBe("pages.0");
  });

  it("AU-145 · D-91 · passes for nothing of Boni's nor of the language: a system collection, a template page, «constructor», two steps with one id", () => {
    const one = collection("t_a", "a", "Ana");
    const [title, state] = one.fields as [(typeof one.fields)[0], (typeof one.fields)[0]];
    expect(why({ collections: [{ ...one, id: SYS.runs.id }] })).toBe("collections.0");
    expect(why({ collections: [{ ...one, id: "constructor" }] })).toBe("collections.0");
    const fields = [title, { ...state, options: [{ id: "__proto__", name: "X" }] }];
    expect(why({ collections: [{ ...one, fields }] })).toBe("collections.0");
    expect(page([], { template: "registro" })).toBe("pages.0");
    const same = step("Uno", "limit", { count: 1 });
    expect(found([same, { ...same, name: "Otro" }])).toBe("automations.0");
  });

  it("AU-145 · D-91 · no name holds a control or turns the text around, and a line break in what it is for is read", () => {
    expect(why({ name: "Gastos\u202esotsaG" })).toBe("name");
    expect(why({ collections: [collection("t_a", "a", "\u00010")] })).toBe("collections.0");
    expect(why({ about: "Una línea\ny otra" })).toBe("read");
  });

  it("AU-145 · one that nests without end is refused, before anything goes down into it", () => {
    const text = JSON.stringify(
      pkg({ automations: [{ doc: doc([step("Uno", "limit", { count: 7777 })]), places: [] }] }),
    );
    for (const n of [200, 2500, 100_000])
      expect(parsePackage(text.replace("7777", () => "[".repeat(n) + "]".repeat(n)))).toEqual({
        why: "broken",
        where: "package",
      });
  });

  it("AU-145 · D-91 · a citation written with an escape is changed as any other, so it never stays on one of his", () => {
    const source = "return $c\\u006fl('Ana').find();";
    const p = pkg({
      automations: [{ doc: doc([step("Código", CODE_TYPE, { source })]), places: [] }],
    });
    const [a] = rewritten(p, there([["a", "Ana (2)"]])).automations;
    expect(a?.doc.steps[0]?.params.source).toBe("return $c\\u006fl('Ana (2)').find();");
  });

  it(
    "AU-145 · the largest file whose every collection changes its name is written in a few seconds: its code is read once, not once per name",
    TIMED,
    () => {
      const names = Array.from({ length: PACKAGE_LIMITS.collections }, (_, i): [string, string] => [
        `n${i}`,
        `Otra ${i}`,
      ]);
      const p = pkg({
        collections: names.map(([key]) => collection(`t_${key}`, key, `N${key}`)),
        automations: Array.from({ length: 5 }, (_, a) => ({
          doc: {
            ...doc(
              Array.from({ length: 9 }, (_, i) =>
                step(`C${i}`, CODE_TYPE, { source: "$col('Nn1');".repeat(1_600) }),
              ),
            ),
            id: ID("a", String(a)),
          },
          places: [],
        })),
      });
      const t = cpu();
      const read = parsePackage(JSON.stringify(p));
      expect("pkg" in read).toBe(true);
      const code = rewritten(p, there(names)).automations[4]?.doc.steps[8]?.params.source;
      under(cpu() - t, 6000, "cpu", "a package of 1 MB with 50 names changed");
      expect(code).toBe("$col('Otra 1');".repeat(1_600));
    },
  );
});
