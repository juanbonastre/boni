import { label } from "@boni/entities";
import { cpu, TIMED, under } from "@boni/pace";
import { describe, expect, it } from "vitest";
import { dayFromToday, dayName, relativeDayIn, toolsFor, withDays } from "../src/agent.ts";
import { apiSchema } from "../src/anthropic.ts";
import { marksOf } from "../src/confirm.ts";
import { callFn } from "../src/fns.ts";
import { isWholeSpan, validatePlan } from "../src/plan.ts";
import { decide, type Origin } from "../src/policy.ts";
import {
  checkExtract,
  checkReader,
  checkReaderOutput,
  READER_PROMPTS,
  readerFailure,
  readerSchema,
  SHORT_KEEP,
  SHORT_MARK,
  shortenInput,
  shortenText,
} from "../src/readers.ts";
import { ToolError } from "../src/toolError.ts";
import { columnsSaid, coreTools, neutralize, type ToolDef, ToolRegistry } from "../src/tools.ts";
import { at, atOrNull, leaf, list, rec, type Val } from "../src/values.ts";
import { toPlannerView } from "../src/view.ts";
import { testRegistry } from "./fixture.ts";

const user = label("user", "public", [{ kind: "turn", id: "t" }]);
const own = label("imported", "personal", [{ kind: "vault", id: "n.md" }]);
const ext = label("external", "personal", [{ kind: "mail", id: "m" }]);
const model = label("model", "public", [{ kind: "model", id: "r" }]);
const turn: Origin = { kind: "turn", trust: "personal" };
const counters = { writes: 0, sensitiveReads: 0 };
const reg = testRegistry();
const call = (
  tool: string,
  args: Record<string, Val>,
  control: ReturnType<typeof label> | null = null,
) => ({ tool: reg.get(tool), args, control });

describe("the plan validator", () => {
  const cat = coreTools();
  it("accepts a plan and refuses what is not one", () => {
    const ok = {
      version: 1,
      steps: [{ id: "a", op: "call", tool: "entities.query", args: { type: { lit: "tarea" } } }],
    };
    expect(validatePlan(ok, cat, "").ok).toBe(true);
    // A chart of numbers the tools gave, one per label; anything else in it is refused.
    const chart = (data: Record<string, unknown>) =>
      validatePlan(
        {
          version: 1,
          steps: [
            {
              id: "n",
              op: "call",
              tool: "entities.aggregate",
              args: { type: { lit: "tarea" }, op: { lit: "count" } },
            },
            { id: "c", op: "reply", component: "chart", data },
          ],
        },
        cat,
        "",
      );
    expect(
      chart({
        labels: { fn: "list", args: [{ lit: "Alta" }, { lit: "Baja" }] },
        values: { fn: "list", args: [{ ref: "$n" }, { ref: "$n" }] },
        kind: { lit: "bar" },
      }).ok,
    ).toBe(true);
    expect(chart({ labels: { lit: "Alta" }, colour: { lit: "red" } }).ok).toBe(false);
    expect(validatePlan({ version: 2, steps: [] }, cat, "")).toEqual({
      ok: false,
      errors: ["plan: not-a-plan"],
    });
    expect(validatePlan({ version: 1, steps: [] }, cat, "")).toEqual({
      ok: false,
      errors: ["plan: no-steps"],
    });
    const many = {
      version: 1,
      steps: Array.from({ length: 41 }, (_, i) => ({
        id: `s${i}`,
        op: "reply",
        component: "text",
        data: {},
      })),
    };
    expect(validatePlan(many, cat, "")).toEqual({ ok: false, errors: ["plan: too-many-steps"] });
    // A bare literal is the model's {"lit": x}; a list or an object is still not an expression.
    const bare = validatePlan(
      {
        version: 1,
        steps: [
          { id: "a", op: "call", tool: "entities.query", args: { type: "tarea" } },
          {
            id: "b",
            op: "reply",
            component: "text",
            data: { template: "Tienes {a}", a: { fn: "count", args: [{ ref: "$a" }] } },
          },
        ],
      },
      cat,
      "",
    );
    expect(bare).toMatchObject({
      ok: true,
      plan: {
        steps: [
          { args: { type: { lit: "tarea" } } },
          { data: { template: { lit: "Tienes {a}" } } },
        ],
      },
    });
    expect(
      validatePlan(
        {
          version: 1,
          steps: [{ id: "a", op: "call", tool: "entities.query", args: { type: ["tarea"] } }],
        },
        cat,
        "",
      ).ok,
    ).toBe(false);
  });
  it("gives fixed codes, never data", () => {
    const bad = {
      version: 1,
      steps: [
        { id: "a", op: "call", tool: "entities.borrar_todo", args: {} },
        {
          id: "b",
          op: "call",
          tool: "entities.get",
          args: { id: { ref: "$z" }, extra: { lit: 1 } },
        },
        { id: "c", op: "reply", component: "html", data: {} },
        { id: "d", op: "ask", control: "password", prompt: { lit: "Tu contraseña" } },
        { id: "e", op: "read", reader: "extract_tasks", input: { fn: "eval", args: [] } },
        { id: "f", op: "call", tool: "entities.get", args: { id: { quote: "SECRETO" } } },
        { id: "a", op: "reply", component: "text", data: {}, code: "x" },
      ],
    };
    const r = validatePlan(bad, cat, "una petición");
    expect(r.ok).toBe(false);
    const errors = r.ok ? [] : r.errors;
    expect(errors).toEqual([
      "step 1: unknown-tool",
      "step 2.args: unknown-argument",
      "step 2.args.id: ref-to-unknown-step",
      "step 3: unknown-component",
      "step 4: unknown-control",
      "step 5.input: unknown-function",
      "step 6.args.id: quote-not-in-request",
      "step 7: bad-id",
      "step 7: unknown-key",
    ]);
    expect(errors.join()).not.toContain("SECRETO");
  });
  it("only accepts whole spans of the request as quotes (A1)", () => {
    const text = "escribe a Ana: nos vemos el jueves";
    expect(isWholeSpan(text, "nos vemos el jueves")).toBe(true);
    expect(isWholeSpan(text, "Ana")).toBe(true);
    expect(isWholeSpan(text, "An")).toBe(false);
    expect(isWholeSpan(text, "scribe")).toBe(false);
    expect(isWholeSpan(text, " Ana")).toBe(false);
    expect(isWholeSpan(text, "jue")).toBe(false);
  });
  it("lets $item only inside each, and no question inside a loop", () => {
    const p = (steps: unknown[]) => validatePlan({ version: 1, steps }, cat, "");
    expect(
      p([{ id: "a", op: "reply", component: "text", data: { template: { ref: "$item" } } }]).ok,
    ).toBe(false);
    const ask = p([
      { id: "a", op: "call", tool: "entities.query", args: { type: { lit: "tarea" } } },
      { id: "b", op: "ask", each: { ref: "$a" }, control: "text", prompt: { lit: "?" } },
    ]);
    expect(ask.ok ? [] : ask.errors).toContain("step 2: ask-in-each");
  });
});

