// What a run saves without asking and what it proposes, over the real store and the real policy
// (docs/automatizaciones.md §6: AU-167, AU-186, AU-193, AU-170, AU-195, the decision 11 of its §10, and what was left
// of AU-185; phase F14d): the rule P28 row by row with a run by hand and a scheduled one, the one proposal of a run in
// the inbox of always, and accepting it with each value's label. The rule's id is kept in each test's name
// (`make check` reads them, T-10). A store per test with data shaped like the user's (seed.test-util.ts), a scheduled
// run started by the test's clock, and no model call; accepting goes through the real agent's `acceptProposal`.
import { appendFileSync, mkdtempSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { Readable } from "node:stream";
import { type Agent, fakePlanner, type TurnResult } from "@boni/agent";
import { type Cell, newConnection } from "@boni/automations";
import { label, SYSTEM_TYPES } from "@boni/entities";
import { clock, TIMED, under } from "@boni/pace";
import type { UserStore } from "@boni/store";
import { afterAll, describe, expect, it } from "vitest";
import { AgentHost, serveAgent } from "../agent.ts";
import { pendingFacts } from "../origin.ts";
import { seed, typeId } from "../seed.test-util.ts";
import { collectionNamed } from "./collections.ts";
import { CELL_AREA } from "./learning.ts";
import { ACCEPT_RUN, acceptRun, ROWS_AS_CARDS, type RunProposalView } from "./proposal.ts";
import { publish } from "./publish.ts";
import {
  answering,
  boxOf,
  CODE,
  CREATE,
  cite,
  docOf,
  folder,
  HAND,
  MINUTE,
  made,
  NOW,
  notes,
  OUTSIDE,
  OWNER,
  ok,
  PEDIDO,
  ran,
  SCHEDULE,
  START,
  type StepSpec,
  scheduler,
  seeded,
  TRASH,
  ZONE,
} from "./run.test-util.ts";
import { runAsked, runsOf, runView, undoAutomationRun } from "./runs.ts";
import { automationView, createAutomation, testAutomation } from "./service.ts";

const files = folder("propuesta");
afterAll(files.done);

const CLIENTE = typeId("cliente");
const at = (h: number, m = 0) => Date.UTC(2026, 10, 17, h, m);
const fieldOf = (s: UserStore, type: string, key: string) =>
  s.schema().types[type]?.fields.find((f) => f.key === key)?.id as string;

/** An order whose note came in a mail: from outside. */
const fromOutside = (s: UserStore, nota = "de un correo") =>
  s.create(
    PEDIDO,
    { [fieldOf(s, PEDIDO, "nota")]: { value: nota, label: OUTSIDE } },
    { actor: "import", device: "seed" },
  ).entity.id;

/** «Buscar» the orders whose note is this one. */
const FIND = (nota: string): StepSpec => [
  "Buscar",
  "collection",
  { collection: "pedido", action: "find", where: [{ field: "nota", op: "is", value: nota }] },
];
/** «Crear» a client named with the row's note. */
const SAVE = (permission: "yes" | "ask", value: unknown = cite("$json.nota")): StepSpec => [
  "Guardar",
  "collection",
  { collection: "cliente", action: "create", fields: [{ field: "nombre", value }], permission },
];
/** A «Código» that asks the box, with a connection to the orders: remove with `remove`. */
const CODE_REMOVE = (remove: "yes" | "ask"): StepSpec => [
  "Código",
  "code",
  { mode: "all", source: "$col('Pedido').remove('x')\nreturn []" },
  { connections: [{ ...newConnection("pedido"), remove: { mode: remove } }] },
];

/** The clients: each name and its field's label's integrity. */
const clients = (s: UserStore) => {
  const f = fieldOf(s, CLIENTE, "nombre");
  return s
    .list(CLIENTE)
    .map((e) => [e.entity.values[f], s.get(e.entity.id)?.labels[f]?.integrity ?? null]);
};
const pending = (s: UserStore) => s.journal.proposals("pending");
/** Runs it at its hour, with the test's box: as the server's scheduler starts it. */
async function atItsHour(
  s: UserStore,
  id: string,
  when = at(10, 5),
  box?: Parameters<typeof scheduler>[2],
) {
  await scheduler(s, ZONE, box).at(when);
  const [r] = ok(runsOf(s, id, {})).runs;
  if (!r) throw new Error("it did not run");
  return r;
}

/** A real server's agent over account 1, its store seeded as his. */
function server(plans: unknown[] = [], now?: () => number) {
  const home = mkdtempSync(join(files.dir, "host-"));
  const planner = fakePlanner(plans);
  const host = new AgentHost({
    dataDir: home,
    providers: { planner, reader: planner },
    ...(now ? { now } : {}),
  });
  const s = host.store(1);
  seeded(s);
  return { host, s, agent: host.agent(1) };
}

/** A route of the server's agent, as the app calls it from the owner's personal device. */
async function routed(
  host: AgentHost,
  route: string,
  id: string,
  body: unknown = {},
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
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
    url: "/",
  }) as unknown as IncomingMessage;
  await serveAgent(
    host,
    req,
    res,
    route,
    { id },
    { account: 1, device: OWNER.device, trust: "personal", stands: () => true },
  );
  return { status: got.status, json: JSON.parse(got.body || "null") as Record<string, unknown> };
}

