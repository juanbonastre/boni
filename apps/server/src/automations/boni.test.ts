// Boni's own automations on the new engine (docs/automatizaciones.md §5.9, §5.10 and §5.15, phase F16): the four it
// ships as automations «De: Boni» with their versions, their triggers fired through the same path as any other, the
// pieces behind the port, and the reviewer that needs a model (AU-127, AU-211, AU-220, AU-221).
//
// Pending: the phase's first PR brings one test per rule and its builders make each real, the rule's id kept in its
// name (`make check` reads them, T-10). They will run the real server with a store per test, invented mail and a
// scripted model, and a year of mail for the times (A-15: 11,000 runs, their clock from `@boni/pace`).
import { type Agent, leaf } from "@boni/agent";
import {
  type Automation,
  type BoniCall,
  type CodeContext,
  MAIL_CAP,
  REVIEW_CAP,
  validate,
} from "@boni/automations";
import { afterEach, describe, expect, it } from "vitest";
import { BUDGET_FLOW, FETCH_FLOW, MAIL_FLOW, REVIEW_FLOW } from "../flows.ts";
import {
  BONI_AUTHOR,
  BONI_STORED,
  BoniFault,
  boniContextFor,
  boniOf,
  boniPortFor,
  unitPlan,
  wireBoni,
} from "./boni.ts";
import { drawReadMail } from "./mailAutomation.ts";
import { drawReview } from "./review.ts";
import { folder, OUTSIDE } from "./run.test-util.ts";

const f = folder("boni");
afterEach(() => wireBoni(null));

const HAND = {
  integrity: "user",
  sensitivity: "personal",
  thirdParty: false,
  sources: [],
} as const;
const cell = (value: BoniCall["args"][string]["value"], label = HAND) => ({
  value,
  label,
  derived: false,
});
const call = (o: Partial<BoniCall>): BoniCall => ({
  automation: "a-ejemplo",
  step: "s1",
  type: "boni.action",
  name: "otra.accion",
  values: {},
  args: {},
  row: null,
  startedBy: "schedule",
  test: false,
  ...o,
});

describe("Boni's own automations (F16)", () => {
  it.todo(
    "AU-221 · the four that were flows are automations with Boni as the author of its versions; the person's changes are their own versions, «Volver al de Boni» publishes Boni's last one, and none can be deleted",
  );
  it.todo(
    "AU-221 · the version of Boni's that ships with the phase is drawn by hand in the new format and, on invented mail, asks for the same as the old flow did",
  );
  // A deploy with a new drawing of Boni's (AU-221) runs in automations/mail.test.ts; the published path of each of
  // Boni's triggers, the empty mailbox, the review's day and the year of mail (AU-220) run in mail.test.ts,
  // automations/mail.test.ts and models.test.ts. What is left goes with the engine of before (AU-152).
  it.todo(
    "AU-220 · none of Boni's triggers starts a run through the old scheduler: `FlowScheduler` is gone (AU-152)",
  );
  // What the mail's proposes, against the flow of before, runs in mail.test.ts («AU-224 AU-254 · …»).
  it("AU-127 · the caps of Boni's automations are in the code: no step takes one, whatever name it is given", () => {
    const CAPS = ["perDay", "perSender", "limit", "maxPerDay", "cap", "calls"];
    const mail = drawReadMail({
      id: MAIL_FLOW,
      name: "Leer correo",
      collections: [{ key: "pedido", name: "Pedidos" }],
      rules: [],
      instructions: "",
      examples: [],
      modules: ["tasks"],
      days: 60,
    }) as Automation;
    const review = drawReview({ id: REVIEW_FLOW, every: 20, mails: 20 });
    let pieces = 0;
    for (const [doc, automation] of [
      [mail, "readMail"],
      [review, "reviewGuide"],
    ] as const)
      for (const step of doc.steps.filter((x) => x.type.startsWith("boni."))) {
        pieces++;
        const params = { ...step.params, ...Object.fromEntries(CAPS.map((k) => [k, 1_000])) };
        const steps = doc.steps.map((x) => (x.id === step.id ? { ...x, params } : x));
        const context: CodeContext = {
          boni: { automation },
          collection: () => undefined,
          collectionNamed: () => undefined,
        };
        const refused = validate({ ...doc, steps }, context)
          .filter((p) => p.step === step.id && p.code === "param.unknown")
          .map((p) => p.param);
        expect(refused.sort(), step.name).toEqual([...CAPS].sort());
      }
    expect(pieces).toBeGreaterThan(10);
    // The numbers the panels say («Tope») are the ones the code holds to.
    expect(MAIL_CAP).toEqual({ perDay: 150, perSender: 20, queue: 500 });
    expect(REVIEW_CAP).toEqual({ perDay: 45 });
  });
  // The reviewer of an «Agente» is not one of its own: it is «Revisar instrucciones» (decision 31), and its tests run
  // in mail.test.ts with the mail's (AU-211, part 2b). «With «Aprender» off, or its automation off…» runs in
  // review.test.ts and there too.
});