describe("the policy engine", () => {
  const to = (l: typeof user, derived = false) => ({ ...leaf("ana@example.com", l), derived });
  it("denies destinations that are not the owner's or his data's, or are derived (P2, P14)", () => {
    for (const [l, rule] of [
      [ext, "P2"],
      [model, "P2"],
      [label("ambient", "public", []), "P2"],
    ] as const)
      expect(
        decide(
          call("mail.send", { to: to(l), subject: leaf("x", user), body: leaf("x", user) }),
          turn,
          counters,
        ).rule,
      ).toBe(rule);
    expect(
      decide(
        call("mail.send", { to: to(user, true), subject: leaf("x", user), body: leaf("x", user) }),
        turn,
        counters,
      ).rule,
    ).toBe("P14");
    expect(
      decide(
        call("mail.send", { to: to(own), subject: leaf("x", user), body: leaf("x", user) }),
        turn,
        counters,
      ),
    ).toEqual({ kind: "confirm", rule: "P5" });
  });
  it("keeps the owner's private data from leaving unless he wrote it now (P3)", () => {
    const priv = label("imported", "sensitive", []);
    expect(
      decide(
        call("mail.send", { to: to(own), subject: leaf("x", user), body: leaf("42", priv) }),
        turn,
        counters,
      ),
    ).toMatchObject({ kind: "deny", rule: "P3" });
    const mine = label("user", "personal", []);
    expect(
      decide(
        call("mail.send", { to: to(own), subject: leaf("x", user), body: leaf("42", mine) }),
        turn,
        counters,
      ),
    ).toEqual({ kind: "confirm", rule: "P3" });
  });
  it("sends what an e-mail made, or decided, to the inbox (P4, P15)", () => {
    const values = rec({ titulo: leaf("x", ext) }, model, true);
    expect(
      decide(call("entities.create", { type: leaf("tarea", model), values }), turn, counters),
    ).toEqual({ kind: "propose", rule: "P4" });
    const trusted = rec({ titulo: leaf("x", user) }, model, true);
    expect(
      decide(
        call("entities.create", { type: leaf("tarea", model), values: trusted }, ext),
        turn,
        counters,
      ),
    ).toEqual({ kind: "propose", rule: "P15" });
    expect(
      decide(
        call("entities.create", { type: leaf("tarea", model), values: trusted }),
        turn,
        counters,
      ),
    ).toEqual({ kind: "allow", rule: "P1" });
    // Accepted in the inbox, on a personal device: P4 is satisfied, P5 still asks.
    const accepted: Origin = { kind: "accepted", trust: "personal" };
    expect(
      decide(call("entities.create", { type: leaf("tarea", model), values }), accepted, counters),
    ).toEqual({ kind: "allow", rule: "P1" });
    expect(decide(call("entities.delete", { id: leaf("e1", ext) }), accepted, counters)).toEqual({
      kind: "confirm",
      rule: "P5",
    });
  });
  it("lets background work and shared devices only read and propose (P6, P7)", () => {
    const values = rec({ titulo: leaf("x", user) }, model, true);
    expect(
      decide(
        call("entities.create", { type: leaf("tarea", model), values }),
        { kind: "background", trust: "personal" },
        counters,
      ).rule,
    ).toBe("P7");
    expect(
      decide(
        call("entities.create", { type: leaf("tarea", model), values }),
        { kind: "turn", trust: "ambient" },
        counters,
      ).rule,
    ).toBe("P6");
    expect(
      decide(
        call("web.fetch", { url: leaf("https://example.com", user) }),
        { kind: "background", trust: "personal" },
        counters,
      ),
    ).toMatchObject({ kind: "deny", rule: "P7" });
    expect(
      decide(
        call("entities.query", { type: leaf("tarea", model) }),
        { kind: "background", trust: "personal" },
        counters,
      ),
    ).toEqual({ kind: "allow", rule: "P1" });
  });
  it("an automation runs only from the owner's turn, confirmed, never named by outside text (P8, P16; AU-142)", () => {
    const run = (l: typeof user) => ({ id: leaf("resumen", l) });
    expect(decide(call("automations.run", run(model)), turn, counters)).toEqual({
      kind: "confirm",
      rule: "P8",
    });
    expect(decide(call("automations.run", run(ext)), turn, counters)).toMatchObject({
      kind: "deny",
      rule: "P16",
    });
    for (const kind of ["background", "miniapp", "accepted"] as const)
      expect(
        decide(call("automations.run", run(user)), { kind, trust: "personal" }, counters),
      ).toMatchObject({ kind: "deny", rule: "P8" });
    expect(
      decide(call("automations.run", run(user)), { kind: "turn", trust: "shared" }, counters),
    ).toMatchObject({ kind: "deny", rule: "P8" });
  });
  it("The owner's touch is only his: from his turn on a personal device, confirmed on a card, never chosen from outside (P21; docs/sistema.md §4.1)", () => {
    for (const tool of ["inbox.accept", "inbox.reject"]) {
      const ids = (l: typeof user) => ({ proposals: leaf(["p1", "p2"], l) });
      expect(decide(call(tool, ids(model)), turn, counters)).toEqual({
        kind: "confirm",
        rule: "P21",
      });
      expect(decide(call(tool, ids(ext)), turn, counters)).toMatchObject({
        kind: "deny",
        rule: "P21",
      });
      for (const kind of ["background", "miniapp", "accepted"] as const)
        expect(decide(call(tool, ids(user)), { kind, trust: "personal" }, counters)).toMatchObject({
          kind: "deny",
          rule: "P21",
        });
      expect(
        decide(call(tool, ids(user)), { kind: "turn", trust: "shared" }, counters),
      ).toMatchObject({ kind: "deny", rule: "P21" });
    }
  });
  it("Boni moves the owner's screen only from his own turn, and nothing from outside chooses what it shows (P22; docs/sistema.md §4.7)", () => {
    for (const tool of ["screen.open", "screen.filter"]) {
      const args = (l: typeof user) => ({ collection: leaf("Agenda", l) });
      expect(decide(call(tool, args(model)), turn, counters)).toEqual({
        kind: "allow",
        rule: "P22",
      });
      expect(decide(call(tool, args(ext)), turn, counters)).toMatchObject({
        kind: "deny",
        rule: "P22",
      });
      for (const kind of ["background", "miniapp", "accepted"] as const)
        expect(decide(call(tool, args(user)), { kind, trust: "personal" }, counters)).toMatchObject(
          {
            kind: "deny",
            rule: "P22",
          },
        );
      // A flow he runs by hand is his turn (§4.7).
      expect(decide({ ...call(tool, args(user)), flow: true }, turn, counters).kind).toBe("allow");
    }
    // A row a mail made is still his to light: what chooses it is its key, the code's own, never its other fields.
    const row = (id: typeof user) =>
      rec({ id: leaf("e_01", id), titulo: leaf("Reunión", ext) }, model);
    for (const tool of ["screen.highlight", "screen.scroll"]) {
      expect(decide(call(tool, { target: list([row(model)], model) }), turn, counters)).toEqual({
        kind: "allow",
        rule: "P22",
      });
      // Its key from outside, or the list chosen from outside, is not.
      expect(decide(call(tool, { target: list([row(ext)], model) }), turn, counters)).toMatchObject(
        { kind: "deny", rule: "P22" },
      );
      expect(decide(call(tool, { target: list([row(model)], ext) }), turn, counters)).toMatchObject(
        {
          kind: "deny",
          rule: "P22",
        },
      );
    }
  });
  it("a piece of Boni runs only in a flow; one that changes the inbox only in the flow's own background run, or tried (P20)", () => {
    // docs/sistema.md §4.2: Boni's own code as a step of a flow, never in a plan a model writes for a turn.
    const piece = (changes: boolean): ToolDef<"piece"> => ({
      name: changes ? "inbox.fold" : "mail.rule",
      effect: "piece",
      area: "boni",
      title: "Pieza",
      describe: "a piece of Boni",
      args: { mail: { role: "entity", describe: "the mail" } },
      ...(changes ? { changes: true } : {}),
      run: () => leaf(null, model),
    });
    const args = { mail: leaf("e1", user) };
    const bg: Origin = { kind: "background", trust: "personal" };
    expect(decide({ tool: piece(false), args, control: null }, bg, counters)).toEqual({
      kind: "deny",
      rule: "P20",
      reason: "piece-outside-flow",
    });
    expect(decide({ tool: piece(false), args, control: null, flow: true }, turn, counters)).toEqual(
      { kind: "allow", rule: "P20" },
    );
    expect(
      decide({ tool: piece(true), args, control: null, flow: true }, turn, counters),
    ).toMatchObject({ kind: "deny", rule: "P20", reason: "piece-outside-background" });
    expect(
      decide({ tool: piece(true), args, control: null, flow: true, dry: true }, turn, counters),
    ).toEqual({ kind: "allow", rule: "P20" });
    expect(decide({ tool: piece(true), args, control: null, flow: true }, bg, counters)).toEqual({
      kind: "allow",
      rule: "P20",
    });
    // The planner's catalog never has one; a saved flow's has.
    const r = new ToolRegistry().register(piece(false)).register(piece(true));
    expect(toolsFor(r, turn).map((t) => t.name)).toEqual([]);
    expect(toolsFor(r, turn, true).map((t) => t.name)).toEqual(["mail.rule", "inbox.fold"]);
  });
  it("a dropped file is read for a reader only from the owner's own turn, chosen by his screen, never in a flow or from outside (P23; docs/sistema.md §4.7)", () => {
    const reads: ToolDef<"read"> = {
      name: "files.read",
      effect: "read",
      area: "data",
      sees: true,
      title: "Leer archivo",
      describe: "a file on his screen",
      args: { file: { role: "target", describe: "the file" } },
      run: () => leaf(null, model),
    };
    // The screen's place is code's; the row's name came in a mail: what chooses the file is its place.
    const file = (at: typeof user) =>
      rec({ at: leaf("row:e_01", at), name: leaf("factura.pdf", ext) }, model);
    const own = label("own", "public", [{ kind: "code", id: "screen" }]);
    const args = { file: file(own) };
    expect(decide({ tool: reads, args, control: null }, turn, counters)).toEqual({
      kind: "allow",
      rule: "P23",
    });
    expect(
      decide({ tool: reads, args: { file: file(ext) }, control: null }, turn, counters),
    ).toEqual({ kind: "deny", rule: "P23", reason: "external-file" });
    expect(decide({ tool: reads, args, control: ext }, turn, counters)).toMatchObject({
      kind: "deny",
      rule: "P23",
    });
    for (const kind of ["background", "miniapp", "accepted"] as const)
      expect(
        decide({ tool: reads, args, control: null }, { kind, trust: "personal" }, counters),
      ).toEqual({ kind: "deny", rule: "P23", reason: "file-outside-turn" });
    // Not even a flow he runs by hand: a flow's steps were written before the file was dropped.
    expect(decide({ tool: reads, args, control: null, flow: true }, turn, counters)).toMatchObject({
      kind: "deny",
      rule: "P23",
    });
    // A read that shows no model a file is the old rule.
    const plain: ToolDef<"read"> = { ...reads, name: "entities.get", sees: undefined };
    expect(decide({ tool: plain, args, control: null }, turn, counters).rule).toBe("P1");
  });
  it("an automation a model writes is only proposed; saved when the owner accepts it; never from outside (P19, P16, P8)", () => {
    const def = (l: typeof user) => ({
      name: leaf("Resumen", l),
      trigger: leaf({ manual: true }, l),
      plan: leaf({ version: 1, steps: [] }, l),
    });
    expect(decide(call("automations.create", def(model)), turn, counters)).toEqual({
      kind: "propose",
      rule: "P19",
    });
    expect(
      decide(
        call("automations.create", def(model)),
        { kind: "accepted", trust: "personal" },
        counters,
      ),
    ).toEqual({ kind: "allow", rule: "P19" });
    expect(decide(call("automations.create", def(ext)), turn, counters)).toMatchObject({
      kind: "deny",
      rule: "P16",
    });
    for (const kind of ["background", "miniapp"] as const)
      expect(
        decide(call("automations.create", def(user)), { kind, trust: "personal" }, counters),
      ).toMatchObject({ kind: "deny", rule: "P8" });
  });
  it("D-142 · a quote never cuts an address: the start of one is another site", () => {
    const text =
      "La paso en https://my-school.co.example.org/hoy, y a las 10.30-11 en guardias.example.org. Fin";
    for (const cut of [
      "La paso en https://my-school.co",
      "https://my-school.co.example",
      "https://my-school.co.example.org",
      "en guardias.example",
    ])
      expect(isWholeSpan(text, cut), cut).toBe(false);
    for (const whole of [
      "La paso en https://my-school.co.example.org/hoy",
      "a las 10.30",
      "en guardias.example.org",
    ])
      expect(isWholeSpan(text, whole), whole).toBe(true);
  });

  it("memory never from outside (P9); schema changes allowed in a turn, proposed otherwise (P10)", () => {
    expect(decide(call("memory.save", { text: leaf("x", ext) }), turn, counters)).toMatchObject({
      kind: "deny",
      rule: "P9",
    });
    // Only the owner's own words, whole, are kept at once (A-11): a model's, words put together, what a record says
    // ask him first, and his yes keeps them.
    const keep = (v: Val) => decide(call("memory.save", { text: v }), turn, counters);
    expect(keep(leaf("x", user))).toEqual({ kind: "allow", rule: "P1" });
    const ask = { kind: "propose", rule: "P9" };
    // His words with a web address in them are asked too: he may have pasted them (D-142).
    for (const said of [
      "La asistencia la paso en https://asistencia.example.org",
      "Las guardias, en guardias.example.org.",
    ])
      expect(keep(leaf(said, user)), said).toEqual(ask);
    expect(keep(leaf("Mi correo es ejemplo.elena@example.org", user))).toMatchObject({
      kind: "allow",
    });
    expect(keep(leaf("x", model))).toEqual(ask);
    expect(keep(leaf("x", user, true))).toEqual(ask);
    expect(keep(list([leaf("x", user), leaf("y", model)], user))).toEqual(ask);
    for (const integrity of ["own", "imported"] as const)
      expect(keep(leaf("x", label(integrity, "personal", [])))).toEqual(ask);
    expect(
      decide(
        call("memory.save", { text: leaf("x", model) }),
        { kind: "accepted", trust: "personal" },
        counters,
      ),
    ).toEqual({ kind: "allow", rule: "P9" });
    // His yes does not lift P9: from outside, never.
    expect(
      decide(
        call("memory.save", { text: leaf("x", ext) }),
        { kind: "accepted", trust: "personal" },
        counters,
      ),
    ).toMatchObject({ kind: "deny", rule: "P9" });
    const field = {
      type: leaf("tarea", model),
      key: leaf("k", model),
      name: leaf("n", model),
      kind: leaf("text", model),
    };
    expect(decide(call("schema.add_field", field), turn, counters)).toEqual({
      kind: "allow",
      rule: "P10",
    });
    expect(
      decide(call("schema.add_field", { ...field, name: leaf("n", ext) }), turn, counters),
    ).toEqual({ kind: "propose", rule: "P10" });
  });
  it("an assistant by the MCP does what a model in the owner's turn may, but nothing that needs his card (P24; A-26)", () => {
    const by: Origin = { kind: "assistant", trust: "personal", device: "laptop-ejemplo" };
    const values = rec({ titulo: leaf("x", user) }, model, true);
    expect(decide(call("entities.get", { id: leaf("e", model) }), by, counters)).toEqual({
      kind: "allow",
      rule: "P24",
    });
    expect(
      decide(call("entities.create", { type: leaf("tarea", model), values }), by, counters),
    ).toEqual({ kind: "allow", rule: "P24" });
    // A note to the trash comes back with undo; anything else that deletes is his card, in his app.
    expect(decide(call("entities.delete", { id: leaf("e", model) }), by, counters)).toEqual({
      kind: "allow",
      rule: "P24",
    });
    const gone: ToolDef<"write_irreversible"> = {
      name: "pages.delete",
      effect: "write_irreversible",
      area: "pages",
      title: "Borrar",
      describe: "deletes a page",
      args: { page: { role: "entity", describe: "the page" } },
      undo: ["trash"],
      run: () => leaf(null, model),
    };
    expect(decide({ tool: gone, args: {}, control: null }, by, counters)).toMatchObject({
      kind: "deny",
      rule: "P5",
    });
    // What came from outside is only proposed; an automation is proposed, a sending or a run of one refused.
    expect(
      decide(call("entities.create", { type: leaf("tarea", ext), values }), by, counters),
    ).toEqual({ kind: "propose", rule: "P4" });
    expect(
      decide({ tool: reg.get("automations.create"), args: {}, control: null }, by, counters),
    ).toEqual({
      kind: "propose",
      rule: "P19",
    });
    expect(decide(call("automations.run", { id: leaf("f", user) }), by, counters)).toMatchObject({
      kind: "deny",
      rule: "P8",
    });
    expect(
      decide({ tool: reg.get("mail.send"), args: {}, control: null }, by, counters),
    ).toMatchObject({ kind: "deny", rule: "P24" });
    // Never from a device that is not the owner's own.
    expect(
      decide(call("entities.get", { id: leaf("e", user) }), { ...by, trust: "shared" }, counters),
    ).toMatchObject({ kind: "deny", rule: "P24" });
  });

  it("The owner's own hand on a route runs what it touches, but never an automation's piece or his screen's act (P25; A-26)", () => {
    const hand: Origin = { kind: "hand", trust: "personal", device: "laptop-ejemplo" };
    for (const name of [
      "entities.create",
      "entities.delete",
      "automations.run",
      "mail.send",
      "automations.create",
    ])
      expect(
        decide({ tool: reg.get(name), args: {}, control: null }, hand, counters),
        name,
      ).toEqual({ kind: "allow", rule: "P25" });
    const piece: ToolDef<"piece"> = {
      name: "mail.rule",
      effect: "piece",
      area: "boni",
      title: "Pieza",
      describe: "a piece of Boni",
      args: {},
      run: () => leaf(null, model),
    };
    expect(decide({ tool: piece, args: {}, control: null }, hand, counters)).toMatchObject({
      kind: "deny",
      rule: "P20",
    });
    // An action the list lacks is refused before anything (P0).
    expect(decide({ tool: null, args: {}, control: null }, hand, counters)).toMatchObject({
      kind: "deny",
      rule: "P0",
    });
  });

  it("stops a run with too many writes, and denies what it does not know (P11, P0)", () => {
    const values = rec({ titulo: leaf("x", user) }, model, true);
    expect(
      decide(call("entities.create", { type: leaf("tarea", model), values }), turn, {
        writes: 20,
        sensitiveReads: 0,
      }),
    ).toEqual({ kind: "confirm", rule: "P11" });
    // One call that writes many rows (an extension's change set, task 93) counts each; accepted in the Bandeja,
    // the owner has seen it whole and is not asked again.
    const many = {
      ...call("entities.create", { type: leaf("tarea", model), values }),
      rows: 25,
    };
    expect(decide(many, turn, counters)).toEqual({ kind: "confirm", rule: "P11" });
    expect(decide({ ...many, rows: 3 }, turn, counters)).toEqual({ kind: "allow", rule: "P1" });
    expect(decide(many, { kind: "accepted", trust: "personal" }, counters)).toEqual({
      kind: "allow",
      rule: "P1",
    });
    expect(decide({ tool: null, args: {}, control: null }, turn, counters)).toMatchObject({
      kind: "deny",
      rule: "P0",
    });
    expect(
      decide(call("entities.get", { id: leaf("e", user), extra: leaf(1, user) }), turn, counters),
    ).toMatchObject({ kind: "deny", rule: "P0" });
  });
});