describe("what a scheduled run writes alone (F14d)", () => {
  it("AU-167 · a scheduled run of a published version that creates and modifies with values all its own saves them, each operation with the run, and proposes nothing", async () => {
    const s = files.store();
    const a = made(s, [
      SCHEDULE(),
      CREATE("sola"),
      [
        "Modificar",
        "collection",
        {
          collection: "pedido",
          action: "update",
          target: "matching",
          where: [{ field: "nota", op: "is", value: "primero" }],
          fields: [{ field: "nota", value: "cambiado" }],
          permission: "yes",
        },
      ],
    ]);
    ok(a.publish());
    const r = await atItsHour(s, a.id);
    expect(r).toMatchObject({ state: "done", startedBy: "schedule", proposal: null });
    expect(notes(s)).toEqual(expect.arrayContaining(["sola", "cambiado"]));
    expect(
      s
        .runOps(r.id)
        .map((o) => o.kind)
        .sort(),
    ).toEqual(["create", "update"]);
    expect(pending(s)).toEqual([]);
    expect(ok(runView(s, a.id, r.id)).proposal).toBeNull();
  });

  it("AU-167 AU-185 · a scheduled run whose value was computed from something from outside saves it with «Sí», each field kept as from outside in the store, and with «Preguntar» saves nothing and leaves one proposal; the same with a path that depends on something from outside", async () => {
    // A value from outside.
    const yes = files.store();
    fromOutside(yes);
    const a = made(yes, [SCHEDULE(), FIND("de un correo"), SAVE("yes")]);
    ok(a.publish());
    const saved = await atItsHour(yes, a.id);
    expect(saved).toMatchObject({ state: "done", proposal: null });
    expect(clients(yes)).toContainEqual(["de un correo", "external"]);
    expect(saved.line?.outside).toBe(true);

    const ask = files.store();
    fromOutside(ask);
    const b = made(ask, [SCHEDULE(), FIND("de un correo"), SAVE("ask")]);
    ok(b.publish());
    const asked = await atItsHour(ask, b.id);
    expect(asked.state).toBe("done");
    expect(clients(ask).map(([n]) => n)).not.toContain("de un correo");
    expect(ask.runOps(asked.id)).toEqual([]);
    expect(pending(ask).map((p) => p.id)).toEqual([asked.proposal]);

    // A value of its own on a path that depends on something from outside.
    for (const [permission, proposes] of [
      ["yes", false],
      ["ask", true],
    ] as const) {
      const s = files.store();
      fromOutside(s);
      const c = made(
        s,
        [
          SCHEDULE(),
          FIND("de un correo"),
          ["Si", "if", { where: [{ field: "nota", op: "is", value: "de un correo" }] }],
          SAVE(permission, "fijo"),
        ],
        {
          arrows: [
            ["A su hora", "Buscar"],
            ["Buscar", "Si"],
            ["Si", "Guardar", "yes"],
          ],
        },
      );
      ok(c.publish());
      const r = await atItsHour(s, c.id);
      expect(r.state, JSON.stringify(r.error)).toBe("done");
      expect(clients(s).some(([n]) => n === "fijo")).toBe(!proposes);
      expect(pending(s)).toHaveLength(proposes ? 1 : 0);
    }
  });

  it("AU-185 AU-195 · what a «Código» saves from something from outside, by hand and at its hour: with «Sí» both runs save it kept as from outside, with «Preguntar» both leave a proposal and save nothing", async () => {
    // The box answers as the code would: one order created; what it got was from outside, so its write is too.
    const { box } = boxOf(() =>
      answering([], [{ collection: "Pedido", action: "create", fields: { nota: "del código" } }]),
    );
    /** The integrity of the note of the order the code made, or null when there is none. */
    const madeBy = (s: UserStore) => {
      const f = fieldOf(s, PEDIDO, "nota");
      const e = s.list(PEDIDO).find((x) => x.entity.values[f] === "del código");
      return e ? (s.get(e.entity.id)?.labels[f]?.integrity ?? null) : null;
    };
    for (const create of ["yes", "ask"] as const)
      for (const how of ["hand", "schedule"] as const) {
        const s = files.store();
        fromOutside(s);
        const trigger = how === "hand" ? START : SCHEDULE();
        const a = made(s, [trigger, FIND("de un correo"), CODE(create)]);
        ok(a.publish());
        const r =
          how === "hand"
            ? await ran(s, a.id, a.step(trigger[0]), { nota: "" }, { box })
            : await atItsHour(s, a.id, at(10, 5), box);
        expect(r.state, `${how} ${create}: ${JSON.stringify(r.error)}`).toBe("done");
        expect(r.startedBy).toBe(how === "hand" ? "user" : "schedule");
        if (create === "yes") {
          expect(madeBy(s), how).toBe("external");
          expect(r.proposal).toBeNull();
          expect(r.line?.outside).toBe(true);
        } else {
          expect(notes(s), how).not.toContain("del código");
          expect(s.runOps(r.id)).toEqual([]);
          expect(pending(s).map((p) => p.id)).toEqual([r.proposal]);
        }
      }
  });

  it("AU-167 · no step of an automation can name a collection of the system, so nothing an automation writes reaches what the app knows of the person, whatever its values carry", async () => {
    const { host, s } = server();
    const named = collectionNamed(s);
    const system = Object.values(s.schema().types).filter(
      (t) => t.system || (SYSTEM_TYPES as readonly string[]).includes(t.id),
    );
    expect(system.length).toBeGreaterThan(0);
    for (const t of system) {
      expect(named(t.name)).toBeUndefined();
      // A «Colección» step on it does not publish: there is no such collection for it.
      const a = made(s, [
        SCHEDULE(),
        [
          "Crear",
          "collection",
          {
            collection: t.key,
            action: "create",
            fields: [{ field: "nombre", value: "x" }],
            permission: "yes",
          },
        ],
      ]);
      expect(a.publish()).toMatchObject({ refused: "blocked" });
    }
    host.close();
  });

  it("AU-186 · a removal with «Sí», of a «Código» and of a «Colección» of a published version, goes to the trash with no proposal in a scheduled run and comes back when the run is undone", async () => {
    // «Colección».
    const s = files.store();
    const a = made(s, [SCHEDULE(), TRASH("primero", "yes")]);
    ok(a.publish());
    const r = await atItsHour(s, a.id);
    expect(r).toMatchObject({ state: "done", proposal: null });
    expect(notes(s)).not.toContain("primero");
    expect(s.runOps(r.id).map((o) => o.kind)).toEqual(["delete"]);
    ok(undoAutomationRun(s, a.id, r.id, OWNER));
    expect(notes(s)).toContain("primero");

    // «Código».
    const t = files.store();
    const row = t
      .list(PEDIDO)
      .find((e) => e.entity.values[fieldOf(t, PEDIDO, "nota")] === "segundo")?.entity.id as string;
    const { box } = boxOf(() =>
      answering([], [{ collection: "Pedido", action: "remove", id: row as Cell }]),
    );
    const b = made(t, [SCHEDULE(), CODE_REMOVE("yes")]);
    ok(b.publish());
    const q = await atItsHour(t, b.id, at(10, 5), box);
    expect(q).toMatchObject({ state: "done", proposal: null });
    expect(notes(t)).not.toContain("segundo");
    expect(t.get(row)?.entity.deleted).toBeTruthy();
    ok(undoAutomationRun(t, b.id, q.id, OWNER));
    expect(notes(t)).toContain("segundo");
  });

  it("AU-186 · the same removals with rows chosen by something from outside, by a «Colección» or a «Código», go to the trash with no proposal too and come back as from outside when the run is undone; with «Preguntar» one waits in the run's proposal", async () => {
    const s = files.store();
    fromOutside(s);
    const a = made(s, [SCHEDULE(), TRASH("de un correo", "yes")]);
    ok(a.publish());
    const r = await atItsHour(s, a.id);
    expect(r).toMatchObject({ state: "done", proposal: null });
    expect(notes(s)).not.toContain("de un correo");
    ok(undoAutomationRun(s, a.id, r.id, OWNER));
    expect(notes(s)).toContain("de un correo");

    // The same of a «Código», which got the row from outside.
    const c = files.store();
    const row = fromOutside(c);
    const { box } = boxOf(() =>
      answering([], [{ collection: "Pedido", action: "remove", id: row as Cell }]),
    );
    const code = made(c, [SCHEDULE(), FIND("de un correo"), CODE_REMOVE("yes")]);
    ok(code.publish());
    const byCode = await atItsHour(c, code.id, at(10, 5), box);
    expect(byCode).toMatchObject({ state: "done", proposal: null });
    expect(c.get(row)?.entity.deleted).toBeTruthy();
    ok(undoAutomationRun(c, code.id, byCode.id, OWNER));
    expect(c.get(row)?.entity.deleted).toBeFalsy();
    expect(c.get(row)?.labels[fieldOf(c, PEDIDO, "nota")]?.integrity).toBe("external");

    const t = files.store();
    const outside = fromOutside(t);
    const b = made(t, [SCHEDULE(), TRASH("de un correo", "ask")]);
    ok(b.publish());
    const q = await atItsHour(t, b.id);
    expect(notes(t)).toContain("de un correo");
    const p = t.journal.proposal(q.proposal as string);
    const view = p?.view as RunProposalView;
    expect(view.run.first).toEqual([
      expect.objectContaining({ kind: "confirm", action: "trash", collection: "pedido" }),
    ]);
    expect(view.run.first[0]?.row?.id).toBe(outside);
  });
});

