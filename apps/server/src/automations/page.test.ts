// «Esta página» of a page's chat on the real server (docs/automatizaciones.md AU-137, phase F16 S2c part B2): what
// the policy answers each page call of an «Agente» under the origin `automation` (P26 with the stored page, the
// narrower reading of a value, `PAGE_ALONE`), and a message's run over a real store: its figures read from the page,
// its changes kept in the run's one proposal, accepted from a personal device with exactly what was proposed, and
// undone with the run. Then the chat as its automation (parts 1 and 2 of the switch): a message is a run of its
// published version, its figures painted by code in the slots of the model's words (D-62), its «Preguntar» a card
// in the chat (AU-222), «Se ve como» and «Memoria»; and the assistant's conversation, which is no automation (AU-231).
//
// The real server's pieces, as ai.test.ts wires them: an account with «Modelos» and a scripted provider (no model is
// ever called), a store seeded with collections shaped like his, an invented page, and the real policy.

import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { Readable } from "node:stream";
import {
  AGENT_PROMPT,
  createConversation,
  decide,
  fakePlanner,
  type ModelProvider,
  PAGE_PROMPT,
  ProviderError,
  readStore,
  recordTurn,
  type TurnResult,
  turnByRun,
} from "@boni/agent";
import {
  type Automation,
  BONI_TRIGGERS,
  CHAT_ROW,
  type Execution,
  type Labelled,
  PAGE_ACTIONS,
  PAGE_TOOLS,
  type PageAbility,
  type PolicyCall,
  REPLY_TYPE,
} from "@boni/automations";
import { label, newId } from "@boni/entities";
import { measure, TIMED, under } from "@boni/pace";
import type { UserStore } from "@boni/store";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACTIONS } from "../actions.ts";
import { AgentHost, serveAgent } from "../agent.ts";
import { addUser } from "../auth.ts";
import { createRow } from "../data.ts";
import { openDb } from "../db.ts";
import { AccountModels } from "../models.ts";
import { automationLabel } from "../ownerLabels.ts";
import { blockFrom, withBlock } from "../pageActions.ts";
import { createPage, getPage, type Page, updatePage } from "../pages.ts";
import { FILE_FIELD, FOLDER_FIELD } from "../paths.ts";
import { purgeOne } from "../trash.ts";
import { refusalCode, wireBoni } from "./boni.ts";
import { CHAT_MEMORY, chatMemory, replyOf } from "./chatTurn.ts";
import { wireAutomationModels } from "./modelsOf.ts";
import { newChat } from "./newChat.ts";
import {
  AUTOMATION,
  automationPolicy,
  PAGE_ACTS,
  PAGE_ALONE,
  type PageScope,
  pageRequest,
} from "./policy.ts";
import type { RunProposalView } from "./proposal.ts";
import { publish } from "./publish.ts";
import { publishedOf } from "./published.ts";
import {
  docOf,
  folder,
  made,
  NOW,
  notes,
  OUTSIDE,
  OWNER,
  ok,
  PEDIDO,
  type StepSpec,
  seeded,
} from "./run.test-util.ts";
import {
  answerAsk,
  answerRun,
  cancelWaits,
  expireWaits,
  runView,
  settled,
  startRun,
  undoAutomationRun,
} from "./runs.ts";
import { automationView, keepDraft } from "./service.ts";
import { askCardId } from "./waits.ts";

const files = folder("pagina");
const closing: (() => void)[] = [];
afterAll(() => {
  for (const c of closing) c();
  files.done();
});

const PAGE = "p_ejemplo";
/** «Mensaje de chat» of `page`, and an «Agente» with «Esta página» giving these abilities. */
const CHAT = (page = PAGE): StepSpec => [
  "Mensaje",
  BONI_TRIGGERS.chat,
  { page, welcome: "Hola", buttons: [] },
];
const AGENTE = (abilities: readonly PageAbility[]): StepSpec => [
  "Agente",
  "agent",
  { instructions: "Contesta sobre la página", page: [...abilities] },
];

// ---------------------------------------------------------------- the policy

/** A version of an automation with a chat on `PAGE` and an «Agente» giving `abilities`, as the server keeps it. */
function kept(abilities: readonly PageAbility[] = ["figures", "value", "block"], page = PAGE) {
  const ids = new Map<string, string>();
  const doc: Automation = {
    ...docOf([CHAT(page), AGENTE(abilities)], ids),
    id: "a_ejemplo",
    version: 1,
  };
  return { doc, step: ids.get("Agente") as string };
}

/** The page's scope as the server reads it from the store: it shows orders, and a key names its collection. */
const SCOPE: PageScope = {
  page: PAGE,
  types: [PEDIDO],
  typeIdOf: (key) => (key === "pedido" ? PEDIDO : key === "cliente" ? "t_cliente" : null),
  // An order's «cliente» points to the customers, a collection the page does not show.
  relationOf: (key, field) => (key === "pedido" && field === "cliente" ? "t_cliente" : null),
};

const own = automationLabel("a_ejemplo");
const TYPED = label("user", "personal", [{ kind: "user-edit", id: `chat:${PAGE}` }]);
const MODEL = label("model", "personal", [{ kind: "model", id: "planner" }]);

/** A page call of the engine for `ability`, with these values (each the model's, derived), on `page`. */
function pageCall(
  step: string,
  ability: PageAbility,
  values: Record<string, unknown>,
  o: { page?: string; version?: number; labelled?: Label } = {},
): PolicyCall {
  const l = o.labelled ?? MODEL;
  return {
    automation: { id: "a_ejemplo", version: o.version ?? 1 },
    step,
    type: "agent",
    action: PAGE_ACTIONS[ability],
    effect: ability === "figures" ? "read" : "write",
    destroys: false,
    collection: "",
    values: Object.fromEntries(
      Object.entries(values).map(([k, v]) => [k, { value: v, label: l, derived: true }]),
    ) as Labelled,
    control: null,
    test: false,
    page: o.page ?? PAGE,
  };
}
type Label = ReturnType<typeof label>;