describe("the tool registry fails closed", () => {
  const base = {
    name: "x.y",
    effect: "read" as const,
    area: "data" as const,
    title: "X",
    describe: "x",
    args: {},
    run: () => leaf(null, user),
  };
  it("refuses a tool, effect or argument without its classification", () => {
    expect(() => new ToolRegistry().register({ ...base, effect: "magic" as never })).toThrow(
      "unclassified effect",
    );
    expect(() =>
      new ToolRegistry().register({
        ...base,
        args: { a: { role: "whatever" as never, describe: "a" } },
      }),
    ).toThrow("has no role");
    expect(() =>
      new ToolRegistry().register({ ...base, args: { a: { role: "recipient", describe: "a" } } }),
    ).toThrow("a destination in a read tool");
    expect(() => new ToolRegistry().register({ ...base, effect: "send" })).toThrow(
      "without a destination",
    );
    expect(() => coreTools().freeze().register(base)).toThrow("frozen");
  });
  it("has no tool that leaves in production yet", () => {
    expect(
      coreTools()
        .all()
        .filter((t) => t.effect === "egress" || t.effect === "send"),
    ).toEqual([]);
  });
});

describe("the planner view", () => {
  it("turns what the planner may not see into handles, item by item", () => {
    const v = list(
      [
        rec({ titulo: leaf("Comprar pan", user) }, own),
        rec({ titulo: leaf("SECRETO del correo", ext) }, own),
      ],
      own,
    );
    const view = JSON.stringify(toPlannerView(v, "$s1"));
    expect(view).toContain("Comprar pan");
    expect(view).not.toContain("SECRETO");
    expect(view).toContain('"$handle":"$s1[1].titulo"');
  });
});