describe("who starts the run (F14d)", () => {
  it("AU-195 · the same step with the same value from outside, by hand and at its hour: with «Sí» both runs save it with its outside label, with «Preguntar» both leave a proposal, and «Probar» writes nothing", async () => {
    for (const permission of ["yes", "ask"] as const) {
      const s = files.store();
      fromOutside(s);
      const a = made(s, [SCHEDULE(), START, FIND("de un correo"), SAVE(permission)], {
        arrows: [
          ["A su hora", "Buscar"],
          ["Inicio", "Buscar"],
          ["Buscar", "Guardar"],
        ],
      });
      ok(a.publish());
      const tested = ok(
        await testAutomation(s, a.id, { trigger: a.step("A su hora"), fields: {} }, OWNER),
      );
      expect(tested.state).toBe("done");
      expect(clients(s).map(([n]) => n)).not.toContain("de un correo");
      expect(pending(s)).toEqual([]);

      const alone = await atItsHour(s, a.id);
      const byHand = await ran(s, a.id, a.step("Inicio"), { nota: "x" });
      expect([alone.startedBy, byHand.startedBy]).toEqual(["schedule", "user"]);
      for (const r of [alone, byHand]) {
        expect(r.state, JSON.stringify(r.error)).toBe("done");
        if (permission === "yes") {
          expect(r.proposal).toBeNull();
          expect(s.runOps(r.id)).toHaveLength(1);
        } else {
          expect(r.proposal).not.toBeNull();
          expect(s.runOps(r.id)).toHaveLength(0);
        }
      }
      if (permission === "yes")
        expect(clients(s).filter(([n]) => n === "de un correo")).toEqual([
          ["de un correo", "external"],
          ["de un correo", "external"],
        ]);
      else expect(pending(s)).toHaveLength(2);
    }
  });

  it("AU-114 AU-115 · «Probar» of a «Programada» gives the hour of now as the trigger's row, and the hour the screen gave when it gave one", async () => {
    const s = files.store();
    const a = made(s, [SCHEDULE(), CREATE("probada")]);
    const trigger = a.step("A su hora");
    /** The row the trigger gave in its kept test. */
    const given = () =>
      (
        s.journal.automationTestRows(a.id, trigger, "main", 0, 1)[0] as {
          json: Record<string, Cell>;
        }
      )?.json;
    ok(await testAutomation(s, a.id, { trigger, fields: {} }, OWNER));
    expect(given()).toEqual({ date: OWNER.now });
    ok(await testAutomation(s, a.id, { trigger, fields: { date: at(8) } }, OWNER));
    expect(given()).toEqual({ date: at(8) });
    // A test writes nothing.
    expect(notes(s)).not.toContain("probada");
  });

  it("AU-195 · a test asks the policy as the run will, with the draft's cells and saving nothing: «Haría esto» of a «Programada» and of a «Disparado por el usuario» say the same of the same step, and there is no route that runs a draft for real", async () => {
    const s = files.store();
    const row = s.list(PEDIDO)[0]?.entity.id as string;
    const { box } = boxOf(() =>
      answering([], [{ collection: "Pedido", action: "remove", id: row as Cell }]),
    );
    const would = async (trigger: StepSpec, remove: "yes" | "ask") => {
      const a = made(s, [trigger, CODE_REMOVE(remove)]);
      const t = ok(
        await testAutomation(s, a.id, { trigger: a.step(trigger[0]), fields: {} }, OWNER, box),
      );
      return t.tests[a.step("Código")]?.would;
    };
    for (const remove of ["yes", "ask"] as const) {
      const alone = await would(SCHEDULE(), remove);
      const byHand = await would(START, remove);
      expect(alone).toEqual(byHand);
      expect(alone?.asks).toBe(remove === "ask");
      expect(alone?.counts).toEqual([{ collection: "pedido", action: "remove", n: 1 }]);
    }
    // Nothing saved, nothing proposed.
    expect(s.get(row)?.entity.deleted).toBeFalsy();
    expect(pending(s)).toEqual([]);
    // The routes that start a run start the published version: none takes a draft (A-39, publish.test.ts).
    const { RUN_ACTIONS } = await import("./routes.ts");
    expect(JSON.stringify(RUN_ACTIONS)).not.toMatch(/draft/i);
  });
});

