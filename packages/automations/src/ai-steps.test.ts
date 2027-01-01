// The four reader steps in the engine (docs/automatizaciones.md §5.6 and §6, phase F15): «Extraer datos»,
// «Clasificar», «Resumir» and «Escribir texto», and what never reaches a model (AU-57, AU-166).
//
// The engine runs them with a scripted reader behind the port it receives (`RunDeps.ai`): no model is called and no
// provider is imported (A-02). Rows are shaped like the user's: generated keys and ids, a text, a number and an
// option, from a store per test, and 3,000 of them where the batches are timed (A-15).
import { type Label, label } from "@boni/entities";
import { clock as now, TIMED, under } from "@boni/pace";
import { describe, expect, it } from "vitest";
import {
  AI_RETRY,
  type AiPort,
  LIST_SUMMARY_CHARS,
  LIST_SUMMARY_ITEMS,
  READER_BATCH,
  READER_TEXT_CHARS,
  type ReaderCall,
  type ReaderReply,
  readRows,
} from "./ai.ts";
import { collection, ids, knowing, sketch } from "./automation.test-util.ts";
import { actionOf, paramsOf, specOf } from "./catalogue.ts";
import { newConnection } from "./connections.ts";
import type { CollectionShape } from "./effects.ts";
import { type Execution, type RunDeps, run } from "./engine.ts";
import { resolve } from "./expression.ts";
import { ACTION, type Automation, type Step } from "./format.ts";
import { NOTIFY_LIMITS } from "./people.ts";
import type { Row } from "./rows.ts";
import { clock, deps, OUTSIDE, OWN, store } from "./run.test-util.ts";
import { validate } from "./validate.ts";

const next = ids(157);
/** Shaped like his: generated keys; a text (a mail's body, say), a number and an option. */
const notes = collection(next, ["text", "number", "select"]);
const [body, amount, kind] = notes.fields.map((f) => f.key) as [string, string, string];
/** Another collection, whose AI access is `opaque`: every value read from it carries `noModel` (AU-166). */
const hidden = collection(next, ["text", "number"]);
const [secret] = hidden.fields.map((f) => f.key) as [string];
const PRIVATE: Label = {
  ...label("own", "personal", [{ kind: "vault", id: "e_ejemplo" }]),
  noModel: true,
};

const ROWS = (n: number, text = (i: number) => `texto de ejemplo ${i}`) =>
  Array.from({ length: n }, (_, i) => ({
    [body]: text(i),
    [amount]: i,
    [kind]: i % 2 ? "abierta" : "cerrada",
  }));

/** A scripted reader: answers what `answer` says for each call, and keeps every call it was asked. */
function scripted(
  answer: (call: ReaderCall, n: number) => ReaderReply = valid,
): AiPort & { calls: ReaderCall[] } {
  const calls: ReaderCall[] = [];
  return {
    calls,
    async read(call) {
      calls.push(structuredClone(call));
      return answer(call, calls.length);
    },
  };
}
const MODEL = "modelo-de-ejemplo";
/** The choices of a list as a model gives them: each with the number of its text. */
const numbered = (choices: readonly unknown[]) =>
  choices.map((choice, i) => ({ n: i + 1, choice }));
/** An answer of the right shape for any reader: the first option, a line, a text, every field empty. */
function valid(call: ReaderCall): ReaderReply {
  const first = call.options?.[0] ?? null;
  switch (call.reader) {
    case "label_each":
      return { answer: { choices: numbered(call.texts.map(() => first)) }, model: MODEL };
    case "classify":
      return { answer: { choice: first }, model: MODEL };
    case "summarize_each":
      return { answer: { items: call.texts.map((t) => ({ line: t.slice(0, 20) })) }, model: MODEL };
    case "summarize_list":
      return {
        answer: {
          lines: Array.from({ length: call.items ?? 0 }, (_, i) => ({ n: i + 1, text: `${i}` })),
        },
        model: MODEL,
      };
    case "summarize":
    case "rewrite":
      return { answer: { text: "un texto escrito" }, model: MODEL };
    case "fill":
      return {
        answer: Object.fromEntries((call.fields ?? []).map((f) => [f.key, null])),
        model: MODEL,
      };
  }
}

const cite = (key: string) => ({ expr: `{{ $json.${key} }}` });
const OPTIONS = ["factura", "aviso", "otro"];

/** «Inicio» → «Buscar» (every row of a collection) → the reader. */
function reading(
  type: string,
  params: Record<string, unknown>,
  settings?: Step["settings"],
  from: CollectionShape = notes,
): { automation: Automation; reader: string } {
  const s = sketch(158)
    .step("Inicio", "manual")
    .step("Buscar", "collection", { collection: from.key, [ACTION]: "find", limit: 5000 })
    .step("Leer", type, params as Step["params"], settings)
    .arrow("Inicio", "Buscar")
    .arrow("Buscar", "Leer");
  return { automation: s.build(), reader: s.id("Leer") };
}

const go = (automation: Automation, over: Partial<RunDeps>): Promise<Execution> =>
  run(
    {
      automation,
      trigger: automation.steps[0]?.id as string,
      fields: { json: {}, label: OWN },
      test: false,
    },
    deps(over),
  );