describe("confirmations against visual deception", () => {
  it("marks invisible and direction characters, mixed scripts and international domains", () => {
    expect(marksOf("hola")).toEqual([]);
    expect(marksOf(`pago${String.fromCodePoint(0x202e)}gnp.exe`)).toEqual(["bidi", "invisible"]);
    expect(marksOf(`ho${String.fromCodePoint(0x200b)}la`)).toEqual(["invisible"]);
    for (const c of [0xe0041, 0xe0100])
      expect(marksOf(`hola${String.fromCodePoint(c)}`)).toEqual(["invisible"]);
    expect(marksOf("аna@example.com")).toContain("mixed-script");
    expect(marksOf("ana@exámple.com")).toContain("punycode:xn--exmple-qta.com");
    expect(marksOf("x".repeat(2001))).toEqual(["long"]);
  });
});

describe("readers and functions", () => {
  it("shortens a refused reader's input the same way every time: a part of it, never more (AU-59, task 124)", () => {
    // A short text (a title, a name, a date) stays whole.
    expect(shortenText("Comprar pan")).toBe("Comprar pan");
    expect(shortenText("a".repeat(SHORT_KEEP))).toBe("a".repeat(SHORT_KEEP));
    // A long one keeps its first half, back to a space so no word is cut, and says it was cut.
    const long = "palabra ".repeat(100).trim();
    const half = shortenText(long);
    expect(half.endsWith(SHORT_MARK)).toBe(true);
    expect(long.startsWith(half.slice(0, -SHORT_MARK.length))).toBe(true);
    expect(half.slice(0, -SHORT_MARK.length).endsWith("palabra")).toBe(true);
    expect([...half].length).toBeLessThanOrEqual(Math.ceil(long.length / 2) + SHORT_MARK.length);
    // Never below SHORT_KEEP, and by characters, not code units.
    expect([...shortenText("ñ".repeat(300))].length).toBe(SHORT_KEEP + SHORT_MARK.length);
    // A list keeps its first half (one stays one), each item as it was; a record shortens each value.
    expect(shortenInput([1, 2, 3, 4, 5])).toEqual([1, 2, 3]);
    expect(shortenInput([{ t: "x".repeat(500) }])).toEqual([{ t: "x".repeat(500) }]);
    expect(shortenInput({ asunto: "Hola", cuerpo: long, n: 3, a: [1, 2] })).toEqual({
      asunto: "Hola",
      cuerpo: half,
      n: 3,
      a: [1],
    });
    // Deterministic: the same input, the same shortened input.
    expect(shortenInput({ cuerpo: long })).toEqual(shortenInput({ cuerpo: long }));
    // Why it failed, as the app says it, from the rule it broke.
    expect(readerFailure("text-too-long")).toBe("too-long");
    expect(readerFailure("line-too-long")).toBe("too-long");
    expect(readerFailure("count")).toBe("count");
    expect(readerFailure("text-link-or-html")).toBe("link");
    expect(readerFailure("keys")).toBe("shape");
    expect(readerFailure(null)).toBe("shape");
  });

  it("checks a reader's answer again: links, HTML, dates and options", () => {
    expect(checkReaderOutput("summarize", { text: "Un resumen." })).not.toBeNull();
    expect(checkReaderOutput("summarize", { text: "mira https://x.example" })).toBeNull();
    expect(checkReaderOutput("summarize", { text: "<img src=x>" })).toBeNull();
    expect(checkReaderOutput("summarize", { text: "ok", extra: 1 })).toBeNull();
    expect(checkReaderOutput("classify", { choice: "b" }, ["a", "b"])).not.toBeNull();
    expect(checkReaderOutput("classify", { choice: "c" }, ["a", "b"])).toBeNull();
    const task = { title: "Pagar", due: "2026-10-21", sender: null, message_id: null };
    expect(checkReaderOutput("extract_tasks", { tasks: [task] })).not.toBeNull();
    expect(checkReaderOutput("extract_tasks", { tasks: [{ ...task, due: "mañana" }] })).toBeNull();
    // A day that does not exist is none, for every reader that gives one (task 294).
    const due = [{ key: "vence", type: "date" as const, line: "" }];
    expect(checkExtract({ vence: "2024-02-29" }, due)).toEqual({ ok: { vence: "2024-02-29" } });
    for (const day of ["2026-02-29", "2026-02-30", "2026-04-31"]) {
      expect(checkReaderOutput("extract_tasks", { tasks: [{ ...task, due: day }] })).toBeNull();
      expect(checkExtract({ vence: day }, due)).toMatchObject({ fault: expect.anything() });
    }
    // Readers over a list: one line or one choice per text, in order; the counts are the code's.
    const lines = (ls: string[]) => ({ items: ls.map((line) => ({ line })) });
    expect(checkReaderOutput("summarize_each", lines(["a", "b"]), [], 2)).toEqual(
      lines(["a", "b"]),
    );
    expect(checkReaderOutput("summarize_each", lines(["a"]), [], 2)).toBeNull();
    expect(
      checkReaderOutput("summarize_each", lines(["a", "https://x.example"]), [], 2),
    ).toBeNull();
    // With options, each item has its kind (one of them), and the counts are the code's.
    const kinds = {
      items: [
        { line: "a", kind: "y" },
        { line: "b", kind: "x" },
      ],
    };
    expect(checkReaderOutput("summarize_each", kinds, ["x", "y"], 2)).toEqual({
      ...kinds,
      counts: [
        { option: "x", n: 1 },
        { option: "y", n: 1 },
      ],
    });
    expect(checkReaderOutput("summarize_each", lines(["a", "b"]), ["x", "y"], 2)).toBeNull();
    expect(checkReaderOutput("summarize_each", kinds, [], 2)).toBeNull();
    // label_each: each choice with the number of its text; a list that slipped is refused with its count right.
    const labels = (...choices: [number, string][]) => ({
      choices: choices.map(([n, choice]) => ({ n, choice })),
    });
    const three = labels([3, "b"], [1, "b"], [2, "a"]);
    expect(checkReaderOutput("label_each", three, ["a", "b"], 3)).toEqual({
      choices: ["b", "a", "b"],
      counts: [
        { option: "a", n: 1 },
        { option: "b", n: 2 },
      ],
    });
    expect(checkReaderOutput("label_each", labels([1, "c"]), ["a", "b"], 1)).toBeNull();
    expect(checkReaderOutput("label_each", labels([1, "a"]), ["a", "b"], 2)).toBeNull();
    for (const slipped of [
      labels([1, "a"], [1, "b"]),
      labels([1, "a"], [3, "b"]),
      labels([0, "a"], [1, "b"]),
      { choices: ["a", "b"] },
    ])
      expect(checkReader("label_each", slipped, ["a", "b"], 2)).toEqual({ fault: "number" });
    // A refused answer says the rule it breaks, never its content (task 29).
    expect(checkReader("summarize_each", lines(["a"]), [], 2)).toEqual({ fault: "count" });
    expect(checkReader("summarize_each", kinds, [], 2)).toEqual({ fault: "item-keys" });
    const variant = {
      items: [
        { line: "a", kind: "y" },
        { line: "b", kind: "X" },
      ],
    };
    expect(checkReader("summarize_each", variant, ["x", "y"], 2)).toEqual({ fault: "kind" });
    expect(checkReader("summarize_each", lines(["a", "https://x.example"]), [], 2)).toEqual({
      fault: "line-link-or-html",
    });
    expect(checkReader("label_each", labels([1, "c"]), ["a", "b"], 1)).toEqual({
      fault: "choice",
    });
    expect(checkReader("classify", { choice: "c" }, ["a", "b"])).toEqual({ fault: "choice" });
    expect(checkReader("extract_tasks", { tasks: [{ ...task, due: "mañana" }] })).toEqual({
      fault: "due",
    });
    expect(checkReader("summarize", { text: "x".repeat(2001) })).toEqual({
      fault: "text-too-long",
    });
    expect(checkReader("summarize", "no")).toEqual({ fault: "not-an-object" });
  });
  it("D-172 · who sent a mail, copied from its header with the address, is no HTML; HTML and links still are", () => {
    const task = { title: "Enviar el informe", due: null, sender: null, message_id: null };
    // Who sent it, copied from the mail's own header, is no HTML (D-172); HTML still is.
    expect(
      checkReader("extract_tasks", {
        tasks: [{ ...task, sender: "Marta Ejemplo <ejemplo.marta@example.com>" }],
      }),
    ).toMatchObject({ ok: { tasks: [{ sender: "Marta Ejemplo (ejemplo.marta@example.com)" }] } });
    expect(
      checkReader("extract_tasks", { tasks: [{ ...task, sender: "<img src=x@y onerror=z>" }] }),
    ).toEqual({ fault: "sender" });
    expect(
      checkReader("extract_tasks", { tasks: [{ ...task, sender: "Marta <https://x.example>" }] }),
    ).toEqual({ fault: "sender" });
  });
  it("the options a reader may answer with go in its schema as an enumeration (task 29)", () => {
    expect(readerSchema("summarize_each", ["x", "y"])).toMatchObject({
      properties: { items: { items: { properties: { kind: { enum: ["x", "y"] } } } } },
    });
    expect(readerSchema("label_each", ["x", "y"])).toMatchObject({
      properties: { choices: { items: { properties: { choice: { enum: ["x", "y"] } } } } },
    });
    expect(readerSchema("classify", ["x", "y"])).toMatchObject({
      properties: { choice: { enum: ["x", "y"] } },
    });
    // Without options there is no enumeration (an empty one is not a schema), and no "kind" at all.
    expect(JSON.stringify(readerSchema("summarize_each", []))).not.toMatch(/enum|kind/);
    expect(JSON.stringify(readerSchema("classify", []))).not.toContain("enum");
    // The enumeration survives what the APIs accept of a schema.
    expect(JSON.stringify(apiSchema(readerSchema("classify", ["x"])))).toContain('"enum":["x"]');
  });
  it("functions keep the lowest label and mark what they make as derived", () => {
    const r = callFn("concat", [leaf("ana", user), leaf("@x.example", ext)], "2026-10-20");
    expect(r).toMatchObject({
      t: "v",
      value: "ana@x.example",
      derived: true,
      label: { integrity: "external" },
    });
    const n = callFn("count", [list([leaf(1, ext)], own)], "2026-10-20");
    expect(n).toMatchObject({ value: 1, label: { integrity: "external" } });
    expect(
      callFn("add_days", [leaf("2026-10-30", user), leaf(3, model)], "2026-10-20"),
    ).toMatchObject({ value: "2026-11-02" });
    // A day that does not exist is none: 31 February is never counted from as 3 March (task 234).
    for (const day of ["2026-02-31", "2026-04-31", "2026-13-01", "2026-05-00"])
      expect(() => callFn("add_days", [leaf(day, user), leaf(1, model)], "2026-10-20")).toThrow(
        "not-a-date",
      );
    expect(
      callFn("add_days", [leaf("2028-02-29", user), leaf(1, model)], "2026-10-20"),
    ).toMatchObject({ value: "2028-03-01" });
  });
  it("a key through a list takes it from every item, one level flat, with the labels that decided its length", () => {
    // Two reads with "each": the first found one task, the second (a mail from outside) none.
    const title = leaf("Enviar el informe", ext);
    const task = rec({ title }, ext);
    const reads = list(
      [rec({ tasks: list([task], ext) }, ext), rec({ tasks: list([], own) }, own)],
      model,
    );
    const all = at(reads, ["tasks"]);
    expect(all).toMatchObject({ t: "list", derived: true, label: { integrity: "external" } });
    expect(all?.t === "list" && all.items).toEqual([task]);
    expect(at(reads, ["tasks", 0, "title"])).toBe(title);
    expect(at(reads, ["tasks", "title"])).toMatchObject({
      t: "list",
      items: [{ value: "Enviar el informe" }],
    });
    // A key no item has is wrong (nothing, as for a record); an empty list stays an empty list.
    expect(at(reads, ["tareas"])).toBeNull();
    expect(at(list([], own), ["tasks"])).toMatchObject({ t: "list", items: [] });
    expect(atOrNull(reads, ["tareas"])).toMatchObject({ t: "v", value: null });
    expect(atOrNull(reads, ["tasks"])).toMatchObject({ t: "list", items: [task] });
  });
  it("neutralizes remote resources (P17)", () => {
    expect(neutralize("![x](https://evil.example/a.png?q=1) <img src=x> <iframe>")).toBe(
      "x (https:⁄⁄evil.example/a.png?q=1) &lt;img src=x> &lt;iframe>",
    );
  });
  it("neutralizes the images Markdown writes in other ways: by a name, over lines, with brackets in their words (P17)", () => {
    const named = "[x]: https://evil.example/a.png?q=1";
    const odd = [
      `![foto][x]\n\n${named}`,
      `![x][]\n\n${named}`,
      `Mira ![x]\n\n> ${named}`,
      "![una [foto] de ayer](https://evil.example/a.png?q=1)",
      "![una\n[foto]](https://evil.example/a.png?q=1)",
      "![[foto]](https://evil.example/a.png?q=1)",
    ];
    for (const text of odd) {
      expect(neutralize(text)).not.toMatch(/!\[/);
      // His own, with something added elsewhere, stays; with another address, no.
      expect(neutralize(`${text}\n\nMás.`, text)).toBe(`${text}\n\nMás.`);
      const other = text.replace("evil.example", "peor.example");
      expect(neutralize(other, text)).not.toMatch(/!\[/);
    }
    // A name given first wins in Markdown: a new one takes his image elsewhere.
    const his = `![foto][x]\n\n${named}`;
    expect(neutralize(`[x]: https://peor.example\n\n${his}`, his)).not.toMatch(/!\[/);
    // What loads nothing is not touched.
    for (const text of ["![[Nota]] y vec![1, 2]", "¡Hola![1] y [un enlace](https://a.example)"])
      expect(neutralize(text)).toBe(
        text.startsWith("¡") ? "¡Hola! [1] y [un enlace](https://a.example)" : text,
      );
  });
  it("neutralizes a text full of open brackets in little time (P17)", TIMED, () => {
    const at = cpu();
    neutralize(`${"![".repeat(60_000)}\n[x]: y`);
    neutralize("[\n".repeat(60_000));
    under(cpu() - at, 2_000, "cpu", "P17 over 120,000 brackets");
  });
  it("neutralizes what a model adds to a text, and leaves as they were the images the text already had (P17)", () => {
    const had = 'Uno.\n\n![mapa](https://ejemplo.example/mapa.png)\n\n<img src="a.png">\n';
    expect(neutralize(`${had}Más.`, had)).toBe(`${had}Más.`);
    // Another address, or the same one said another way, is the model's.
    const added = "![mapa](https://ejemplo.example/mapa.png?q=dato) <img src=x>";
    expect(neutralize(`${had}${added}`, had)).toBe(
      `${had}mapa (https:⁄⁄ejemplo.example/mapa.png?q=dato) &lt;img src=x>`,
    );
    // Nor what goes on from where the old one is cut: an address with brackets, a sign in an attribute, a line below.
    const cut = [
      ["![m](https://ejemplo.example/a_(b).png)", "![m](https://ejemplo.example/a_(b).png?q=dato)"],
      [
        '<img alt="a > b" src="https://ejemplo.example/x">',
        '<img alt="a >" src="https://otro.example/?q=dato">',
      ],
      ['<img\nsrc="https://ejemplo.example/x">', '<img\nsrc="https://otro.example/?q=dato">'],
      ["![m](\nhttps://ejemplo.example/x)", "![m](\nhttps://otro.example/?q=dato)"],
    ];
    for (const [was, now] of cut) expect(neutralize(now as string, was)).not.toBe(now);
    expect(neutralize(cut[0]?.[0] as string, cut[0]?.[0])).toBe(cut[0]?.[0]);
    // A tag that holds something never stays: what it holds may be other words.
    const code = "<script>\nuno()\n</script>";
    expect(neutralize("<script>\ndos()\n</script>", code)).toBe("&lt;script>\ndos()\n&lt;/script>");
  });
});

describe("where a date stands from today, for a reader that writes for the owner (task 67)", () => {
  it("the readers that read dates from a message count them from its own date (task 67)", () => {
    expect(READER_PROMPTS.extract_tasks).toContain("count from the message's own date");
    expect(READER_PROMPTS.read_message).toContain('the day the e-mail was sent ("Fecha")');
    for (const r of ["summarize", "summarize_each", "answer_about"] as const)
      expect(READER_PROMPTS[r], r).toContain("count from that message's own date");
  });
  it("says today, yesterday, tomorrow and a few days either way; nothing for far ones", () => {
    expect(dayFromToday("2026-11-05", "2026-11-05")).toBe("today");
    expect(dayFromToday("2026-11-04", "2026-11-05")).toBe("yesterday");
    expect(dayFromToday("2026-11-06", "2026-11-05")).toBe("tomorrow");
    expect(dayFromToday("2026-11-02", "2026-11-05")).toBe("3 days ago");
    expect(dayFromToday("2026-11-09", "2026-11-05")).toBe("in 4 days");
    expect(dayFromToday("2026-10-01", "2026-11-05")).toBe("35 days ago");
    expect(dayFromToday("2026-01-01", "2026-11-05")).toBeNull();
  });
  it("marks each date of an input, an instant by its day where the owner lives, and leaves everything else", () => {
    const today = "2026-11-05";
    // 23:30 UTC on the 3rd is already the 4th in Madrid: yesterday.
    expect(
      withDays(
        { de: "Lucía", fecha: "2026-11-03T23:30:00Z", texto: "nos vemos hoy a las 12", n: 3 },
        today,
        "Europe/Madrid",
      ),
    ).toEqual({
      de: "Lucía",
      fecha: "2026-11-03T23:30:00Z (yesterday: Wednesday 4 November)",
      texto: "nos vemos hoy a las 12",
      n: 3,
    });
    // A far day keeps its weekday (task 72), without where it stands.
    expect(withDays(["2026-11-05", "2025-01-01", "no es fecha"], today, "Europe/Madrid")).toEqual([
      "2026-11-05 (today: Thursday 5 November)",
      "2025-01-01 (Wednesday 1 January)",
      "no es fecha",
    ]);
    // One the calendar does not have is never told as the day it would roll over to (task 294).
    const none = ["2026-02-30", "2026-11-31T10:00:00Z"];
    expect(withDays(none, today, "Europe/Madrid")).toEqual(none);
    expect(dayName("2026-11-06")).toBe("Friday 6 November");
  });
  it("finds a relative day in what a reader wrote, not a time of day (task 72)", () => {
    for (const s of [
      "el viernes por la mañana",
      "esta semana hay junta",
      "el próximo lunes",
      "la semana que viene",
      "este viernes",
      "dentro de dos días",
      "el fin de semana",
      "next week",
      "Mañana hay junta",
      "la reunión es pasado mañana",
      "Lo dijo ayer",
      "esta tarde llega el paquete",
      "anoche escribió",
      "a meeting tomorrow",
      "de mañana no pasa",
    ])
      expect(relativeDayIn({ items: [{ line: s }] }), s).toBe(true);
    for (const s of [
      "el lunes 9 por la mañana",
      "a las 10 de la mañana",
      "las mañanas de los martes",
      "Hoyos y Cía. escribe",
      "el miércoles 4 a las 12",
      "el viernes, 6 de noviembre",
      "hoy en día todo va por correo",
      "hoy por hoy no hay plazas",
      "cada mañana revisa el buzón",
      "a media mañana",
      "una mañana de mayo",
      "la  mañana del jueves 5",
    ])
      expect(relativeDayIn({ text: s }), s).toBe(false);
    // Only what is written for the owner: a kind the plan gave is not a day said.
    expect(relativeDayIn({ items: [{ line: "Lucía pide el acta", kind: "Hoy" }] })).toBe(false);
  });
});

describe("a new collection's columns, as the planner writes them (D-128)", () => {
  const code = (text: Parameters<typeof columnsSaid>[0]) => {
    try {
      return columnsSaid(text);
    } catch (e) {
      return e instanceof ToolError ? e.code : e;
    }
  };
  it("D-128 · one text, a column at a time, with a list's options; a name may have a colon or a parenthesis", () => {
    expect(
      columnsSaid("Autor: text; Estado: select (Por leer, Leído; ya);\n Nota (1-5): number"),
    ).toEqual([
      { name: "Autor", type: "text" },
      { name: "Estado", type: "select", options: ["Por leer", "Leído; ya"] },
      { name: "Nota (1-5)", type: "number" },
    ]);
    expect(columnsSaid("Hora: salida: time")).toEqual([{ name: "Hora: salida", type: "time" }]);
    expect([columnsSaid(null), columnsSaid(""), columnsSaid(" ; ")]).toEqual([[], [], []]);
  });
  it("D-128 · what does not read is refused by its reason, never left out", () => {
    expect(code("Autor")).toBe("bad-columns");
    expect(code("Autor: text; Estado")).toBe("bad-columns");
    expect(code("Autor: relation")).toBe("column-type");
    expect(code("Estado: select")).toBe("column-needs-options");
    expect(code("Autor: text (a, b)")).toBe("column-not-a-list");
    expect(code(Array.from({ length: 61 }, (_, i) => `c${i}: text`).join(";"))).toBe(
      "too-many-columns",
    );
    expect(code("Autor: text; AUTOR: number")).toBe("column-taken");
    expect(code(["Autor: text"])).toBe("bad-argument");
    // As long as it may be and of the worst shape, at once (A-55).
    expect(code(":a ".repeat(4000))).toBe("bad-columns");
  });
});