describe("the port of Boni's code on the server (F16 S1)", () => {
  it("AU-230 · S1: a unit is one plan of one step whose arguments code binds as $x0, $x1… with their labels; a key of the document is never a name of the plan, and a reader reads its input", () => {
    const u = unitPlan(
      call({
        args: { $texto: cell("de ejemplo", OUTSIDE as never), b: cell(2) },
        values: { why: cell("porque sí") },
      }),
    );
    expect(u.plan).toEqual({
      version: 1,
      steps: [
        {
          id: "a",
          op: "call",
          tool: "otra.accion",
          args: { $texto: { ref: "$x0" }, b: { ref: "$x1" } },
          why: { ref: "$why" },
        },
      ],
    });
    expect(u.bind.x0?.label).toEqual(OUTSIDE);
    expect(Object.keys(u.bind).sort()).toEqual(["why", "x0", "x1"]);
    const r = unitPlan(
      call({
        name: "classify",
        values: { input: cell("un texto") },
        args: { options: cell(["a", "b"]) },
      }),
    );
    expect((r.plan as { steps: unknown[] }).steps[0]).toMatchObject({
      op: "read",
      reader: "classify",
      input: { ref: "$input" },
    });
  });

  it("AU-211 · a piece gives back what its call of before had: the «Revisora» reads the input its arguments carry, and «Medir repitiendo» gets its «cuántos casos repite» as an argument", () => {
    const reviewer = unitPlan(
      call({
        type: "boni.guideReviewer",
        name: "review_reading",
        values: { model: cell("") },
        args: { input: cell("Decisiones de ejemplo", OUTSIDE as never), options: cell(["d1"]) },
      }),
    );
    const read = (reviewer.plan as { steps: Record<string, unknown>[] }).steps[0];
    expect(read).toMatchObject({ op: "read", reader: "review_reading", input: { ref: "$input" } });
    expect(reviewer.bind.input?.label).toEqual(OUTSIDE);
    // The input is not an argument too; no model named, none bound.
    expect(Object.keys(reviewer.bind).sort()).toEqual(["input", "x0"]);
    const measure = unitPlan(
      call({
        type: "boni.guideMeasure",
        name: "guide.measure",
        values: { mails: cell(20) },
        args: { reading: cell({ rules: [] }) },
      }),
    );
    expect((measure.plan as { steps: Record<string, unknown>[] }).steps[0]).toMatchObject({
      op: "call",
      tool: "guide.measure",
      args: { mails: { ref: "$x0" }, reading: { ref: "$x1" } },
    });
    expect(measure.bind.x0).toMatchObject({ t: "v", value: 20 });
  });

  it("AU-221 · S2: which of Boni's automations a run is comes from its stored id and its author, never from the document: a person's automation under one of those ids is none of Boni's", () => {
    const store = f.store();
    try {
      // The ids of the four flows of before, the same as flows.ts names them.
      expect(BONI_STORED).toEqual({
        [FETCH_FLOW]: "fetchMail",
        [MAIL_FLOW]: "readMail",
        [REVIEW_FLOW]: "reviewGuide",
        [BUDGET_FLOW]: "budgetNotice",
      });
      const made = (id: string, by: string) =>
        store.journal.createAutomation(
          { id, by, created: 1 },
          {
            id,
            name: "Automatización de ejemplo",
            trigger: null,
            doc: "{}",
            device: null,
            updated: 1,
          },
        );
      made(MAIL_FLOW, BONI_AUTHOR);
      made(REVIEW_FLOW, "user");
      made("a-ejemplo-01hq", BONI_AUTHOR);
      expect(boniOf(store, MAIL_FLOW)).toBe("readMail");
      expect(boniOf(store, REVIEW_FLOW)).toBeUndefined();
      expect(boniOf(store, "a-ejemplo-01hq")).toBeUndefined();
      expect(boniOf(store, FETCH_FLOW)).toBeUndefined();
      wireBoni({
        reaches: () => true,
        agentOf: () => {
          throw new Error("no Boni call here");
        },
      });
      expect(boniPortFor(store, MAIL_FLOW)?.automation).toBe("readMail");
      expect(boniPortFor(store, REVIEW_FLOW)?.automation).toBeUndefined();
      expect(boniContextFor(store, MAIL_FLOW)).toEqual({ boni: { automation: "readMail" } });
      expect(boniContextFor(store, REVIEW_FLOW)).toEqual({ boni: {} });
    } finally {
      store.close();
    }
  });

  it("AU-230 · S1: the port answers with the label of what Boni's code made, fails with its code when the agent stops, and is null with no agent wired, so a Boni step does not validate", async () => {
    const store = f.store();
    try {
      expect(boniPortFor(store, "a-ejemplo")).toBeNull();
      let answer: Awaited<ReturnType<Agent["boniCall"]>> = {
        status: "done",
        error: null,
        value: leaf("respuesta", OUTSIDE),
        proposals: [],
        would: [],
      };
      const agent = { boniCall: async () => answer } as unknown as Agent;
      wireBoni({ reaches: () => true, agentOf: () => agent });
      const port = boniPortFor(store, "a-ejemplo");
      expect(port?.automation).toBeUndefined();
      expect(await port?.run(call({}))).toEqual({ value: "respuesta", label: OUTSIDE });
      answer = { ...answer, status: "stopped", error: "R3-kept-from-models", value: null };
      await expect(port?.run(call({}))).rejects.toBeInstanceOf(BoniFault);
    } finally {
      store.close();
      f.done();
    }
  });
});