describe("«Esta página» under the policy (F16 S2c B2, AU-137)", () => {
  it("AU-137 · each page call is told to `decide` as the list's page action it mirrors: the same effect, area, undo and argument roles", () => {
    for (const [ability, tool] of Object.entries(PAGE_ACTS)) {
      const listed = ACTIONS.get(tool.name);
      if (!listed) throw new Error(`no action ${tool.name}`);
      expect(tool.effect, ability).toBe(listed.effect);
      expect(tool.area, ability).toBe(listed.area);
      expect(tool.undo ?? [], ability).toEqual(listed.undo ?? []);
      expect(tool.alwaysConfirm ?? false, ability).toBe(listed.alwaysConfirm ?? false);
      expect(Object.keys(tool.args).sort(), ability).toEqual(Object.keys(listed.args).sort());
      for (const [arg, spec] of Object.entries(tool.args))
        expect(listed.args[arg]?.role, `${ability}.${arg}`).toBe(spec.role);
    }
    // The engine's tools take no page: it is the server's argument, from the port bound to the stored page.
    for (const t of Object.values(PAGE_TOOLS))
      expect(t.inputs.map((i) => i.name)).not.toContain("page");
  });

  it("AU-137 · before → after, by a table written in the test: a figure is read, a value and a block are proposed (the narrower reading), and any other page, an ability the stored step does not give, a collection the page does not show, another version or no chat are refused (P26)", () => {
    const { doc, step } = kept();
    const only = kept(["figures"]);
    const noChat: Automation = {
      ...doc,
      steps: doc.steps.filter((s) => s.type !== BONI_TRIGGERS.chat),
    };
    const MONTH = { control: "Mes", value: "2026-10" };
    const TEXT = { block: { type: "text", text: "Nota de ejemplo" } };
    const rows: [string, Automation | undefined, PageScope | undefined, PolicyCall, string][] = [
      [
        "a figure of its page",
        doc,
        SCOPE,
        pageCall(step, "figures", { block: "b_total" }),
        "allow P1",
      ],
      ["a value of its page", doc, SCOPE, pageCall(step, "value", MONTH), "propose P28"],
      [
        "a value typed by the owner",
        doc,
        SCOPE,
        pageCall(step, "value", MONTH, { labelled: TYPED }),
        "propose P28",
      ],
      [
        "a value from outside",
        doc,
        SCOPE,
        pageCall(step, "value", MONTH, { labelled: OUTSIDE }),
        "propose P28",
      ],
      ["a text block", doc, SCOPE, pageCall(step, "block", TEXT), "propose P28"],
      [
        "a block over a collection it shows",
        doc,
        SCOPE,
        pageCall(step, "block", {
          block: { type: "number", collection: "pedido", measure: "count" },
        }),
        "propose P28",
      ],
      [
        "a block over a collection it does not show",
        doc,
        SCOPE,
        pageCall(step, "block", {
          block: { type: "number", collection: "cliente", measure: "count" },
        }),
        "deny P26 not-the-pages-collection",
      ],
      [
        "a block over a collection no model sees",
        doc,
        SCOPE,
        pageCall(step, "block", {
          block: { type: "number", collection: "diario", measure: "count" },
        }),
        "deny P26 not-the-pages-collection",
      ],
      [
        "a table over a collection it shows, its calendar also showing it",
        doc,
        SCOPE,
        pageCall(step, "block", {
          block: {
            type: "database",
            source: "pedido",
            view: { layout: "calendar", also: ["pedido"] },
          },
        }),
        "propose P28",
      ],
      [
        "a control over a field of a collection it shows",
        doc,
        SCOPE,
        pageCall(step, "block", {
          block: {
            type: "control",
            name: "Estado",
            kind: "option",
            collection: "pedido",
            field: "estado",
          },
        }),
        "propose P28",
      ],
      [
        "a table over a collection it does not show",
        doc,
        SCOPE,
        pageCall(step, "block", {
          block: { type: "database", source: "cliente", view: { layout: "table" } },
        }),
        "deny P26 not-the-pages-collection",
      ],
      [
        "a calendar that also shows a collection it does not show",
        doc,
        SCOPE,
        pageCall(step, "block", {
          block: {
            type: "database",
            source: "pedido",
            view: { layout: "calendar", also: ["cliente"] },
          },
        }),
        "deny P26 not-the-pages-collection",
      ],
      [
        "a control whose relation points to a collection it does not show",
        doc,
        SCOPE,
        pageCall(step, "block", {
          block: {
            type: "control",
            name: "Cliente",
            kind: "option",
            collection: "pedido",
            field: "cliente",
          },
        }),
        "deny P26 not-the-pages-collection",
      ],
      [
        "a block inside a block reading a collection it does not show",
        doc,
        SCOPE,
        pageCall(step, "block", {
          block: {
            type: "text",
            text: "Nota de ejemplo",
            blocks: [
              {
                type: "callout",
                text: "x",
                blocks: [{ type: "number", collection: "cliente", measure: "count" }],
              },
            ],
          },
        }),
        "deny P26 not-the-pages-collection",
      ],
      [
        "a figure whose own source is a collection it does not show",
        doc,
        SCOPE,
        pageCall(step, "block", {
          block: { type: "number", collection: "pedido", measure: "count", source: "cliente" },
        }),
        "deny P26 not-the-pages-collection",
      ],
      [
        "a value of another page",
        doc,
        SCOPE,
        pageCall(step, "value", MONTH, { page: "p_otra" }),
        "deny P26 not-the-chats-page",
      ],
      [
        "a figure of another page",
        doc,
        SCOPE,
        pageCall(step, "figures", { block: "b_total" }, { page: "p_otra" }),
        "deny P26 not-the-chats-page",
      ],
      [
        "an ability the stored step does not give",
        only.doc,
        SCOPE,
        pageCall(only.step, "value", MONTH),
        "deny P26 not-the-chats-action",
      ],
      [
        "a call of another version",
        doc,
        SCOPE,
        pageCall(step, "value", MONTH, { version: 2 }),
        "deny P26 not-the-chats-page",
      ],
      [
        "a version with no chat",
        noChat,
        SCOPE,
        pageCall(step, "value", MONTH),
        "deny P26 not-the-chats-page",
      ],
      [
        "a scope the server read of another page",
        doc,
        { ...SCOPE, page: "p_otra" },
        pageCall(step, "value", MONTH, { page: "p_otra" }),
        "deny P26 not-the-chats-page",
      ],
      [
        "no page read by the server",
        doc,
        undefined,
        pageCall(step, "value", MONTH),
        "deny P26 not-the-chats-page",
      ],
    ];
    const said = (d: ReturnType<ReturnType<typeof automationPolicy>["decide"]>) =>
      d.kind === "deny" ? `deny ${d.rule} ${d.reason}` : `${d.kind} ${d.rule}`;
    expect(
      rows.map(([what, d, scope, call]) => [
        what,
        said(automationPolicy(d, own, undefined, scope).decide(call)),
      ]),
    ).toEqual(rows.map(([what, , , , want]) => [what, want]));
    // A test judges the same, and an allowed change counts against the run's writes; a read and a proposal do not.
    const p = automationPolicy(doc, own, undefined, SCOPE);
    expect(said(p.decide({ ...pageCall(step, "value", MONTH), test: true }))).toBe("propose P28");
    p.decide(pageCall(step, "figures", { block: "b_total" }));
    expect(p.count.writes).toBe(0);
  });

  it("AU-137 · PAGE_ALONE is the one place of the owner's «yes» to a value made alone: today none, so a value is proposed; with «value» there it is allowed (P28) and a block is still proposed", () => {
    // The narrower reading (2026-11-19): AU-137's «sin preguntar» is the owner's to decide.
    expect(PAGE_ALONE).toEqual([]);
    const { doc, step } = kept();
    const value = pageCall(step, "value", { control: "Mes", value: "2026-10" });
    const block = pageCall(step, "block", { block: { type: "text", text: "Nota" } });
    const judged = (call: PolicyCall, alone: readonly PageAbility[]) => {
      const r = pageRequest(doc, SCOPE, call, own, alone);
      if (!r) throw new Error("no request");
      return decide({ ...r, control: null, flow: true }, AUTOMATION, {
        writes: 0,
        sensitiveReads: 0,
      });
    };
    // What the server's policy answers flips with the constant, and with nothing else.
    expect(automationPolicy(doc, own, undefined, SCOPE).decide(value)).toEqual(
      PAGE_ALONE.includes("value")
        ? { kind: "allow", rule: "P28" }
        : { kind: "propose", rule: "P28" },
    );
    expect(judged(value, [])).toEqual({ kind: "propose", rule: "P28" });
    expect(judged(value, ["value"])).toEqual({ kind: "allow", rule: "P28" });
    expect(judged(block, ["value"])).toEqual({ kind: "propose", rule: "P28" });
    // Only the owner's or his data's values are saved alone: one labelled from outside or by an ambient voice is still
    // proposed, whatever the constant says.
    const AMBIENT = label("ambient", "personal", [{ kind: "user-edit", id: "voz" }]);
    for (const labelled of [OUTSIDE, AMBIENT])
      expect(
        judged(pageCall(step, "value", { control: "Mes", value: "2026-10" }, { labelled }), [
          "value",
        ]),
      ).toEqual({ kind: "propose", rule: "P28" });
    expect(judged({ ...value, control: OUTSIDE }, ["value"])).toEqual({
      kind: "propose",
      rule: "P28",
    });
    // Still within the chat's page: another page is refused whatever the constant says.
    expect(judged({ ...value, page: "p_otra" }, ["value"])).toMatchObject({
      kind: "deny",
      rule: "P26",
    });
  });
});

// ---------------------------------------------------------------- a message's run on the real store

/** A file he uploaded: its row of «Archivos». */
function uploaded(s: UserStore): string {
  const own = label("user", "personal", [{ kind: "user-edit", id: "ejemplo" }]);
  const archivos = newId("t");
  const nombre = newId("f");
  s.applySchema(
    {
      op: "create_type",
      type: {
        id: archivos,
        key: "archivos",
        name: "Archivos",
        fields: [
          { id: nombre, key: "nombre", name: "Nombre", type: "text", label: own },
          { id: FILE_FIELD, key: "boni-archivo", name: "Archivo", type: "file", label: own },
          { id: FOLDER_FIELD, key: "carpeta", name: "Carpeta", type: "text", label: own },
        ],
        titleField: nombre,
        sensitivity: "personal",
        schemaVersion: 1,
        label: own,
      },
    },
    { actor: "user" },
  );
  const sha = s.putFile(
    Buffer.from("%PDF-1.7 factura inventada\n%%EOF\n", "latin1"),
    "application/pdf",
  );
  return createRow(s, archivos, {
    [nombre]: "Factura de ejemplo.pdf",
    [FILE_FIELD]: sha,
    [FOLDER_FIELD]: "subidos/",
  }).id;
}

/** A server with one account whose «Agente» answers with `plan` (ai.test.ts `server`, trimmed). */
function server() {
  const home = mkdtempSync(join(files.dir, "host-"));
  const sys = openDb(join(home, "system.db"));
  addUser(sys, "elena", "una contraseña larga de ejemplo");
  const fake = fakePlanner([]);
  /** The host's clock and its stores'; a run's start is the machine's own. */
  const at = { now: NOW };
  const host = new AgentHost({
    dataDir: home,
    providers: { planner: fake, reader: fake },
    now: () => at.now,
  });
  /** `refused`: the connection whose account is refused (A-54). */
  const answers: { plan?: (n: number) => unknown; seen: string[]; refused?: string } = { seen: [] };
  let n = 0;
  const models = new AccountModels({
    db: sys,
    key: randomBytes(32),
    host,
    defaults: {
      planner: { connection: "anthropic", model: "claude-opus-5-5" },
      reader: { connection: "anthropic", model: "claude-haiku-4-5" },
    },
    serverKeys: { anthropic: "clave-del-servidor-inventada-0001" },
    now: () => NOW,
    makeProvider: (v): ModelProvider => ({
      id: v.connection,
      privacy: "external-api",
      async complete(req) {
        if (v.connection === answers.refused) throw new ProviderError("no-credit");
        if (req.role !== "planner" || !answers.plan) throw new Error(`no answer for a ${req.role}`);
        n++;
        answers.seen.push(JSON.stringify(req));
        return {
          json: answers.plan(n),
          usage: { input: 100, output: 10, cost: 0.001 },
          model: v.model,
        };
      },
    }),
  });
  host.models = models;
  host.providersFor = (a) => models.providers(a);
  host.overBudget = (a, asking) => models.overBudget(a, asking);
  wireAutomationModels({ models, accountOf: (st) => host.accountOf(st) });
  const s = host.store(1);
  seeded(s);
  closing.push(() => {
    host.close();
    sys.close();
  });
  return { host, s, at, answers, models };
}

/** One call of the agent's routes on account 1, from the owner's device with this trust (ai.test.ts `serve`). */
async function serve(
  host: AgentHost,
  route: string,
  o: { id?: string; trust?: "personal" | "shared"; body?: unknown } = {},
): Promise<{ status: number; json: Record<string, unknown> }> {
  const got = { status: 0, body: "" };
  const res = {
    writeHead: (st: number) => {
      got.status = st;
      return res;
    },
    end: (b?: string) => {
      got.body = b ?? "";
      return res;
    },
    setHeader: () => res,
  } as unknown as ServerResponse;
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(o.body ?? {}))]), {
    url: "/",
  }) as unknown as IncomingMessage;
  await serveAgent(host, req, res, route, o.id ? { id: o.id } : {}, {
    stands: () => true,
    account: 1,
    device: OWNER.device,
    trust: o.trust ?? "personal",
  });
  return { status: got.status, json: JSON.parse(got.body || "null") as Record<string, unknown> };
}

/** An invented page: a «Mes» control and the count of the orders. */
function page(s: UserStore): { page: Page; total: string } {
  const p = createPage(s, { title: "Resumen de ejemplo" });
  const ro = readStore(s);
  const control = blockFrom(ro, { type: "control", name: "Mes", kind: "month" });
  const withControl = updatePage(s, p.id, { spec: withBlock(p, control) });
  const total = blockFrom(ro, {
    type: "number",
    collection: "pedido",
    measure: "count",
    period: "all",
    title: "Pedidos",
  });
  return { page: updatePage(s, p.id, { spec: withBlock(withControl, total) }), total: total.id };
}

