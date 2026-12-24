// The conversion of the saved flows to automations (docs/automatizaciones.md §5.13, phase F16): when it happens,
// what it keeps, how it is undone, what happens to what was under way and to the old runs, and the order in which
// the old engine goes (AU-150, AU-152, AU-225, AU-226, AU-227, AU-228, with AU-230's case of a converted write).
//
// The real store per test, invented flows shaped like a person's (generated ids, several versions, a draft half done,
// one flow per shape the old engine allows: by hand with a form, by hand alone, by the clock, by a mail, Boni's), a
// year of runs for the times (A-15: 50 flows with 60 versions, 20,000 runs with 200,000 steps, their clock from
// `@boni/pace`), and no model. What is still `todo` is S2's, P1's or the removal's (the rule's «Falta»).

import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  decide,
  fakePlanner,
  LANGUAGE,
  leaf,
  type Origin,
  type Plan,
  planToAutomation,
} from "@boni/agent";
import { BONI_ACTION_TYPE, consentOf, parseAutomation } from "@boni/automations";
import { label, newId } from "@boni/entities";
import { cpu, measure, TIMED, under } from "@boni/pace";
import { AUTOMATION_FAILED_IN_SQL, openUserStore, type UserStore } from "@boni/store";
import { SYS } from "@boni/views";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { jsBox } from "../../../../packages/agent/test/convert.test-util.ts";
import { ACTION_MCP, ACTIONS, ROUTE_ACTIONS, ROUTE_RUNS, runAction } from "../actions.ts";
import { AgentHost, switchFlow, trashFlow } from "../agent.ts";
import { DataError } from "../data.ts";
import { FlowScheduler, lastSlot } from "../flowScheduler.ts";
import { checkFlow, flowsView, REVIEW_FLOW } from "../flows.ts";
import { deleteFlowRow, flowsCollection, updateFlowRow } from "../flowsCollection.ts";
import { mcpToolNames } from "../mcp.ts";
import { ROUTES } from "../routes.ts";
import { seed } from "../seed.test-util.ts";
import { wireBoni } from "./boni.ts";
import { BAND_CLOSED, conversionList } from "./conversion.ts";
import {
  COPY_CHUNK,
  conversionReport,
  convertFlow,
  convertFlows,
  copyBeforeRuns,
  keepBoniFlows,
  reconvertFlow,
  revertFlow,
  wireDryConversion,
} from "./convert.ts";
import { pruneRuns } from "./keep.ts";
import { publish, setEnabled, versionsOf } from "./publish.ts";
import { drawReview } from "./review.ts";
import { CONVERSION_ROUTES, NOT_IN_MCP, SHARED_DEVICE_ROUTES } from "./routes.ts";
import {
  CREATE as CREATE_STEP,
  docOf,
  folder,
  HAND,
  HOUR,
  NOW,
  notes,
  OUTSIDE,
  OWNER,
  ok,
  PEDIDO,
  ran,
  START,
  type StepSpec,
  scheduler,
  seeded,
  ZONE,
} from "./run.test-util.ts";
import { answerAsk, runView, settled, undoAutomationRun } from "./runs.ts";
import { automationView, keepDraft, publishedOf, testAutomation } from "./service.ts";
import { askCardId } from "./waits.ts";

const DAY = 24 * HOUR;
const lit = (v: unknown) => ({ lit: v });
const ref = (r: string) => ({ ref: r });
const fn = (name: string, ...args: unknown[]) => ({ fn: name, args });
const plan = (...steps: unknown[]) => ({ version: 1, steps });

/** Its plans, as the old editor saved them, over the seeded «Pedido» (run.test-util.ts `seeded`). */
const COUNT = plan({
  id: "n",
  op: "call",
  tool: "entities.aggregate",
  args: { type: lit("pedido"), op: lit("count") },
});
const CREATE = (nota: unknown) =>
  plan({
    id: "c",
    op: "call",
    tool: "entities.create",
    args: { type: lit("pedido"), values: fn("obj", lit("nota"), nota) },
  });
/**
 * An update by an id a search of every collection found: which collection its row is in is not known before it runs,
 * so it has no step of the new engine (`noCollection`, AU-223).
 */
const UPDATE = plan(
  { id: "q", op: "call", tool: "entities.search", args: { text: lit("pedido") } },
  {
    id: "u",
    op: "call",
    tool: "entities.update",
    args: { id: ref("$q[0].id"), values: fn("obj") },
  },
);
/** An action of Boni's with no step of its own: «Acción de Boni». */
const ACTION = plan({
  id: "a",
  op: "call",
  tool: "otra.accion",
  args: { texto: lit("de ejemplo") },
});

/** A `classify` of the reading model: «Clasificar», an AI step (AU-224). */
const CLASSIFY = plan({
  id: "k",
  op: "read",
  reader: "classify",
  input: lit("un texto de ejemplo"),
  params: { options: lit(["urgente", "normal"]) },
});

const MANUAL = { manual: true, inputs: [{ name: "nota" }] };
const ALONE = { manual: true };
const DAILY = { schedule: { every: "day", at: "08:00" } };
/** A «Preguntar» that waits for his «Sí» or «No» (AU-203). */
const ASKS: StepSpec = ["Preguntar", "ask", { question: "¿Lo creo?", answer: "yesNo" }];

const f = folder("conversion");
afterAll(() => f.done());
let store: UserStore;
beforeEach(() => {
  store = f.store();
  // Boni's code reached: «Acción de Boni» validates, as on the server (main.ts). No call reaches it in these tests.
  wireBoni({
    reaches: () => true,
    agentOf: () => {
      throw new Error("no Boni call in these tests");
    },
  });
});
afterEach(() => {
  wireBoni(null);
  store.close();
});

/** A flow of the person's: a generated id, `versions` saves of its plans, each a day after the one before. */
function flow(
  o: {
    name?: string;
    trigger?: unknown;
    plans?: unknown[];
    by?: string;
    enabled?: boolean;
    created?: number;
    id?: string;
  } = {},
  s: UserStore = store,
): string {
  const id =
    o.id ?? `${(o.name ?? "flujo").toLowerCase().replace(/\W+/g, "-")}-${newId("f").slice(-6)}`;
  const plans = o.plans ?? [COUNT];
  plans.forEach((p, i) => {
    s.journal.saveFlow({
      id,
      name: o.name ?? "Flujo de ejemplo",
      trigger: o.trigger ?? ALONE,
      inputs: [],
      plan: p,
      layout: null,
      by: o.by ?? "user",
      enabled: o.enabled ?? true,
      created: (o.created ?? NOW - 400 * DAY) + i * DAY,
    });
  });
  return id;
}

/** A host with no model, its store seeded: what an old run's proposal and question are answered through. */
function hosted(): { host: AgentHost; s: UserStore } {
  const dir = join(f.dir, `host-${randomUUID()}`);
  mkdirSync(join(dir, "users"), { recursive: true });
  const host = new AgentHost({ dataDir: dir, providers: null });
  const s = host.store(1);
  seeded(s);
  return { host, s };
}

/** A finished run of a flow of before, as the old engine kept it. */
function oldRun(s: UserStore, id: string, at: number, status = "done", origin = "turn"): string {
  const run = randomUUID();
  const version = s.journal.flow(id)?.version ?? 1;
  s.journal.startRun({
    id: run,
    turn: null,
    origin,
    device: "d_portatil",
    started: at,
    flow: id,
    flowVersion: version,
  });
  s.journal.finishRun(run, status, null, at + 1_500);
  return run;
}