describe("the proposal of a run (F14d)", () => {
  it("AU-193 · a run with two steps that wait leaves one proposal in the inbox, with each step's whole change, and goes on: a step that waits gives no rows to those after it", async () => {
    const s = files.store();
    const a = made(
      s,
      [
        SCHEDULE(),
        CREATE("propuesta", "ask"),
        TRASH("primero", "ask"),
        ["Después", "collection", { collection: "cliente", action: "find" }],
      ],
      {
        arrows: [
          ["A su hora", "Crear"],
          ["A su hora", "Eliminar"],
          ["Crear", "Después"],
        ],
      },
    );
    ok(a.publish());
    const r = await atItsHour(s, a.id);
    expect(r.state, JSON.stringify(r.error)).toBe("done");
    expect(pending(s)).toHaveLength(1);
    const view = s.journal.proposal(r.proposal as string)?.view as RunProposalView;
    expect(view.tool).toBe(ACCEPT_RUN);
    expect(view.run.count).toBe(2);
    expect(view.run.first.map((x) => [x.step, x.action])).toEqual(
      expect.arrayContaining([
        [a.step("Crear"), "create"],
        [a.step("Eliminar"), "trash"],
      ]),
    );
    const steps = ok(runView(s, a.id, r.id)).steps;
    expect(steps[a.step("Crear")]?.out).toEqual({ main: 0 });
    expect(steps[a.step("Después")]?.in).toEqual({ main: 0 });
    expect(notes(s)).toContain("primero");
  });

  it("AU-193 · the proposal is painted by code: the automation and its version, how many rows it creates, modifies and sends to the trash in each collection, and each row with its before, its after and the mark of what came from outside", async () => {
    const s = files.store();
    fromOutside(s);
    const a = made(
      s,
      [
        SCHEDULE(),
        FIND("de un correo"),
        [
          "Modificar",
          "collection",
          {
            collection: "pedido",
            action: "update",
            target: "matching",
            where: [{ field: "nota", op: "is", value: "primero" }],
            fields: [{ field: "nota", value: "<b>cambiado</b>" }],
            permission: "ask",
          },
        ],
        SAVE("ask"),
      ],
      {
        arrows: [
          ["A su hora", "Buscar"],
          ["A su hora", "Modificar"],
          ["Buscar", "Guardar"],
        ],
      },
    );
    ok(a.publish());
    const r = await atItsHour(s, a.id);
    const view = s.journal.proposal(r.proposal as string)?.view as RunProposalView;
    expect(view.run).toMatchObject({
      automation: a.id,
      name: "Revisar pedidos",
      version: 1,
      run: r.id,
      startedBy: "schedule",
      count: 2,
    });
    expect(view.run.counts).toEqual(
      expect.arrayContaining([
        { collection: "pedido", name: "Pedido", action: "update", n: 1 },
        { collection: "cliente", name: "Cliente", action: "create", n: 1 },
      ]),
    );
    const update = view.run.first.find((x) => x.action === "update");
    // The value as it is, its before, and nothing turned into markup.
    expect(update?.values.nota).toMatchObject({
      value: "<b>cambiado</b>",
      before: "primero",
      outside: false,
    });
    expect(update?.row?.title).toBeTypeOf("string");
    const create = view.run.first.find((x) => x.action === "create");
    expect(create?.values.nombre).toMatchObject({ value: "de un correo", outside: true });
    expect(create?.row).toBeNull();
    // Where it came from, for the inbox's «De dónde».
    expect(s.journal.proposal(r.proposal as string)?.sources).toContain("mail:m_ejemplo");
  });

  it("AU-193 · «Ver todo» of what a run asked reads every row its card paints, 50 at a time, of a run of that automation only", async () => {
    const s = files.store();
    for (let i = 0; i < 60; i++) fromOutside(s, "de un correo");
    const find = FIND("de un correo");
    const a = made(s, [SCHEDULE(), [find[0], find[1], { ...find[2], limit: 100 }], SAVE("ask")]);
    ok(a.publish());
    const r = await atItsHour(s, a.id);
    const view = s.journal.proposal(r.proposal as string)?.view as RunProposalView;
    expect(view.run.count).toBe(60);
    const first = ok(runAsked(s, a.id, r.id, 0));
    expect(first.total).toBe(60);
    expect(first.asked).toHaveLength(50);
    expect(first.asked[0]).toMatchObject({ action: "create", collection: "cliente" });
    expect(first.asked[0]?.values.nombre).toMatchObject({ value: "de un correo", outside: true });
    expect(ok(runAsked(s, a.id, r.id, 50)).asked).toHaveLength(10);
    // Another automation's id, a run that is not there and an offset that is not a row: nothing.
    const b = made(s, [SCHEDULE(), CREATE("otra")]);
    expect(runAsked(s, b.id, r.id, 0)).toEqual({ error: "not-found" });
    expect(runAsked(s, a.id, "r_ninguna", 0)).toEqual({ error: "not-found" });
    expect(runAsked(s, a.id, r.id, -1)).toEqual({ error: "bad-request" });
  });

  it("AU-193 · accepting it passes through the policy again as accepted, from a personal device only, and saves every change in one transaction with the run in the log; with one change that cannot be saved, none is", async () => {
    const { host, s, agent } = server();
    try {
      // A create and a change: not only creates, so one proposal accepted whole (AU-193; one card per row is AU-251).
      const a = made(
        s,
        [
          SCHEDULE(),
          CREATE("uno", "ask", "Uno"),
          [
            "Dos",
            "collection",
            {
              collection: "pedido",
              action: "update",
              target: "matching",
              where: [{ field: "nota", op: "is", value: "primero" }],
              fields: [{ field: "nota", value: "dos" }],
              permission: "ask",
            },
          ],
        ],
        {
          arrows: [
            ["A su hora", "Uno"],
            ["A su hora", "Dos"],
          ],
        },
      );
      ok(a.publish());
      const r = await atItsHour(s, a.id);
      const id = r.proposal as string;
      // Not from a shared device.
      expect((await agent.acceptProposal(id, "shared")).error).toBe("accept-on-a-personal-device");
      expect(notes(s)).not.toContain("uno");
      // Not by a plan: only the acceptance of its proposal calls it (P28).
      const planned = await agent.background({
        version: 1,
        steps: [
          {
            id: "a",
            op: "call",
            tool: ACCEPT_RUN,
            args: { automation: a.id, run: r.id },
          },
        ],
      } as never);
      expect(planned.status).not.toBe("done");
      expect(notes(s)).not.toContain("uno");
      const done = await agent.acceptProposal(id, "personal");
      expect(done.error ?? null).toBeNull();
      expect(notes(s)).toEqual(expect.arrayContaining(["uno", "dos"]));
      expect(s.runOps(r.id).map((o) => o.kind)).toEqual(
        expect.arrayContaining(["create", "update"]),
      );
      expect(s.runOps(r.id)).toHaveLength(2);
      expect(s.journal.proposal(id)?.status).toBe("accepted");
      expect(ok(runView(s, a.id, r.id)).proposal).toEqual({ id, status: "accepted" });
      // The inbox's «Deshacer» does not take it back: the run's does.
      expect(agent.restoreProposal(id)).toBe("cannot-undo");

      // One that cannot be saved: the second's row is gone since; none is saved.
      const b = made(
        s,
        [
          SCHEDULE([{ key: "r_dia", every: "day", at: "12:00" }]),
          CREATE("tres", "ask", "Tres"),
          TRASH("segundo", "ask"),
        ],
        {
          arrows: [
            ["A su hora", "Tres"],
            ["A su hora", "Eliminar"],
          ],
        },
      );
      ok(b.publish());
      const q = await atItsHour(s, b.id, at(11, 5));
      const row = s
        .list(PEDIDO)
        .find((e) => e.entity.values[fieldOf(s, PEDIDO, "nota")] === "segundo")?.entity
        .id as string;
      s.update(
        row,
        { [fieldOf(s, PEDIDO, "nota")]: { value: "segundo, cambiado", label: OUTSIDE } },
        {
          actor: "user",
          device: "d_portatil",
        },
      );
      expect((await agent.acceptProposal(q.proposal as string, "personal")).error).toBe("stale");
      expect(notes(s)).not.toContain("tres");
      expect(s.runOps(q.id)).toEqual([]);
    } finally {
      host.close();
    }
  });

  it("AU-193 · accepting is the confirmation of the removals the proposal names: they go to the trash with the run and are not asked again", async () => {
    const { host, s, agent } = server();
    try {
      const a = made(s, [SCHEDULE(), TRASH("primero", "ask")]);
      ok(a.publish());
      const r = await atItsHour(s, a.id);
      const done = await agent.acceptProposal(r.proposal as string, "personal");
      expect(done.error ?? null).toBeNull();
      expect(done.pending).toBeNull();
      expect(notes(s)).not.toContain("primero");
      expect(s.runOps(r.id).map((o) => o.kind)).toEqual(["delete"]);
      expect(pending(s)).toEqual([]);
    } finally {
      host.close();
    }
  });

  it("AU-193 · DT-15 · another field of the row changed since leaves the proposal as it was: accepted, both changes stay", async () => {
    const { host, s, agent } = server();
    try {
      const [nota, importe] = [fieldOf(s, PEDIDO, "nota"), fieldOf(s, PEDIDO, "importe")];
      const a = made(s, [
        SCHEDULE(),
        [
          "Modificar",
          "collection",
          {
            collection: "pedido",
            action: "update",
            target: "matching",
            where: [{ field: "nota", op: "is", value: "primero" }],
            fields: [{ field: "nota", value: "de la automatización" }],
            permission: "ask",
          },
        ],
      ]);
      ok(a.publish());
      const r = await atItsHour(s, a.id);
      const id = s.list(PEDIDO).find((e) => e.entity.values[nota] === "primero")?.entity.id ?? "";
      s.update(
        id,
        { [importe]: { value: 99, label: OUTSIDE } },
        { actor: "user", device: "d_portatil" },
      );
      expect(
        (await agent.acceptProposal(r.proposal as string, "personal")).error ?? null,
      ).toBeNull();
      expect(s.get(id)?.entity.values).toMatchObject({
        [nota]: "de la automatización",
        [importe]: 99,
      });
    } finally {
      host.close();
    }
  });

  it("AU-193 · DT-15 · two steps on one row, and the person wrote what the second changes: accepting saves neither, in both orders", async () => {
    for (const order of [
      ["importe", "nota"],
      ["nota", "importe"],
    ]) {
      const { host, s, agent } = server();
      try {
        const nota = fieldOf(s, PEDIDO, "nota");
        const values: Record<string, unknown> = { nota: "de la automatización", importe: 5 };
        const step = (field: string) =>
          [
            `Cambiar ${field}`,
            "collection",
            {
              collection: "pedido",
              action: "update",
              target: "matching",
              where: [{ field: "nota", op: "is", value: "primero" }],
              fields: [{ field, value: values[field] }],
              permission: "ask",
            },
          ] as Parameters<typeof made>[1][number];
        const a = made(s, [SCHEDULE(), ...order.map(step)], {
          arrows: order.map((f) => ["A su hora", `Cambiar ${f}`]),
        });
        ok(a.publish());
        const r = await atItsHour(s, a.id);
        const id = s.list(PEDIDO).find((e) => e.entity.values[nota] === "primero")?.entity.id ?? "";
        const before = s.get(id)?.entity.values[fieldOf(s, PEDIDO, "importe")];
        s.update(
          id,
          { [nota]: { value: "a mano", label: OUTSIDE } },
          { actor: "user", device: "d_portatil" },
        );
        expect((await agent.acceptProposal(r.proposal as string, "personal")).error).toBe("stale");
        expect(s.get(id)?.entity.values).toMatchObject({
          [nota]: "a mano",
          [fieldOf(s, PEDIDO, "importe")]: before,
        });
      } finally {
        host.close();
      }
    }
  });

  it("AU-193 · with a value it changes changed since it was proposed, accepting saves nothing and the proposal is left as no longer valid; rejecting saves nothing and the run says it was rejected", async () => {
    const { host, s, agent } = server();
    try {
      const a = made(s, [
        SCHEDULE(),
        [
          "Modificar",
          "collection",
          {
            collection: "pedido",
            action: "update",
            target: "matching",
            where: [{ field: "nota", op: "is", value: "primero" }],
            fields: [{ field: "nota", value: "de la automatización" }],
            permission: "ask",
          },
        ],
      ]);
      ok(a.publish());
      const r = await atItsHour(s, a.id);
      const row = s
        .list(PEDIDO)
        .find((e) => e.entity.values[fieldOf(s, PEDIDO, "nota")] === "primero")?.entity
        .id as string;
      s.update(
        row,
        { [fieldOf(s, PEDIDO, "nota")]: { value: "a mano", label: OUTSIDE } },
        {
          actor: "user",
          device: "d_portatil",
        },
      );
      expect((await agent.acceptProposal(r.proposal as string, "personal")).error).toBe("stale");
      expect(notes(s)).not.toContain("de la automatización");
      expect(ok(runView(s, a.id, r.id)).proposal?.status).toBe("stale");

      // Rejected: nothing saved, and the run says so.
      const b = made(s, [
        SCHEDULE([{ key: "r_dia", every: "day", at: "12:00" }]),
        CREATE("no", "ask"),
      ]);
      ok(b.publish());
      const q = await atItsHour(s, b.id, at(11, 5));
      agent.rejectProposal(q.proposal as string);
      expect(notes(s)).not.toContain("no");
      expect(ok(runView(s, b.id, q.id)).proposal?.status).toBe("rejected");
      // Undoing the run makes a proposal still waiting no longer valid.
      const c = made(
        s,
        [
          SCHEDULE([{ key: "r_dia", every: "day", at: "13:00" }]),
          CREATE("sí"),
          CREATE("luego", "ask", "Luego"),
        ],
        {
          arrows: [
            ["A su hora", "Crear"],
            ["A su hora", "Luego"],
          ],
        },
      );
      ok(c.publish());
      const u = await atItsHour(s, c.id, at(12, 5));
      ok(undoAutomationRun(s, c.id, u.id, OWNER));
      expect(ok(runView(s, c.id, u.id)).proposal?.status).toBe("stale");
      await expect(acceptRun(s, c.id, u.id, { device: null, zone: ZONE })).rejects.toThrow();
    } finally {
      host.close();
    }
  });

  it("AU-251 · a run that only asks to create five rows or fewer is one card per row, the card of always: each is accepted or discarded on its own, a corrected one is his and counts as a miss, the run stays whole while one waits; more rows are the one summary card", async () => {
    const { host, s } = server();
    try {
      const names = ["Uno", "Dos", "Tres"];
      const a = made(s, [SCHEDULE(), ...names.map((n) => CREATE(n.toLowerCase(), "ask", n))], {
        arrows: names.map((n) => ["A su hora", n] as [string, string]),
      });
      ok(a.publish());
      const r = await atItsHour(s, a.id);
      const cards = pending(s);
      expect(cards).toHaveLength(3);
      // One agent run proposed them all; the automation's run names one of them.
      expect(new Set(cards.map((p) => p.run)).size).toBe(1);
      expect(cards.map((p) => p.id)).toContain(r.proposal);
      expect(cards.every((p) => p.tool === ACCEPT_RUN)).toBe(true);
      const of = (nota: string) =>
        cards.find(
          (p) => (p.view as RunProposalView).run.first[0]?.values.nota?.value === nota,
        ) as (typeof cards)[number];
      // The Bandeja paints each as a proposal to create, with its collection and its values as text.
      const listed = (await routed(host, "GET /api/agent/proposals", "")).json.proposals as {
        id: string;
        card: { action: string; collection: string | null } | null;
        view: { rows: { arg: string; value: string }[] };
      }[];
      expect(listed.map((p) => p.card?.action)).toEqual(["create", "create", "create"]);
      expect(listed.map((p) => p.card?.collection)).toEqual(["Pedido", "Pedido", "Pedido"]);
      expect(listed.find((p) => p.id === of("uno").id)?.view.rows).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ arg: "type", value: "pedido", detail: "Pedido" }),
          expect.objectContaining({ arg: "values.nota", value: "uno" }),
        ]),
      );

      // «Aceptar» one: that row is saved with the run, the others go on waiting.
      expect(
        (await routed(host, "POST /api/agent/proposals/:id/accept", of("uno").id)).status,
      ).toBe(200);
      expect(notes(s)).toContain("uno");
      expect(notes(s)).not.toContain("dos");
      expect(s.runOps(r.id).map((o) => o.kind)).toEqual(["create"]);
      expect(s.journal.proposal(of("dos").id)?.status).toBe("pending");
      // The run waits whole while a card of it waits, not only the one it names.
      const keep = {
        keep: 0,
        since: Date.now() + 86_400_000,
        tests: 0,
        now: Date.now(),
        batch: 10,
      };
      s.journal.setAutomationRunProposal(r.id, of("uno").id);
      expect(s.journal.pruneAutomationRuns(a.id, keep)).toBe(0);

      // «Corregir» one: what he changed is his, and the collection stays the step's.
      expect(
        (
          await routed(host, "POST /api/agent/proposals/:id/accept", of("dos").id, {
            edits: { collection: typeId("cliente") },
          })
        ).json.error,
      ).toBe("edit-not-allowed");
      expect(
        (
          await routed(host, "POST /api/agent/proposals/:id/accept", of("dos").id, {
            edits: { values: { nota: "dos, corregido" } },
          })
        ).status,
      ).toBe(200);
      const nota = fieldOf(s, PEDIDO, "nota");
      const fixed = s.list(PEDIDO).find((e) => e.entity.values[nota] === "dos, corregido");
      expect(fixed && s.get(fixed.entity.id)?.labels[nota]?.integrity).toBe("user");
      expect(notes(s)).not.toContain("dos");
      // «Descartar» the last: nothing of it is saved.
      expect(
        (await routed(host, "POST /api/agent/proposals/:id/reject", of("tres").id)).status,
      ).toBe(200);
      expect(notes(s)).not.toContain("tres");
      expect(s.runOps(r.id).map((o) => o.kind)).toEqual(["create", "create"]);
      // Each row counts for its cell (AU-207): accepted as it was, right; corrected or discarded, wrong.
      const cell = (step: string) =>
        s.journal
          .decisionsOf(r.id)
          .filter((d) => d.area.startsWith(CELL_AREA) && d.area.includes(a.step(step)))
          .map((d) => d.result);
      expect([cell("Uno"), cell("Dos"), cell("Tres")]).toEqual([["right"], ["wrong"], ["wrong"]]);
      // None waits now: the run is let go as any other.
      expect(s.journal.pruneAutomationRuns(a.id, keep)).toBe(1);

      // More rows than five: the one summary card, accepted whole.
      const many = Array.from({ length: ROWS_AS_CARDS + 1 }, (_, i) => `Fila ${i + 1}`);
      const b = made(
        s,
        [
          SCHEDULE([{ key: "r_dia", every: "day", at: "12:00" }]),
          ...many.map((n) => CREATE(n.toLowerCase(), "ask", n)),
        ],
        { arrows: many.map((n) => ["A su hora", n] as [string, string]) },
      );
      ok(b.publish());
      const q = await atItsHour(s, b.id, at(11, 5));
      const summary = pending(s).filter((p) => (p.view as RunProposalView).run.run === q.id);
      expect(summary.map((p) => p.id)).toEqual([q.proposal]);
      const view = summary[0]?.view as RunProposalView | undefined;
      expect(view?.run).toMatchObject({ count: many.length });
      // Nothing of it goes into a record he had: that is of a card of one row (task 314).
      const his = s.list(PEDIDO)[0]?.entity.id as string;
      const joined = { edits: { into: his } };
      expect(
        (await routed(host, "POST /api/agent/proposals/:id/accept", q.proposal as string, joined))
          .json.error,
      ).toBe("edit-not-allowed");
      expect(s.journal.proposal(q.proposal as string)?.status).toBe("pending");
      expect(view?.run.row).toBeUndefined();
    } finally {
      host.close();
    }
  });

  it("AU-121 · AU-251 · a row proposed with fixed values of every kind is accepted as the fields hold them, an empty one empty, and its card says an option by its name and an amount with its currency (task 249)", async () => {
    const { host, s } = server();
    try {
      seed(
        s,
        [
          {
            key: "tarea",
            name: "Tarea",
            folder: "tareas/",
            fields: {
              nota: "text",
              horas: "number",
              dia: "date",
              hora: "datetime",
              precio: "money",
              urgente: "checkbox",
              etiquetas: { type: "multiselect", options: ["Casa", "Calle"] },
              clientes: { type: "relation", to: "cliente", many: true },
            },
          },
        ],
        {},
      );
      const client = s.list(CLIENTE)[0]?.entity.id as string;
      const instant = Date.UTC(2026, 10, 20, 8, 30);
      const values = {
        nota: "fija",
        horas: "",
        dia: "",
        hora: instant,
        precio: 7,
        urgente: true,
        etiquetas: "o_casa",
        clientes: client,
      };
      const a = made(s, [
        SCHEDULE(),
        [
          "Guardar",
          "collection",
          {
            collection: "tarea",
            action: "create",
            fields: Object.entries(values).map(([field, value]) => ({ field, value })),
            permission: "ask",
          },
        ],
      ]);
      ok(a.publish());
      const r = await atItsHour(s, a.id);
      expect(r.state, JSON.stringify(r.error)).toBe("done");
      const { proposals } = (await routed(host, "GET /api/agent/proposals", "")).json as {
        proposals: {
          id: string;
          view: { rows: { arg: string; value: string; detail?: string }[] };
        }[];
      };
      const says = Object.fromEntries(
        (proposals[0]?.view.rows ?? []).map((x) => [x.arg, x.detail ?? x.value]),
      );
      expect(says).toMatchObject({
        "values.etiquetas": "Casa",
        "values.precio": "7 EUR",
        "values.clientes": "Ana",
        "values.nota": "fija",
      });
      expect(says).not.toHaveProperty(["values.horas"]);
      expect(proposals[0]?.view.rows.find((x) => x.arg === "values.urgente")).toMatchObject({
        value: "true",
        box: true,
      });
      expect(
        (await routed(host, "POST /api/agent/proposals/:id/accept", r.proposal as string)).status,
      ).toBe(200);
      const TAREA = typeId("tarea");
      const kept = s.list(TAREA)[0]?.entity.values ?? {};
      const of = (key: string) => kept[fieldOf(s, TAREA, key)] ?? null;
      expect(Object.fromEntries(Object.keys(values).map((k) => [k, of(k)]))).toEqual({
        nota: "fija",
        horas: null,
        dia: null,
        hora: new Date(instant).toISOString(),
        precio: { amount: 7, currency: "EUR" },
        urgente: true,
        etiquetas: ["o_casa"],
        clientes: [client],
      });
    } finally {
      host.close();
    }
  });

  it("AU-173 · a value the field does not take is not asked of the owner: the run fails with the field and its collection, never with the value (task 249)", async () => {
    for (const permission of ["yes", "ask"]) {
      const s = files.store();
      const a = made(s, [
        SCHEDULE(),
        [
          "Guardar",
          "collection",
          {
            collection: "pedido",
            action: "create",
            fields: [
              { field: "nota", value: "x" },
              { field: "importe", value: "PALABRA" },
            ],
            permission,
          },
        ],
      ]);
      ok(a.publish());
      const r = await atItsHour(s, a.id);
      expect(r.state).toBe("failed");
      expect(r.error?.failure).toMatchObject({
        code: "value.type",
        detail: { collection: "pedido", field: "importe" },
      });
      expect(JSON.stringify(r.error)).not.toContain("PALABRA");
      expect(pending(s)).toEqual([]);
      expect(notes(s)).not.toContain("x");
    }
  });

  it("AU-251 · a run that asks to create and also to modify or to send to the trash is the one summary card of AU-193, never a card per row", async () => {
    const update: StepSpec = [
      "Modificar",
      "collection",
      {
        collection: "pedido",
        action: "update",
        target: "matching",
        where: [{ field: "nota", op: "is", value: "primero" }],
        fields: [{ field: "nota", value: "cambiado" }],
        permission: "ask",
      },
    ];
    for (const [other, name] of [
      [update, "Modificar"],
      [TRASH("primero", "ask"), "Eliminar"],
    ] as const) {
      const s = files.store();
      const a = made(s, [SCHEDULE(), CREATE("nueva", "ask"), other], {
        arrows: [
          ["A su hora", "Crear"],
          ["A su hora", name],
        ],
      });
      ok(a.publish());
      const r = await atItsHour(s, a.id);
      const p = s.journal.proposal(r.proposal as string);
      // One proposal of its agent run, the summary: no row of its own, both changes in it.
      expect(s.journal.proposalsOf(p?.run as string).map((x) => x.id)).toEqual([r.proposal]);
      const view = p?.view as RunProposalView;
      expect(view.run.row).toBeUndefined();
      expect(view.run.count).toBe(2);
      expect(view.run.first.map((x) => x.action).sort()).toEqual(
        ["create", name === "Modificar" ? "update" : "trash"].sort(),
      );
    }
  });

  it("AU-251 · «Es el mismo» on a row's card puts into the record he had what it lacks, each value with its label, and makes none; it is undone with the run (task 314)", async () => {
    const { host, s } = server();
    try {
      seed(
        s,
        [
          {
            key: "albaran",
            name: "Albarán",
            folder: "albaranes/",
            fields: { nota: "text", importe: "date" },
          },
        ],
        {},
      );
      const names = ["Uno", "Dos", "Tres", "Cuatro", "Cinco"];
      const a = made(
        s,
        [
          SCHEDULE(),
          ...names.map((n, i): StepSpec => {
            const [name, type, params] = CREATE(n.toLowerCase(), "ask", n);
            const { fields } = params as { fields: { field: string; value: unknown }[] };
            return [
              name,
              type,
              { ...params, fields: [...fields, { field: "importe", value: i + 1 }] },
            ];
          }),
        ],
        { arrows: names.map((n) => ["A su hora", n] as [string, string]) },
      );
      ok(a.publish());
      const [nota, importe] = ["nota", "importe"].map((k) => fieldOf(s, PEDIDO, k)) as [
        string,
        string,
      ];
      const mine = () =>
        s.create(
          PEDIDO,
          { [nota]: { value: "mía", label: label("user", "personal", []) } },
          { actor: "user" },
        ).entity.id;
      const [one, two, gone] = [mine(), mine(), mine()] as [string, string, string];
      const orders = s.list(PEDIDO).length;
      const r = await atItsHour(s, a.id);
      const card = (text: string) =>
        pending(s).find(
          (p) => (p.view as RunProposalView).run.first[0]?.values.nota?.value === text,
        )?.id as string;
      const accept = async (id: string, edits: object) =>
        (await routed(host, "POST /api/agent/proposals/:id/accept", id, { edits })).json.error;
      const [uno, dos, tres, cuatro, cinco] = names.map((n) => card(n.toLowerCase())) as string[];

      // The amount it lacked goes in as the run's; its own note stays, and no other order is made.
      expect(await accept(uno as string, { into: one })).toBeNull();
      const now = s.get(one);
      expect([now?.entity.values[nota], now?.entity.values[importe]]).toEqual(["mía", 1]);
      const byHand = (id: string) => ({ kind: "user-edit", id });
      expect(now?.labels[importe]?.sources).not.toContainEqual(byHand(uno as string));
      // The journal keeps where it went, and no correction he did not make.
      expect(s.journal.proposal(uno as string)?.edits).toEqual({ into: one });
      // What he corrected on the card goes in as his.
      expect(await accept(dos as string, { values: { importe: 20 }, into: two })).toBeNull();
      expect(s.get(two)?.entity.values[importe]).toBe(20);
      expect(s.get(two)?.labels[importe]?.sources).toContainEqual(byHand(dos as string));
      // A record that is gone is said, and the card goes on waiting; one that lacks nothing stays as it is.
      s.remove(gone, { actor: "user" });
      expect(await accept(tres as string, { into: gone })).toBe("no-such-record");
      expect(s.journal.proposal(tres as string)?.status).toBe("pending");
      const { version } = s.get(one)?.entity ?? {};
      expect(await accept(tres as string, { into: one })).toBeNull();
      expect(s.get(one)?.entity.version).toBe(version);
      expect(s.list(PEDIDO)).toHaveLength(orders - 1);
      expect(s.runOps(r.id).map((o) => o.kind)).toEqual(["update", "update"]);
      // A new record is not what he wanted: a miss of its cell (AU-207), that names no row made.
      const answers = s.journal.decisionsOf(r.id).filter((d) => d.area.startsWith(CELL_AREA));
      expect(answers.map((d) => [d.result, Object.hasOwn(d.detail as object, "made")])).toEqual(
        Array(3).fill(["wrong", false]),
      );
      // In another collection, what its field of that key does not take stays out, and the card is not lost for it.
      const other = s.create("t_albaran", {}, { actor: "user" }).entity.id;
      expect(await accept(cinco as string, { into: other })).toBeNull();
      const got = s.get(other)?.entity.values ?? {};
      expect([
        got[fieldOf(s, "t_albaran", "nota")],
        got[fieldOf(s, "t_albaran", "importe")],
      ]).toEqual(["cinco", undefined]);
      // The next card makes its own, and «Deshacer lo que hizo» takes all of it back.
      expect(await accept(cuatro as string, {})).toBeNull();
      expect(s.list(PEDIDO)).toHaveLength(orders);
      ok(undoAutomationRun(s, a.id, r.id, OWNER));
      expect(s.get(one)?.entity.values[importe] ?? null).toBeNull();
      expect(s.get(two)?.entity.values[importe] ?? null).toBeNull();
      expect(s.list(PEDIDO)).toHaveLength(orders - 1);
    } finally {
      host.close();
    }
  });

  it("AU-251 · a row accepted and then undone with its run counts as a miss for its cell, and the run's other row cards no longer wait", async () => {
    const { host, s } = server();
    try {
      const names = ["Uno", "Dos"];
      const a = made(s, [SCHEDULE(), ...names.map((n) => CREATE(n.toLowerCase(), "ask", n))], {
        arrows: names.map((n) => ["A su hora", n] as [string, string]),
      });
      ok(a.publish());
      const r = await atItsHour(s, a.id);
      const cards = pending(s);
      expect(cards).toHaveLength(2);
      const of = (nota: string) =>
        cards.find(
          (p) => (p.view as RunProposalView).run.first[0]?.values.nota?.value === nota,
        ) as (typeof cards)[number];
      expect(
        (await routed(host, "POST /api/agent/proposals/:id/accept", of("uno").id)).status,
      ).toBe(200);
      const cell = (step: string) =>
        s.journal
          .decisionsOf(r.id)
          .filter((d) => d.area.startsWith(CELL_AREA) && d.area.includes(a.step(step)))
          .map((d) => d.result);
      expect(cell("Uno")).toEqual(["right"]);
      // «Deshacer lo que hizo»: what he accepted goes, his acceptance is now a miss, the other row waits no more.
      ok(undoAutomationRun(s, a.id, r.id, OWNER));
      expect(notes(s)).not.toContain("uno");
      expect(cell("Uno")).toEqual(["wrong"]);
      expect(s.journal.proposal(of("dos").id)?.status).toBe("stale");
      expect(pending(s)).toEqual([]);
    } finally {
      host.close();
    }
  });

  it("AU-18 AU-193 · what the owner accepted of a run's proposal was written with the same run and is undone with it: «Deshacer lo que hizo» takes back what it saved alone and what he accepted, in one", async () => {
    const { host, s, agent } = server();
    try {
      const a = made(s, [SCHEDULE(), CREATE("sola"), CREATE("aceptada", "ask", "Luego")], {
        arrows: [
          ["A su hora", "Crear"],
          ["A su hora", "Luego"],
        ],
      });
      ok(a.publish());
      const before = notes(s);
      const r = await atItsHour(s, a.id);
      expect(
        (await agent.acceptProposal(r.proposal as string, "personal")).error ?? null,
      ).toBeNull();
      expect(notes(s)).toEqual(expect.arrayContaining(["sola", "aceptada"]));
      expect(s.runOps(r.id)).toHaveLength(2);
      expect(ok(runView(s, a.id, r.id)).undoable).toBe(true);
      ok(undoAutomationRun(s, a.id, r.id, OWNER));
      expect(notes(s).sort()).toEqual(before.sort());
    } finally {
      host.close();
    }
  });

  it("AU-170 · a value from outside saved with «Sí», or proposed and accepted, and read again by another run is still from outside: what that run writes with it is decided by its cell, and the assistant in a turn proposes it (P4)", async () => {
    const { host, s, agent } = server();
    try {
      fromOutside(s);
      // Saved with «Sí» by one, and proposed and accepted by another.
      const a = made(s, [SCHEDULE(), FIND("de un correo"), SAVE("yes")]);
      ok(a.publish());
      await atItsHour(s, a.id);
      fromOutside(s, "de otro correo");
      const b = made(s, [
        SCHEDULE([{ key: "r_dia", every: "day", at: "12:00" }]),
        FIND("de otro correo"),
        SAVE("ask"),
      ]);
      ok(b.publish());
      const q = await atItsHour(s, b.id, at(11, 5));
      expect(
        (await agent.acceptProposal(q.proposal as string, "personal")).error ?? null,
      ).toBeNull();
      expect(clients(s)).toEqual(
        expect.arrayContaining([
          ["de un correo", "external"],
          ["de otro correo", "external"],
        ]),
      );
      // Read again by a third: what it writes with it is from outside, and its cell decides.
      for (const [permission, saves] of [
        ["yes", true],
        ["ask", false],
      ] as const) {
        const c = made(s, [
          START,
          ["Leer", "collection", { collection: "cliente", action: "find" }],
          CREATE(cite("$json.nombre"), permission, "Copiar"),
        ]);
        ok(c.publish());
        const r = await ran(s, c.id, c.step("Inicio"), { nota: "x" });
        expect(r.state, JSON.stringify(r.error)).toBe("done");
        expect(r.line?.outside ?? false).toBe(saves);
        expect(r.proposal === null).toBe(saves);
        if (!saves) {
          const view = s.journal.proposal(r.proposal as string)?.view as RunProposalView;
          // What it read from outside is still from outside; the seed's own row is not.
          for (const x of view.run.first)
            expect(x.values.nota?.outside, String(x.values.nota?.value)).toBe(
              String(x.values.nota?.value).includes("correo"),
            );
        }
      }
      // The store gives it as from outside to any reader, the assistant's included: P4 proposes what it writes
      // with it (the agent's own tests hold P4 over a label from outside).
      const f = fieldOf(s, CLIENTE, "nombre");
      const kept = s.list(CLIENTE).filter((e) => String(e.entity.values[f]).includes("correo"));
      expect(kept.every((e) => s.get(e.entity.id)?.labels[f]?.integrity === "external")).toBe(true);
    } finally {
      host.close();
    }
  });
});