const db = (n: number, of: Label = OWN, text?: (i: number) => string) =>
  store([notes], { [notes.key]: ROWS(n, text) }, ids(159), of);

describe("the reader steps (F15)", () => {
  it("AU-57 · each of the four shows its parameters and no more, takes no connection, and uses the reader role", async () => {
    const shown = (type: string) =>
      paramsOf({ id: "s_x", name: "x", type, params: {} })
        .filter((p) => p.place === "shown")
        .map((p) => p.key);
    // The table of AU-57: «Texto», what each needs, «Modelo»; «Largo» of «Resumir» behind «Añadir opción».
    expect(shown("extract")).toEqual(["text", "fields", "model"]);
    expect(shown("classify")).toEqual(["text", "options", "model"]);
    expect(shown("summarize")).toEqual(["text", "model"]);
    expect(shown("write")).toEqual(["instructions", "text", "model"]);
    expect(
      paramsOf({ id: "s_x", name: "x", type: "summarize", params: {} }).map((p) => p.key),
    ).toEqual(["text", "model", "length", "retries"]);
    for (const type of ["extract", "classify", "summarize", "write"]) {
      const action = actionOf({ id: "s_x", name: "x", type, params: {} });
      // Row by row, each row out paired to its own, nothing read or written in a collection.
      expect(action).toMatchObject({ effect: "none", mode: "perRow", pairs: true });
      expect(specOf(type)?.category).toBe("ai");
    }

    const { automation, reader } = reading("classify", { text: cite(body), options: OPTIONS });
    // A type only where a model can be called (`ai`), as «Código» only with a box.
    expect(validate(automation, knowing(notes)).map((p) => p.code)).toEqual(["step.unknownType"]);
    expect(validate(automation, { ...knowing(notes), ai: true })).toEqual([]);
    // No connection (AU-46): a reader does not read or write a collection.
    const joined = structuredClone(automation);
    const step = joined.steps.find((x) => x.id === reader) as Step;
    step.connections = [newConnection(notes.key)];
    expect(
      validate(joined, { ...knowing(notes), ai: true }).some(
        (p) => p.step === reader && p.code.startsWith("connection."),
      ),
    ).toBe(true);
    // Something that is not a parameter of the step does not validate: no keys, temperature or tokens.
    const extra = structuredClone(automation);
    (extra.steps.find((x) => x.id === reader) as Step).params.temperature = 0.2;
    expect(validate(extra, { ...knowing(notes), ai: true }).map((p) => p.code)).toEqual([
      "param.unknown",
    ]);
    // «Extraer datos» takes at most 12 fields.
    const fields = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ key: `campo${i}`, type: "text", line: "" }));
    const many = reading("extract", { text: cite(body), fields: fields(13) });
    expect(validate(many.automation, { ...knowing(notes), ai: true }).map((p) => p.param)).toEqual([
      "fields",
    ]);

    // Every call spends the use «Lector» with the step's «Modelo» or «El de la cuenta» (null), and the record says
    // which model answered.
    for (const [type, params] of [
      ["extract", { text: cite(body), fields: fields(2), model: "openrouter:lector-b" }],
      ["classify", { text: cite(body), options: OPTIONS }],
      ["summarize", { text: cite(body) }],
      ["write", { instructions: "Escribe una línea amable", text: cite(body) }],
    ] as const) {
      const ai = scripted();
      const r = reading(type, params);
      const e = await go(r.automation, { collections: db(3), ai });
      expect(e.state).toBe("done");
      expect(ai.calls.length).toBeGreaterThan(0);
      for (const c of ai.calls) {
        expect(c.use).toBe("reader");
        expect(c.model).toBe(type === "extract" ? "openrouter:lector-b" : null);
      }
      expect(e.steps[r.reader]?.ai).toMatchObject({
        calls: ai.calls.length,
        models: [MODEL],
        cut: 0,
      });
    }
  });

  it("AU-54 · a call that another model answered, because the step's was refused by its provider (A-54), leaves in its record which one and why, once however many rows", async () => {
    const other = { of: "lector-a", why: "no-credit" };
    // The first row by the step's own model, the rest by the other: the account ran out halfway.
    const ai = scripted((call, n) =>
      n === 1 ? valid(call) : { ...valid(call), model: "lector-b", instead: other },
    );
    const r = reading("extract", {
      text: cite(body),
      fields: [{ key: "campo", type: "text", line: "" }],
    });
    const e = await go(r.automation, { collections: db(3), ai });
    expect(e.state).toBe("done");
    expect(e.steps[r.reader]?.ai).toMatchObject({
      calls: ai.calls.length,
      models: [MODEL, "lector-b"],
      instead: [{ model: "lector-b", ...other }],
    });
    expect(ai.calls.length).toBeGreaterThan(2);
  });

  it("AU-57 · a reader's output carries its input's label: what comes out of a text from outside is from outside", async () => {
    const { automation, reader } = reading("classify", { text: cite(body), options: OPTIONS });
    const outside = await go(automation, { collections: db(4, OUTSIDE), ai: scripted() });
    const rows = outside.steps[reader]?.out.main as Row[];
    expect(rows.map((r) => r.json.clase)).toEqual(["factura", "factura", "factura", "factura"]);
    for (const r of rows) {
      const own = r.fields?.clase;
      // From outside, as its text, and written by a model: derived, never a destination (P14).
      expect(own?.label.integrity).toBe("external");
      expect(own?.label.sources).toEqual(
        expect.arrayContaining([
          ...OUTSIDE.sources,
          { kind: "model", id: `${automation.id}:${reader}` },
        ]),
      );
      expect(own?.derived).toBe(true);
      // The rest of the row is as it came in.
      expect(r.label).toBe(OUTSIDE);
      expect(r.json[amount]).toBeTypeOf("number");
    }
    // A text of his own gives what a model wrote: never more than `model`, so it is never his own.
    const own = await go(automation, { collections: db(2, OWN), ai: scripted() });
    for (const r of (own.steps[reader]?.out.main ?? []) as Row[])
      expect(r.fields?.clase?.label.integrity).toBe("model");
  });

  it("AU-57 · a reader receives its text and its options only, never the user's own data next to a text from outside", async () => {
    const ai = scripted();
    // The options are an expression over the row: each row's list goes with its text, and nothing else of the row.
    const { automation } = reading("classify", {
      text: cite(body),
      options: { expr: `{{ $json.${kind} }}` },
    });
    // An expression that is not a list fails its row (`ai.params`); a list per row: written as one.
    const listed = structuredClone(automation);
    (listed.steps[2] as Step).params.options = [{ expr: `{{ $json.${kind} }}` }, "otro"];
    const e = await go(listed, { collections: db(4, OUTSIDE), ai });
    expect(e.state).toBe("done");
    const keys = new Set(ai.calls.flatMap((c) => Object.keys(c)));
    expect([...keys].sort()).toEqual(["model", "now", "options", "reader", "texts", "use", "zone"]);
    // Grouped by what goes with them: the rows with the same options share a call, in their order.
    expect(ai.calls.map((c) => [c.options, c.texts])).toEqual([
      [
        ["cerrada", "otro"],
        ["texto de ejemplo 0", "texto de ejemplo 2"],
      ],
      [
        ["abierta", "otro"],
        ["texto de ejemplo 1", "texto de ejemplo 3"],
      ],
    ]);
    // No number, no other field, no id of a saved row: what is sent is a closed list (`ReaderCall`).
    const sent = JSON.stringify(ai.calls);
    for (const r of db(4).rows(notes.key)) expect(sent).not.toContain(r.origin.id);
    expect(sent).not.toContain(amount);

    const bad = await go(automation, {
      collections: db(2),
      ai: scripted(),
    });
    expect(bad.state).toBe("failed");
    expect(bad.error).toMatchObject({
      failure: { code: "other", param: "options" },
      ai: { code: "ai.params", detail: { why: "options" } },
    });
  });

  it("AU-57 · 120 rows go to a list reader in batches of 50, and a text over 4,000 characters is cut and the output says so", async () => {
    const ai = scripted();
    const long = "a".repeat(READER_TEXT_CHARS + 900);
    const { automation, reader } = reading("summarize", { text: cite(body) });
    const e = await go(automation, {
      collections: db(120, OWN, (i) => (i === 7 ? long : `texto ${i}`)),
      ai,
    });
    expect(e.state).toBe("done");
    expect(ai.calls.map((c) => [c.reader, c.texts.length])).toEqual([
      ["summarize_each", 50],
      ["summarize_each", 50],
      ["summarize_each", 20],
    ]);
    expect(ai.calls[0]?.texts[7]).toHaveLength(READER_TEXT_CHARS);
    expect(e.steps[reader]?.ai).toMatchObject({ calls: 3, cut: 1, models: [MODEL] });
    expect(e.steps[reader]?.out.main).toHaveLength(120);
    expect(e.steps[reader]?.out.main?.[1]?.json.resumen).toBe("texto 1");
    // «Largo» medio or largo: one text per call (`summarize`), saying the length.
    const one = scripted();
    const medium = reading("summarize", { text: cite(body), length: "medium" });
    await go(medium.automation, { collections: db(3), ai: one });
    expect(one.calls.map((c) => [c.reader, c.texts.length, c.length])).toEqual([
      ["summarize", 1, "medium"],
      ["summarize", 1, "medium"],
      ["summarize", 1, "medium"],
    ]);
    // An empty text gives an empty field with no call.
    const none = scripted();
    const empty = await go(reading("summarize", { text: cite(body) }).automation, {
      collections: db(3, OWN, () => "  "),
      ai: none,
    });
    expect(none.calls).toEqual([]);
    expect(empty.steps[reader]?.out.main?.map((r) => r.json.resumen)).toEqual([null, null, null]);
  });

  it("AU-57 · a list too long for one call is read by whole items, the first ones, without their empty fields; the summary starts by saying how many of how many, also when it was asked again with half (task 362)", async () => {
    const summed = async (
      n: number,
      long: number,
      port: ReturnType<typeof scripted>,
      length = "medium",
      locale = "es",
    ) => {
      const lista = ROWS(n, (i) => `${i} ${"a".repeat(long)}`).map((r) => ({ ...r, [kind]: null }));
      const row: Row = { json: { lista }, label: OWN, path: null, parent: null };
      const { automation } = reading("summarize", { text: cite("lista"), length });
      const got = await readRows({
        step: automation.steps[2] as Step,
        rows: [row],
        scope: (current) => ({ current, literal: OWN, row: () => row }),
        resolve,
        port,
        modelCall: () => {},
        now: () => 0,
        zone: "Europe/Madrid",
        locale,
        model: OWN,
      });
      const one = got.outcomes[0];
      if (!one || "fault" in one) throw one?.fault ?? new Error("nothing read");
      return { said: one.values.resumen, cut: got.record.cut };
    };
    const line = (_: ReaderCall): ReaderReply => ({ answer: { text: "Hay" }, model: MODEL });
    const read = (ai: ReturnType<typeof scripted>, i = 0) =>
      JSON.parse(ai.calls[i]?.texts[0] ?? "") as Record<string, unknown>[];
    // 70 rows shaped like his tasks: what goes is a list that can be read, of the first ones, and no empty field.
    const ai = scripted(line);
    const got = await summed(70, 100, ai);
    const first = read(ai);
    expect(first.length).toBeGreaterThan(10);
    expect(first.length).toBeLessThan(70);
    expect(first.map((r) => r[amount])).toEqual(first.map((_, i) => i));
    expect(first[0]).not.toHaveProperty(kind);
    expect([...(ai.calls[0]?.texts[0] ?? "")].length).toBeLessThanOrEqual(READER_TEXT_CHARS);
    expect(got).toEqual({ said: `Solo los ${first.length} primeros de 70. Hay`, cut: 1 });
    expect((await summed(70, 100, scripted(line), "medium", "en")).said).toMatch(
      /^Only the first /,
    );
    // One that fits says nothing and goes as it is, empty fields and all.
    const small = scripted(line);
    expect(await summed(3, 10, small, "medium")).toEqual({ said: "Hay", cut: 0 });
    expect(read(small)[0]).toHaveProperty(kind, null);
    // Items that do not fit one by one: the first is cut as any text, and counted.
    const huge = scripted(line);
    const alone = await summed(2, 5000, huge);
    expect(alone).toEqual({ said: "Solo el primero de 2. Hay", cut: 1 });
    expect(huge.calls[0]?.texts[0]).toHaveLength(READER_TEXT_CHARS);
    expect(await summed(1, 5000, scripted(line))).toEqual({ said: "Hay", cut: 1 });
    // Asked again, a list is halved here by whole items, and what is said is what was read then.
    const twice = scripted((c, n) => (n === 1 ? { answer: { text: 7 }, model: MODEL } : line(c)));
    expect((await summed(5, 10, twice, "long")).said).toBe("Solo los 3 primeros de 5. Hay");
    expect(read(twice, 1)).toHaveLength(3);
    expect(twice.calls[1]?.again).toMatchObject({ short: [0] });
  });

  it("D-189 · «Resumir», short, over a list says its items one by one and, when not all fit, how many of how many, which code counts; too long is never a failure (task 433)", async () => {
    const summed = async (
      lista: Row["json"][string],
      port: ReturnType<typeof scripted>,
      locale = "es",
    ) => {
      const row: Row = { json: { lista }, label: OWN, path: null, parent: null };
      const { automation } = reading("summarize", { text: cite("lista") });
      const got = await readRows({
        step: automation.steps[2] as Step,
        rows: [row],
        scope: (current) => ({ current, literal: OWN, row: () => row }),
        resolve,
        port,
        modelCall: () => {},
        now: () => 0,
        zone: "Europe/Madrid",
        locale,
        model: OWN,
      });
      const one = got.outcomes[0];
      return one && "values" in one ? one.values.resumen : one?.fault.ai;
    };
    const list = (n: number) => Array.from({ length: n }, (_, i) => ({ titulo: `Tarea ${i + 1}` }));
    /** Each item as `say` has it, out of order, as a model may give them. */
    const said = (say: (n: number) => string, skip = 0) =>
      scripted((c) => ({
        answer: {
          lines: Array.from({ length: c.items ?? 0 }, (_, i) => ({ n: i + 1, text: say(i + 1) }))
            .filter((l) => l.n !== skip)
            .reverse(),
        },
        model: MODEL,
      }));
    // Few: all of them, in the list's order, and nothing more is said.
    const few = said((n) => `Tarea ${n}.`);
    expect(await summed(list(3), few)).toBe("Tarea 1; Tarea 2; Tarea 3.");
    expect(few.calls).toMatchObject([{ reader: "summarize_list", items: 3, json: [0] }]);
    // One the model left out is counted as left out.
    expect(
      await summed(
        list(3),
        said((n) => `Tarea ${n}`, 2),
      ),
    ).toBe("Solo 2 de 3: Tarea 1; Tarea 3.");
    // Many: no more are read than could be said, what does not fit is counted, and a notice shows it whole.
    const many = said((n) => `Tarea número ${n} ${"a".repeat(20)}`);
    const text = (await summed(list(70), many)) as string;
    expect(many.calls[0]?.items).toBe(LIST_SUMMARY_ITEMS);
    expect(JSON.parse(many.calls[0]?.texts[0] ?? "")).toHaveLength(LIST_SUMMARY_ITEMS);
    expect(text).toMatch(/^Solo 7 de 70: Tarea número 1 /);
    expect(text.split("; ")).toHaveLength(7);
    expect([...text].length).toBeLessThanOrEqual(LIST_SUMMARY_CHARS);
    expect(LIST_SUMMARY_CHARS).toBeLessThan(NOTIFY_LIMITS.chars);
    expect(await summed(list(70), many, "en")).toMatch(/^Only 7 of 70: /);
    // What a model made of a list before: one line too long for it all. It is cut, and it is no failure.
    const long = said(() => "b".repeat(4000));
    const cut = (await summed(list(2), long)) as string;
    expect(cut).toMatch(/^Solo 1 de 2: b+…$/);
    expect([...cut].length).toBeLessThanOrEqual(LIST_SUMMARY_CHARS);
    expect(long.calls).toHaveLength(1);
    // All of them when they fit, with no room kept for a start that is not said; and one with no word is left out.
    const three = (await summed(
      list(3),
      said(() => "c".repeat(88)),
    )) as string;
    expect(three).toMatch(/^c+; c+; c+\.$/);
    expect(
      await summed(
        list(2),
        said((n) => (n === 1 ? "..." : "¿Pagar?")),
      ),
    ).toBe("Solo 1 de 2: ¿Pagar?");
    // With nothing in it, no model is asked and there is nothing to tell.
    const none = said(() => "no");
    expect(await summed([], none)).toBeNull();
    expect(none.calls).toHaveLength(0);
    // An item that is not there, one said twice, a link or nothing: asked again once, with half the list, and it fails.
    for (const [lines, why] of [
      [[{ n: 9, text: "Otra" }], "number"],
      [
        [
          { n: 1, text: "Una" },
          { n: 1, text: "Otra" },
        ],
        "number",
      ],
      [[{ n: 1, text: "https://ejemplo.example" }], "link"],
      [[], "text"],
    ] as const) {
      const bad = scripted(() => ({ answer: { lines: lines as never }, model: MODEL }));
      expect(await summed(list(8), bad)).toMatchObject({ code: "ai.reply", detail: { why } });
      expect(bad.calls.map((c) => c.items)).toEqual([8, 4]);
    }
  });

  it("AU-57 · only «Resumir» says what it left of a list, so the others get theirs as before: whole on the second call, for the port to shorten (task 362)", async () => {
    const lista = ROWS(5).map((r) => ({ ...r, [kind]: null }));
    const row: Row = { json: { lista }, label: OWN, path: null, parent: null };
    for (const [type, params] of [
      ["classify", { options: OPTIONS }],
      ["extract", { fields: [{ key: "dia", name: "Día", type: "date" }] }],
      ["write", { instructions: "Escribe" }],
    ] as const) {
      const port = scripted((c, n) => (n === 1 ? { answer: {}, model: MODEL } : valid(c)));
      await readRows({
        step: reading(type, { text: cite("lista"), ...params }).automation.steps[2] as Step,
        rows: [row],
        scope: (current) => ({ current, literal: OWN, row: () => row }),
        resolve,
        port,
        modelCall: () => {},
        now: () => 0,
        zone: "Europe/Madrid",
        locale: "es",
        model: OWN,
      });
      expect(
        port.calls.map((c) => c.texts),
        type,
      ).toEqual([[JSON.stringify(lista)], [JSON.stringify(lista)]]);
      expect(port.calls[1]?.again, type).not.toHaveProperty("short");
    }
  });

  it("AU-57 · «Clasificar» returns one of its options or nothing; an output outside the shape is retried once and then fails the step", async () => {
    const { automation, reader } = reading("classify", { text: cite(body), options: OPTIONS });
    // One option or nothing: «nada» is the reader's null.
    const some = scripted((c) => ({
      answer: { choices: numbered(c.texts.map((_, i) => (i ? null : "aviso"))) },
      model: MODEL,
    }));
    const e = await go(automation, { collections: db(3), ai: some });
    expect(e.steps[reader]?.out.main?.map((r) => r.json.clase)).toEqual(["aviso", null, null]);

    // Outside its options the first time, right the second: asked again once, saying why, and both calls count.
    const late = scripted((c, n) =>
      n === 1
        ? { answer: { choices: numbered(c.texts.map(() => "inventada")) }, model: MODEL }
        : valid(c),
    );
    const again = await go(automation, { collections: db(3), ai: late });
    expect(again.state).toBe("done");
    expect(late.calls.map((c) => c.again)).toEqual([undefined, { fault: "choice" }]);
    expect(again.steps[reader]?.ai?.calls).toBe(2);

    // Wrong twice: the rows of that batch fail by «Si falla»; with «Parar» (the default), the step and the run.
    const never = scripted((c) => ({
      answer: { choices: numbered(c.texts.map(() => 7)) },
      model: MODEL,
    }));
    const failed = await go(automation, { collections: db(3), ai: never });
    expect(never.calls).toHaveLength(2);
    expect(failed.state).toBe("failed");
    expect(failed.error).toMatchObject({
      row: 0,
      failure: { code: "other" },
      ai: { code: "ai.reply", detail: { reader: "label_each", why: "choice" } },
    });
    // A step retry does not call the model again: what the reader decided for a row is decided.
    const stubborn = scripted((c) => ({ answer: { choices: [] }, model: MODEL }));
    const retried = reading(
      "classify",
      { text: cite(body), options: OPTIONS },
      {
        retry: { times: 2, waitMs: 0 },
        onError: "continue",
      },
    );
    const r = await go(retried.automation, { collections: db(3), ai: stubborn });
    expect(stubborn.calls).toHaveLength(2);
    expect(r.state).toBe("done");
    expect(r.steps[retried.reader]?.failed).toBe(3);
    // The provider saying no is not retried: each row fails with its key.
    const refusing = scripted(() => ({ refused: "budget" }));
    const refused = await go(automation, { collections: db(3), ai: refusing });
    expect(refusing.calls).toHaveLength(1);
    expect(refused.error?.ai).toEqual({ code: "ai.refused", detail: { why: "budget" } });
  });

  it("AU-57 · «Escribir texto» and «Extraer datos» put what the model wrote in the row, as plain text: a link or HTML is asked again and then refused", async () => {
    // «Escribir texto»: the row with `texto`, the model's label on it.
    const write = reading("write", { instructions: "Escribe una línea", text: cite(body) });
    const wrote = await go(write.automation, { collections: db(2, OUTSIDE), ai: scripted() });
    const rows = wrote.steps[write.reader]?.out.main ?? [];
    expect(rows.map((r) => r.json.texto)).toEqual(["un texto escrito", "un texto escrito"]);
    expect(rows[0]?.fields?.texto?.label.integrity).toBe("external");

    // «Extraer datos»: its fields, typed, land in the row.
    const fields = [
      { key: "importe", type: "number", line: "lo que se paga" },
      { key: "concepto", type: "text", line: "" },
    ];
    const extract = reading("extract", { text: cite(body), fields });
    const filled = scripted((c) =>
      c.reader === "fill"
        ? { answer: { importe: 12.5, concepto: "agua" }, model: MODEL }
        : valid(c),
    );
    const got = await go(extract.automation, { collections: db(2), ai: filled });
    expect(
      got.steps[extract.reader]?.out.main?.map((r) => [r.json.importe, r.json.concepto]),
    ).toEqual([
      [12.5, "agua"],
      [12.5, "agua"],
    ]);
    // A number given as text does not fit its field.
    const wrongType = scripted(() => ({
      answer: { importe: "12", concepto: "agua" },
      model: MODEL,
    }));
    const typed = await go(extract.automation, { collections: db(1), ai: wrongType });
    expect(wrongType.calls).toHaveLength(2);
    expect(typed.error?.ai).toMatchObject({ code: "ai.reply", detail: { reader: "fill" } });

    // A link or HTML in what a model wrote is asked again once, then the row fails: it is never painted.
    for (const text of ["mira https://ejemplo.example", "<b>hola</b>"]) {
      const linking = scripted(() => ({ answer: { text }, model: MODEL }));
      const linked = await go(write.automation, { collections: db(1), ai: linking });
      expect(linking.calls).toHaveLength(2);
      // The model is told what was wrong, and so is he (task 251).
      expect(linking.calls[1]?.again).toEqual({ fault: "link" });
      expect(linked.state).toBe("failed");
      expect(linked.error?.ai).toMatchObject({
        code: "ai.reply",
        detail: { reader: "rewrite", why: "link" },
      });
    }
    const inField = scripted(() => ({
      answer: { importe: 12, concepto: "www.ejemplo.example" },
      model: MODEL,
    }));
    const field = await go(extract.automation, { collections: db(1), ai: inField });
    expect(field.error?.ai).toMatchObject({ detail: { reader: "fill", why: "link" } });

    // With no port to call (a server without models), a reader is not a step this run knows: it is refused before it
    // starts, as at publishing, and nothing is read.
    await expect(go(write.automation, { collections: db(2) })).rejects.toThrow(
      "the automation has errors",
    );
  });

  it("AU-166 · a value that no model may receive, arriving at a reader's text, fails that row (`ai.private`) by the step's «Si falla», naming the field and never the value", async () => {
    const SECRET = "valor-que-no-sale";
    const both = store(
      [notes, hidden],
      { [notes.key]: ROWS(2), [hidden.key]: [{ [secret]: SECRET }] },
      ids(160),
    );
    // The private collection's rows carry `noModel` (the server sets it on reading an `opaque` collection).
    const labelled = {
      ...both,
      async find(q: Parameters<typeof both.find>[0]) {
        const rows = await both.find(q);
        return q.collection === hidden.key ? rows.map((r) => ({ ...r, label: PRIVATE })) : rows;
      },
    };
    // Two searches into one reader: his rows, and one of the private collection.
    const s = sketch(161)
      .step("Inicio", "manual")
      .step("Notas", "collection", { collection: notes.key, [ACTION]: "find" })
      .step("Privada", "collection", { collection: hidden.key, [ACTION]: "find" })
      .step(
        "Resumir",
        "summarize",
        { text: { expr: `Resume: {{ $json.${body} }}{{ $json.${secret} }}` } },
        {
          onError: "errorOutput",
        },
      )
      .arrow("Inicio", "Notas")
      .arrow("Inicio", "Privada")
      .arrow("Notas", "Resumir")
      .arrow("Privada", "Resumir");
    const ai = scripted();
    const e = await go(s.build(), { collections: labelled, ai });
    const step = e.steps[s.id("Resumir")];
    expect(e.state).toBe("done");
    // His two rows are read; the private one never reaches the reader.
    expect(step?.out.main).toHaveLength(2);
    expect(ai.calls.flatMap((c) => c.texts)).toHaveLength(2);
    expect(JSON.stringify(ai.calls)).not.toContain(SECRET);
    // That row goes out by «error», saying the field and the collection, never the value.
    expect(step?.out.error).toHaveLength(1);
    expect(step?.failed).toBe(1);
    expect(step?.error).toMatchObject({
      row: 2,
      failure: { code: "other", param: "text" },
      ai: { code: "ai.private", param: "text", detail: { field: secret, collection: hidden.key } },
    });
    expect(JSON.stringify(step?.error)).not.toContain(SECRET);
  });

  it("AU-57 · each choice goes to the row of its number, whatever order they come in; a list that slipped (a row twice and one missing, or no numbers) is refused although its count is right, and asked again", async () => {
    const { automation, reader } = reading("classify", { text: cite(body), options: OPTIONS });
    const [first, second] = OPTIONS as [string, string];
    const given = (choices: unknown[]) => scripted(() => ({ answer: { choices }, model: MODEL }));
    const backwards = given([
      { n: 3, choice: null },
      { n: 1, choice: first },
      { n: 2, choice: second },
    ]);
    const e = await go(automation, { collections: db(3), ai: backwards });
    expect(e.steps[reader]?.out.main?.map((r) => r.json.clase)).toEqual([first, second, null]);
    for (const slipped of [
      [
        { n: 1, choice: first },
        { n: 1, choice: first },
        { n: 2, choice: second },
      ],
      [
        { n: 1, choice: first },
        { n: 2, choice: second },
        { n: 4, choice: null },
      ],
      [first, second, null],
    ]) {
      const ai = given(slipped);
      const failed = await go(automation, { collections: db(3), ai });
      expect(ai.calls.map((c) => c.again)).toEqual([undefined, { fault: "number" }]);
      expect(failed.error).toMatchObject({ ai: { code: "ai.reply", detail: { why: "number" } } });
    }
  });

  it("AU-206 · a reader's calls count, retries included: the call that would pass «Llamadas a modelos» is not made and the run stops with `run.limit`", async () => {
    const { automation, reader } = reading("classify", { text: cite(body), options: OPTIONS });
    automation.settings = { limits: { modelCalls: 3 } };
    // 120 rows: three batches. The first is answered wrong and asked again: the third call is the last one allowed.
    const ai = scripted((c, n) => (n === 1 ? { answer: { choices: [] }, model: MODEL } : valid(c)));
    const e = await go(automation, { collections: db(120), ai });
    expect(ai.calls).toHaveLength(3);
    expect(e.state).toBe("failed");
    expect(e.error).toMatchObject({
      step: reader,
      failure: { code: "run.limit", detail: { limit: "modelCalls", max: 3, got: 4 } },
    });
    // Nothing of the step came out: the run stopped before its units. What it spent is still in its record (AU-54).
    expect(e.steps[reader]?.out.main).toEqual([]);
    expect(e.steps[reader]?.ai).toMatchObject({ calls: 3, models: [MODEL] });
  });

  it(
    "AU-57 · 3,000 rows shaped like his go through a list reader in batches: what costs is the calls, not the engine (A-15)",
    TIMED,
    async () => {
      // With 40 calls a run at 50 rows a call, 2,000 rows (5,000 with the default 100 of «Llamadas a modelos», AU-206;
      // real models took from 1 to 5 s a call, 2026-12-30). Measured on 2026-11-17 (five runs): the 2,000-row run, its search, 40 batches and
      // 2,000 units, 65 to 77 ms; the batching alone of 3,000 rows into 60 calls, 35 to 57 ms. What a batch size decides
      // is how many calls a run makes, which its limit counts; a model's own time per call is not measured here.
      const ai = scripted();
      const { automation, reader } = reading("classify", { text: cite(body), options: OPTIONS });
      automation.settings = { limits: { modelCalls: 40 } };
      const t0 = now();
      const e = await go(automation, { collections: db(2000, OUTSIDE), ai });
      const ms = now() - t0;
      expect(e.state).toBe("done");
      expect(ai.calls).toHaveLength(40);
      expect(e.steps[reader]?.out.main).toHaveLength(2000);
      under(ms, 400, "clock", "a run of 2,000 rows through a list reader");

      // The batching alone over 3,000 rows: 60 calls of 50, in the order of the rows.
      const rows: Row[] = ROWS(3000).map((json) => ({
        json,
        label: OUTSIDE,
        path: null,
        parent: null,
      }));
      const port = scripted();
      const t1 = now();
      const got = await readRows({
        step: automation.steps[2] as Step,
        rows,
        scope: (current) => ({ current, literal: OWN, row: () => rows[0] as Row }),
        resolve,
        port,
        modelCall: () => {},
        now: () => 0,
        zone: "Europe/Madrid",
        locale: "es",
        model: OWN,
      });
      under(now() - t1, 250, "clock", "batching 3,000 rows for a list reader");
      expect(port.calls).toHaveLength(3000 / READER_BATCH);
      expect(got.outcomes).toHaveLength(3000);
    },
  );
});