describe("the saved flows converted to automations (F16)", () => {
  // «Ejecuciones» of «Leer correo» with a year of mail (AU-227) is timed in mail.test.ts («AU-253 AU-220 · …»).
  it.todo(
    "AU-228 · no id has at once a flow that runs and an automation that is on, and the files already moved import nothing of the old engine",
  );
  it.todo(
    "AU-152 · after the removal nothing imports the old engine or the old editor, and nothing that runs reads the archived flow tables",
  );

  it("AU-223 · everything a flow can be saved with (`checkFlow`) has its step, but a closed list, each said by its name and its reason", () => {
    const { host, s } = hosted();
    try {
      const row = s.create(PEDIDO, {}, { actor: "user" }).entity.id;
      const trigger = { manual: true };
      /** Null when a flow cannot be saved with it; else what has no step of it. */
      const said = (step: Record<string, unknown>): string[] | null => {
        const p = plan({ id: "x", ...step });
        const o = { modules: ["tasks", "events"], mailType: null };
        if (checkFlow(s, host.tools, { trigger, plan: p }, o).problems.length) return null;
        const c = planToAutomation({
          id: "e_ejemplo",
          name: "Flujo de ejemplo",
          plan: p as Plan,
          trigger,
          from: "flow",
          rowCollection: () => "pedido",
        });
        expect(c.complete).toBe(c.untranslated.length === 0);
        return c.untranslated.map((u) => `${u.what} · ${u.reason}`);
      };
      const two = fn("list", lit("uno"), lit("dos"));
      const steps: [string, Record<string, unknown>][] = [
        // Every action the server registers, with what it needs: his collection, a row of it, a definition.
        ...host.tools.all().map((t): [string, Record<string, unknown>] => {
          const need = Object.entries(t.args).filter(([, a]) => a.required);
          const args = need.map(([k, a]): [string, unknown] => {
            if (k === "type") return [k, lit("pedido")];
            if (k === "values") return [k, fn("obj", lit("nota"), lit("de ejemplo"))];
            if (k === "op") return [k, lit("count")];
            return [k, lit(a.role === "definition" ? {} : row)];
          });
          return [t.name, { op: "call", tool: t.name, args: Object.fromEntries(args) }];
        }),
        ...LANGUAGE.readers.map((r): [string, Record<string, unknown>] => {
          const params =
            r === "classify"
              ? { options: two }
              : r === "fill"
                ? { fields: fn("list", fn("obj", lit("key"), lit("titulo"))) }
                : {};
          return [r, { op: "read", reader: r, input: lit("Un texto de ejemplo"), params }];
        }),
        ...LANGUAGE.asks.map((control): [string, Record<string, unknown>] => [
          `ask ${control}`,
          {
            op: "ask",
            control,
            prompt: lit("¿Seguimos?"),
            ...(control === "choice" || control === "several" ? { options: two } : {}),
          },
        ]),
        ...LANGUAGE.replies.map((component): [string, Record<string, unknown>] => [
          `reply ${component}`,
          {
            op: "reply",
            component,
            data:
              component === "number"
                ? { value: lit(1) }
                : component === "text"
                  ? { template: lit("Hecho") }
                  : {},
          },
        ]),
        // What each takes besides what it needs.
        [
          "classify with its question",
          {
            op: "read",
            reader: "classify",
            input: lit("Un texto"),
            params: { options: two, question: lit("¿Cuál?") },
          },
        ],
        [
          "label_each with its question",
          {
            op: "read",
            reader: "label_each",
            input: two,
            params: { options: two, question: lit("¿Cuál?") },
          },
        ],
        [
          "summarize_each with its question",
          {
            op: "read",
            reader: "summarize_each",
            input: two,
            params: { question: lit("¿Qué dice?") },
          },
        ],
        [
          "a why",
          {
            op: "call",
            tool: "entities.create",
            why: lit("Porque sí"),
            args: { type: lit("pedido"), values: fn("obj", lit("nota"), lit("de ejemplo")) },
          },
        ],
        [
          "reply number with its unit",
          { op: "reply", component: "number", data: { value: lit(1), unit: lit("€") } },
        ],
        [
          "reply number with its caption",
          { op: "reply", component: "number", data: { value: lit(1), caption: lit("Total") } },
        ],
      ];
      const saved = steps.flatMap(([name, step]) => {
        const why = said(step);
        return why ? [[name, why] as const] : [];
      });
      // Most of the language is there: what it refuses is the turn's, the screen's or a piece's.
      expect(saved.length).toBeGreaterThan(70);
      expect(Object.fromEntries(saved.filter(([, why]) => why.length))).toEqual({
        // Boni's own readers, outside its automation.
        read_message: ["reader:read_message · pieceNotHere"],
        review_reading: ["reader:review_reading · pieceNotHere"],
        // Fields worked out as it runs.
        fill: ["reader:fill · notExpressible"],
        // The conversation's: nobody answers them in a flow.
        "ask file": ["ask:file · turnOnly"],
        "ask rehearsal": ["ask:rehearsal · turnOnly"],
        // A reader's question, a why and a number's words: their steps have no place for them.
        "classify with its question": ["classify.question · laterPhase"],
        "label_each with its question": ["label_each.question · laterPhase"],
        "summarize_each with its question": ["summarize_each.question · laterPhase"],
        "a why": ["form:why · laterPhase"],
        "reply number with its unit": ["reply:number · laterPhase"],
        "reply number with its caption": ["reply:number · laterPhase"],
        // With no rows of a query just before them (AU-222).
        "reply list": ["reply:list.caption · notExpressible"],
        "reply table": ["reply:table.caption · notExpressible"],
        "reply chart": ["reply:chart.caption · notExpressible"],
      });
      // A collection chosen as it runs among some written ones: saved, and said (its «Elegir rama» is not built).
      expect(
        said({
          op: "call",
          tool: "entities.create",
          args: {
            type: fn("case", lit("uno"), lit("uno"), lit("pedido"), lit("dos"), lit("pedido")),
            values: fn("obj", lit("nota"), lit("de ejemplo")),
          },
        }),
      ).toEqual(["fn:case@type · chooses"]);
    } finally {
      host.close();
    }
  });

  it("AU-150 · S1: the dry report runs on a copy and says, by the flows' order, how many convert, which step types they get, «Lo que cambia», why the rest stay and which can be replayed; no name or text of the person's", () => {
    flow({ name: "Apuntar pedido", trigger: MANUAL, plans: [CREATE(ref("$nota"))] });
    const daily = flow({ name: "Contar pedidos", trigger: DAILY });
    oldRun(store, daily, NOW - DAY, "done", "background");
    flow({ name: "Arreglar pedido", plans: [UPDATE] });
    flow({ name: "Leer correo", id: "leer-correo", trigger: { created: "correo" }, by: "preset" });
    const r = conversionReport(store, NOW);
    expect(r).toMatchObject({ flows: 4, converted: 2, kept: 1, left: 1, runsToCopy: 1 });
    expect(r.replay).toEqual({ byClock: 1, byHand: 0, inputsNotKept: 0, neverRan: 1 });
    expect(r.reasons).toEqual({ "tool:entities.update:noCollection": 1, notTheUsers: 1 });
    expect(Object.keys(r.stepTypes).sort()).toEqual(["collection", "manual", "schedule"]);
    expect(r.changes.asksNow).toBe(1);
    const text = JSON.stringify(r);
    for (const words of ["Apuntar", "Contar", "Arreglar", "Leer correo", "pedido"])
      expect(text).not.toContain(words);
  });

  it("AU-225 · S1: at the store's opening each flow of the person's started by hand or by the clock is an automation with its id, name, switch and hours, and a second opening changes nothing", () => {
    const dir = join(f.dir, `host-${randomUUID()}`);
    mkdirSync(join(dir, "users"), { recursive: true });
    const s = openUserStore(join(dir, "users", "1.db"), { now: () => NOW });
    seeded(s);
    const byHand = flow(
      { name: "Apuntar pedido", trigger: MANUAL, plans: [CREATE(ref("$nota"))] },
      s,
    );
    const daily = flow({ name: "Contar pedidos", trigger: DAILY, enabled: false }, s);
    const mail = flow({ name: "Leer correo", trigger: { created: "correo" }, by: "preset" }, s);
    s.close();
    const host = new AgentHost({ dataDir: dir, providers: null });
    try {
      const opened = host.store(1);
      const j = opened.journal;
      expect(j.automation(byHand)).toMatchObject({ enabled: true, published: 1 });
      expect(j.automation(daily)).toMatchObject({ enabled: false, published: 1 });
      expect(j.automationDraft(byHand)?.name).toBe("Apuntar pedido");
      // Its hours: the «Programada» of the flow's schedule.
      const sched = parseAutomation(JSON.parse(j.automationDraft(daily)?.doc ?? "{}"));
      expect(sched.steps.find((x) => x.type === "schedule")).toBeTruthy();
      // Boni's own and a preset's stay flows (S2); only the person's leave `flows()`.
      expect(j.automation(mail)).toBeNull();
      const listed = j.flows().map((x) => x.id);
      expect(listed).toContain(mail);
      expect(listed).not.toContain(byHand);
      expect(listed).not.toContain(daily);
      // Again: nothing new is written.
      const before = j.flowConversions();
      const again = convertFlows(opened, NOW + HOUR);
      expect(again.every((o) => o.state === "already" || o.state === "left")).toBe(true);
      expect(j.flowConversions()).toEqual(before);
    } finally {
      host.close();
    }
  });

  it("AU-225 · S1: each version of a flow that converts whole is a version of its automation, in order, with its date and author and «Convertida» naming the flow version; the rest are counted", () => {
    const id = flow({
      trigger: MANUAL,
      plans: [CREATE(lit("una")), UPDATE, CREATE(lit("dos")), CREATE(ref("$nota"))],
    });
    expect(convertFlow(store, id, NOW)).toMatchObject({
      state: "converted",
      versions: 3,
      skipped: 1,
    });
    const v = versionsOf(store, id);
    if ("error" in v) throw new Error(v.error);
    expect(v.running).toBe(3);
    expect(v.versions.map((x) => [x.n, x.flow, x.by, x.at])).toEqual([
      [3, 4, "user", NOW - 397 * DAY],
      [2, 3, "user", NOW - 398 * DAY],
      [1, 1, "user", NOW - 400 * DAY],
    ]);
    // The draft is the running version's document; «Lo que cambia» and the skipped count are the view's.
    const view = automationView(store, id);
    if ("error" in view) throw new Error(view.error);
    expect(view.conversion).toMatchObject({ state: "converted", skipped: 1 });
    expect(view.conversion?.changes).toContain("asksNow");
  });

  it("AU-225 · S1: «Volver al formato anterior» leaves the flow running as it was and the automation off; «Convertir otra vez» comes back only while the flow has no version the automation lacks; nothing is deleted from the old tables", () => {
    const id = flow({ trigger: DAILY, plans: [COUNT, COUNT] });
    const run = oldRun(store, id, NOW - DAY, "done", "background");
    const plain = () => ({ flows: store.journal.flowVersions(id), run: store.journal.run(run) });
    const was = plain();
    convertFlow(store, id, NOW);
    expect(store.journal.flows().map((x) => x.id)).not.toContain(id);
    expect(revertFlow(store, id, NOW + HOUR)).toBe(true);
    expect(store.journal.automation(id)?.enabled).toBe(false);
    expect(store.journal.flows().map((x) => x.id)).toContain(id);
    expect(plain()).toEqual(was);
    // Again, and back: the automation on from now.
    expect(reconvertFlow(store, id, NOW + 2 * HOUR)).toBe("ok");
    expect(store.journal.automation(id)?.enabled).toBe(true);
    expect(store.journal.flows().map((x) => x.id)).not.toContain(id);
    // Changed while it ran as before: not converted again by this.
    revertFlow(store, id, NOW + 3 * HOUR);
    flow({ id, trigger: DAILY, plans: [CREATE(lit("tres"))], created: NOW + 3 * HOUR });
    expect(reconvertFlow(store, id, NOW + 4 * HOUR)).toBe("changed");
    expect(store.journal.automation(id)?.enabled).toBe(false);
  });

  it("AU-228 · S1: a flow whose running version does not convert whole stays a flow, off, saying why step by step, and is tried again at the next opening; one id never runs on both", () => {
    const kept = flow({ plans: [COUNT, UPDATE] });
    const done = flow({ plans: [UPDATE, COUNT] });
    convertFlows(store, NOW);
    expect(store.journal.flowConversion(kept)).toMatchObject({
      state: "kept",
      reasons: [{ step: "u", what: "tool:entities.update", reason: "noCollection" }],
    });
    expect(store.journal.automation(kept)).toBeNull();
    expect(store.journal.automation(done)?.enabled).toBe(true);
    // One engine per id: what `flows()` lists (the old scheduler's and the planner's) has no automation on, and the
    // one kept does not run on the engine of before either (AU-150).
    for (const x of store.journal.flows())
      expect(store.journal.automation(x.id)?.enabled ?? false).toBe(false);
    expect(store.journal.flowOff(kept)).toEqual([
      { step: "u", what: "tool:entities.update", reason: "noCollection" },
    ]);
    // The next opening asks again and, with the same answer, writes nothing.
    expect(convertFlow(store, kept, NOW + DAY)).toEqual({ id: kept, state: "already" });
  });

  it("AU-228 · a flow that compares with an option its field no longer has converts, on, and runs: only «Publicar» stops that", async () => {
    seed(
      store,
      [
        {
          key: "tarea",
          name: "Tarea",
          folder: "tareas/",
          fields: { estado: { type: "select", options: ["abierta", "hecha"] } },
        },
      ],
      { "tareas/una.md": "---\nestado: abierta\n---\n# Una\n" },
    );
    const args = { type: lit("tarea"), field: lit("estado"), equals: lit("o_vieja") };
    const id = flow({ plans: [plan({ id: "q", op: "call", tool: "entities.query", args })] });
    expect(convertFlow(store, id, NOW)).toMatchObject({ state: "converted" });
    expect(store.journal.automation(id)?.enabled).toBe(true);
    const start = publishedOf(store, id)?.automation.steps.find((x) => x.type === "manual")?.id;
    expect((await ran(store, id, String(start))).state).toBe("done");
  });

  it("AU-150 · S1: a flow of his that cannot be converted is off on every path of the engine of before, with why, and his switch stays as he left it (decided 2026-12-03: off for now)", async () => {
    const { host, s } = hosted();
    try {
      const kept = flow({ name: "Arreglar pedido", trigger: DAILY, plans: [UPDATE] }, s);
      const byHand = flow({ name: "Arreglar a mano", trigger: ALONE, plans: [UPDATE] }, s);
      convertFlows(s, NOW);
      expect(s.journal.flowConversion(kept)?.state).toBe("kept");
      // Nothing of his changes: the switch he left on is still on in his data.
      expect(s.journal.flow(kept)?.enabled).toBe(true);
      // The clock of before does not start it, at its hour or after.
      let clock = NOW + DAY;
      const sched = new FlowScheduler({ host, accounts: () => [1], tz: ZONE, now: () => clock });
      expect(sched.tick()).toHaveLength(0);
      clock += DAY;
      expect(sched.tick()).toHaveLength(0);
      expect(s.journal.flowRuns(kept).runs).toBe(0);
      // Turning it on is refused, saying why; turning it off is his to do, and stays.
      expect(switchFlow(host, 1, byHand, true)).toEqual({ error: "unconvertible" });
      const row = `${SYS.flows.row}${kept}`;
      expect(() =>
        updateFlowRow(s, row, { [SYS.flows.state]: SYS.flows.on }, () => [], NOW),
      ).toThrow("flow-unconvertible");
      expect(switchFlow(host, 1, byHand, false)).toBeNull();
      expect(s.journal.flow(byHand)?.enabled).toBe(false);
      expect(switchFlow(host, 1, byHand, true)).toEqual({ error: "unconvertible" });
      // The list says «Apagada» and why; the old editor's view says off with the same reasons.
      const listed = flowsCollection(s).rows.find((r) => r.id === row);
      expect(listed?.values[SYS.flows.state]).toBe(SYS.flows.off);
      const view = flowsView(s).find((x) => x.id === kept);
      expect(view).toMatchObject({
        enabled: false,
        off: [{ what: "tool:entities.update", reason: "noCollection" }],
      });
      expect(conversionList(s).items.find((x) => x.id === kept)).toMatchObject({
        state: "kept",
        off: [{ what: "tool:entities.update", reason: "noCollection" }],
      });
    } finally {
      host.close();
    }
  });

  it("AU-150 · AU-225 · S1: a flow off because it could not be converted is born off when a later version converts, and he turns it on; one that converts at once keeps its switch", () => {
    const later = flow({ name: "Arreglar pedido", plans: [UPDATE] });
    const now = flow({ name: "Contar pedidos", plans: [COUNT] });
    convertFlows(store, NOW);
    expect(store.journal.automation(now)?.enabled).toBe(true);
    expect(store.journal.flowOff(later)).not.toBeNull();
    // A new version he saves converts: an automation, off, with nothing of before left running.
    flow({ id: later, name: "Arreglar pedido", plans: [COUNT], created: NOW + HOUR });
    expect(convertFlow(store, later, NOW + DAY)).toMatchObject({ state: "converted" });
    expect(store.journal.automation(later)?.enabled).toBe(false);
    expect(store.journal.flowOff(later)).toBeNull();
    expect(setEnabled(store, later, true, { ...OWNER, now: NOW + 2 * DAY })).toEqual({
      enabled: true,
    });
  });

  it("AU-150 · AU-221 · S1: Boni's own flows are never off for this, «Traer correo», «Leer correo» and «Revisar instrucciones» above all: their code converts them; his flow started by a record that arrives is", () => {
    // Boni's four as their code saves them (by «preset»), with the triggers of before, and one under a Boni id whose
    // versions all say «user» (his edit saved over it): none is kept for its trigger, none is off.
    const boniIds = ["traer-correo", "leer-correo", "revisar-guia", "aviso-presupuesto"];
    const triggers = [
      { connector: "correo" },
      { created: "correo" },
      { learning: "mail" },
      { spending: true },
    ];
    boniIds.forEach((id, i) => {
      flow({ id, name: `De Boni ${i}`, trigger: triggers[i], by: i === 3 ? "user" : "preset" });
    });
    const his = flow({ name: "Al llegar un pedido", trigger: { created: "pedido" } });
    convertFlows(store, NOW);
    for (const id of boniIds) {
      expect(store.journal.flowOff(id), id).toBeNull();
      expect(store.journal.flowConversion(id)?.state ?? "none", id).not.toBe("kept");
    }
    expect(store.journal.flowOff(his)).toEqual([
      { step: "", what: "trigger:created", reason: "trigger" },
    ]);
    // Nothing of his is deleted, and his switch stays as he left it.
    expect(store.journal.flow(his)?.enabled).toBe(true);
    // A row kept for one of Boni's (its code not ready) does not turn it off either.
    const boni = flow({
      name: "Leer correo",
      trigger: { created: "correo" },
      plans: [UPDATE],
      by: "preset",
    });
    store.journal.keepFlow(boni, NOW, {
      reasons: [{ step: "", what: "draw", reason: "notReady" }],
      skipped: 0,
      changes: [],
    });
    expect(store.journal.flowConversion(boni)?.state).toBe("kept");
    expect(store.journal.flowOff(boni)).toBeNull();
  });

  it("AU-150 · S1: the dry report names, by their order, the flows that will be off with why, and apart the ones left out for what starts them; their names only when asked", () => {
    flow({ name: "Contar pedidos", trigger: DAILY });
    flow({ name: "Arreglar pedido", plans: [UPDATE] });
    flow({ name: "Al llegar un pedido", trigger: { created: "pedido" } });
    const r = conversionReport(store, NOW);
    expect(JSON.stringify(r)).not.toContain("pedido");
    // With `--detalle`, for him to read before the release: their names (on a copy; printed, never kept).
    const named = conversionReport(store, NOW, { names: true });
    expect(named.off.map((x) => [x.name, x.reasons]).sort()).toEqual([
      ["Al llegar un pedido", ["trigger:created:trigger"]],
      ["Arreglar pedido", ["tool:entities.update:noCollection"]],
    ]);
    expect(named.leftForTrigger.map((x) => [x.name, x.trigger])).toEqual([
      ["Al llegar un pedido", "created"],
    ]);
    // The same rows by their order, without the names.
    expect(r.off).toEqual(named.off.map(({ name: _, ...x }) => x));
    expect(r.leftForTrigger).toEqual(named.leftForTrigger.map(({ name: _, ...x }) => x));
  });

  it("AU-228 · S1: one id, one engine across the switches: a reverted flow's automation is neither published nor turned on, and the old engine's switch, «Borrar» and the «Flujos» row refuse a converted flow", () => {
    const id = flow({ trigger: ALONE, plans: [COUNT] });
    convertFlow(store, id, NOW);
    // Converted: the old engine's writes are refused, the flow as it was.
    expect(trashFlow(store, id)).toEqual({ error: "converted" });
    const row = `${SYS.flows.row}${id}`;
    const code = (f: () => void) => {
      try {
        f();
        return null;
      } catch (e) {
        return e instanceof DataError ? e.code : String(e);
      }
    };
    expect(code(() => deleteFlowRow(store, row))).toBe("flow-converted");
    expect(code(() => updateFlowRow(store, row, { state: "off" }, () => [], NOW))).toBe(
      "flow-converted",
    );
    // Back to before: the flow runs, so its automation stays off and unpublished from here.
    revertFlow(store, id, NOW + HOUR);
    // Not deleted by the refused «Borrar»: back to before, it is listed again.
    expect(store.journal.flows().map((x) => x.id)).toContain(id);
    const hand = { ...OWNER, now: NOW + 2 * HOUR };
    expect(setEnabled(store, id, true, hand)).toEqual({ refused: "reverted" });
    expect(publish(store, id, { version: 1 }, hand)).toEqual({ refused: "reverted" });
    expect(setEnabled(store, id, false, hand)).toEqual({ enabled: false });
    expect(store.journal.automation(id)?.enabled).toBe(false);
    // «Convertir otra vez» is the way back, and then the switch is the automation's again.
    expect(reconvertFlow(store, id, NOW + 3 * HOUR)).toBe("ok");
    expect(setEnabled(store, id, false, { ...hand, now: NOW + 4 * HOUR })).toEqual({
      enabled: false,
    });
  });

  it("AU-150 · S1: the dry report sees Boni's code and «Modelos» as the server does, with no agent and no key: a flow with a reader converts in it", () => {
    const id = flow({ trigger: ALONE, plans: [CLASSIFY] });
    // With no «Modelos» wired, an AI step would block publishing: the report would say kept where the server converts.
    const copy = f.store();
    flow({ id, trigger: ALONE, plans: [CLASSIFY] }, copy);
    expect(convertFlow(copy, id, NOW)).toMatchObject({ state: "kept" });
    copy.close();
    const unwire = wireDryConversion(1);
    try {
      const r = conversionReport(store, NOW);
      expect(r).toMatchObject({ converted: 1, kept: 0 });
      expect(r.changes).toHaveProperty("readerClassifies", 1);
    } finally {
      unwire();
    }
  });

  it("AU-226 · S1: a flow by the clock runs once in each slot across the conversion: the hour it ran before is not run again, and the next one runs on the new engine", async () => {
    const id = flow({ trigger: DAILY, created: NOW - 30 * DAY });
    // The old scheduler ran today's 08:00 (Madrid); then the conversion.
    const today = lastSlot({ every: "day", at: "08:00" }, NOW, ZONE) as number;
    oldRun(store, id, today + 2_000, "done", "background");
    convertFlow(store, id, NOW);
    const t = scheduler(store);
    await t.at(NOW + 10 * 60_000);
    expect(
      store.journal.automationRuns(id, { filter: "all", limit: 10 }).filter((r) => !r.before),
    ).toEqual([]);
    await t.at(today + DAY + 60_000);
    const runs = store.journal
      .automationRuns(id, { filter: "all", limit: 10 })
      .filter((r) => !r.before);
    expect(runs.map((r) => r.slot)).toEqual([today + DAY]);
  });

  it("AU-226 · S2: a proposal an old run left waiting in the Bandeja is accepted as before once its flow is converted, and accepting it starts no run of the automation", async () => {
    const { host, s } = hosted();
    try {
      const id = flow({ trigger: ALONE, plans: [CREATE(lit("de antes"))] }, s);
      const agent = host.agent(1, true);
      const old = await agent.background(CREATE(lit("de antes")), {}, [], undefined, {
        id,
        version: 1,
        by: "user",
      });
      expect(old.proposals).toHaveLength(1);
      const proposal = old.proposals[0] as string;
      expect(convertFlow(s, id, NOW)).toMatchObject({ state: "converted" });
      const accepted = await agent.acceptProposal(proposal, "personal");
      expect(accepted.error).toBeNull();
      expect(s.journal.proposal(proposal)?.status).toBe("accepted");
      const notes = s.list(PEDIDO).map((e) => JSON.stringify(e.entity.values));
      expect(notes.filter((v) => v.includes("de antes"))).toHaveLength(1);
      // The acceptance is the proposal's, as before: no run of the new engine.
      expect(
        s.journal.automationRuns(id, { filter: "all", limit: 10 }).filter((r) => !r.before),
      ).toEqual([]);
    } finally {
      host.close();
    }
  });

  it("AU-226 · S2: an old run waiting on a question at the conversion is resumed only by the engine that started it, and its row is copied once it has ended", async () => {
    const { host, s } = hosted();
    try {
      const asking = plan(
        { id: "q", op: "ask", control: "text", prompt: lit("¿Qué nota?") },
        {
          id: "c",
          op: "call",
          tool: "entities.create",
          args: { type: lit("pedido"), values: fn("obj", lit("nota"), ref("$q")) },
        },
      );
      const id = flow({ trigger: ALONE, plans: [asking] }, s);
      const agent = host.agent(1, true);
      const asked = await agent.background(asking, {}, [], undefined, {
        id,
        version: 1,
        by: "user",
      });
      if (asked.pending?.kind !== "ask") throw new Error("expected a question");
      expect(convertFlow(s, id, NOW)).toMatchObject({ state: "converted" });
      // While it waits, the copy takes nothing of it and is not marked done.
      expect(await copyBeforeRuns(s, NOW)).toBe(0);
      expect(s.journal.automationRun(asked.run)).toBeNull();
      expect(s.journal.flowConversion(id)?.copied).toBeNull();
      // Answered: the old engine goes on with it, and what it creates is proposed, as before.
      const done = await agent.answer(
        asked.run,
        asked.pending.id,
        { text: "una nota de ejemplo" },
        { trust: "personal" },
      );
      expect(done.error).toBeNull();
      expect(done.proposals).toHaveLength(1);
      expect(
        s.journal.automationRuns(id, { filter: "all", limit: 10 }).filter((r) => !r.before),
      ).toEqual([]);
      // Ended, it is copied as a run «De antes» of the automation, and the copy is done.
      expect(await copyBeforeRuns(s, NOW + HOUR)).toBe(1);
      expect(s.journal.automationRun(asked.run)).toMatchObject({ before: true, version: 1 });
      expect(s.journal.flowConversion(id)?.copied).toBe(NOW + HOUR);
    } finally {
      host.close();
    }
  });

  it("AU-224 · S2: the same flows shaped like a person's, dry on the engine of before and in «Probar» converted, ask for the same writes: one by the clock, a search with no rows, a list of 50, a «Solo si» false and a count", async () => {
    const { host, s } = hosted();
    try {
      // A list of 50 «Pedido», as a person's grows: the two seeded and 48 more.
      const nota = s.schema().types[PEDIDO]?.fields.find((x) => x.key === "nota")?.id as string;
      for (let i = 0; i < 48; i++)
        s.create(
          PEDIDO,
          { [nota]: { value: `pedido ${i}`, label: label("user", "personal", []) } },
          { actor: "user", device: OWNER.device },
        );
      const none = {
        id: "q",
        op: "call",
        tool: "entities.query",
        args: { type: lit("pedido"), field: lit("nota"), equals: lit("ninguna") },
      };
      const all = { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } };
      const perRow = (extra: Record<string, unknown>) => ({
        id: "c",
        op: "call",
        tool: "entities.create",
        ...extra,
        args: { type: lit("pedido"), values: fn("obj", lit("nota"), lit("de cada uno")) },
      });
      const cases: { name: string; trigger: unknown; plan: unknown; writes: number }[] = [
        { name: "Uno cada día", trigger: DAILY, plan: CREATE(lit("cada día")), writes: 1 },
        {
          name: "Ninguno encontrado",
          trigger: ALONE,
          plan: plan(none, perRow({ each: ref("$q") })),
          writes: 0,
        },
        {
          name: "Cincuenta",
          trigger: ALONE,
          plan: plan(all, perRow({ each: ref("$q") })),
          writes: 50,
        },
        {
          name: "Solo si no hay",
          trigger: ALONE,
          plan: plan(none, perRow({ when: ref("$q") })),
          writes: 0,
        },
        { name: "Contar", trigger: DAILY, plan: COUNT, writes: 0 },
      ];
      const agent = host.agent(1, true);
      const log = s.logPage(0, 1_000_000).length;
      for (const c of cases) {
        const id = flow({ name: c.name, trigger: c.trigger, plans: [c.plan] }, s);
        const old = await agent.dryRun(
          c.plan,
          {},
          {
            origin: { kind: "background", trust: "personal" },
            flow: { id, version: 1, by: "user" },
          },
        );
        expect(old.status, `${c.name}: ${old.error}`).toBe("done");
        const before = Object.values(old.would)
          .flat()
          .filter((w) => w.tool === "entities.create");
        expect(convertFlow(s, id, NOW), c.name).toMatchObject({ state: "converted" });
        // The sandbox runs in its own process on the server; here, the translator's tests' box evaluates the same.
        const t = await testAutomation(s, id, { trigger: "trigger", fields: {} }, OWNER, jsBox());
        if ("error" in t) throw new Error(`${c.name}: ${t.error}`);
        expect(
          t.state,
          `${c.name}: ${t.failedAt} ${JSON.stringify(t.failedAt ? t.tests[t.failedAt]?.error : t.problems)}`,
        ).toBe("done");
        // Born «Preguntar» (decision 13): each write is asked about, none done, as the engine of before proposed it.
        const views = Object.values(t.tests);
        const asks = views.reduce((n, x) => n + x.wouldAsk, 0);
        expect([before.length, asks], c.name).toEqual([c.writes, c.writes]);
        expect(
          views.reduce((n, x) => n + x.wouldWrite, 0),
          c.name,
        ).toBe(0);
        expect(
          before.every((w) => w.decision === "propose"),
          c.name,
        ).toBe(true);
      }
      // Both dry: neither wrote anything.
      expect(s.logPage(0, 1_000_000).length).toBe(log);
    } finally {
      host.close();
    }
  });

  it("AU-227 · S1: the old runs are «De antes» rows of their automation with their ids, copied in chunks with the server free between them, and «Deshacer lo que hizo» still undoes what one wrote", async () => {
    const id = flow({ trigger: ALONE, plans: [CREATE(lit("de antes"))] });
    for (let i = 0; i < COPY_CHUNK + 5; i++) oldRun(store, id, NOW - (300 - i) * HOUR);
    const failed = oldRun(store, id, NOW - 2 * HOUR, "stopped:R3-kept-from-models");
    // One that wrote: its operation carries its run, as the old engine saved it.
    const wrote = oldRun(store, id, NOW - HOUR);
    const row = store.create(
      PEDIDO,
      {},
      { actor: "agent", device: "d_portatil", run: wrote },
    ).entity;
    convertFlow(store, id, NOW);
    const copiedSoFar = () =>
      store.journal.automationRuns(id, { filter: "all", limit: 1_000 }).length;
    const copying = copyBeforeRuns(store, NOW);
    // The first chunk is written before the copy lets the server go; the rest after.
    expect(copiedSoFar()).toBe(COPY_CHUNK);
    expect(await copying).toBe(COPY_CHUNK + 7);
    expect(copiedSoFar()).toBe(COPY_CHUNK + 7);
    expect(store.journal.flowConversion(id)?.copied).toBe(NOW);
    expect(store.journal.automationRun(failed)).toMatchObject({
      state: "failed",
      before: true,
      version: 1,
    });
    expect(store.journal.automationRun(wrote)).toMatchObject({
      state: "done",
      before: true,
      version: 1,
    });
    // Copying again adds nothing.
    expect(await copyBeforeRuns(store, NOW + HOUR)).toBe(0);
    expect(undoAutomationRun(store, id, wrote, OWNER)).not.toHaveProperty("refused");
    expect(store.get(row.id)?.entity.deleted).toBe(NOW);
    expect(store.journal.automationRun(wrote)?.undone).toBe(NOW);
  });

  it("AU-227 · the runs of before take no place among the last 100 kept whole (AU-103): not on a first conversion, nor when the flow ran again after «Volver al formato anterior»", async () => {
    const id = flow({ trigger: ALONE, plans: [COUNT] });
    for (let i = 0; i < 20; i++) oldRun(store, id, NOW - (100 - i) * HOUR);
    convertFlow(store, id, NOW - 10 * HOUR);
    await copyBeforeRuns(store, NOW - 10 * HOUR);
    // Its own runs, 100 of them, one step each: with the 20 of before there are 120 rows, and all its own stay whole.
    const own = Array.from({ length: 100 }, (_, i) => {
      const run = `r_propia_${String(i).padStart(3, "0")}`;
      const at = NOW - 9 * HOUR + i * 60_000;
      store.journal.createAutomationRun({
        id: run,
        automation: id,
        version: 1,
        test: false,
        state: "running",
        trigger: "trigger",
        fields: "{}",
        startedBy: "user",
        device: null,
        retryOf: null,
        at,
        started: at,
        doc: null,
      });
      store.journal.keepAutomationRunStep(run, { step: "n", n: 0, record: "{}", rows: {} });
      store.journal.endAutomationRun(run, {
        state: "done",
        ended: at + 40,
        ms: 40,
        step: null,
        error: null,
        line: null,
      });
      return run;
    });
    const whole = () =>
      own.filter(
        (r) =>
          store.journal.automationRun(r)?.pruned === null &&
          store.journal.automationRunSteps(r).length === 1,
      );
    expect(pruneRuns(store, id, NOW)).toBe(0);
    expect(whole()).toEqual(own);
    // Back to the format of before for a while: what it runs then is newer than all of them.
    expect(revertFlow(store, id, NOW - 5 * HOUR)).toBe(true);
    const later = Array.from({ length: 30 }, (_, i) =>
      oldRun(store, id, NOW - 4 * HOUR + i * 60_000),
    );
    expect(reconvertFlow(store, id, NOW - HOUR)).toBe("ok");
    expect(await copyBeforeRuns(store, NOW - HOUR)).toBe(30);
    expect(store.journal.automationRun(later[0] as string)?.before).toBe(true);
    expect(pruneRuns(store, id, NOW)).toBe(0);
    expect(whole()).toEqual(own);
  });

  // Its times are each call's own (task 159): measured on the clock and checked as CPU time, a chunk took 141 ms in
  // main's whole suite while alone it took 22–29 ms; `measure` reads this thread's CPU time, as the bounds are on it,
  // after collecting what the year of runs left.
  it(
    "AU-227 · S1: with 50 flows of 60 versions and a year of 20,000 runs with 200,000 steps, the conversion and each chunk of the copy stay within their times",
    TIMED,
    async () => {
      const path = join(f.dir, `volumen-${randomUUID()}.db`);
      store.close();
      store = openUserStore(path, { now: () => NOW });
      seeded(store);
      const ids: string[] = [];
      for (let i = 0; i < 50; i++)
        ids.push(
          flow({
            name: `Flujo ${i}`,
            trigger: i % 2 ? DAILY : ALONE,
            // One version in seven updates by id: no step yet, so it is skipped; the running one converts.
            plans: Array.from({ length: 60 }, (_, k) =>
              k % 7 === 2 ? UPDATE : CREATE(lit(`v${k}`)),
            ),
          }),
        );
      // A year of runs, 400 per flow with ten steps each, written straight as the old engine's rows.
      const raw = new DatabaseSync(path);
      raw.exec("BEGIN");
      const run = raw.prepare(
        "INSERT INTO runs (id, turn, origin, device, status, plan, started, finished, flow, flow_version) VALUES (?, NULL, ?, 'd_portatil', 'done', NULL, ?, ?, ?, 60)",
      );
      const step = raw.prepare(
        "INSERT INTO run_steps (run, seq, step, kind, decision, rule, detail, at) VALUES (?, ?, 'c', 'call', 'allow', NULL, NULL, ?)",
      );
      for (let i = 0; i < 20_000; i++) {
        const at = NOW - 365 * DAY + i * 1_500_000;
        const r = `r_${i.toString(36).padStart(6, "0")}`;
        run.run(r, i % 2 ? "background" : "turn", at, at + 900, ids[i % 50] as string);
        for (let k = 0; k < 10; k++) step.run(r, k, at + k);
      }
      raw.exec("COMMIT");
      raw.close();
      const conversion = measure(() => convertFlows(store, NOW), { on: "cpu" });
      under(conversion, 5_000, "the conversion of 50 flows with 60 versions each");
      const out = conversion.value;
      expect(out.filter((o) => o.state === "converted")).toHaveLength(50);
      // Each chunk of the copy: the slowest of them all.
      let slowest = measure(() => 0, { on: "cpu" });
      let total = 0;
      for (const id of ids)
        for (;;) {
          const chunk = measure(() => store.journal.copyBeforeRuns(id, COPY_CHUNK, NOW), {
            on: "cpu",
          });
          if (chunk.ms > slowest.ms) slowest = chunk;
          total += chunk.value;
          if (!chunk.value) break;
        }
      under(slowest, 100, "a chunk of 200 runs of before copied over a year of runs");
      expect(total).toBe(20_000);
    },
  );

  // A chat that converts whole, on a real page with its collections, is automations/page.test.ts's (the switch).
  it("AU-137 · F16 S2c, the switch: a page's chat is the conversion's now, «chat» is no reason to leave one, nor an «Agente» that reads its figures (AU-222 paints them, AU-137); one saved by Boni is left", () => {
    const chat = {
      chat: {
        page: "e_pagina_ejemplo",
        welcome: "Hola",
        buttons: [{ label: "Resumen", text: "¿Cómo va?" }],
      },
    };
    const agent = (actions: string[]) =>
      plan({ id: "chat", op: "agent", instructions: "Contesta sobre la página", actions });
    const plain = agent(["entities.query", "pages.set_value", "pages.add_block"]);
    const figures = agent(["entities.query", "pages.figures", "pages.set_value"]);
    const id = flow({ name: "Chat de ejemplo", trigger: chat, plans: [plain, plain] });
    const later = flow({ name: "Chat con cifras", trigger: chat, plans: [figures] });
    const boni = flow({ name: "Chat de Boni", trigger: chat, plans: [plain], by: "boni" });
    // Its page is not in this store: tried, and kept for it, never left for being a chat.
    expect(convertFlow(store, id, NOW)).toMatchObject({ id, state: "kept" });
    // Kept for its page alone, as the other: reading its figures is no reason of its own.
    const reading = convertFlow(store, later, NOW);
    expect(reading).toMatchObject({ id: later, state: "kept" });
    expect(JSON.stringify(reading)).not.toContain("pages.figures");
    expect(convertFlow(store, boni, NOW)).toEqual({ id: boni, state: "left", why: "notTheUsers" });
    expect(conversionReport(store, NOW).reasons).not.toHaveProperty("chat");
  });

  it("AU-228 · AU-230 · a flow that queries and then updates each row it found converts, dry on the engine of before and in «Probar» converted, and asks about the same writes, none done", async () => {
    const { host, s } = hosted();
    try {
      // A list of 50 «Pedido», as a person's grows: the two seeded and 48 more.
      const nota = s.schema().types[PEDIDO]?.fields.find((x) => x.key === "nota")?.id as string;
      for (let i = 0; i < 48; i++)
        s.create(
          PEDIDO,
          { [nota]: { value: `pedido ${i}`, label: label("user", "personal", []) } },
          { actor: "user", device: OWNER.device },
        );
      const p = plan(
        { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
        {
          id: "u",
          op: "call",
          tool: "entities.update",
          each: ref("$q"),
          args: {
            id: ref("$item.id"),
            values: fn("obj", lit("nota"), fn("concat", ref("$item.nota"), lit(" (revisado)"))),
          },
        },
      );
      const id = flow({ name: "Revisar pedidos", trigger: ALONE, plans: [p] }, s);
      const log = s.logPage(0, 1_000_000).length;
      const old = await host.agent(1, true).dryRun(
        p,
        {},
        {
          origin: { kind: "background", trust: "personal" },
          flow: { id, version: 1, by: "user" },
        },
      );
      expect(old.status, old.error ?? "").toBe("done");
      const before = Object.values(old.would)
        .flat()
        .filter((w) => w.tool === "entities.update");
      // It converts whole now: «Modificar filas» of «Pedido» on the rows the find gives, born «Preguntar».
      expect(convertFlow(s, id, NOW)).toMatchObject({ state: "converted" });
      const a = automationView(s, id);
      if ("error" in a) throw new Error(a.error);
      const u = a.automation.steps.find((x) => x.name === "u");
      expect(u?.params).toMatchObject({
        collection: "pedido",
        action: "update",
        target: "incoming",
        permission: "ask",
      });
      const t = await testAutomation(s, id, { trigger: "trigger", fields: {} }, OWNER, jsBox());
      if ("error" in t) throw new Error(t.error);
      expect(
        t.state,
        `${t.failedAt} ${JSON.stringify(t.failedAt ? t.tests[t.failedAt]?.error : t.problems)}`,
      ).toBe("done");
      const views = Object.values(t.tests);
      // The same fifty writes: each proposed before (P7, a flow in the background), each asked now (its «Permiso»),
      // none done in either.
      expect([before.length, views.reduce((n, x) => n + x.wouldAsk, 0)]).toEqual([50, 50]);
      expect(before.every((w) => w.decision === "propose" && w.rule === "P7")).toBe(true);
      expect(views.reduce((n, x) => n + x.wouldWrite, 0)).toBe(0);
      expect(s.logPage(0, 1_000_000).length).toBe(log);
    } finally {
      host.close();
    }
  });

  it(
    "AU-223 · A-15: an id typed in a flow is traced by one read of the store at the conversion; at each opening, the flows it keeps on the engine of before (a row no longer there) are traced again within their time, over thousands of rows",
    TIMED,
    () => {
      // The owner's volume: thousands of «Pedido», and 50 flows that each change ten of them by the id typed in their plan.
      const nota = store.schema().types[PEDIDO]?.fields.find((x) => x.key === "nota")?.id as string;
      const ids: string[] = [];
      for (let i = 0; i < 3_000; i++)
        ids.push(
          store.create(
            PEDIDO,
            { [nota]: { value: `pedido ${i}`, label: label("user", "personal", []) } },
            { actor: "user", device: OWNER.device },
          ).entity.id,
        );
      const typed = (k: number) =>
        plan(
          ...Array.from({ length: 10 }, (_, j) => ({
            id: `u${j}`,
            op: "call",
            tool: "entities.update",
            args: {
              id: lit(ids[(k * 37 + j * 101) % ids.length]),
              values: fn("obj", lit("nota"), lit("revisado")),
            },
          })),
        );
      const flows = Array.from({ length: 50 }, (_, k) =>
        flow({ name: `Por id ${k}`, plans: [typed(k)] }),
      );
      // Half of them name, in their last step, a row that went to the trash: those stay, and are traced at each opening.
      for (const [k] of flows.entries())
        if (k % 2) store.remove(ids[(k * 37 + 9 * 101) % ids.length] as string, { actor: "user" });
      let t = cpu();
      const first = convertFlows(store, NOW);
      under(cpu() - t, 1_000, "cpu", "the first conversion of 50 flows with ten typed ids each");
      expect(first.filter((o) => o.state === "converted")).toHaveLength(25);
      const kept = first.flatMap((o) => (o.state === "kept" ? o.reasons : []));
      expect(kept).toEqual(
        Array(25).fill({ step: "u9", what: "tool:entities.update", reason: "noCollection" }),
      );
      // Each opening after: only the 25 kept are still flows; each is translated again, its ids read
      // again, and says «already» since nothing changed.
      const keptIds = first.filter((o) => o.state === "kept").map((o) => o.id);
      t = cpu();
      const again = convertFlows(store, NOW + HOUR);
      under(cpu() - t, 250, "cpu", "an opening that traces again 25 flows with ten typed ids each");
      expect(again).toEqual(keptIds.map((id) => ({ id, state: "already" })));
    },
  );

  it("AU-230 · a flow that created a row, converted: none of its versions carries a «Sí», whoever starts it", () => {
    const id = flow({ trigger: MANUAL, plans: [CREATE(lit("una")), CREATE(ref("$nota"))] });
    const daily = flow({ trigger: DAILY, plans: [CREATE(lit("cada día"))] });
    const action = flow({ trigger: ALONE, plans: [ACTION] });
    convertFlows(store, NOW);
    for (const x of [id, daily]) {
      const v = versionsOf(store, x);
      if ("error" in v) throw new Error(v.error);
      for (const n of v.versions) {
        const doc = parseAutomation(
          JSON.parse(store.journal.automationVersion(x, n.n)?.doc ?? "{}"),
        );
        // Born «Preguntar» (decision 13): the step that creates asks, and none says «Sí».
        const said = doc.steps.map((step) => consentOf(step, "pedido", "create"));
        expect(said).toContain("ask");
        expect(said).not.toContain("yes");
      }
    }
    // An action of Boni's converts as «Acción de Boni», which has no «Sí»: its acts are decided behind the port.
    const doc = parseAutomation(JSON.parse(store.journal.automationDraft(action)?.doc ?? "{}"));
    expect(doc.steps.map((s) => s.type)).toContain(BONI_ACTION_TYPE);
  });

  /** A real run of an automation, as its engine keeps it once ended. */
  function ranAt(s: UserStore, automation: string, at: number, state = "done", test = false) {
    const id = `ar_${randomUUID()}`;
    s.journal.createAutomationRun({
      id,
      automation,
      version: test ? null : 1,
      test,
      state: "running",
      trigger: "t",
      fields: "{}",
      startedBy: "user",
      device: "d_portatil",
      retryOf: null,
      at,
      started: at,
      doc: test ? "{}" : null,
    });
    s.journal.endAutomationRun(id, {
      state: state as "done",
      ended: at + 40,
      ms: 40,
      step: null,
      error: state === "failed" ? "x" : null,
      line: JSON.stringify({ writes: [], asked: [], outside: false }),
    });
  }

  it("AU-225 · the conversion's list says for each automation «Hace lo mismo» or «Lo que cambia», and how many runs it has had since and how many failed", () => {
    const same = flow({ name: "Contar pedidos", trigger: DAILY, plans: [COUNT] });
    const changes = flow({
      name: "Apuntar pedido",
      trigger: MANUAL,
      plans: [CREATE(ref("$nota"))],
    });
    const kept = flow({ name: "Arreglar pedido", plans: [UPDATE] });
    const old = flow({ name: "Viejo", plans: [COUNT, UPDATE, COUNT] });
    convertFlows(store, NOW);
    // Since the conversion: three real runs, one failed; a test and a run of before do not count.
    for (const h of [1, 2, 3]) ranAt(store, same, NOW + h * HOUR, h === 2 ? "failed" : "done");
    ranAt(store, same, NOW + 4 * HOUR, "done", true);
    ranAt(store, same, NOW - HOUR);
    const list = conversionList(store);
    expect(list.closed).toBeNull();
    const by = new Map(list.items.map((x) => [x.id, x]));
    // A count only changes its limits («Sus límites son los de una automatización»); a write by hand asks now.
    expect(by.get(same)).toMatchObject({
      state: "converted",
      changes: ["automationLimits"],
      runs: 3,
      failed: 1,
    });
    expect(by.get(same)?.boni).toBe(false);
    expect(by.get(changes)?.changes).toContain("asksNow");
    expect(by.get(changes)).toMatchObject({ runs: 0, failed: 0, name: "Apuntar pedido" });
    // Kept as it was: its name from the flow, no runs of an automation.
    expect(by.get(kept)).toMatchObject({ state: "kept", name: "Arreglar pedido", runs: 0 });
    // «N versiones de antes no se pudieron convertir».
    expect(by.get(old)?.skipped).toBe(1);
    // By name, for the band.
    expect(list.items.map((x) => x.name)).toEqual([
      "Apuntar pedido",
      "Arreglar pedido",
      "Contar pedidos",
      "Viejo",
    ]);
  });

  it("AU-221 · AU-225 · P1: one of Boni's, converted by the code that keeps it, says `boni` in its view and in the conversion's list; a person's flow under another id does not", () => {
    // «Revisar la guía» as Boni keeps it: its flow of before by «preset», then `keepBoniFlows` as mail.ts calls it.
    flow({
      id: REVIEW_FLOW,
      name: "Revisar la guía",
      trigger: { learning: "mail", every: 20 },
      plans: [{ version: 1, steps: [] }],
      by: "preset",
    });
    keepBoniFlows(
      store,
      [
        {
          id: REVIEW_FLOW,
          boni: "reviewGuide",
          draw: () => drawReview({ id: REVIEW_FLOW, every: 20, mails: 20 }),
        },
      ],
      NOW,
    );
    const mine = flow({ name: "Contar pedidos", trigger: DAILY, plans: [COUNT] });
    convertFlows(store, NOW);
    const view = automationView(store, REVIEW_FLOW);
    if ("error" in view) throw new Error(view.error);
    expect(view.boni).toBe(true);
    const by = new Map(conversionList(store).items.map((x) => [x.id, x]));
    expect(by.get(REVIEW_FLOW)).toMatchObject({ state: "converted", boni: true });
    expect(by.get(mine)?.boni).toBe(false);
    const theirs = automationView(store, mine);
    if ("error" in theirs) throw new Error(theirs.error);
    expect(theirs.boni).toBe(false);
  });

  it("AU-225 · P1: «Volver al formato anterior», «Convertir otra vez» and «Cerrar» go through their action from a personal device only; a round trip loses nothing and sets no «Sí»", async () => {
    const id = flow({ trigger: MANUAL, plans: [CREATE(lit("una")), CREATE(ref("$nota"))] });
    convertFlows(store, NOW);
    const was = {
      versions: versionsOf(store, id),
      draft: store.journal.automationDraft(id)?.doc,
      published: store.journal.automation(id)?.published,
    };
    const personal = { store, trust: "personal" as const, device: "d_portatil" };
    const shared = { store, trust: "shared" as const, device: "d_salon" };
    // A shared device sees the state and cannot switch it.
    const refused = await runAction("automations.convert", { id, do: "back" }, shared);
    expect(JSON.stringify(refused)).toMatch(/not-personal|refused/);
    expect(store.journal.flowConversion(id)?.state).toBe("converted");
    const closed = await runAction("automations.convert", { do: "close" }, shared);
    expect(JSON.stringify(closed)).toMatch(/not-personal|refused/);
    expect(store.setting(BAND_CLOSED)).toBeNull();
    // His own: back, and again.
    expect(await runAction("automations.convert", { id, do: "back" }, personal)).toEqual({
      out: { state: "reverted", enabled: false },
    });
    expect(store.journal.automation(id)?.enabled).toBe(false);
    expect(conversionList(store).items[0]?.state).toBe("reverted");
    expect(await runAction("automations.convert", { id, do: "again" }, personal)).toEqual({
      out: { state: "converted", enabled: true },
    });
    expect(store.journal.automation(id)?.enabled).toBe(true);
    // Nothing lost, nothing more: the same versions, draft and running version, and no step says «Sí».
    expect(versionsOf(store, id)).toEqual(was.versions);
    expect(store.journal.automationDraft(id)?.doc).toBe(was.draft);
    expect(store.journal.automation(id)?.published).toBe(was.published);
    for (const n of [1, 2]) {
      const doc = parseAutomation(JSON.parse(store.journal.automationVersion(id, n)?.doc ?? "{}"));
      expect(doc.steps.map((x) => consentOf(x, "pedido", "create"))).not.toContain("yes");
    }
    // «Cerrar»: kept for the account; the list stays.
    expect(await runAction("automations.convert", { do: "close" }, personal)).toMatchObject({
      out: { closed: expect.any(Number) },
    });
    expect(conversionList(store).closed).not.toBeNull();
    expect(conversionList(store).items).toHaveLength(1);
    // Every route is listed, on the tailnet, run by its action, and none is a shared device's (decision 13).
    for (const [route, { action }] of Object.entries(CONVERSION_ROUTES)) {
      expect(ROUTES[route], route).toBe("tailnet");
      expect(SHARED_DEVICE_ROUTES.has(route), route).toBe(false);
      if (route.startsWith("GET ")) continue;
      expect(ROUTE_RUNS[route], route).toBe(action);
      expect(ROUTE_ACTIONS[route], route).toEqual([action]);
    }
  });

  it("AU-225 · P1: automations.convert, which changes the engine a flow runs on, is never a model's nor the MCP's: a turn only as a card the owner confirms, every other origin refused, the agent's runner has no service for it, and the MCP no tool", async () => {
    const id = flow({ trigger: MANUAL, plans: [CREATE(lit("una"))] });
    convertFlows(store, NOW);
    const tool = ACTIONS.get("automations.convert");
    if (!tool?.run) throw new Error("no action automations.convert");
    expect(tool.effect).toBe("touch");
    const at = (origin: Origin, inFlow = false) =>
      decide({ tool, args: {}, control: null, flow: inFlow }, origin, {
        writes: 0,
        sensitiveReads: 0,
      }).kind;
    expect(at({ kind: "hand", trust: "personal", device: "d_portatil" })).toBe("allow");
    // A shared device's hand reaches it and is refused by the action itself (`not-personal`, the round trip above).
    // A model's turn: at most a card he confirms with his hand (P21); nothing runs it on its own.
    expect(at({ kind: "turn", trust: "personal" })).toBe("confirm");
    for (const kind of ["background", "miniapp", "accepted", "assistant"] as const)
      expect(at({ kind, trust: "personal" }), kind).toBe("deny");
    expect(at({ kind: "background", trust: "personal" }, true)).toBe("deny");
    expect(at({ kind: "turn", trust: "ambient" })).toBe("deny");
    // Through the agent's runner (a confirmed card, a flow, an assistant) the host names no «automations» service:
    // the action answers `not-available` and the conversion stays as it was.
    const dataDir = join(f.dir, `host-${randomUUID()}`);
    mkdirSync(dataDir);
    const planner = fakePlanner([]);
    const host = new AgentHost({ dataDir, providers: { planner, reader: planner } });
    const services = host as unknown as {
      service(account: number, name: string, run: { run: string; inFlow?: boolean }): unknown;
    };
    const fromHost = services.service(1, "automations", { run: "r_ejemplo" });
    expect(fromHost).toBeNull();
    const asAgent = { store, meta: { actor: "agent", run: "r_ejemplo" } };
    for (const step of ["back", "again"])
      for (const service of [fromHost, asAgent, undefined]) {
        const vals = { id: leaf(id as never, OUTSIDE), do: leaf(step as never, OUTSIDE) };
        let code = "";
        try {
          await tool.run({ store: null, service } as never, vals, OUTSIDE);
        } catch (e) {
          code = (e as { code?: string }).code ?? String(e);
        }
        expect(code, step).toBe("not-available");
        expect(store.journal.flowConversion(id)?.state).toBe("converted");
        expect(store.journal.automation(id)?.enabled).toBe(true);
      }
    // The MCP has no tool for it, and says why.
    expect(ACTION_MCP["automations.convert"]).toEqual({ why: NOT_IN_MCP });
    expect(mcpToolNames().filter((t) => /conver/.test(t))).toEqual([]);
  });

  it("AU-225 · AU-203 · P1: «Volver al formato anterior» cancels the automation's waits with its state, so a «Preguntar» answered after it resumes nothing; and a wait that finds its automation back on the flow of before is cancelled by its own check, even with the switch on", async () => {
    const personal = { store, trust: "personal" as const, device: "d_portatil" };
    const NOTA = "creado tras la respuesta";
    const id = flow({ trigger: MANUAL, plans: [CREATE(lit("una"))] });
    convertFlows(store, NOW);
    const ids = new Map<string, string>();
    const doc = { ...docOf([START, ASKS, CREATE_STEP(NOTA)], ids), id };
    ok(publish(store, id, { rev: ok(keepDraft(store, id, doc, HAND)).rev }, OWNER));
    const start = ids.get("Inicio") as string;
    const ask = ids.get("Preguntar") as string;
    const first = await ran(store, id, start, { nota: "uno" });
    expect(first.state).toBe("waiting");
    expect(await runAction("automations.convert", { id, do: "back" }, personal)).toEqual({
      out: { state: "reverted", enabled: false },
    });
    // With the state, no wait of it holds: its card answered later says so and starts nothing.
    expect(store.journal.waitingAutomationRuns(id)).toEqual([]);
    expect(answerAsk(store, askCardId(first.id, ask, 0), { yes: true }, OWNER)).toEqual({
      gone: true,
      cancelled: true,
    });
    await settled(store);
    expect(ok(runView(store, id, first.id)).run.state).toBe("cancelled");
    expect(notes(store)).not.toContain(NOTA);
    // The other order, by the store alone: the state says «reverted» and the switch was put back on by hand, while a
    // wait still holds. Answered, its run checks the conversion before going on, and is cancelled: nothing is saved.
    expect(await runAction("automations.convert", { id, do: "again" }, personal)).toEqual({
      out: { state: "converted", enabled: true },
    });
    const second = await ran(store, id, start, { nota: "dos" });
    expect(second.state).toBe("waiting");
    expect(revertFlow(store, id, NOW)).toBe(true);
    store.journal.setAutomationEnabled(id, true, NOW);
    expect(answerAsk(store, askCardId(second.id, ask, 0), { yes: true }, OWNER)).toEqual({
      run: second.id,
    });
    await settled(store);
    expect(ok(runView(store, id, second.id)).run.state).toBe("cancelled");
    expect(notes(store)).not.toContain(NOTA);
  });

  it("AU-225 · P1: «Convertir otra vez» leaves the switch as the owner left it before going back: off stays off, on stays on, however many times", async () => {
    const personal = { store, trust: "personal" as const, device: "d_portatil" };
    const off = flow({ name: "Apagado", trigger: MANUAL, plans: [CREATE(lit("una"))] });
    const on = flow({ name: "Encendido", trigger: MANUAL, plans: [CREATE(lit("dos"))] });
    convertFlows(store, NOW);
    ok(setEnabled(store, off, false, OWNER));
    for (let round = 0; round < 2; round++)
      for (const id of [off, on]) {
        expect(await runAction("automations.convert", { id, do: "back" }, personal)).toEqual({
          out: { state: "reverted", enabled: false },
        });
        expect(store.journal.automation(id)?.enabled).toBe(false);
        expect(await runAction("automations.convert", { id, do: "again" }, personal)).toEqual({
          out: { state: "converted", enabled: id === on },
        });
      }
    expect(store.journal.automation(off)?.enabled).toBe(false);
    expect(store.journal.automation(on)?.enabled).toBe(true);
    // Turned on by his hand afterwards, it goes back and comes again on.
    ok(setEnabled(store, off, true, OWNER));
    await runAction("automations.convert", { id: off, do: "back" }, personal);
    await runAction("automations.convert", { id: off, do: "again" }, personal);
    expect(store.journal.automation(off)?.enabled).toBe(true);
  });

  it(
    "AU-225 · P1 A-15: with 200 automations and a year of 40,000 runs, the band's list and «Versiones» answer within their times, by the runs' index",
    TIMED,
    () => {
      const path = join(f.dir, `banda-${randomUUID()}.db`);
      store.close();
      store = openUserStore(path, { now: () => NOW });
      seeded(store);
      const ids: string[] = [];
      for (let i = 0; i < 200; i++)
        ids.push(
          flow({
            name: `Flujo ${i}`,
            trigger: i % 2 ? DAILY : ALONE,
            plans: Array.from({ length: 6 }, (_, k) => (k === 2 ? UPDATE : CREATE(lit(`v${k}`)))),
          }),
        );
      convertFlows(store, NOW);
      // A year of runs, half before the conversion and half after, one in twenty failed.
      store.close();
      const raw = new DatabaseSync(path);
      raw.exec("BEGIN");
      const run = raw.prepare(
        `INSERT INTO automation_runs (id, automation, version, test, state, trigger, fields, started_by, device, at, started, ended, ms)
       VALUES (?, ?, 1, 0, ?, 't', '{}', 'user', 'd_portatil', ?, ?, ?, 40)`,
      );
      for (let i = 0; i < 40_000; i++) {
        const at = NOW - 182 * DAY + i * 790_000;
        run.run(`ar_${i}`, ids[i % 200] as string, i % 20 ? "done" : "failed", at, at, at + 40);
      }
      raw.exec("COMMIT");
      raw.close();
      store = openUserStore(path, { now: () => NOW });
      const band = measure(() => conversionList(store), { on: "cpu" });
      under(band, 150, "the conversion's band with 200 automations and 40,000 runs");
      const list = band.value;
      expect(list.items).toHaveLength(200);
      const runs = list.items.reduce((n, x) => n + x.runs, 0);
      expect(runs).toBeGreaterThan(19_000);
      expect(runs).toBeLessThan(21_000);
      // «Versiones» of one of them, with «Convertida» on each.
      const versions = measure(() => versionsOf(store, ids[7] as string), { on: "cpu" });
      under(versions, 30, "«Versiones» of a converted automation");
      const v = versions.value;
      if ("error" in v) throw new Error(v.error);
      expect(v.versions.every((x) => x.flow !== null)).toBe(true);
      // The count is the covering index's: no run is read.
      const sql = new DatabaseSync(path);
      const plan = sql
        .prepare(`EXPLAIN QUERY PLAN ${AUTOMATION_FAILED_IN_SQL}`)
        .all(ids[0] as string, 0, NOW) as { detail: string }[];
      sql.close();
      expect(plan.map((p) => p.detail).join(" | ")).toMatch(
        /USING COVERING INDEX automation_runs_count/,
      );
    },
  );
});