const call = (id: string, tool: string, args: Record<string, unknown>) => ({
  id,
  op: "call",
  tool,
  args,
});
const lit = (v: unknown) => ({ lit: v });
const ref = (r: string) => ({ ref: r });
const obj = (...kv: unknown[]) => ({ fn: "obj", args: kv });
const plan = (...steps: unknown[]) => ({ version: 1, steps });

describe("a message's «Agente» on its page, on the real server (F16 S2c B2, AU-137)", () => {
  beforeEach(() =>
    wireBoni({
      reaches: () => true,
      agentOf: () => {
        throw new Error("no agent is asked here");
      },
    }),
  );
  afterEach(() => {
    wireBoni(null);
    wireAutomationModels(null);
  });

  it("AU-137 · a message's run reads the page's figures and asks for its value and its block in the run's one proposal, origin automation and that run; a shared device cannot accept it; a personal one saves exactly what was proposed, with the labels it carried; undoing the run takes it back", async () => {
    const t = server();
    const { page: p, total } = page(t.s);
    const before = notes(t.s);
    const a = made(t.s, [CHAT(p.id), AGENTE(["figures", "value", "block"])]);
    ok(a.publish());
    t.answers.plan = (n) =>
      n === 1
        ? plan(
            call("s1", PAGE_TOOLS.figures.name, { block: lit(total) }),
            call("s2", PAGE_TOOLS.value.name, {
              control: lit("Mes"),
              value: ref(`$rows[0].${CHAT_ROW.message}`),
            }),
            call("s3", PAGE_TOOLS.block.name, {
              block: obj(lit("type"), lit("text"), lit("text"), lit("Nota de ejemplo")),
            }),
          )
        : plan(call("s1", "answer", { texto: lit("Hecho") }));
    const { run } = ok(
      await startRun(
        t.s,
        a.id,
        {
          trigger: a.step("Mensaje"),
          fields: { [CHAT_ROW.message]: "2026-10", [CHAT_ROW.page]: p.id, [CHAT_ROW.values]: {} },
        },
        OWNER,
      ),
    );
    await settled(t.s);
    const r = ok(runView(t.s, a.id, run.id)).run;
    expect(r.state, JSON.stringify(r)).toBe("done");
    // The figure the model read is the page's, computed by code: the count of the seeded orders.
    const orders = t.s.list(PEDIDO).length;
    expect(orders).toBeGreaterThan(0);
    const round = (
      JSON.parse(t.answers.seen[1] as string) as { input: { rounds: Record<string, unknown>[] } }
    ).input.rounds[0];
    expect(round?.s1).toMatchObject({ page: p.id, block: total, title: "Pedidos", count: orders });
    // Nothing saved yet: the page is as it was, no row was written, and the run's log holds nothing.
    expect(getPage(t.s, p.id)?.spec).toEqual(p.spec);
    expect(notes(t.s)).toEqual(before);
    expect(t.s.runOps(run.id)).toEqual([]);
    // One proposal, origin automation, naming this run, with both changes of this page.
    const proposal = r.proposal as string;
    const kept = t.s.journal.proposal(proposal);
    expect(kept?.status).toBe("pending");
    const view = kept?.view as RunProposalView;
    expect(view.run).toMatchObject({ automation: a.id, run: run.id, count: 2 });
    expect(view.run.first.map((x) => [x.step, x.byAgent, x.action, x.collection, x.page])).toEqual([
      [
        a.step("Agente"),
        true,
        "update",
        "",
        { id: p.id, title: "Resumen de ejemplo", change: "value", control: "Mes" },
      ],
      [
        a.step("Agente"),
        true,
        "update",
        "",
        { id: p.id, title: "Resumen de ejemplo", change: "block" },
      ],
    ]);
    expect(view.run.first[0]?.values.value).toMatchObject({ value: "2026-10", outside: false });
    // Accepting is the owner's, on a personal device (A-45): from a shared one nothing is saved.
    expect(
      (
        await serve(t.host, "POST /api/agent/proposals/:id/accept", {
          id: proposal,
          trust: "shared",
        })
      ).json.error,
    ).toBe("accept-on-a-personal-device");
    expect(getPage(t.s, p.id)?.spec).toEqual(p.spec);
    expect(
      (await serve(t.host, "POST /api/agent/proposals/:id/accept", { id: proposal })).status,
    ).toBe(200);
    expect(t.s.journal.proposal(proposal)?.status).toBe("accepted");
    // Exactly what was proposed: the control holds the month, one text block at the end, nothing else; no row.
    const after = getPage(t.s, p.id) as Page;
    expect(after.spec.blocks.slice(0, 2).map((b) => ({ ...b, value: undefined }))).toEqual(
      p.spec.blocks.map((b) => ({ ...b, value: undefined })),
    );
    expect(after.spec.blocks[0]).toMatchObject({ name: "Mes", value: "2026-10" });
    expect(after.spec.blocks.slice(2)).toEqual([
      expect.objectContaining({ type: "text", text: "Nota de ejemplo" }),
    ]);
    expect(after.spec.blocks).toHaveLength(3);
    expect(notes(t.s)).toEqual(before);
    // Saved with the run's id, so the run's Undo takes them back; with the labels the changes carried.
    const ops = t.s.runOps(run.id);
    expect(ops.length).toBeGreaterThan(0);
    expect(ops.every((o) => o.target === p.id)).toBe(true);
    expect(JSON.stringify(t.s.get(p.id)?.labels)).toContain('"model"');
    ok(undoAutomationRun(t.s, a.id, run.id, OWNER));
    expect(getPage(t.s, p.id)?.spec).toEqual(p.spec);
  });

  it("AU-137 · a block over a collection the page does not show fails the step and asks nothing (P26); a test run saves and proposes nothing", async () => {
    const t = server();
    const { page: p } = page(t.s);
    const a = made(t.s, [CHAT(p.id), AGENTE(["block"])]);
    ok(a.publish());
    t.answers.plan = (n) =>
      n === 1
        ? plan(
            call("s1", PAGE_TOOLS.block.name, {
              block: obj(
                lit("type"),
                lit("number"),
                lit("collection"),
                lit("cliente"),
                lit("measure"),
                lit("count"),
              ),
            }),
          )
        : plan(call("s1", "answer", { texto: lit("Hecho") }));
    const { run } = ok(
      await startRun(
        t.s,
        a.id,
        {
          trigger: a.step("Mensaje"),
          fields: {
            [CHAT_ROW.message]: "cuántos clientes",
            [CHAT_ROW.page]: p.id,
            [CHAT_ROW.values]: {},
          },
        },
        OWNER,
      ),
    );
    await settled(t.s);
    const r = ok(runView(t.s, a.id, run.id)).run;
    expect(r.state).toBe("failed");
    expect(r.proposal).toBeNull();
    expect(getPage(t.s, p.id)?.spec).toEqual(p.spec);
  });
});