describe("accepting a proposal at the user's volume (task 137)", () => {
  // Measured on the laptop with the queue held, «Measured» in task 137's PR B; the bound is about three times that,
  // for CI's machines, and `under` widens it by the machine's load.
  const ACCEPT_3000 = 5_000;

  it("AU-193 · accepting a run's proposal of 3,000 changes in a store of 12,000 records saves them in one transaction with the run in the log, within the time written here, and «Deshacer lo que hizo» takes them back", {
    ...TIMED,
    timeout: 120_000,
  }, async () => {
    const { host, s, agent } = server();
    try {
      const importe = fieldOf(s, PEDIDO, "importe");
      const seedLabel = label("imported", "public", [{ kind: "vault", id: "seed" }]);
      s.batch(() => {
        for (let i = 0; i < 12_000; i++)
          s.create(
            PEDIDO,
            { [importe]: { value: i % 4, label: seedLabel } },
            { actor: "import", device: "seed" },
          );
      });
      const ids = new Map<string, string>();
      const doc = docOf(
        [
          START,
          [
            "Marcar",
            "collection",
            {
              collection: "pedido",
              action: "update",
              target: "matching",
              where: [{ field: "importe", op: "is", value: 0 }],
              fields: [{ field: "importe", value: 9 }],
              permission: "ask",
            },
          ],
        ],
        ids,
      );
      const id = ok(
        createAutomation(s, { ...doc, settings: { limits: { rowsWritten: 3_000 } } }, HAND),
      ).id;
      ok(publish(s, id, { rev: ok(automationView(s, id)).rev }, OWNER));
      const r = await ran(s, id, ids.get("Inicio") as string);
      expect(r.state, JSON.stringify(r.error)).toBe("done");
      expect(s.runOps(r.id)).toEqual([]);
      const proposal = r.proposal as string;
      expect(proposal).toBeTruthy();
      const t = clock();
      const done = await agent.acceptProposal(proposal, "personal");
      const took = clock() - t;
      if (process.env.BONI_MEASURE)
        appendFileSync(
          process.env.BONI_MEASURE,
          `3,000 changes accepted: ${Math.round(took)} ms\n`,
        );
      expect(done.error ?? null).toBeNull();
      const count = (v: number) =>
        s.list(PEDIDO).filter((e) => e.entity.values[importe] === v).length;
      expect(count(9)).toBe(3_000);
      expect(s.runOps(r.id)).toHaveLength(3_000);
      under(took, ACCEPT_3000, "clock", "accepting a proposal of 3,000 changes");
      ok(undoAutomationRun(s, id, r.id, OWNER));
      expect(count(9)).toBe(0);
      expect(count(0)).toBe(3_000);
    } finally {
      host.close();
    }
  });
});

