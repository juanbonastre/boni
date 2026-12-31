/**
 * What the owner lets each automation do in each collection (docs/datos.md DT-20 to DT-22, D4), over a real store: the
 * less of what its version declares and what he lets it, in its steps, in the ones it calls, in what starts it, in a test and
 * in the list of Privacidad.
 */
import { join } from "node:path";
import { ensureSystemTypes } from "@boni/agent";
import type { Automation } from "@boni/automations";
import { type Cell, newConnection } from "@boni/automations";
import { label } from "@boni/entities";
import { type Level, openUserStore, type UserStore } from "@boni/store";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { accessList } from "../accessList.ts";
import { ACTIONS } from "../actions.ts";
import { createPage, updatePage } from "../pages.ts";
import { seed, typeId } from "../seed.test-util.ts";
import { addSituation, removeSituation, SITUATIONS } from "../situations.ts";
import { proposalDoc } from "./assistant.ts";
import { lookAtChanges } from "./changes.ts";
import { storeCollections } from "./collections.ts";
import { describeAutomations, runsForMcp } from "./mcpTools.ts";
import { pagesPort } from "./pages.ts";
import { publishedOf } from "./published.ts";
import {
  answering,
  boxOf,
  CODE,
  CREATE,
  cite,
  folder,
  held,
  made,
  NOW,
  notes,
  OWNER,
  ok,
  PEDIDO,
  ran,
  START,
  type StepSpec,
  TRASH,
  ZONE,
} from "./run.test-util.ts";
import { retryRun, runsOf, runView, settled, startRun } from "./runs.ts";
import { duplicateAutomation, testAutomation } from "./service.ts";

const files = folder("permissions");
afterAll(() => files.done());
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: NOW }));
afterEach(() => void vi.useRealTimers());
const store = () => files.store(() => Date.now());
const CLIENTE = typeId("cliente");
const HIS = label("user", "personal", [{ kind: "user-edit", id: "device:d_portatil" }]);

const let_ = (s: UserStore, id: string, level: Level | null, type = PEDIDO) =>
  s.access.setGrant(`automation:${id}`, type, level, "user:d_portatil");
function on(s: UserStore, ...steps: StepSpec[]) {
  const a = made(s, steps, { at: Date.now() });
  ok(a.publish(Date.now()));
  return a;
}
const run = async (
  s: UserStore,
  a: ReturnType<typeof made>,
  o: Parameters<typeof ran>[4] = {},
  from = "Inicio",
) => ok(runView(s, a.id, (await ran(s, a.id, a.step(from), {}, o)).id));
/** Why a run failed, by its key. */
const why = (v: { run: { error: unknown } }) =>
  (v.run.error as { failure?: { code: string } } | null)?.failure?.code;
const FIND: StepSpec = ["Buscar", "collection", { collection: "pedido", action: "find" }];
const COPY: StepSpec = [
  "Guardar",
  "collection",
  {
    collection: "cliente",
    action: "create",
    fields: [{ field: "nombre", value: cite("$json.nota") }],
    permission: "yes",
  },
];
const names = (s: UserStore) => {
  const f = s.schema().types[CLIENTE]?.fields.find((x) => x.key === "nombre")?.id as string;
  return s.list(CLIENTE).map((e) => e.entity.values[f]);
};

