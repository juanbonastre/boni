// A package's file (docs/automatizaciones.md AU-145): what a part names and how it is written for another account. What an
// account does with it is the server's test (apps/server/src/automations/packages.test.ts).
import { describe, expect, it } from "vitest";
import { AGENT_PARAMS, SAVED_TOOL } from "./agent.ts";
import { AGENT_TYPE, CODE_TYPE } from "./code.ts";
import { type Automation, FORMAT, type Step } from "./format.ts";
import {
  type AutomationPackage,
  type CollectionThere,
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
  format: 1,
  name: "Ejemplo",
  about: "",
  automations: [],
  collections: [collection("t_a", "a", "Ana"), collection("t_b", "b", "Bea")],
  functions: [],
  pages: [],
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