describe("a run's proposal accepted by telling Boni (task 256)", () => {
  /** «pulsa Aceptar», and a reply written before anyone knows whether it could be. */
  const accepting = (id: string, tool = "inbox.accept") => ({
    version: 1,
    steps: [
      { id: "a", op: "call", tool, args: { proposals: { lit: id } } },
      { id: "r", op: "reply", component: "text", data: { template: { lit: "Hecho" } } },
    ],
  });
  const MODIFY: StepSpec = [
    "Modificar",
    "collection",
    {
      collection: "pedido",
      action: "update",
      target: "matching",
      where: [{ field: "nota", op: "is", value: "primero" }],
      fields: [{ field: "nota", value: "de la automatización" }],
      permission: "ask",
    },
  ];
  async function proposed(tool?: string) {
    const plans: unknown[] = [];
    const x = server(plans);
    const a = made(x.s, [SCHEDULE(), MODIFY]);
    ok(a.publish());
    const r = await atItsHour(x.s, a.id);
    const id = r.proposal as string;
    plans.push(accepting(id, tool));
    const post = async (route: string, body: unknown) =>
      (await routed(x.host, `POST /api/agent/${route}`, "", body)).json as unknown as TurnResult;
    return { ...x, id, post };
  }
  const yes = (t: TurnResult) => ({ run: t.run, confirmation: t.pending?.id });
  const rowsOf = (t: TurnResult) => (t.pending?.kind === "confirm" ? t.pending.view.rows : []);

  it("the card says which automation asks and what it would change, never only that an automation proposed something", async () => {
    const { host, s, id, post } = await proposed();
    try {
      const turn = await post("turn", { text: "pulsa Aceptar" });
      const first = s
        .list(PEDIDO)
        .find((e) => e.entity.values[fieldOf(s, PEDIDO, "nota")] === "primero")?.entity;
      const def = s.schema().types[PEDIDO];
      expect(rowsOf(turn)).toEqual([
        expect.objectContaining({
          value: "Revisar pedidos (modificar 1 en Pedido)",
          asks: {
            name: "Revisar pedidos",
            counts: [{ collection: "pedido", name: "Pedido", action: "update", n: 1 }],
            rows: [first?.values[def?.titleField ?? ""]],
          },
        }),
      ]);
      expect((await post("confirm", yes(turn))).status).toBe("done");
      expect(s.journal.proposal(id)?.status).toBe("accepted");
      expect(notes(s)).toContain("de la automatización");
    } finally {
      host.close();
    }
  });

  it("no model reads the names in it when it changes a collection closed to them", async () => {
    const { host, s, id } = await proposed();
    try {
      const facts = () => pendingFacts(s, { mailAccount: null }).find((p) => p.id === id);
      expect(facts()?.closed).toBeUndefined();
      s.setAiAccess(PEDIDO, "private", "d_portatil");
      expect(facts()?.closed).toBe(true);
    } finally {
      host.close();
    }
  });

  it("one whose row changed since stops the turn saying so: nothing is saved, and the reply that says it is done never comes out", async () => {
    const { host, s, id, post } = await proposed();
    try {
      const turn = await post("turn", { text: "pulsa Aceptar" });
      const row = s
        .list(PEDIDO)
        .find((e) => e.entity.values[fieldOf(s, PEDIDO, "nota")] === "primero")?.entity.id;
      s.update(
        row as string,
        { [fieldOf(s, PEDIDO, "nota")]: { value: "a mano", label: OUTSIDE } },
        { actor: "user", device: "d_portatil" },
      );
      const end = await post("confirm", yes(turn));
      expect(end).toMatchObject({
        status: "stopped",
        error: "tool-proposal-stale",
        replies: [],
      });
      expect(notes(s)).not.toContain("de la automatización");
      expect(s.journal.proposal(id)?.status).toBe("stale");
    } finally {
      host.close();
    }
  });

  it("one already decided when he says yes is said, accepting and rejecting", async () => {
    for (const tool of ["inbox.accept", "inbox.reject"]) {
      const { host, s, id, agent, post } = await proposed(tool);
      try {
        const turn = await post("turn", { text: "esta" });
        agent.rejectProposal(id);
        const end = await post("confirm", yes(turn));
        expect(end.error).toBe("tool-proposal-gone");
        expect(s.journal.proposal(id)?.status).toBe("rejected");
      } finally {
        host.close();
      }
    }
  });

  /** The proposal of an event that starts two minutes after `NOW`, waiting in the Bandeja. */
  const soon = async (s: UserStore, agent: Agent): Promise<string> => {
    seed(
      s,
      [
        {
          key: "docencia",
          name: "Docencia",
          folder: "agenda/docencia/",
          calendar: {
            id: "docencia",
            name: "Docencia",
            folder: "agenda/docencia",
            account: "Agenda",
            color: "#60a5fa",
            columns: [
              { id: "title", name: "Título", type: "text" },
              { id: "date", name: "Fecha", type: "date" },
              { id: "startTime", name: "Hora de inicio", type: "time" },
            ],
            mapping: {
              title: "title",
              when: { kind: "split", date: "date", startTime: "startTime" },
            },
          },
        },
      ],
      {},
    );
    const { proposals } = await agent.background({
      version: 1,
      steps: [
        {
          id: "c",
          op: "call",
          tool: "entities.create",
          args: {
            type: { lit: "docencia" },
            values: {
              fn: "obj",
              args: ["title", "Tutoría de ejemplo", "date", "2026-11-17", "startTime", "09:02"].map(
                (x) => ({ lit: x }),
              ),
            },
          },
        },
      ],
    });
    return proposals[0] as string;
  };

  it("one whose time went by since its card was shown stays, saying that it changed; asked again it says so, and then his yes saves it (task 258)", async () => {
    const plans: unknown[] = [];
    let now = NOW;
    const { host, s, agent } = server(plans, () => now);
    try {
      const id = await soon(s, agent);
      plans.push(accepting(id), accepting(id));
      const post = async (route: string, body: unknown) =>
        (await routed(host, `POST /api/agent/${route}`, "", body)).json as unknown as TurnResult;
      const turn = await post("turn", { text: "pulsa Aceptar" });
      expect(rowsOf(turn)[0]?.word).toBeUndefined();
      now += 3 * MINUTE;
      expect(await post("confirm", yes(turn))).toMatchObject({
        status: "stopped",
        error: "tool-proposal-changed",
        replies: [],
      });
      expect(s.journal.proposal(id)?.status).toBe("pending");
      const again = await post("turn", { text: "pulsa Aceptar" });
      expect(rowsOf(again)[0]).toMatchObject({ word: "past" });
      expect((await post("confirm", yes(again))).status).toBe("done");
      expect(s.journal.proposal(id)?.status).toBe("accepted");
    } finally {
      host.close();
    }
  });

  it("two cards that name one proposal keep each the word it showed: his yes to the one shown before its time went by does not accept it (task 275)", async () => {
    const plans: unknown[] = [];
    let now = NOW;
    const { host, s, agent } = server(plans, () => now);
    try {
      const id = await soon(s, agent);
      plans.push(accepting(id), accepting(id));
      const post = async (route: string, body: unknown) =>
        (await routed(host, `POST /api/agent/${route}`, "", body)).json as unknown as TurnResult;
      const before = await post("turn", { text: "pulsa Aceptar" });
      now += 3 * MINUTE;
      const after = await post("turn", { text: "pulsa Aceptar" });
      expect([before, after].map((x) => rowsOf(x)[0]?.word)).toEqual([undefined, "past"]);
      expect((await post("confirm", yes(before))).error).toBe("tool-proposal-changed");
      expect(s.journal.proposal(id)?.status).toBe("pending");
      expect((await post("confirm", yes(after))).status).toBe("done");
      expect(s.journal.proposal(id)?.status).toBe("accepted");
    } finally {
      host.close();
    }
  });

  it("a deletion, which asks one more yes on its own card, stays in the Bandeja instead of being lost as accepted", async () => {
    const plans: unknown[] = [];
    const { host, s, agent } = server(plans);
    try {
      const row = s.list(PEDIDO)[0]?.entity.id as string;
      const [id] = (
        await agent.background({
          version: 1,
          steps: [{ id: "d", op: "call", tool: "entities.delete", args: { id: { lit: row } } }],
        })
      ).proposals;
      plans.push(accepting(id as string));
      const post = async (route: string, body: unknown) =>
        (await routed(host, `POST /api/agent/${route}`, "", body)).json as unknown as TurnResult;
      const end = await post("confirm", yes(await post("turn", { text: "pulsa Aceptar" })));
      expect(end).toMatchObject({ status: "stopped", error: "tool-proposal-by-hand" });
      expect(s.journal.proposal(id as string)?.status).toBe("pending");
      expect(s.get(row)?.entity.deleted).toBeUndefined();
    } finally {
      host.close();
    }
  });
});