describe("the less of what an automation declares and what the owner lets it", () => {
  it("DT-21: its «Sí» saves with «escribe», asks in the Bandeja with «propone», and fails below, with nothing written", async () => {
    const s = store();
    const a = on(s, START, CREATE("nuevo"));
    for (const level of ["none", "know", "read"] as const) {
      let_(s, a.id, level);
      const r = await run(s, a);
      expect([level, r.run.state, why(r)]).toEqual([level, "failed", "permission.denied"]);
      expect(r.run.proposal).toBeNull();
    }
    expect(notes(s)).toHaveLength(2);
    let_(s, a.id, "propose");
    const asked = await run(s, a);
    expect(asked.run.proposal).not.toBeNull();
    expect(notes(s)).toHaveLength(2);
    let_(s, a.id, "write");
    expect((await run(s, a)).run).toMatchObject({ state: "done", proposal: null });
    expect(notes(s)).toContain("nuevo");
    // Its change cites it, and not the device that started it (DT-19).
    const last = s.version();
    expect(s.access.actorsOf([last]).get(last)).toBe(`automation:${a.id}`);
  });

  it("DT-21: a removal, and what a «Código» asks through its connection, are held to it too", async () => {
    const s = store();
    const gone = on(s, START, TRASH("primero", "yes"));
    let_(s, gone.id, "propose");
    expect((await run(s, gone)).run.proposal).not.toBeNull();
    let_(s, gone.id, "read");
    expect(why(await run(s, gone))).toBe("permission.denied");
    const code = on(s, START, CODE("yes"));
    const box = () =>
      boxOf(() =>
        answering([], [{ collection: "Pedido", action: "create", fields: { nota: "del código" } }]),
      ).box;
    let_(s, code.id, "read");
    expect((await run(s, code, { box: box() })).run.state).toBe("failed");
    let_(s, code.id, "propose");
    expect((await run(s, code, { box: box() })).run.proposal).not.toBeNull();
    expect(notes(s).sort()).toEqual(["primero", "segundo"]);
  });

  it("DT-22: what it may not read it does not get: not its rows, nor those related to a row it may", async () => {
    const s = store();
    const a = on(s, START, FIND, COPY);
    let_(s, a.id, "know");
    expect(why(await run(s, a))).toBe("permission.denied");
    expect(names(s)).toEqual(["Ana Ejemplo"]);
    let_(s, a.id, "read");
    expect((await run(s, a)).run.state).toBe("done");
    expect(names(s).sort()).toEqual(["Ana Ejemplo", "primero", "segundo"]);
  });

  it("AU-161 DT-22: a «Código» reads through its connection only what he lets the automation read: denied, its row fails by the step's «Si falla», with nothing of what it asked", async () => {
    const s = store();
    /** A box that asks for the orders and gives what it was given. */
    const { box, jobs } = boxOf((job) => {
      const got = job.reads.pedidos;
      return got === undefined
        ? {
            ...answering(),
            evaluations: [
              { state: "needs", key: "pedidos", read: { collection: "Pedido", op: "find" } },
            ],
          }
        : answering(got as unknown as Record<string, Cell>[]);
    });
    const reads = (onError?: string): StepSpec => [
      "Código",
      "code",
      { mode: "all", source: "return $col('Pedido').find()" },
      { connections: [newConnection("pedido")], ...(onError ? { settings: { onError } } : {}) },
    ];
    const stops = on(s, START, reads(), COPY);
    const goesOn = on(s, START, reads("continue"));
    for (const level of ["none", "know"] as const) {
      let_(s, stops.id, level);
      let_(s, goesOn.id, level);
      const r = await run(s, stops, { box });
      expect([level, r.run.state, why(r)]).toEqual([level, "failed", "permission.denied"]);
      expect(JSON.stringify(r.steps)).not.toMatch(/primero|segundo/);
      expect((await run(s, goesOn, { box })).run.state).toBe("done");
    }
    // The box asked each time and was never answered.
    expect(jobs).toHaveLength(4);
    expect(jobs.every((j) => Object.keys(j.reads).length === 0)).toBe(true);
    expect(names(s)).toEqual(["Ana Ejemplo"]);
    let_(s, stops.id, "read");
    expect((await run(s, stops, { box })).run.state).toBe("done");
    expect(names(s).sort()).toEqual(["Ana Ejemplo", "primero", "segundo"]);
  });

  it("DT-22: a row it may read brings of a related one it may not only its id, and a relation is not found by that one's title", async () => {
    const s = openUserStore(join(files.dir, "related.db"), { now: () => Date.now() });
    seed(
      s,
      [
        { key: "diario", name: "Diario", folder: "diario/", fields: { texto: "text" } },
        {
          key: "pedido",
          name: "Pedido",
          folder: "pedidos/",
          fields: { nota: "text", dia: { type: "relation", to: "diario" } },
        },
      ],
      {
        "diario/lunes.md": '---\ntexto: "secreto"\n---\n',
        "pedidos/uno.md": '---\nnota: "primero"\ndia: "[[lunes]]"\n---\n',
      },
    );
    const day = s.list(typeId("diario"))[0]?.entity.id as string;
    const as = (actors: string[]) =>
      storeCollections(s, { actor: "user", device: null, zone: ZONE, own: HIS, actors });
    const ask = { collection: "pedido", where: [], sort: [], limit: 5, related: true } as const;
    const [whole] = await as(["automation:a"]).find(ask);
    expect(JSON.stringify(whole?.json)).toContain("secreto");
    let_(s, "a", "know", typeId("diario"));
    const [row] = await as(["automation:a"]).find(ask);
    expect(row?.json.nota).toBe("primero");
    expect(JSON.stringify(row?.json)).not.toMatch(/secreto|lunes/i);
    expect(JSON.stringify(row?.json.dia)).toContain(day);
    // Nor by the title a control of a page holds.
    ensureSystemTypes(s);
    const page = createPage(s, { title: "Pedidos" }, "d_portatil").id;
    const field = s.schema().types[PEDIDO]?.fields.find((f) => f.key === "dia")?.id as string;
    const control = {
      id: "b_dia",
      type: "control",
      name: "Día",
      kind: "option",
      collection: PEDIDO,
    };
    updatePage(
      s,
      page,
      { spec: { version: 1, blocks: [{ ...control, field, value: day }] } },
      "d_portatil",
    );
    const held = (actors: string[]) =>
      pagesPort(s, "a", null, undefined, null, actors).controls?.read(page)?.json.b_dia;
    expect([held([]), held(["automation:a"])]).toEqual(["lunes", day]);
    // The same for one it is called by.
    const [called] = await as(["automation:b", "automation:a"]).find(ask);
    expect(JSON.stringify(called?.json)).not.toMatch(/secreto|lunes/i);
  });

  it("DT-21: one it calls does no more than the caller may, and by itself does what it did", async () => {
    const s = store();
    const inner = on(
      s,
      ["Inicio", "manual", { startFrom: ["automation"], fields: [] }],
      CREATE("de dentro"),
      ["Devolver", "return", {}],
    );
    const outer = on(
      s,
      ["Empieza", "manual", { fields: [] }],
      ["Llamar", "call", { automation: inner.id, fields: [] }],
    );
    let_(s, outer.id, "read");
    expect((await run(s, outer, {}, "Empieza")).run.state).toBe("failed");
    expect(ok(runsOf(s, inner.id, {})).runs[0]?.state).toBe("failed");
    expect(notes(s)).not.toContain("de dentro");
    // The same when «Probar» tries it, and for an assistant that tries it.
    let_(s, outer.id, null);
    expect((await run(s, inner)).run.state).toBe("done");
    s.access.setGrant("mcp:lector", PEDIDO, "none", "t");
    const reads = on(s, START, FIND);
    const tried = async (as?: string[]) =>
      ok(
        await testAutomation(s, reads.id, { trigger: reads.step("Inicio"), fields: {} } as never, {
          ...OWNER,
          ...(as ? { as } : {}),
        }),
      ) as { execution?: { state: string }; state?: string };
    const state = (x: Awaited<ReturnType<typeof tried>>) => x.execution?.state ?? x.state;
    expect(state(await tried())).toBe("done");
    expect(state(await tried(["mcp:lector"]))).toBe("failed");
  });

  it("DT-21: a level lowered while it runs counts from its next step", async () => {
    const s = store();
    const a = on(s, START, CODE("yes"), CREATE("después"));
    const h = held(answering([{ x: 1 }]));
    const { run: r } = ok(
      await startRun(s, a.id, { trigger: a.step("Inicio"), fields: {} }, OWNER, { box: h.box }),
    );
    await h.arrived;
    let_(s, a.id, "read");
    h.open();
    await settled(s);
    expect(why(ok(runView(s, a.id, r.id)))).toBe("permission.denied");
    expect(notes(s)).not.toContain("después");
  });

  it("DT-21: a change of a collection it may not read does not start it; allowed again, it hears from then on", async () => {
    const s = store();
    const a = on(
      s,
      ["Cambia", "change", { collection: "pedido", on: ["created"] }],
      ["Avisar", "notify", { text: "uno nuevo", mode: "perRow" }],
    );
    const nota = s.schema().types[PEDIDO]?.fields.find((f) => f.key === "nota")?.id as string;
    const add = (value: string) =>
      s.create(PEDIDO, { [nota]: { value, label: HIS } }, { actor: "user", device: "d_portatil" });
    const pass = async () => {
      for (let i = 0; i < 15; i++) {
        vi.setSystemTime(Date.now() + 1_000);
        for (const going of lookAtChanges(s, { now: Date.now(), zone: ZONE })) await going;
        await settled(s);
      }
    };
    const count = () => ok(runsOf(s, a.id, {})).runs.length;
    let_(s, a.id, "know");
    add("callado");
    await pass();
    expect(count()).toBe(0);
    let_(s, a.id, "read");
    await pass();
    expect(count()).toBe(0);
    add("oído");
    await pass();
    expect(count()).toBe(1);
  });
});