describe("a page's chat as an automation, from its conversation (F16 S2c, the switch, AU-137)", () => {
  beforeEach(() =>
    wireBoni({
      reaches: () => true,
      agentOf: () => {
        throw new Error("no agent is asked here");
      },
    }),
  );
  afterEach(() => {
    wireBoni(null);
    wireAutomationModels(null);
  });

  /** A page's chat as «/Chat» makes it (AU-137), its block on the page, its «Agente» doing on the page what is said. */
  function chatOn(t: ReturnType<typeof server>, abilities: PageAbility[] = ["value", "block"]) {
    const { page: p, total } = page(t.s);
    const made = newChat(t.s, p.id, NOW);
    const doc = made && publishedOf(t.s, made.flow)?.automation;
    if (!made || !doc) throw new Error("no chat");
    republish(t, made.flow, {
      ...doc,
      steps: doc.steps.map((x) =>
        x.type === "agent" ? { ...x, params: { ...x.params, page: abilities } } : x,
      ),
    } as Automation);
    const chatBlock = { id: "b_chat", type: "chat", flow: made.flow };
    const shown = updatePage(t.s, p.id, {
      spec: { ...p.spec, blocks: [...p.spec.blocks, chatBlock] },
    });
    // Its «Agente» reads the collection the page shows, by its key, and nothing else (D-61).
    const agent = publishedOf(t.s, made.flow)?.automation.steps.find((x) => x.type === "agent");
    expect(agent?.connections?.map((x) => x.collection)).toEqual(["pedido"]);
    expect(agent?.connections?.every((x) => !x.create && !x.update && !x.remove)).toBe(true);
    const conversation = createConversation(t.s, {
      title: "",
      device: OWNER.device,
      now: NOW,
      flow: made.flow,
    });
    return { page: shown, flow: made.flow, conversation, total };
  }
  const say = (texto: string, value: string) => (n: number) =>
    n % 2 === 1
      ? plan(call("s1", PAGE_TOOLS.value.name, { control: lit("Mes"), value: lit(value) }))
      : plan(call("s1", "answer", { texto: lit(texto) }));

  it("AU-137 · a message that another model answered, because the «Agente»'s own was refused by its provider (A-54), says so in its turn, and again when the conversation is opened later", async () => {
    const t = server();
    const c = chatOn(t);
    t.models.setKey(1, "openrouter", "clave-de-openrouter-inventada-0002");
    t.models.addModel(1, { connection: "openrouter", model: "ejemplo/modelo-a", zdr: false });
    const part = { right: 9, total: 10, wrong: 1, tokens: 900, cost: 0.01, cases: [], at: NOW };
    t.s.setSetting(
      "models/evaluation",
      JSON.stringify({ "openrouter:ejemplo/modelo-a": { parts: { agent: part } } }),
    );
    t.answers.refused = "anthropic";
    t.answers.plan = () => plan(call("s1", "answer", { texto: lit("Dos pedidos") }));
    const sent = await serve(t.host, "POST /api/agent/turn", {
      body: { text: "cuántos pedidos", conversation: c.conversation, page: null, screen: null },
    });
    const turn = sent.json as unknown as TurnResult;
    const instead = [{ model: "ejemplo/modelo-a", of: "claude-opus-5-5", why: "no-credit" }];
    expect(turn).toMatchObject({ status: "done", error: null, instead });
    const later = await serve(t.host, "GET /api/agent/conversations/:id", { id: c.conversation });
    expect(later.json.turns).toEqual([expect.objectContaining({ run: turn.run, instead })]);
  });

  it("AU-137 · a message is one run of the published version: its answer is the reply, its change a card in the chat; a shared device cannot accept it, a personal one saves it, and the run's Undo takes it back; the next message carries the last ones in `$chat`", async () => {
    const t = server();
    const c = chatOn(t);
    const before = getPage(t.s, c.page.id)?.spec;
    t.answers.plan = say("Puesto octubre", "2026-10");
    // The request names the page it says it is on: the server reads the page from what is stored, not from that.
    const sent = await serve(t.host, "POST /api/agent/turn", {
      body: { text: "pon octubre", conversation: c.conversation, page: "p_otra", screen: null },
    });
    expect(sent.status, JSON.stringify(sent.json)).toBe(200);
    const turn = sent.json as unknown as TurnResult;
    expect(turn.status).toBe("done");
    expect(turn.error).toBeNull();
    expect(turn.replies).toEqual([
      expect.objectContaining({
        component: "text",
        data: expect.objectContaining({
          a: expect.objectContaining({ value: "Puesto octubre", integrity: "model" }),
        }),
      }),
    ]);
    // One run of the automation, started by his hand; nothing written yet.
    const r = ok(runView(t.s, c.flow, turn.run)).run;
    expect(r.state).toBe("done");
    expect(t.s.journal.automationRun(turn.run)).toMatchObject({ automation: c.flow });
    expect(getPage(t.s, c.page.id)?.spec).toEqual(before);
    // The run's one proposal is the card of always in the chat, «Cambiar valor» on this page.
    expect(turn.pending).toMatchObject({ kind: "confirm", id: r.proposal });
    expect(turn.pending).toMatchObject({
      view: { tool: "pages.set_value", title: "Cambiar valor" },
    });
    // A shared device cannot accept it (A-45): nothing saved, the card kept.
    const shared = await serve(t.host, "POST /api/agent/confirm", {
      trust: "shared",
      body: { run: turn.run, confirmation: r.proposal },
    });
    expect(shared.json.error).toBe("accept-on-a-personal-device");
    expect(getPage(t.s, c.page.id)?.spec).toEqual(before);
    // Another run's card, or this run's with another proposal: not this chat's.
    expect(
      (
        await serve(t.host, "POST /api/agent/confirm", {
          body: { run: turn.run, confirmation: "p_otra" },
        })
      ).status,
    ).toBe(404);
    const yes = await serve(t.host, "POST /api/agent/confirm", {
      body: { run: turn.run, confirmation: r.proposal },
    });
    expect(yes.status, JSON.stringify(yes.json)).toBe(200);
    expect(yes.json).toMatchObject({ run: turn.run, pending: null, error: null, changed: true });
    expect(getPage(t.s, c.page.id)?.spec.blocks[0]).toMatchObject({
      name: "Mes",
      value: "2026-10",
    });
    // The conversation keeps the turn as it now stands, its card gone.
    const got = await serve(t.host, "GET /api/agent/conversations/:id", { id: c.conversation });
    expect(
      (got.json.turns as { run: string; pending: unknown }[]).map((x) => [x.run, x.pending]),
    ).toEqual([[turn.run, null]]);
    ok(undoAutomationRun(t.s, c.flow, turn.run, OWNER));
    expect(getPage(t.s, c.page.id)?.spec).toEqual(before);
    // The next message carries this one and its answer in `$chat`, for the «Agente» to read.
    t.answers.plan = say("Puesto noviembre", "2026-11");
    const seen = t.answers.seen.length;
    const next = await serve(t.host, "POST /api/agent/turn", {
      body: { text: "y ahora noviembre", conversation: c.conversation },
    });
    expect(next.status).toBe(200);
    const asked = t.answers.seen[seen] as string;
    expect(asked).toContain("pon octubre");
    expect(asked).toContain("Puesto octubre");
    expect(asked).toContain("y ahora noviembre");
  });

  it(
    "AU-137 A-15 · what a message and a card's answer read of the conversations ($chat's memory, the turn of a run) stays fast with a year of his turns",
    TIMED,
    () => {
      const t = server();
      const conversations = Array.from({ length: 30 }, (_, i) =>
        createConversation(t.s, { title: `Conversación ${i}`, device: OWNER.device, now: NOW }),
      );
      const text = (v: string) => ({ t: "v" as const, value: v, label: OUTSIDE, derived: true });
      // 3,000 turns, each with its reply, as a year of messages leaves them.
      let first = "";
      for (let i = 0; i < 3000; i++) {
        const run = `r_${i.toString(36).padStart(6, "0")}`;
        if (!first) first = run;
        recordTurn(t.s, {
          id: null,
          conversation: conversations[i % 30] as string,
          request: `Mensaje de ejemplo número ${i}`,
          run,
          status: "done",
          replies: [
            { component: "text", data: { template: text("{a}"), a: text(`Respuesta ${i}`) } },
          ],
          pending: null,
          error: null,
          at: NOW - (3000 - i) * 3_600_000,
          device: OWNER.device,
        });
      }
      const memory = measure(() => chatMemory(t.s, conversations[0] as string), { on: "cpu" });
      under(memory, 100, "a chat's last ten messages over 3,000 turns");
      expect(memory.value?.value).toHaveLength(CHAT_MEMORY);
      const turn = measure(() => turnByRun(t.s, first), { on: "cpu" });
      expect(turn.value).toMatchObject({ conversation: conversations[0] });
      under(turn, 100, "the turn of a run over 3,000 turns");
    },
  );

  it("AU-137 D-62 · the model of a page's chat is told Boni's rules for a page and what this one shows, each block by its id and each control by its name, with no figure among them; a title from outside goes as a handle and hides only itself; an «Agente» with no page is told neither", async () => {
    const t = server();
    const c = chatOn(t);
    t.answers.plan = () => plan(call("s1", "answer", { texto: lit("Hola") }));
    const ask = async () => {
      t.answers.seen.length = 0;
      const sent = await serve(t.host, "POST /api/agent/turn", {
        body: { text: "qué ves", conversation: c.conversation },
      });
      expect(sent.status, JSON.stringify(sent.json)).toBe(200);
      return JSON.parse(t.answers.seen[0] as string) as {
        system: string;
        input: { page?: unknown[] };
      };
    };
    const told = await ask();
    expect(told.system).toContain(PAGE_PROMPT);
    const mes = c.page.spec.blocks.find((b) => b.type === "control")?.id;
    expect(told.input.page).toEqual([
      { block: mes, kind: "control", name: "Mes", type: "month" },
      {
        block: c.total,
        kind: "number",
        title: "Pedidos",
        collection: "pedido",
        measure: "count",
        period: "all",
      },
      { block: "b_chat", kind: "block" },
    ]);
    // What it is for, said in its block, is what the model is told from its next message on (task 361).
    const say = (o: { trust?: "shared"; body: unknown }) =>
      serve(t.host, "PUT /api/agent/chats/:id", { id: c.flow, ...o });
    const body = { version: 2, instructions: "Solo habla de los pedidos del taller." };
    expect(await say({ trust: "shared", body })).toEqual({
      status: 403,
      json: { error: "personal-device-only" },
    });
    expect(await say({ body: { ...body, version: 1 } })).toMatchObject({
      status: 409,
      json: { error: "chat-stale" },
    });
    expect(await say({ body: { ...body, name: 3 } })).toMatchObject({ status: 400 });
    expect(await say({ body })).toMatchObject({
      status: 200,
      json: { chat: { version: 3, instructions: body.instructions } },
    });
    expect(JSON.stringify((await ask()).input)).toContain(body.instructions);
    // Written by something from outside: its words are not read, what each block is still is.
    const from = label("external", "personal", [{ kind: "mail", id: "m_ejemplo" }]);
    const spec = {
      ...c.page.spec,
      blocks: c.page.spec.blocks.map((b) => (b.id === c.total ? { ...b, title: "Ajeno" } : b)),
    };
    updatePage(t.s, c.page.id, { spec }, { meta: { actor: "system" }, label: from });
    const outside = await ask();
    expect(JSON.stringify(outside.input.page)).not.toContain("Ajeno");
    expect(outside.input.page?.[1]).toMatchObject({
      block: c.total,
      collection: "pedido",
      title: { $handle: "$page[1].title" },
    });
    // A long page: what counts or changes something is all there, before its words, and what does not fit is said.
    const texts = Array.from({ length: 120 }, (_, i) => ({
      id: `b_t${i}`,
      type: "text" as const,
      text: `Línea ${i}`,
    }));
    updatePage(t.s, c.page.id, {
      spec: { ...c.page.spec, blocks: [...texts, ...c.page.spec.blocks] },
    });
    const long = (await ask()).input.page as Record<string, unknown>[];
    expect(long).toHaveLength(101);
    expect(long.slice(0, 2).map((x) => x.block)).toEqual([mes, c.total]);
    expect(long.at(-1)).toEqual({ more: 23 });
    const doc = publishedOf(t.s, c.flow)?.automation as Automation;
    republish(t, c.flow, {
      ...doc,
      steps: doc.steps.map((x) =>
        x.type === "agent"
          ? { ...x, params: { instructions: x.params.instructions as string } }
          : x,
      ),
    });
    const without = await ask();
    expect(without.system).toBe(AGENT_PROMPT);
    expect(without.input).not.toHaveProperty("page");
  });

  it("AU-137 AU-231 · the chat is the automation's now, in the list of automations: its panel says so and changes nothing, a correction is refused, a message with the chat off or its block gone runs nothing", async () => {
    const t = server();
    const c = chatOn(t);
    const panel = await serve(t.host, "GET /api/agent/chats/:id", { id: c.flow });
    expect(panel.json.chat).toMatchObject({ flow: c.flow, automation: true, enabled: true });
    expect(
      (
        await serve(t.host, "POST /api/agent/turn", {
          body: { text: "otra vez", conversation: c.conversation, corrects: "r_ejemplo" },
        })
      ).json,
    ).toEqual({ error: "chat-is-automation" });
    // In the list of automations, and opened as one (AU-231).
    const listed = await serve(t.host, "GET /api/agent/map");
    expect(JSON.stringify(listed.json)).toContain(c.flow);
    expect(automationView(t.s, c.flow)).not.toHaveProperty("error");
    // Written on a shared device, the message is an ambient voice's: the run goes on, the model does not read it.
    t.answers.plan = say("Visto", "2026-12");
    const shared = await serve(t.host, "POST /api/agent/turn", {
      trust: "shared",
      body: { text: "desde la tableta de la cocina", conversation: c.conversation },
    });
    expect(shared.status, JSON.stringify(shared.json)).toBe(200);
    expect(t.answers.seen.length).toBeGreaterThan(0);
    expect(t.answers.seen.join("\n")).not.toContain("desde la tableta de la cocina");
    t.answers.seen.length = 0;
    // Its block gone from the page: nothing runs, nothing is kept.
    updatePage(t.s, c.page.id, {
      spec: { ...c.page.spec, blocks: c.page.spec.blocks.filter((b) => b.type !== "chat") },
    });
    const gone = await serve(t.host, "POST /api/agent/turn", {
      body: { text: "hola", conversation: c.conversation },
    });
    expect([gone.status, gone.json]).toEqual([409, { error: "no-chat" }]);
    expect(t.answers.seen).toEqual([]);
  });

  it("AU-137 A-46 A-45 · `$chat` keeps who wrote each earlier message: a shared device's is ambient and its words stay out, a model's reply is model text, one quoting outside outside; none reads as a «Sí», and a shared device sees the card but cannot accept it", async () => {
    const t = server();
    const c = chatOn(t);
    const before = getPage(t.s, c.page.id)?.spec;
    // A model's reply: model text.
    t.answers.plan = say("Puesto octubre", "2026-10");
    const mine = await serve(t.host, "POST /api/agent/turn", {
      body: { text: "pon octubre", conversation: c.conversation },
    });
    expect(mine.status).toBe(200);
    expect(chatMemory(t.s, c.conversation)?.label.integrity).toBe("model");
    // From a shared device: the turn comes back with the same card, «Cambiar valor», which it cannot accept; the
    // message is an ambient voice's in `$chat` from then on, and the model reads none of it.
    t.answers.plan = say("Visto", "2026-12");
    const shared = await serve(t.host, "POST /api/agent/turn", {
      trust: "shared",
      body: { text: "desde la tableta de la cocina", conversation: c.conversation },
    });
    expect(shared.status, JSON.stringify(shared.json)).toBe(200);
    const card = (shared.json as unknown as TurnResult).pending;
    expect(card).toMatchObject({
      kind: "confirm",
      view: { tool: "pages.set_value", title: "Cambiar valor" },
    });
    const refused = await serve(t.host, "POST /api/agent/confirm", {
      trust: "shared",
      body: { run: (shared.json as unknown as TurnResult).run, confirmation: card?.id },
    });
    expect(refused.json.error).toBe("accept-on-a-personal-device");
    expect(getPage(t.s, c.page.id)?.spec).toEqual(before);
    // Its words are left out of `$chat` (its line and its reply kept): beside a model's reply one label could not keep
    // them ambient.
    const memory = chatMemory(t.s, c.conversation);
    expect(memory?.value.map((l) => l.message)).toEqual(["pon octubre", ""]);
    expect(JSON.stringify(memory)).not.toContain("desde la tableta de la cocina");
    // The next message from his own device: what the shared one wrote reaches no model, and its change is still a
    // card, whatever `$chat` holds (A-46).
    t.answers.seen.length = 0;
    t.answers.plan = say("Puesto noviembre", "2026-11");
    const next = await serve(t.host, "POST /api/agent/turn", {
      body: { text: "y ahora noviembre", conversation: c.conversation },
    });
    expect(next.status).toBe(200);
    expect(t.answers.seen.join("\n")).toContain("y ahora noviembre");
    expect(t.answers.seen.join("\n")).not.toContain("desde la tableta de la cocina");
    expect((next.json as unknown as TurnResult).pending).toMatchObject({ kind: "confirm" });
    expect(getPage(t.s, c.page.id)?.spec).toEqual(before);
    // A reply that quoted something from outside stays outside in `$chat`.
    const other = createConversation(t.s, {
      title: "",
      device: OWNER.device,
      now: NOW,
      flow: c.flow,
    });
    const quoted = { t: "v" as const, value: "Texto de un correo", label: OUTSIDE, derived: true };
    recordTurn(t.s, {
      id: null,
      conversation: other,
      request: "¿qué dice el correo?",
      requestLabel: label("user", "personal", [
        { kind: "user-edit", id: `device:${OWNER.device}` },
      ]),
      run: "r_ejemplo_fuera",
      status: "done",
      replies: [{ component: "text", data: { a: quoted } }],
      pending: null,
      error: null,
      at: NOW,
      device: OWNER.device,
    });
    expect(chatMemory(t.s, other)?.label.integrity).toBe(OUTSIDE.integrity);
  });

  /** The chat's automation with `doc` published as its next version, by his hand. */
  function republish(t: ReturnType<typeof server>, flow: string, doc: Automation) {
    ok(keepDraft(t.s, flow, { ...doc, id: flow }, OWNER));
    ok(publish(t.s, flow, { rev: ok(automationView(t.s, flow)).rev }, OWNER));
  }
  const chatStep = (doc: Automation) =>
    doc.steps.find((s) => s.type === BONI_TRIGGERS.chat) as Automation["steps"][number];

  it("AU-137 A-46 AU-222 · a shared device's message keeps its label across a wait: its question is a card in the chat, never in the Bandeja; a personal device answers it there, the model still reads none of it, and what it would write still asks", async () => {
    const t = server();
    const c = chatOn(t);
    const before = getPage(t.s, c.page.id)?.spec;
    // A «Preguntar» between the message and its «Agente»: the run waits for an answer.
    const doc = publishedOf(t.s, c.flow)?.automation as Automation;
    const trigger = chatStep(doc).id;
    const ask = {
      id: newId("o").replace(/^o_/, "s_"),
      name: "Preguntar",
      type: "ask",
      params: { question: "¿Sigo?", answer: "yesNo" },
    };
    republish(t, c.flow, {
      ...doc,
      steps: [...doc.steps, ask],
      arrows: doc.arrows.flatMap((a) =>
        a.from.step === trigger
          ? [
              { from: a.from, to: { step: ask.id, input: "main" } },
              { from: { step: ask.id, output: "main" }, to: a.to },
            ]
          : [a],
      ),
    } as Automation);
    t.answers.plan = say("Visto", "2026-12");
    const shared = await serve(t.host, "POST /api/agent/turn", {
      trust: "shared",
      body: { text: "desde la tableta de la cocina", conversation: c.conversation },
    });
    expect(shared.status, JSON.stringify(shared.json)).toBe(200);
    const turn = shared.json as unknown as TurnResult;
    expect(turn.status).toBe("waiting");
    expect(t.answers.seen).toEqual([]);
    // The turn names its run and who wrote its message: an ambient voice.
    expect(turnByRun(t.s, turn.run as string)?.requestLabel?.integrity).toBe("ambient");
    // Its question is the chat's card, with only its own controls; nothing waits in the Bandeja, nothing notifies.
    expect(turn.pending).toMatchObject({
      kind: "ask",
      id: `${ask.id}:0`,
      control: "yesno",
      prompt: { value: "¿Sigo?" },
      closed: true,
    });
    expect(turn.proposals).toEqual([]);
    expect(t.s.journal.request(askCardId(turn.run as string, ask.id, 0))).toBeNull();
    expect(answerAsk(t.s, askCardId(turn.run as string, ask.id, 0), { yes: true }, OWNER)).toEqual({
      error: "not-found",
    });
    // His own device answers it in the chat: the run goes on, and the message is still the ambient voice's, never his.
    const answered = await serve(t.host, "POST /api/agent/answer", {
      body: { run: turn.run, ask: `${ask.id}:0`, yes: true },
    });
    expect(answered.status, JSON.stringify(answered.json)).toBe(200);
    const after = answered.json as unknown as TurnResult;
    expect(after.status).toBe("done");
    expect(after.replies[0]).toMatchObject({
      component: "asked",
      data: { prompt: { value: "¿Sigo?" }, answer: { value: true } },
    });
    expect(after.pending).toMatchObject({ kind: "confirm" });
    // Answered once, the same card again is gone: the turn says so, nothing runs twice.
    const again = await serve(t.host, "POST /api/agent/answer", {
      body: { run: turn.run, ask: `${ask.id}:0`, yes: true },
    });
    expect(again.json).toMatchObject({ error: "run-expired" });
    await settled(t.s);
    const r = ok(runView(t.s, c.flow, turn.run as string)).run;
    expect(r.state, JSON.stringify(r)).toBe("done");
    expect(t.answers.seen.length).toBeGreaterThan(0);
    expect(t.answers.seen.join("\n")).not.toContain("desde la tableta de la cocina");
    // What it would write is still a proposal: nothing saved (A-46).
    expect(r.proposal).not.toBeNull();
    expect(getPage(t.s, c.page.id)?.spec).toEqual(before);
  });

  it("AU-222 · a page's chat deleted while its run waits: the question goes to the Bandeja and so does what it asks next; brought back, its turn says how the run ended", async () => {
    const t = server();
    const c = chatOn(t);
    const doc = publishedOf(t.s, c.flow)?.automation as Automation;
    const trigger = chatStep(doc);
    const asks = ["¿Sigo?", "¿Seguro?"].map((question) => ({
      id: newId("o").replace(/^o_/, "s_"),
      name: question,
      type: "ask",
      params: { question, answer: "yesNo" },
    }));
    const [one, two] = asks as [(typeof asks)[number], (typeof asks)[number]];
    const first = {
      id: newId("o").replace(/^o_/, "s_"),
      name: "Responder antes",
      type: "reply",
      params: { as: "text", text: "Voy a ello" },
    };
    const arrow = (from: string, to: string) => ({
      from: { step: from, output: "main" },
      to: { step: to, input: "main" },
    });
    republish(t, c.flow, {
      ...doc,
      steps: [...doc.steps, first, ...asks],
      arrows: [
        arrow(trigger.id, first.id),
        arrow(first.id, one.id),
        arrow(one.id, two.id),
        ...doc.arrows.map((a) =>
          a.from.step === trigger.id ? { from: { step: two.id, output: "main" }, to: a.to } : a,
        ),
      ],
    } as Automation);
    t.answers.plan = say("Visto", "2026-12");
    const id = c.conversation;
    const sent = await serve(t.host, "POST /api/agent/turn", {
      body: { text: "va", conversation: id },
    });
    const run = turnOf(sent).run as string;
    expect(turnOf(sent).status).toBe("waiting");
    const card = (step: string) => t.s.journal.request(askCardId(run, step, 0));
    expect(card(one.id)).toBeNull();
    const gone = await serve(t.host, "DELETE /api/agent/conversations/:id", { id });
    expect(gone.json).toEqual({ asks: 1 });
    expect(card(one.id)?.status).toBe("pending");
    answerAsk(t.s, askCardId(run, one.id, 0), { yes: true }, OWNER);
    await settled(t.s);
    expect(card(two.id)?.status).toBe("pending");
    answerAsk(t.s, askCardId(run, two.id, 0), { yes: true }, OWNER);
    await settled(t.s);
    expect(t.s.journal.automationRun(run)?.state).toBe("done");
    await serve(t.host, "POST /api/agent/conversations/:id/restore", { id, body: {} });
    const got = await serve(t.host, "GET /api/agent/conversations/:id", { id });
    expect((got.json.turns as TurnResult[]).find((x) => x.run === run)).toMatchObject({
      status: "done",
      error: null,
      // What it had said before it waited is not lost.
      replies: [{ data: { a: { value: "Voy a ello" } } }],
    });
  });

  it("AU-222 · a chat's run that waited and ended away from its card leaves its turn as it ended: answered in «Ejecuciones», what it answered; cancelled, stopped; past its limit, no longer waiting", async () => {
    const t = server();
    const c = chatOn(t);
    const doc = publishedOf(t.s, c.flow)?.automation as Automation;
    const trigger = chatStep(doc).id;
    const ask = {
      id: newId("o").replace(/^o_/, "s_"),
      name: "Preguntar",
      type: "ask",
      params: { question: "¿Sigo?", answer: "yesNo" },
    };
    republish(t, c.flow, {
      ...doc,
      steps: [...doc.steps, ask],
      arrows: doc.arrows.flatMap((a) =>
        a.from.step === trigger
          ? [
              { from: a.from, to: { step: ask.id, input: "main" } },
              { from: { step: ask.id, output: "main" }, to: a.to },
            ]
          : [a],
      ),
    } as Automation);
    t.answers.plan = say("Visto", "2026-12");
    /** A message whose run waits on the question, and its turn as the chat reads it again. */
    const waiting = async (text: string) => {
      const sent = await serve(t.host, "POST /api/agent/turn", {
        body: { text, conversation: c.conversation },
      });
      expect(sent.status, JSON.stringify(sent.json)).toBe(200);
      expect(turnOf(sent).status).toBe("waiting");
      return turnOf(sent).run as string;
    };
    const kept = async (run: string) => {
      const got = await serve(t.host, "GET /api/agent/conversations/:id", { id: c.conversation });
      return (got.json.turns as TurnResult[]).find((x) => x.run === run);
    };
    // Answered in «Ejecuciones»: the run goes on, and its turn says what it answered, its card gone.
    const one = await waiting("¿sigo con el mes?");
    expect(answerRun(t.s, c.flow, one, ask.id, 0, { yes: true }, OWNER)).toEqual({ run: one });
    await settled(t.s);
    expect(ok(runView(t.s, c.flow, one)).run.state).toBe("done");
    expect(await kept(one)).toMatchObject({
      status: "done",
      error: null,
      pending: { kind: "confirm" },
      replies: [{ component: "text" }],
    });
    // Cancelled (as when the automation is turned off): stopped, saying so, no card left.
    const two = await waiting("¿y la semana?");
    cancelWaits(t.s, c.flow);
    expect(await kept(two)).toMatchObject({
      status: "stopped",
      error: "run-cancelled",
      pending: null,
    });
    // Past its limit, the run goes on with no answer and its turn no longer waits on the card.
    const three = await waiting("¿y el año?");
    const until = t.s.journal.automationWait(three)?.until as number;
    // The run reads its hour from the clock as it goes on: only the date is moved past the limit.
    vi.useFakeTimers({ toFake: ["Date"], now: until + 1 });
    try {
      await Promise.all(expireWaits(t.s, { now: until + 1, zone: OWNER.zone }));
    } finally {
      vi.useRealTimers();
    }
    expect(t.s.journal.automationRun(three)?.state).not.toBe("waiting");
    const late = await kept(three);
    expect(late?.status).not.toBe("waiting");
    expect(late?.pending?.kind).not.toBe("ask");
  });

  /** The chat's automation with these steps, in this order, between its message and what it did next. */
  function between(t: ReturnType<typeof server>, flow: string, steps: Record<string, unknown>[]) {
    const doc = publishedOf(t.s, flow)?.automation as Automation;
    const trigger = chatStep(doc).id;
    const made = steps.map((x) => ({ ...x, id: newId("o").replace(/^o_/, "s_") }));
    const first = made[0] as { id: string };
    const last = made[made.length - 1] as { id: string };
    const inner = made.slice(1).map((x, i) => ({
      from: { step: (made[i] as { id: string }).id, output: "main" },
      to: { step: x.id, input: "main" },
    }));
    republish(t, flow, {
      ...doc,
      steps: [...doc.steps, ...made],
      arrows: [
        ...inner,
        ...doc.arrows.flatMap((a) =>
          a.from.step === trigger
            ? [
                { from: a.from, to: { step: first.id, input: "main" } },
                { from: { step: last.id, output: "main" }, to: a.to },
              ]
            : [a],
        ),
      ],
    } as Automation);
    return made.map((x) => x.id);
  }

  it("AU-222 · AU-119 · a chat's run that waits for an hour leaves its turn waiting with no card; if it then asks, the question's card comes to the turn, and answered, the turn says what it answered", async () => {
    const t = server();
    const c = chatOn(t);
    between(t, c.flow, [
      { name: "Esperar", type: "wait", params: { how: "for", amount: 1, unit: "hours" } },
      { name: "Preguntar", type: "ask", params: { question: "¿Sigo?", answer: "yesNo" } },
    ]);
    t.answers.plan = say("Visto", "2026-12");
    const sent = await serve(t.host, "POST /api/agent/turn", {
      body: { text: "¿cómo va?", conversation: c.conversation },
    });
    expect(turnOf(sent)).toMatchObject({ status: "waiting", pending: null, error: null });
    const run = turnOf(sent).run as string;
    const kept = async () => {
      const got = await serve(t.host, "GET /api/agent/conversations/:id", { id: c.conversation });
      return (got.json.turns as TurnResult[]).find((x) => x.run === run);
    };
    const until = t.s.journal.automationWait(run)?.until as number;
    vi.useFakeTimers({ toFake: ["Date"], now: until + 1 });
    try {
      await Promise.all(expireWaits(t.s, { now: until + 1, zone: OWNER.zone }));
      const asks = await kept();
      expect(asks).toMatchObject({ status: "waiting", pending: { kind: "ask" } });
      const done = await serve(t.host, "POST /api/agent/answer", {
        body: { run, ask: asks?.pending?.id, yes: true },
      });
      expect(done.status, JSON.stringify(done.json)).toBe(200);
      expect(await kept()).toMatchObject({ status: "done", error: null });
    } finally {
      vi.useRealTimers();
    }
  });

  it("AU-222 · «Una fila de…» in a chat: its card offers his orders that reached it by their titles, closed; the one chosen is answered by its row's id and said by its title", async () => {
    const t = server();
    const c = chatOn(t);
    const titleOf = (id: string) => {
      const e = t.s.get(id)?.entity;
      const def = t.s.schema().types[PEDIDO];
      return String(e?.values[def?.titleField ?? ""] ?? "");
    };
    const [, ask] = between(t, c.flow, [
      {
        name: "Buscar",
        type: "collection",
        params: { collection: "pedido", action: "find", limit: 100 },
      },
      {
        name: "Preguntar",
        type: "ask",
        params: { question: "¿Cuál?", answer: "row", collection: "pedido" },
      },
    ]) as [string, string];
    t.answers.plan = say("Visto", "2026-12");
    const sent = await serve(t.host, "POST /api/agent/turn", {
      body: { text: "¿qué pedido miro?", conversation: c.conversation },
    });
    expect(sent.status, JSON.stringify(sent.json)).toBe(200);
    const turn = turnOf(sent);
    expect(turn.status).toBe("waiting");
    expect(turn.pending).toMatchObject({
      kind: "ask",
      id: `${ask}:0`,
      control: "choice",
      closed: true,
    });
    const shown = (turn.pending as { options: { value: unknown }[] }).options.map((o) => o.value);
    expect([...shown].sort()).toEqual(["Dos", "Uno"]);
    // Nothing of its rows' ids reaches the card: he reads titles.
    const orders = t.s.entities(PEDIDO).map((e) => e.id);
    expect(JSON.stringify(turn.pending)).not.toContain(orders[0]);
    // An index past the offered is no answer.
    const wrong = await serve(t.host, "POST /api/agent/answer", {
      body: { run: turn.run, ask: `${ask}:0`, choice: 5 },
    });
    expect(wrong.status).toBe(400);
    const answered = await serve(t.host, "POST /api/agent/answer", {
      body: { run: turn.run, ask: `${ask}:0`, choice: 1 },
    });
    expect(answered.status, JSON.stringify(answered.json)).toBe(200);
    const after = answered.json as unknown as TurnResult;
    expect(after.status).toBe("done");
    expect(after.replies[0]).toMatchObject({
      component: "asked",
      data: { prompt: { value: "¿Cuál?" }, answer: { value: shown[1] } },
    });
    await settled(t.s);
    const chosen = orders.find((id) => titleOf(id) === shown[1]) as string;
    // «Preguntar»'s row carries the id as its answer.
    expect(
      JSON.stringify(t.s.journal.automationRunRows(turn.run as string, ask, "main", 0, 10)),
    ).toContain(chosen);
  });

  it("AU-222 · «Un archivo» in a chat: its card uploads; answered with one of his files it goes on and says the file, with any other row it is no answer", async () => {
    const t = server();
    const c = chatOn(t);
    const file = uploaded(t.s);
    const [ask] = between(t, c.flow, [
      { name: "Preguntar", type: "ask", params: { question: "¿Qué factura?", answer: "file" } },
    ]) as [string];
    t.answers.plan = say("Visto", "2026-12");
    const sent = await serve(t.host, "POST /api/agent/turn", {
      body: { text: "te paso la factura", conversation: c.conversation },
    });
    const turn = turnOf(sent);
    expect(turn.status, JSON.stringify(sent.json)).toBe("waiting");
    expect(turn.pending).toMatchObject({
      kind: "ask",
      id: `${ask}:0`,
      control: "file",
      closed: true,
    });
    // An order is no file; a made-up id neither.
    const order = t.s.entities(PEDIDO)[0]?.id as string;
    for (const bad of [order, "o_inventado"]) {
      const r = await serve(t.host, "POST /api/agent/answer", {
        body: { run: turn.run, ask: `${ask}:0`, file: bad },
      });
      expect(r.status, bad).toBe(400);
    }
    const answered = await serve(t.host, "POST /api/agent/answer", {
      body: { run: turn.run, ask: `${ask}:0`, file },
    });
    expect(answered.status, JSON.stringify(answered.json)).toBe(200);
    const after = answered.json as unknown as TurnResult;
    expect(after.status).toBe("done");
    expect(after.replies[0]).toMatchObject({
      component: "asked",
      data: { prompt: { value: "¿Qué factura?" } },
    });
    expect(JSON.stringify(after.replies[0])).toContain("Factura de ejemplo.pdf");
    await settled(t.s);
    // «Preguntar»'s row carries the id as its answer.
    expect(
      JSON.stringify(t.s.journal.automationRunRows(turn.run as string, ask, "main", 0, 10)),
    ).toContain(file);
  });

  it("AU-222 · «Un archivo» whose conversation is deleted for good is answered in the Bandeja: his file goes to the run, which goes on (task 275)", async () => {
    const t = server();
    const c = chatOn(t);
    const file = uploaded(t.s);
    const [ask] = between(t, c.flow, [
      { name: "Preguntar", type: "ask", params: { question: "¿Qué factura?", answer: "file" } },
    ]) as [string];
    t.answers.plan = say("Visto", "2026-12");
    const id = c.conversation;
    const sent = await serve(t.host, "POST /api/agent/turn", {
      body: { text: "te paso la factura", conversation: id },
    });
    const run = turnOf(sent).run as string;
    await serve(t.host, "DELETE /api/agent/conversations/:id", { id });
    purgeOne(t.s, id, OWNER.device);
    const card = askCardId(run, ask, 0);
    const answer = (body: unknown) =>
      serve(t.host, "POST /api/agent/requests/:id/answer", { id: card, body });
    expect((await answer({ file: "o_inventado" })).status).toBe(400);
    expect(t.s.journal.request(card)?.status).toBe("pending");
    const answered = await answer({ file });
    expect(answered.status, JSON.stringify(answered.json)).toBe(200);
    await settled(t.s);
    expect(t.s.journal.automationRun(run)?.state).toBe("done");
    expect(JSON.stringify(t.s.journal.automationRunRows(run, ask, "main", 0, 10))).toContain(file);
  });

  it("AU-222 · a page's chat opened on a shared device has no card of a question only a personal one answers, brought back from the trash or not (task 275)", async () => {
    const t = server();
    const c = chatOn(t);
    between(t, c.flow, [
      {
        name: "Preguntar",
        type: "ask",
        params: { question: "¿Sigo?", answer: "yesNo", personal: true },
      },
    ]);
    t.answers.plan = say("Visto", "2026-12");
    const id = c.conversation;
    const sent = await serve(t.host, "POST /api/agent/turn", {
      body: { text: "va", conversation: id },
    });
    const run = turnOf(sent).run;
    const card = async (trust: "personal" | "shared") => {
      const got = await serve(t.host, "GET /api/agent/conversations/:id", { id, trust });
      return (got.json.turns as TurnResult[]).find((x) => x.run === run)?.pending?.kind ?? null;
    };
    expect([await card("personal"), await card("shared")]).toEqual(["ask", null]);
    await serve(t.host, "DELETE /api/agent/conversations/:id", { id });
    await serve(t.host, "POST /api/agent/conversations/:id/restore", { id, body: {} });
    expect([await card("personal"), await card("shared")]).toEqual(["ask", null]);
  });

  it("AU-222 · the chat keeps «Lista» and «Gráfica» as code painted them: a list of the rows with «Respuesta» as its caption, a chart of each row's first text against its first number (a row without both left out), and a chart with no number its words; nothing as code", () => {
    const model = label("model", "personal", []);
    const own = label("own", "personal", []);
    const rows = [
      { mes: { value: "2026-10", label: own }, total: { value: 12, label: own } },
      { mes: { value: "2026-11", label: own }, total: { value: 30, label: own } },
      { mes: { value: "<b>2026-12</b>", label: own }, total: { value: null, label: own } },
    ];
    const reply = (as: "list" | "chart", r: unknown[] = rows) =>
      replyOf({
        reply: { step: "s_responder", text: "Por mes", label: model, as, rows: r },
      } as unknown as Execution);
    const values = (v: unknown) => (v as { items: { value: unknown }[] }).items.map((x) => x.value);
    const [list] = reply("list");
    if (!list) throw new Error("no list");
    expect(list.component).toBe("list");
    expect(list.data.caption).toMatchObject({ value: "Por mes", label: { integrity: "model" } });
    const items = (list.data.items as unknown as { items: { fields: Record<string, unknown> }[] })
      .items;
    expect(items).toHaveLength(3);
    expect(items[2]?.fields.mes).toMatchObject({ value: "<b>2026-12</b>" });
    const [chart] = reply("chart");
    expect(chart?.component).toBe("chart");
    expect(chart?.data.caption).toMatchObject({ value: "Por mes" });
    expect(values(chart?.data.labels)).toEqual(["2026-10", "2026-11"]);
    expect(values(chart?.data.values)).toEqual([12, 30]);
    // No number in its rows: its words, in the fixed template.
    const [words] = reply("chart", [{ mes: { value: "2026-10", label: own } }]);
    expect(words).toMatchObject({
      component: "text",
      data: { template: { value: "{a}" }, a: { value: "Por mes" } },
    });
    expect(replyOf(null)).toEqual([]);
  });

  it("AU-222 · a chart of years and amounts draws the amounts by year when its step names «Etiqueta» and «Valor»; one named alone leaves the other to the rest of the fields, and with neither it is drawn as before", () => {
    const own = label("own", "personal", []);
    const cell = (value: unknown) => ({ value, label: own });
    const rows = [
      { anio: cell(2024), importe: cell(1200), nota: cell("Uno") },
      { anio: cell(2025), importe: cell(900), nota: cell("Dos") },
      { anio: cell(null), importe: cell(50), nota: cell("Tres") },
    ];
    const drawn = (chart?: { label?: string; value?: string }, r: unknown[] = rows) => {
      const [x] = replyOf({
        reply: { step: "s_r", text: "Por año", label: own, as: "chart", rows: r, chart },
      } as unknown as Execution);
      const values = (v: unknown) =>
        (v as { items: { value: unknown }[] } | undefined)?.items.map((i) => i.value);
      return [x?.component, values(x?.data.labels), values(x?.data.values)];
    };
    const byYear = ["chart", [2024, 2025], [1200, 900]];
    expect(drawn({ label: "anio", value: "importe" })).toEqual(byYear);
    expect(drawn({ label: "anio" })).toEqual(byYear);
    expect(drawn({ value: "importe" })).toEqual(["chart", ["Uno", "Dos", "Tres"], [1200, 900, 50]]);
    // As before: the first text against the first number, which here is the year; a label that is no text is left out.
    expect(drawn()).toEqual(["chart", ["Uno", "Dos"], [2024, 2025]]);
    const sizes = [
      { talla: cell("M"), n: cell(3) },
      { talla: cell(42), n: cell(5) },
    ];
    expect(drawn(undefined, sizes)).toEqual(["chart", ["M"], [3]]);
    expect(drawn({ label: "talla" }, sizes)).toEqual(["chart", ["M", 42], [3, 5]]);
    // With one named, a gap in the first row does not hide the other field; a caption alone with no rows.
    expect(drawn({ label: "anio" }, [{ ...rows[0], importe: cell(null) }, rows[1]])).toEqual([
      "chart",
      [2025],
      [900],
    ]);
    expect(drawn({ label: "anio" }, [])[0]).toBe("text");
    // The first row's gap hides nothing; a field that no row has is the answer's words, never another field.
    expect(drawn({ label: "anio", value: "importe" }, [...rows].reverse())).toEqual([
      "chart",
      [2025, 2024],
      [900, 1200],
    ]);
    expect(drawn({ label: "anio", value: "otro" })[0]).toBe("text");
  });

  /** A chat whose «Agente» reads its page's figures (the default chats do), converted. */
  const FIGURES: PageAbility[] = ["figures", "value"];
  /** The model reads the page's count, then answers with it by ref: its words a template, the figure in `a`. */
  const cites = (total: string) => (n: number) =>
    n % 2 === 1
      ? plan(call("s1", PAGE_TOOLS.figures.name, { block: lit(total) }))
      : plan(
          call("s1", "answer", { texto: lit("Llevas {a} pedidos"), a: ref("$round1.s1.count") }),
        );
  const turnOf = (r: { json: unknown }) => r.json as unknown as TurnResult;

  it("AU-137 D-62 · a chat that reads its figures answers with them, and a figure in its reply is the code's: the model's words are a template, the figure goes in its slot by ref to what «Esta página» computed and is painted with the rows it is, kept so; a digit of the model's own, in its words or in a slot, is refused and nothing of it reaches the chat", async () => {
    const t = server();
    const c = chatOn(t, FIGURES);
    const orders = t.s.list(PEDIDO).length;
    expect(orders).toBeGreaterThan(0);
    t.answers.plan = cites(c.total);
    const sent = await serve(t.host, "POST /api/agent/turn", {
      body: { text: "¿cuántos pedidos llevo?", conversation: c.conversation },
    });
    expect(sent.status, JSON.stringify(sent.json)).toBe(200);
    const turn = turnOf(sent);
    expect(turn.status).toBe("done");
    const reply = turn.replies[0];
    expect(reply).toMatchObject({
      component: "text",
      data: {
        template: { value: "Llevas {a} pedidos", integrity: "model" },
        a: { value: orders },
      },
    });
    // The figure is the count code computed, never a number the model wrote, and it lists the rows it is (D-08).
    expect(reply?.rows?.a).toMatchObject({ page: c.page.id, block: c.total });
    // Read again, the turn keeps them; `$chat` carries the reply with its figure in.
    const got = await serve(t.host, "GET /api/agent/conversations/:id", { id: c.conversation });
    const kept = (got.json.turns as { replies: TurnResult["replies"] }[])[0]?.replies[0];
    expect(kept?.rows?.a).toMatchObject({ page: c.page.id, block: c.total });
    expect(chatMemory(t.s, c.conversation)?.value[0]?.reply).toBe(`Llevas ${orders} pedidos`);
    // A digit of the model's own, in its words or written in a slot: refused, and again on its one retry.
    for (const answer of [
      { texto: lit(`Llevas ${orders + 1} pedidos`) },
      { texto: lit("Llevas {a} pedidos"), a: lit(orders + 1) },
    ]) {
      t.answers.plan = () => plan(call("s1", "answer", answer));
      const own = await serve(t.host, "POST /api/agent/turn", {
        body: { text: "¿seguro?", conversation: c.conversation },
      });
      expect(own.status, JSON.stringify(own.json)).toBe(200);
      expect(turnOf(own)).toMatchObject({ status: "stopped", error: "run-failed", replies: [] });
      // Nothing of it reaches the chat: no reply, no card (the run's id is random, so the turn is not searched whole).
      expect(JSON.stringify({ ...turnOf(own), run: "" })).not.toContain(String(orders + 1));
    }
  });

  it("AU-166 · what a page's chat answered from a collection closed to the models since is no longer in `$chat`: his question stays, the answer's words and figure do not, until he opens it again", async () => {
    const t = server();
    const c = chatOn(t, FIGURES);
    const orders = t.s.list(PEDIDO).length;
    t.answers.plan = cites(c.total);
    const question = "¿cuántos pedidos llevo?";
    const sent = await serve(t.host, "POST /api/agent/turn", {
      body: { text: question, conversation: c.conversation },
    });
    expect(turnOf(sent).status).toBe("done");
    const line = () => chatMemory(t.s, c.conversation)?.value[0];
    const said = `Llevas ${orders} pedidos`;
    expect(line()).toMatchObject({ reply: said });
    t.at.now = Date.now();
    for (const level of ["opaque", "restricted", "private"] as const) {
      t.s.setAiAccess(PEDIDO, level, OWNER.device);
      expect(JSON.stringify(line()), level).toContain(question);
      expect(JSON.stringify(line()), level).not.toContain("Llevas");
    }
    t.s.setAiAccess(PEDIDO, "visible", OWNER.device, { unlock: true });
    expect(line()).toMatchObject({ reply: said });
  });

  it("task 189 · a chat whose «Agente» the provider refuses for its key says why and whose, by code: `run-failed:model-bad-key-server`; any other failure stays `run-failed`", async () => {
    const t = server();
    const c = chatOn(t, FIGURES);
    // The provider rejects the key the call went with: the server's, since the account has none of its own.
    t.answers.plan = () => {
      throw new ProviderError("bad-key", '{"error":{"code":401,"message":"User not found."}}');
    };
    const sent = await serve(t.host, "POST /api/agent/turn", {
      body: { text: "¿cuántos pedidos llevo?", conversation: c.conversation },
    });
    expect(sent.status, JSON.stringify(sent.json)).toBe(200);
    expect(turnOf(sent)).toMatchObject({
      status: "stopped",
      error: "run-failed:model-bad-key-server",
      replies: [],
    });
    // Nothing of the provider's words reaches the chat.
    expect(JSON.stringify(turnOf(sent))).not.toContain("User not found");
    // A failure that is no refusal of the model keeps the bare code.
    expect(refusalCode({ message: "boni: no-mailbox", failure: { code: "other" } })).toBeNull();
    expect(
      refusalCode({ message: "boni: model-no-credit-account", failure: { code: "other" } }),
    ).toBe("model-no-credit-account");
    expect(refusalCode({ message: "boni: budget", failure: { code: "row.many" } })).toBeNull();
  });

  it("AU-222 · «Se ve como» paints a chat's reply by code: «Número» its number with the rows it is, «Tabla» the rows that came in with «Respuesta» as their caption, and «Número» with words fails the run; «Memoria» 0 sends no earlier message", async () => {
    const t = server();
    const c = chatOn(t, FIGURES);
    const orders = t.s.list(PEDIDO).length;
    const doc = publishedOf(t.s, c.flow)?.automation as Automation;
    const agent = doc.steps.find((x) => x.type === "agent");
    const replyStep = doc.steps.find((x) => x.type === REPLY_TYPE);
    if (!agent || !replyStep) throw new Error("no «Agente» or «Responder»");
    const said = JSON.stringify(replyStep.params.text);
    const as = (text: unknown, view: string, memory = 10) =>
      republish(t, c.flow, {
        ...doc,
        steps: doc.steps.map((x) =>
          x.id === replyStep.id
            ? { ...x, params: { ...x.params, text, as: view } }
            : x.id === agent.id
              ? { ...x, params: { ...x.params, memory } }
              : x,
        ),
      } as Automation);
    // «Número»: the figure the «Agente» gave in `a`, alone, so it keeps its type.
    as(JSON.parse(said.replace(".texto }}", ".a }}")), "number", 0);
    t.answers.plan = cites(c.total);
    const first = await serve(t.host, "POST /api/agent/turn", {
      body: { text: "¿cuántos pedidos llevo?", conversation: c.conversation },
    });
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    expect(turnOf(first).replies).toEqual([
      expect.objectContaining({
        component: "number",
        data: { value: expect.objectContaining({ value: orders }) },
        rows: { value: expect.objectContaining({ page: c.page.id, block: c.total }) },
      }),
    ]);
    // «Memoria» 0: the next message's model reads nothing of the first.
    t.answers.seen.length = 0;
    const second = await serve(t.host, "POST /api/agent/turn", {
      body: { text: "¿y ahora?", conversation: c.conversation },
    });
    expect(second.status).toBe(200);
    expect(t.answers.seen.join("\n")).toContain("¿y ahora?");
    expect(t.answers.seen.join("\n")).not.toContain("¿cuántos pedidos llevo?");
    // «Tabla»: the rows that came in (the «Agente»'s), «Respuesta» their caption.
    as("Pedidos de ejemplo", "table");
    const table = await serve(t.host, "POST /api/agent/turn", {
      body: { text: "en tabla", conversation: c.conversation },
    });
    expect(turnOf(table).replies).toEqual([
      expect.objectContaining({
        component: "table",
        data: {
          caption: expect.objectContaining({ value: "Pedidos de ejemplo" }),
          rows: expect.objectContaining({
            items: [
              expect.objectContaining({
                fields: expect.objectContaining({ a: expect.objectContaining({ value: orders }) }),
              }),
            ],
          }),
        },
      }),
    ]);
    // «Número» with words: the run fails, saying why in «Ejecuciones»; the chat gets no reply.
    as(replyStep.params.text, "number");
    const words = await serve(t.host, "POST /api/agent/turn", {
      body: { text: "en número", conversation: c.conversation },
    });
    expect(turnOf(words)).toMatchObject({ status: "stopped", error: "run-failed", replies: [] });
    expect(JSON.stringify(ok(runView(t.s, c.flow, turnOf(words).run as string)).run)).toContain(
      "reply.notNumber",
    );
  });

  it("AU-231 · the conversation with the assistant is no automation: its turn starts no run of one, and it is not in the list of automations nor has «Ejecuciones», what it did stays in «Registro»; a page's chat is and has", async () => {
    const t = server();
    const c = chatOn(t);
    const talk = createConversation(t.s, { title: "", device: OWNER.device, now: NOW });
    t.answers.plan = () =>
      plan({ id: "r1", op: "reply", component: "text", data: { template: lit("Hola") } });
    const said = await serve(t.host, "POST /api/agent/turn", {
      body: { text: "hola", conversation: talk },
    });
    expect(said.status, JSON.stringify(said.json)).toBe(200);
    const run = turnOf(said).run as string;
    expect(t.s.journal.automationRun(run)).toBeNull();
    expect(t.s.journal.automation(talk)).toBeNull();
    const listed = JSON.stringify((await serve(t.host, "GET /api/agent/map")).json);
    expect(listed).not.toContain(talk);
    expect(listed).toContain(c.flow);
    // What it did stays in «Registro», as every turn's run.
    const log = (await serve(t.host, "GET /api/agent/runs")).json as { runs: { id: string }[] };
    expect(log.runs.map((r) => r.id)).toContain(run);
    // The page's chat: its message is a run of it, in its «Ejecuciones».
    t.answers.plan = say("Visto", "2026-12");
    const chat = await serve(t.host, "POST /api/agent/turn", {
      body: { text: "hola", conversation: c.conversation },
    });
    expect(t.s.journal.automationRun(turnOf(chat).run as string)).toMatchObject({
      automation: c.flow,
    });
  });

  it("AU-137 · a published version with no «Mensaje de chat» is no chat: its turn gets `no-chat`, and nothing runs", async () => {
    const t = server();
    const c = chatOn(t);
    const doc = publishedOf(t.s, c.flow)?.automation as Automation;
    const trigger = chatStep(doc);
    // The same step, by hand now, and its «Agente» with no ability on a page (publishing refuses one with no chat):
    // the page still has its «Chat» block naming the automation.
    republish(t, c.flow, {
      ...doc,
      steps: doc.steps.map((s) => {
        if (s.id === trigger.id) return { ...trigger, type: "manual", params: {} };
        if (s.type !== "agent") return s;
        const { page: _, ...rest } = s.params;
        return { ...s, params: rest };
      }),
    } as Automation);
    expect(
      getPage(t.s, c.page.id)?.spec.blocks.some(
        (b) => b.type === "chat" && "flow" in b && b.flow === c.flow,
      ),
    ).toBe(true);
    t.answers.plan = say("Visto", "2026-12");
    const got = await serve(t.host, "POST /api/agent/turn", {
      body: { text: "hola", conversation: c.conversation },
    });
    expect([got.status, got.json]).toEqual([409, { error: "no-chat" }]);
    expect(t.answers.seen).toEqual([]);
    expect(t.s.journal.automationRuns(c.flow, { filter: "all", limit: 10 })).toEqual([]);
  });
});