describe("«Reintentar si el modelo falla» (decision 28 of docs/automatizaciones.md §10)", () => {
  /** The provider down for a moment: the server's port marks it `transient` (a timeout, an overload, a 5xx). */
  const DOWN: ReaderReply = { refused: "model-overloaded", transient: true };
  const classify = (retries?: number) =>
    reading("classify", {
      text: cite(body),
      options: OPTIONS,
      ...(retries === undefined ? {} : { retries }),
    });

  it("AU-57 · behind «Añadir opción» in the four readers and in «Agente», born at none; validation takes a whole number from 0 to 2", () => {
    for (const type of ["extract", "classify", "summarize", "write", "agent"]) {
      const p = paramsOf({ id: "s_x", name: "x", type, params: {} }).find(
        (x) => x.key === "retries",
      );
      expect(p, type).toMatchObject({
        place: "option",
        default: 0,
        control: "value",
        of: "number",
      });
    }
    expect(AI_RETRY).toEqual({ born: 0, max: 2, waitMs: 2000 });
    for (const [n, ok] of [
      [0, true],
      [2, true],
      [3, false],
      [-1, false],
      [1.5, false],
    ] as const) {
      const { automation, reader } = classify(n);
      const problems = validate(automation, { ...knowing(notes), ai: true });
      expect(
        problems.some(
          (p) => p.step === reader && p.code === "param.value" && p.param === "retries",
        ),
        String(n),
      ).toBe(!ok);
    }
  });

  it("AU-57 AU-206 · a reader is asked again only after a timeout or a provider's 5xx, at most its number of times, waiting 2 s then 4 s by the run's clock, and its record says how many calls were retried; born at none it is not asked again", async () => {
    // Born: the call the provider could not answer fails the step at once, as before.
    const once = scripted(() => DOWN);
    const born = await go(classify().automation, { collections: db(3), ai: once });
    expect(once.calls).toHaveLength(1);
    expect(born.error?.ai).toEqual({ code: "ai.refused", detail: { why: "model-overloaded" } });
    // Two: down twice, then answered. The same batch is asked again, as it was.
    const { automation, reader } = classify(2);
    const c = clock();
    const twice = scripted((call, n) => (n <= 2 ? DOWN : valid(call)));
    const e = await go(automation, { collections: db(3), ai: twice, clock: c });
    expect(e.state).toBe("done");
    expect(twice.calls).toHaveLength(3);
    expect(twice.calls[2]).toEqual(twice.calls[0]);
    expect(c.slept).toEqual([2000, 4000]);
    expect(e.steps[reader]?.ai).toMatchObject({ calls: 3, retried: 2 });
    // One: down twice, the step fails after two calls, saying why.
    const down = scripted(() => DOWN);
    const one = await go(classify(1).automation, { collections: db(3), ai: down });
    expect(down.calls).toHaveLength(2);
    expect(one.error?.ai).toEqual({ code: "ai.refused", detail: { why: "model-overloaded" } });
    // Never after a refusal that is not transient: the budget, a key or a model gone, the provider's limit (429).
    for (const why of ["budget", "no-key", "no-model", "model-rate-limit"]) {
      const no = scripted(() => ({ refused: why }));
      const r = await go(classify(2).automation, { collections: db(3), ai: no });
      expect(no.calls, why).toHaveLength(1);
      expect(r.error?.ai, why).toEqual({ code: "ai.refused", detail: { why } });
    }
  });

  it("AU-206 AU-17 · a retry counts in «Llamadas a modelos» and in the run's time: past either, the run stops with `run.limit` before the call is made", async () => {
    const calls = classify(2);
    calls.automation.settings = { limits: { modelCalls: 2 } };
    const down = scripted(() => DOWN);
    const e = await go(calls.automation, { collections: db(3), ai: down });
    expect(down.calls).toHaveLength(2);
    expect(e.error).toMatchObject({
      step: calls.reader,
      failure: { code: "run.limit", detail: { limit: "modelCalls", max: 2, got: 3 } },
    });
    // Time: the second retry waits 4 s, past a run of 5 s; its call is not made.
    const timed = classify(2);
    timed.automation.settings = { limits: { ms: 5000 } };
    const slow = scripted(() => DOWN);
    const t = await go(timed.automation, { collections: db(3), ai: slow, clock: clock() });
    expect(slow.calls).toHaveLength(2);
    expect(t.error).toMatchObject({
      step: timed.reader,
      failure: { code: "run.limit", detail: { limit: "ms", max: 5000 } },
    });
  });
});