describe("a part of a collection kept from an automation", () => {
  const field = (s: UserStore, key: string) =>
    s.schema().types[PEDIDO]?.fields.find((f) => f.key === key)?.id as string;
  const part = (s: UserStore, id: string, about: object, level: "none" | "read" | "propose") =>
    s.access.setPart(
      { actor: `automation:${id}`, type: PEDIDO, level, ...about } as never,
      "user:d_portatil",
    );
  /** The orders over 20: one of the two there are. */
  const big = (s: UserStore) => ({ filter: [{ field: field(s, "importe"), op: "gt", value: 20 }] });
  const as = (s: UserStore, id: string) =>
    storeCollections(s.access.as([`automation:${id}`]), {
      actor: "user",
      device: null,
      zone: ZONE,
      own: HIS,
      actors: [`automation:${id}`],
    });
  const ask = { collection: "pedido", where: [], sort: [], limit: 9, related: false } as const;
  const set = (key: string, value: unknown, nota: string): StepSpec => [
    "Cambiar",
    "collection",
    {
      collection: "pedido",
      action: "update",
      target: "matching",
      where: [{ field: "nota", op: "is", value: nota }],
      fields: [{ field: key, value }],
      permission: "yes",
    },
  ];

  it("D-100: a hidden field is not in its rows, and a step that names it fails, never matching everything", async () => {
    const s = store();
    const a = on(s, START, FIND, COPY);
    part(s, a.id, { field: field(s, "importe") }, "none");
    const rows = await as(s, a.id).find(ask);
    expect(rows.map((r) => Object.keys(r.json).includes("importe"))).toEqual([false, false]);
    expect((await run(s, a)).run.state).toBe("done");
    expect(names(s).sort()).toEqual(["Ana Ejemplo", "primero", "segundo"]);
    const of = async (step: StepSpec, then: StepSpec[] = []) => {
      const b = on(s, START, step, ...then);
      part(s, b.id, { field: field(s, "importe") }, "none");
      return why(await run(s, b));
    };
    const find = (more: object): StepSpec => [
      "Buscar",
      "collection",
      { collection: "pedido", action: "find", ...more },
    ];
    expect(await of(find({ where: [{ field: "importe", op: "gt", value: 20 }] }))).toBe(
      "permission.denied",
    );
    expect(await of(find({ sort: [{ field: "importe", direction: "desc" }] }))).toBe(
      "permission.denied",
    );
    const add = (measure: string, more: object): StepSpec => [
      "Sumar",
      "collection",
      { collection: "pedido", action: "aggregate", measure, ...more },
    ];
    expect(await of(add("sum", { field: "importe" }))).toBe("permission.denied");
    expect(await of(add("count", { groupBy: "importe" }))).toBe("permission.denied");
    expect(await of(set("importe", 1, "primero"))).toBe("permission.denied");
    // Cited by a later step, it is a field that is not there: nothing is made with it.
    const [name, type, params] = COPY;
    const cites: StepSpec = [
      name,
      type,
      { ...params, fields: [{ field: "nombre", value: cite("$json.importe") }] },
    ];
    await of(FIND, [cites]);
    expect(names(s).filter((n) => /12|30/.test(String(n)))).toEqual([]);
  });

  it("D-100: hidden records are not found, counted, nor changed; each other one is", async () => {
    const s = store();
    const a = on(s, START, FIND);
    part(s, a.id, big(s), "none");
    const port = as(s, a.id);
    expect((await port.find(ask)).map((r) => r.json.nota)).toEqual(["primero"]);
    const total = { ...ask, measure: "sum", field: "importe", groupBy: undefined };
    expect(JSON.stringify(await port.aggregate(total as never))).not.toMatch(/30|42/);
    const both = on(s, START, set("nota", "cambiado", "segundo"));
    part(s, both.id, big(s), "none");
    expect((await run(s, both)).run.state).toBe("done");
    expect(notes(s)).toEqual(expect.arrayContaining(["primero", "segundo"]));
    // Nor made one of them: it would write where it may not.
    const up = on(s, START, set("importe", 99, "primero"));
    part(s, up.id, big(s), "none");
    expect(why(await run(s, up))).toBe("permission.denied");
    const one = on(s, START, set("nota", "tocado", "primero"));
    part(s, one.id, big(s), "none");
    expect((await run(s, one)).run.state).toBe("done");
    expect([...notes(s)].sort()).toEqual(["segundo", "tocado"]);
  });

  it("D-100: a part at «propone» asks in the Bandeja, at «lee» it refuses, and the rest of the row is written", async () => {
    const s = store();
    const to = (key: string, value: unknown, level: "read" | "propose") => {
      const a = on(s, START, set(key, value, "primero"));
      part(s, a.id, { field: field(s, "importe") }, level);
      return run(s, a);
    };
    const waits = () => s.journal.proposals("pending").length;
    expect(why(await to("importe", 1, "read"))).toBe("permission.denied");
    expect(waits()).toBe(0);
    await to("importe", 1, "propose");
    expect(waits()).toBe(1);
    expect(s.list(PEDIDO).map((e) => e.entity.values[field(s, "importe")])).toContain(12);
    expect((await to("nota", "escrito", "read")).run.state).toBe("done");
    expect(notes(s)).toContain("escrito");
  });

  it("D-100: one it calls keeps to the parts of who calls it, and a copy has the same", async () => {
    const s = store();
    const inner = on(
      s,
      ["Inicio", "manual", { startFrom: ["automation"], fields: [] }],
      FIND,
      COPY,
      ["Devolver", "return", {}],
    );
    const outer = on(
      s,
      ["Empieza", "manual", { fields: [] }],
      ["Llamar", "call", { automation: inner.id, fields: [] }],
    );
    part(s, outer.id, big(s), "none");
    await run(s, outer, {}, "Empieza");
    expect(names(s).sort()).toEqual(["Ana Ejemplo", "primero"]);
    const hand = { device: "d_portatil", now: Date.now() };
    const copy = ok(duplicateAutomation(s, outer.id, "Otra", hand)).id;
    expect(s.access.limits([`automation:${copy}`], PEDIDO)?.hidesRows).toBe(true);
  });

  it("D-100: a change of what is hidden starts nothing, nor says what it held when it was", async () => {
    const s = store();
    const watch = (more: object) =>
      on(
        s,
        ["Cambia", "change", { collection: "pedido", on: ["created", "updated"], ...more }],
        [
          "Guardar",
          "collection",
          {
            collection: "cliente",
            action: "create",
            fields: [{ field: "nombre", value: cite("$json.nota") }],
            permission: "yes",
          },
        ],
      );
    const rows = watch({});
    part(s, rows.id, big(s), "none");
    const fields = watch({});
    part(s, fields.id, { field: field(s, "importe") }, "none");
    const filtered = watch({ where: [{ field: "importe", op: "gt", value: 0 }] });
    part(s, filtered.id, { field: field(s, "importe") }, "none");
    const by = { actor: "user" as const, device: "d_portatil" };
    const write = (key: string, value: unknown) => ({ [field(s, key)]: { value, label: HIS } });
    const [uno, dos] = ["primero", "segundo"].map(
      (n) => s.list(PEDIDO).find((e) => e.entity.values[field(s, "nota")] === n)?.entity.id,
    ) as [string, string];
    const pass = async () => {
      for (let i = 0; i < 15; i++) {
        vi.setSystemTime(Date.now() + 1_000);
        for (const going of lookAtChanges(s, { now: Date.now(), zone: ZONE })) await going;
        await settled(s);
      }
    };
    const counts = () => [rows, fields, filtered].map((a) => ok(runsOf(s, a.id, {})).runs.length);
    await pass();
    expect(counts()).toEqual([0, 0, 0]);
    // The hidden row, and only the hidden field of the other one.
    s.update(dos, write("nota", "otro secreto"), by);
    await pass();
    expect(counts()).toEqual([0, 1, 0]);
    s.update(uno, write("importe", 13), by);
    await pass();
    expect(counts()).toEqual([1, 1, 0]);
    // One that is hidden no longer: it is heard, and what it held then is not in its row.
    s.update(dos, write("importe", 5), by);
    await pass();
    const last = ok(runsOf(s, rows.id, {})).runs[0]?.id as string;
    expect(counts()[0]).toBe(2);
    expect(JSON.stringify(runView(s, rows.id, last))).not.toMatch(/\b30\b/);
  });
});

