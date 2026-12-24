// The triggers that hear his own data (docs/automatizaciones.md §5.9, phase F18: AU-113, AU-117): what each hears and
// gives, what validation refuses, and how a chain is counted. What starts them is the server's (changes.test.ts there).
import { describe, expect, it } from "vitest";
import { arrivingFields } from "./arriving.ts";
import { ids, sketch } from "./automation.test-util.ts";
import { CHANGE_LIMITS, fileKind, givenBeside, mayFollow, watchOf } from "./changes.ts";
import type { CollectionShape } from "./effects.ts";
import { run } from "./engine.ts";
import { deps, nothing, OWN } from "./run.test-util.ts";
import { validate } from "./validate.ts";

const next = ids(88);
const TITLE = next("f");
const AMOUNT = next("f");
const DOC = next("f");
const expenses: CollectionShape = {
  key: "gasto",
  fields: [
    { key: TITLE, type: "text" },
    { key: AMOUNT, type: "number" },
  ],
};
const papers: CollectionShape = {
  key: "papel",
  fields: [
    { key: TITLE, type: "text" },
    { key: DOC, type: "file" },
  ],
};
const shapes = [expenses, papers];
const collection = (key: string) => shapes.find((s) => s.key === key);
type Params = Parameters<ReturnType<typeof sketch>["step"]>[2];
const only = (type: string, params: Params) => sketch(88).step("Cambia", type, params).build();
const step = (type: string, params: Params) => only(type, params).steps[0] as never;
const problems = (type: string, params: Params) =>
  validate(only(type, params), { collection }).map((p) => `${p.code}:${p.param}`);

describe("«Cuando cambia una colección» (AU-113)", () => {
  it("AU-113 · born, it hears new rows; it gives the row and what happened, and what a field held before with «Se modifica»", () => {
    expect(watchOf(step("change", {}))).toBeNull();
    expect(watchOf(step("change", { collection: "gasto" }))).toMatchObject({
      collection: "gasto",
      on: ["created"],
      fields: [],
      where: [],
    });
    const given = (params: Params) => [
      ...givenBeside(step("change", { collection: "gasto", ...params }), expenses).keys(),
    ];
    expect(given({})).toEqual(["_change"]);
    expect(given({ on: ["updated"] })).toEqual([
      "_change",
      `_before_${TITLE}`,
      `_before_${AMOUNT}`,
    ]);
    const amount = { on: ["created", "updated"], fields: [{ field: AMOUNT }] };
    expect(given(amount)).toEqual(["_change", `_before_${AMOUNT}`]);
    const a = sketch(88)
      .step("Cambia", "change", { collection: "gasto", ...amount })
      .step("Filtrar", "filter")
      .arrow("Cambia", "Filtrar");
    const at = arrivingFields(a.build(), collection)(a.id("Filtrar"), "main");
    expect([...(at ?? []).keys()]).toEqual([TITLE, AMOUNT, "_change", `_before_${AMOUNT}`]);
  });
  it("AU-113 · its conditions take fixed values, a field is looked at once, and what it hears is something", () => {
    const where = (value: unknown) => ({
      collection: "gasto",
      where: [{ field: AMOUNT, op: "gt", value }] as never,
    });
    expect(problems("change", where(100))).toEqual([]);
    expect(problems("change", where({ expr: "{{ $json.x }}" }))).toContain(
      "param.shape:where.0.value",
    );
    const twice = [{ field: AMOUNT }, { field: AMOUNT }];
    expect(problems("change", { collection: "gasto", on: ["updated"], fields: twice })).toEqual([
      "param.value:fields.1.field",
    ]);
    expect(problems("change", { collection: "gasto", on: [] })).not.toEqual([]);
    expect(problems("change", {})).toEqual(["param.required:collection"]);
    expect(problems("change", { collection: "otra" })).toEqual(["collection.unknown:collection"]);
  });
  it("AU-113 · a chain has three automations at most, and none of them twice", () => {
    expect(CHANGE_LIMITS.links).toBe(3);
    expect(mayFollow([], "a")).toBe(true);
    expect(mayFollow(["a", "b"], "c")).toBe(true);
    expect(mayFollow(["a", "b"], "a")).toBe(false);
    expect(mayFollow(["a", "b", "c"], "d")).toBe(false);
  });
  it("AU-113 AU-04 · its row keeps its origin, so a later step changes it with no search", async () => {
    const a = only("change", { collection: "gasto" });
    const origin = { collection: "gasto", id: next("o"), version: 3 };
    const e = await run(
      {
        automation: a,
        trigger: a.steps[0]?.id as string,
        fields: { json: { [AMOUNT]: 12, _change: "created" }, label: OWN, origin },
        test: false,
        startedBy: "change",
      },
      deps({ collections: { ...nothing, shape: collection } }),
    );
    const out = e.steps[a.steps[0]?.id as string]?.out.main;
    expect(out).toEqual([
      expect.objectContaining({ origin, json: { [AMOUNT]: 12, _change: "created" } }),
    ]);
  });
});

describe("«Al subir un archivo» (AU-117)", () => {
  it("AU-117 · a collection with a field of files, and the kind of each by its type or its name", () => {
    expect(problems("upload", { collection: "papel" })).toEqual([]);
    expect(problems("upload", { collection: "gasto" })).toEqual(["collection.noFile:collection"]);
    expect(watchOf(step("upload", { collection: "papel" }))?.kind).toBeNull();
    expect(watchOf(step("upload", { collection: "papel", kind: "pdf" }))?.kind).toBe("pdf");
    expect([...givenBeside(step("upload", { collection: "papel" }), papers).keys()]).toEqual([
      "_kind",
      "_text",
    ]);
    for (const [mime, name, kind] of [
      ["application/pdf", "", "pdf"],
      ["application/octet-stream", "recibo.PDF", "pdf"],
      ["image/png", "foto", "image"],
      ["text/csv", "", "sheet"],
      ["application/octet-stream", "cuentas.xlsx", "sheet"],
      ["text/plain", "", "text"],
      ["application/zip", "copia.zip", "other"],
    ] as const)
      expect(fileKind(mime, name), `${mime} ${name}`).toBe(kind);
  });
});