describe("the automations in Privacidad", () => {
  it("DT-21: a run started again, or a mail tried, gives it no row of a collection he has closed to it since", async () => {
    const s = store();
    const a = on(
      s,
      ["Cambia", "change", { collection: "pedido", on: ["created"] }],
      [
        "Guardar",
        "collection",
        {
          collection: "cliente",
          action: "create",
          fields: [{ field: "nombre", value: cite("$json.nota") }],
          permission: "yes",
        },
      ],
    );
    const nota = s.schema().types[PEDIDO]?.fields.find((f) => f.key === "nota")?.id as string;
    const look = async () => {
      vi.setSystemTime(Date.now() + 1_000);
      for (const going of lookAtChanges(s, { now: Date.now(), zone: ZONE })) await going;
      await settled(s);
    };
    await look();
    s.create(
      PEDIDO,
      { [nota]: { value: "secreto", label: HIS } },
      { actor: "user", device: "d_portatil" },
    );
    for (let i = 0; i < 15; i++) await look();
    expect(names(s)).toEqual(["Ana Ejemplo", "secreto"]);
    const first = ok(runsOf(s, a.id, {})).runs[0]?.id as string;
    let_(s, a.id, "know");
    const hand = { device: "d_portatil", now: Date.now(), trust: "personal" as const, zone: ZONE };
    expect(await retryRun(s, a.id, first, {}, hand)).toEqual({ refused: "no-row" });
    expect(names(s)).toHaveLength(2);
    let_(s, a.id, "read");
    expect(await retryRun(s, a.id, first, {}, hand)).toMatchObject({ was: 1 });
    await settled(s);
    expect(names(s)).toHaveLength(3);
  });

  it("DT-21: a copy of one he limited is held to the same", async () => {
    const s = store();
    const a = on(s, START, CREATE("nuevo"));
    let_(s, a.id, "read");
    const hand = { device: "d_portatil", now: Date.now() };
    const copy = ok(duplicateAutomation(s, a.id, "Otra", hand)).id;
    expect(s.access.granted([`automation:${copy}`], PEDIDO)).toBe("read");
    expect(s.access.granted([`automation:${copy}`], CLIENTE)).toBe("admin");
  });

  it("DT-20: what starts it by a mail, what «Incluir relacionadas» brings and what its page shows are in the list too", () => {
    const s = openUserStore(join(files.dir, "declared.db"), { now: () => Date.now() });
    const fields = { nota: "text", dia: { type: "relation", to: "diario" } } as const;
    seed(
      s,
      [
        { key: "diario", name: "Diario", folder: "diario/" },
        { key: "correo", name: "Correos", folder: "correos/" },
        { key: "pedido", name: "Pedido", folder: "pedidos/", fields },
        { key: "cliente", name: "Cliente", folder: "clientes/" },
      ],
      {},
    );
    ensureSystemTypes(s);
    const by = (id: string) =>
      (accessList(s, { devices: null, mailType: typeId("correo") }) ?? [])
        .filter((t) => t.actors.some((a) => a.actor === `automation:${id}` && a.most === "read"))
        .map((t) => t.id)
        .sort();
    const mail = made(s, [["Llega", "boni.mail", {}]]);
    expect(by(mail.id)).toEqual([typeId("correo")]);
    const find = { collection: "pedido", action: "find" };
    const related = (on: boolean) =>
      made(s, [START, ["Buscar", "collection", { ...find, ...(on ? { related: true } : {}) }]]).id;
    expect(by(related(false))).toEqual([PEDIDO]);
    expect(by(related(true))).toEqual([typeId("diario"), PEDIDO].sort());
    const page = createPage(s, { title: "Clientes" }, "d_portatil").id;
    const count = { id: "b_n", type: "number", title: "Clientes", collection: CLIENTE };
    updatePage(
      s,
      page,
      { spec: { version: 1, blocks: [{ ...count, measure: "count", period: "month" }] } },
      "d_portatil",
    );
    const chat = (page_: string[]) =>
      made(s, [
        ["Mensaje", "boni.chat", { page, welcome: "Hola", buttons: [] }],
        ["Agente", "agent", { instructions: "Contesta", page: page_ }],
      ]).id;
    expect(by(chat(["figures"]))).toEqual([CLIENTE]);
    expect(by(chat(["value"]))).toEqual([]);
  });

  it("DT-22: an assistant is not told what uses a collection that does not exist for it", async () => {
    const s = store();
    const a = on(s, START, CREATE("nuevo"));
    const other = on(s, START, ["Avisar", "notify", { text: "hola", mode: "perRow" }]);
    await run(s, a);
    const told = () => {
      const c = { store: s, as: ["mcp:lector"], registry: null, mailType: CLIENTE } as never;
      const { automations } = describeAutomations(c);
      const doc = (id: string) => automations.find((x) => x.id === id)?.automation !== undefined;
      return [doc(a.id), doc(other.id), JSON.stringify(runsForMcp(c, {})).includes("pedido")];
    };
    expect(told()).toEqual([true, true, true]);
    s.access.setGrant("mcp:lector", PEDIDO, "none", "t");
    expect(told()).toEqual([false, true, false]);
    // Knowing that it exists is not knowing how many rows were written in it.
    s.access.setGrant("mcp:lector", PEDIDO, "know", "t");
    expect(told()).toEqual([true, true, false]);
  });

  it("D-171: an assistant is not told in which situations a call rings, nor changes it", () => {
    SITUATIONS.on = true;
    try {
      const s = store();
      const me = { id: "d_movil", name: "móvil", trust: "personal" as const };
      const { id: his } = addSituation(s, me, { name: "En clase", hand: true }) as { id: string };
      const params = { question: "¿Sigo?", answer: "yesNo", via: ["inbox", "call"] };
      const a = on(s, START, ["Preguntar", "ask", { ...params, callDuring: [his] }]);
      const doc = publishedOf(s, a.id)?.automation as Automation;
      expect(JSON.stringify(doc)).toContain(his);
      const c = { store: s, as: [], registry: ACTIONS, mailType: CLIENTE } as never;
      const told = JSON.stringify(describeAutomations(c));
      expect(told).toContain("¿Sigo?");
      expect(told).not.toContain("callDuring");
      expect(told).not.toContain(his);
      const during = (id: string | null, more: object = {}) => {
        const steps = doc.steps.map((x) =>
          x.type === "ask" ? { ...x, params: { ...params, ...more } } : x,
        );
        const p = proposalDoc(s, ACTIONS, { id, automation: { ...doc, steps } });
        if (!p.ok) throw new Error(p.problems.join());
        return p.automation.steps.find((x) => x.type === "ask")?.params.callDuring;
      };
      expect(during(a.id)).toEqual([his]);
      expect(during(a.id, { callDuring: [] })).toEqual([his]);
      expect(during(null, { callDuring: [his] })).toBeUndefined();
      expect(during(a.id, { via: ["inbox"] })).toBeUndefined();
      // Deleted meanwhile, what else it proposes is not refused for it.
      removeSituation(s, his);
      expect(during(a.id)).toEqual([his]);
    } finally {
      SITUATIONS.on = false;
    }
  });

  it("DT-20: each collection lists those that use it, with the most each one does there and what he may choose", () => {
    const s = store();
    const reads = on(s, START, FIND, COPY);
    const asks = on(s, START, CREATE("x", "ask"));
    const code = made(s, [
      START,
      ["Código", "code", {}, { connections: [newConnection("cliente")] }],
    ]);
    const of = (type: string) =>
      new Map(
        accessList(s, { devices: null, mailType: null })
          .find((t) => t.id === type)
          ?.actors.map((a) => [a.actor.replace("automation:", ""), a]),
      );
    expect(of(PEDIDO).get(reads.id)).toMatchObject({ most: "read", options: ["none"], set: null });
    expect(of(CLIENTE).get(reads.id)).toMatchObject({
      kind: "automation",
      most: "write",
      level: "write",
      options: ["none", "read", "propose"],
    });
    expect(of(PEDIDO).get(asks.id)).toMatchObject({ most: "propose", options: ["none", "read"] });
    expect(of(CLIENTE).has(asks.id)).toBe(false);
    // One not published yet, by its draft.
    expect(of(CLIENTE).has(code.id)).toBe(true);
    // Limited here, it stays in the list when it stops using the collection.
    let_(s, reads.id, "none");
    reads.edit([START]);
    ok(reads.publish());
    expect(of(PEDIDO).get(reads.id)).toMatchObject({ set: "none", level: "none" });
    expect(of(CLIENTE).has(reads.id)).toBe(false);
  });
});
