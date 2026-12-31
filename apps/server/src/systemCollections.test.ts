import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { label, type TypeDef } from "@boni/entities";
import { type OpMeta, openUserStore, type UserStore } from "@boni/store";
import { runRowTarget, SYS } from "@boni/views";
import { afterAll, describe, expect, it, vi } from "vitest";
import { AUTO_AREA } from "./autoAccept.ts";
import { CREATE, folder, made, ok, ran, START, ZONE } from "./automations/run.test-util.ts";
import { setDeleted } from "./automations/service.ts";
import { createRow, listTypes } from "./data.ts";
import { typeId } from "./seed.test-util.ts";
import { systemCollections, whoName } from "./systemCollections.ts";
import { SYS_DATA, SYS_FLOWS_ID, SYSTEM_COLLECTIONS } from "./systemIds.ts";

/**
 * Boni's own records (calls to models, its activity, its runs) are dated by the account's day, as the blocks take
 * «today»: a call in the first minutes of a month counts in that month. Invented calls only.
 */
describe("Boni's own records", () => {
  it("date a call at 00:30 in Madrid on the 1st on the 1st, not on the 31st (UTC)", () => {
    const store = openUserStore(":memory:");
    const at = Date.UTC(2026, 9, 31, 23, 30); // 00:30 on 1 November in Madrid.
    store.journal.startRun({
      id: "r_ejemplo",
      turn: null,
      origin: "other",
      device: "portatil-ejemplo",
      started: at,
    });
    store.journal.finishRun("r_ejemplo", "done", null, at);
    store.journal.modelCall({
      run: "r_ejemplo",
      role: "planner",
      provider: "openrouter",
      model: "ejemplo/modelo-de-prueba",
      promptHash: "h",
      request: {},
      response: {},
      usage: { input: 100, output: 20, cost: 1 },
      at,
    });
    const day = (type: string, tz: string) =>
      systemCollections(store, { now: at + 60_000, usdToEur: 0.9, tz }).rows(type)[0]?.values
        .f_fecha;
    expect(day("t_sys_llamadas", "Europe/Madrid")).toBe("2026-11-01");
    // A run says its hour too, and its reader the day it falls on (problem 451).
    expect(day("t_sys_runs", "Europe/Madrid")).toBe("2026-10-31T23:30:00.000Z");
    expect(day("t_sys_llamadas", "UTC")).toBe("2026-10-31");
    store.close();
  });

  it("problem 299 · every state of a run has its name from the start, never the journal's word", () => {
    const store = openUserStore(":memory:");
    const at = Date.UTC(2026, 10, 3, 12);
    const read = () => systemCollections(store, { now: at + 60_000, usdToEur: 0.9, tz: "UTC" });
    const names = () => {
      const options = read().types.t_sys_runs?.fields.find((f) => f.id === "f_estado")?.options;
      return new Map(options?.map((o) => [o.id, o.name]));
    };
    const before = names();
    const states = ["done", "stopped:P12-steps", "proposed", "waiting", "running", "otra-cosa"];
    for (const [i, status] of states.entries()) {
      store.journal.startRun({
        id: `r_${i}`,
        turn: null,
        origin: "other",
        device: null,
        started: at + i,
      });
      if (status !== "running") store.journal.finishRun(`r_${i}`, status, null, at + i);
    }
    const ids = read()
      .rows("t_sys_runs")
      .map((r) => String(r.values.f_estado));
    expect(ids.map((x) => names().get(x))).toEqual([
      "Hecha",
      "Parada",
      "Propuesta",
      "Esperando",
      "En marcha",
      "Otra",
    ]);
    // An app that read the options before those runs knows all of them but the last.
    expect(ids.filter((x) => !before.has(x))).toHaveLength(1);
    store.close();
  });

  it("are counted without being made, and made again only when something new is recorded (task 43)", () => {
    const store = openUserStore(":memory:");
    const at = Date.UTC(2026, 10, 3, 12);
    store.journal.startRun({
      id: "r_ejemplo",
      turn: null,
      origin: "background",
      device: null,
      started: at,
    });
    store.journal.finishRun("r_ejemplo", "done", null, at + 1000);
    const read = (when: number) =>
      store.audit.record({
        at: when,
        by: "mcp:claude-ejemplo",
        tool: "entities.search",
        target: { type: "t_ejemplo" },
        decision: "allow",
        result: { rows: 1 },
        seen: [
          {
            entity: "e_ejemplo",
            type: "t_ejemplo",
            version: 1,
            fields: [],
            shapes: [],
            body: "shape",
            files: [],
          },
        ],
      });
    read(at + 2000);
    const o = { now: at + 60_000, usdToEur: 0.9, tz: "UTC" };
    const sys = systemCollections(store, o);
    let made = 0;
    const types = listTypes(store, {
      ...sys,
      rows: (t) => {
        made++;
        return sys.rows(t);
      },
    });
    expect(made).toBe(0);
    // «Mis datos» and «Automatizaciones» are made apart, over these (myData.test.ts, automationsCollection.test.ts).
    for (const id of SYSTEM_COLLECTIONS.filter((x) => x !== SYS_DATA && x !== SYS_FLOWS_ID))
      expect(types.find((t) => t.id === id)?.count).toBe(sys.rows(id).length);
    expect(sys.rows("t_sys_runs")).toHaveLength(1);
    // Minutes later with nothing new: the same; a new read recorded: made again.
    expect(systemCollections(store, { ...o, now: o.now + 4 * 60_000 })).toBe(sys);
    read(o.now + 4 * 60_000);
    expect(systemCollections(store, { ...o, now: o.now + 4 * 60_000 + 1 })).not.toBe(sys);
    store.close();
  });

  it("keep the activity as a running sum: once counted, only what was recorded since is (task 43)", () => {
    const store = openUserStore(":memory:");
    const at = Date.UTC(2026, 10, 3, 12);
    const read = (when: number, n: number) =>
      store.audit.record({
        at: when,
        by: "mcp:claude-ejemplo",
        tool: "entities.search",
        target: { type: "t_ejemplo" },
        decision: "allow",
        result: { rows: n },
        seen: Array.from({ length: n }, (_, i) => ({
          entity: `e_${when}_${i}`,
          type: "t_ejemplo",
          version: 1,
          fields: [],
          shapes: [],
          body: "shape" as const,
          files: [],
        })),
      });
    read(at - 3 * 86_400_000, 2);
    read(at - 1000, 3);
    const o = { now: at, usdToEur: 0.9, tz: "Europe/Madrid" };
    const activity = (now: number) =>
      systemCollections(store, { ...o, now })
        .rows("t_sys_actividad")
        .map((r) => [r.values.f_fecha, r.values.f_filas]);
    expect(activity(at)).toEqual([
      ["2026-10-31", 2],
      ["2026-11-03", 3],
    ]);
    const since = vi.spyOn(store.audit, "activitySince");
    const last = store.audit.lastAction();
    read(at + 60_000, 4);
    expect(activity(at + 120_000)).toEqual([
      ["2026-10-31", 2],
      ["2026-11-03", 7],
    ]);
    // Only what came after the last one counted was asked for.
    expect(since.mock.calls[0]?.[0]).toBe(last);
    since.mockRestore();
    store.close();
  });
});

/** A store with a collection of books and a clock of its own, to write as its owner and as Boni. */
const AT = Date.UTC(2026, 10, 3, 12);
const OWNER = label("user", "personal", []);
function library(path = ":memory:"): UserStore {
  const store = openUserStore(path, { now: () => AT });
  store.applySchema(
    {
      op: "create_type",
      type: {
        id: "t_libro",
        key: "libro",
        name: "Libros",
        fields: [{ id: "f_titulo", key: "titulo", name: "Título", type: "text", label: OWNER }],
        titleField: "f_titulo",
        sensitivity: "personal",
        schemaVersion: 1,
        label: OWNER,
      },
    },
    { actor: "system" },
  );
  return store;
}
const book = (store: UserStore, title: string, meta: OpMeta) =>
  store.create("t_libro", { f_titulo: { value: title, label: OWNER } }, meta).entity.id;
const run = (store: UserStore, id: string, more: Record<string, unknown> = {}, status = "done") => {
  store.journal.startRun({
    id,
    turn: null,
    origin: "background",
    device: null,
    started: AT,
    ...more,
  });
  store.journal.finishRun(id, status, null, AT + 3000);
};
const proposal = (store: UserStore, id: string, of: string, title: string, view = {}) =>
  store.journal.addProposal({
    id,
    run: of,
    tool: "entities.create",
    args: {},
    view: {
      rows: [
        { arg: "type", role: "type", value: "libro", detail: "Libros" },
        { arg: "values.titulo", value: title },
      ],
      ...view,
    },
    sources: [],
    created: AT,
  });
const ownOf = (store: UserStore) =>
  systemCollections(store, { now: AT + 60_000, usdToEur: 0.9, tz: "Europe/Madrid" });

describe("«Actividad»", () => {
  const rowsOf = (store: UserStore) =>
    ownOf(store)
      .rows(SYS.activity.id)
      .filter((r) => !String(r.values.f_titulo).endsWith("t_libro"))
      .map((r) => [r.values.f_titulo, r.values.f_filas, r.values.f_ia])
      .sort();

  it("problem 450 · says who changed what: a deletion is no change, what a person accepted is theirs, and a device nobody kept is «Tú»", () => {
    const store = library();
    const [a] = ["Uno", "Dos", "Tres"].map((x) =>
      book(store, x, { actor: "user", device: "portatil-ejemplo" }),
    );
    store.remove(a as string, { actor: "user" });
    run(store, "r_boni");
    const b = book(store, "De Boni", { actor: "agent", run: "r_boni" });
    store.remove(b, { actor: "agent", run: "r_boni" });
    expect(rowsOf(store)).toEqual([
      ["Boni · borró Libros", 1, 1],
      ["Boni · cambió Libros", 1, 1],
      ["Tú · borró Libros", 1, undefined],
      ["Tú · portatil-ejemplo · cambió Libros", 3, undefined],
    ]);
    // Accepted by a person: it leaves the agent's count, whether counted before or after the rest.
    run(store, "r_aceptada", { origin: "accepted" });
    book(store, "Aceptada", { actor: "agent", run: "r_aceptada" });
    expect(rowsOf(store)).toContainEqual(["Tú · cambió Libros", 1, undefined]);
    expect(rowsOf(store)).toContainEqual(["Boni · cambió Libros", 1, 1]);
    // What Boni accepted alone is Boni's.
    store.journal.addDecision({
      id: "d_solo",
      run: "r_solo",
      area: AUTO_AREA,
      cost: "A",
      p: 1,
      outcome: "do",
      detail: { run: "r_solo" },
      at: AT,
    });
    run(store, "r_solo", { origin: "accepted" });
    book(store, "Sola", { actor: "agent", run: "r_solo" });
    expect(rowsOf(store)).toContainEqual(["Boni · cambió Libros", 2, 2]);
    // Its count is that of its rows.
    const own = ownOf(store);
    expect(own.count(SYS.activity.id)).toBe(own.rows(SYS.activity.id).length);
    store.close();
  });

  it("«Lecturas de las IAs» has what an assistant or Boni read, and nothing of what a person did (task 392)", () => {
    const store = library();
    const id = book(store, "Uno", { actor: "user" });
    const type = "t_libro";
    for (const by of ["user:portatil", "user:portatil", "model:reader", "mcp:Asistente"])
      store.audit.record({
        at: AT,
        by,
        tool: "file.get",
        decision: "allow",
        seen: [
          { entity: id, type, version: 1, fields: ["f_titulo"], shapes: [], body: null, files: [] },
        ],
      });
    const read = ownOf(store)
      .rows(SYS.activity.id)
      .filter((r) => r.values[SYS.activity.what] === SYS.activity.read)
      .map((r) => [r.values.f_titulo, r.values.f_filas, r.values[SYS.activity.readByAi]])
      .sort();
    expect(read.map(([, n, ai]) => [n, ai])).toEqual([
      [1, 1],
      [1, 1],
      [2, undefined],
    ]);
    expect(read.at(-1)?.[0]).toBe("Tú · portatil · leyó Libros");
    store.close();
  });
});

describe("«Actividad» of the automations (task 312)", () => {
  const files = folder("actividad");
  afterAll(files.done);

  it("what one wrote is under its name, as published, and not «Tú»; an AI's changes stay counted", async () => {
    const s = files.store(() => Date.now());
    const pedido = typeId("pedido");
    const rows = () => {
      const own = systemCollections(s, { now: Date.now(), usdToEur: 0.9, tz: ZONE });
      const made = own.rows(SYS.activity.id);
      expect(own.count(SYS.activity.id)).toBe(made.length);
      const who = own.types[SYS.activity.id]?.fields.find((f) => f.id === SYS.activity.who);
      expect(new Set(made.map((r) => r.values[SYS.activity.who]))).toEqual(
        new Set(who?.options?.map((o) => o.id)),
      );
      return made
        .map((r) => [r.values.f_titulo, r.values.f_filas, r.values.f_ia])
        .filter(([t]) => !String(t).startsWith("Importación"))
        .sort();
    };
    const a = made(s, [START, CREATE("hecho")]);
    const { name } = s.journal.automationDraft(a.id) as { name: string };
    ok(a.publish());
    await ran(s, a.id, a.step("Inicio"));
    const type = s.schema().types[pedido];
    const its = [`Automatización · ${name} · cambió ${type?.name}`, 1, undefined];
    // Nothing of his: neither a row nor «Tú» to filter by.
    expect(rows()).toEqual([its]);
    const { id } = createRow(s, pedido, { [type?.titleField as string]: "Suya" }, "portatil");
    const his = [`Tú · portatil · cambió ${type?.name}`, 1, undefined];
    expect(rows()).toEqual([its, his]);
    // What its run did as Boni is an AI's change still, and what it deleted, a deletion.
    const run = s.recentOps(9).find((o) => o.run)?.run as string;
    s.remove(id, { actor: "agent", run });
    expect(rows()).toEqual([[`Automatización · ${name} · borró ${type?.name}`, 1, 1], its, his]);
    // Renamed and published, or deleted: by its name of now, and by the one it had.
    s.journal.publishAutomation(
      {
        id: a.id,
        doc: JSON.stringify({ name: "Cierre · del mes" }),
        hash: "h",
        at: Date.now(),
        device: null,
        by: "user",
        names: "{}",
      },
      2,
    );
    setDeleted(s, a.id, true);
    expect(rows()[1]?.[0]).toBe(`Automatización · Cierre · del mes · cambió ${type?.name}`);
    expect(whoName("automation:a_ya_no_esta", null)).toBe("Una automatización");
  });

  it("a record moved or deleted for good leaves the counts whole, counted since or from the start", async () => {
    const dir = mkdtempSync(join(tmpdir(), "boni-actividad-"));
    const path = join(dir, "user.db");
    const by = { actor: "user", device: "portatil" } as const;
    let s = library(path);
    s.applySchema(
      {
        op: "create_type",
        type: {
          ...(s.schema().types.t_libro as TypeDef),
          id: "t_otro",
          key: "otro",
          name: "Otros",
        },
      },
      { actor: "user" },
    );
    s.journal.createAutomation(
      { id: "a_1", by: "user", created: AT },
      { id: "a_1", name: "Cierre", trigger: null, doc: "{}", device: null, updated: AT },
    );
    s.journal.createAutomationRun({
      id: "r_auto",
      automation: "a_1",
      version: 1,
      test: false,
      state: "running",
      trigger: "t",
      fields: "{}",
      startedBy: "user",
      device: "portatil",
      retryOf: null,
      at: AT,
      started: AT,
      doc: null,
    });
    const [moved, purged] = ["Una", "Dos"].map((x) => book(s, x, { ...by, run: "r_auto" }));
    const counts = () =>
      ownOf(s)
        .rows(SYS.activity.id)
        .map((r) => [r.values.f_titulo, r.values.f_filas])
        .sort();
    const its = ["Automatización · Cierre · cambió Libros", 2];
    expect(counts()).toEqual([its]);
    s.remove(purged as string, by);
    s.purge([purged as string], by);
    const whole = counts();
    expect(whole).toContainEqual(its);
    // From the start, what it wrote in the one that is gone is its own still.
    s.close();
    s = openUserStore(path, { now: () => AT });
    expect(counts()).toContainEqual(its);
    // He moves the other: from the start its changes are found where it is now, and none is made up nor lost.
    s.retype(moved as string, "t_otro", by);
    const total = (l: unknown[][]) => l.reduce((n, [, x]) => n + Number(x), 0);
    const before = total(counts());
    s.close();
    s = openUserStore(path, { now: () => AT });
    const after = counts();
    expect(after.every(([, n]) => Number(n) > 0)).toBe(true);
    expect(total(after)).toBe(before);
    s.close();
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("«Ejecuciones»", () => {
  const seen = (store: UserStore) => {
    const own = ownOf(store);
    const names = new Map(
      own.types[SYS.runs.id]?.fields
        .find((f) => f.id === "f_estado")
        ?.options?.map((x) => [x.id, x.name]),
    );
    return Object.fromEntries(
      own
        .rows(SYS.runs.id)
        .map((r) => [r.id, [r.values.f_titulo, names.get(String(r.values.f_estado))]]),
    );
  };

  it("problem 451 · a run is named by what it was about, and opens it", () => {
    const store = library();
    run(store, "r_vacia");
    run(store, "r_propuso");
    proposal(store, "p1", "r_propuso", "Libro propuesto");
    run(store, "r_si", { origin: "accepted", proposal: "p1" });
    run(store, "r_pide", { origin: "automation" });
    proposal(store, "p2", "r_pide", "Otro", {
      run: { automation: "a_ejemplo", run: "x_1", name: "Pedir libros" },
    });
    const got = seen(store);
    expect(got).toEqual({
      sys_run_r_vacia: ["Segundo plano", "Hecha"],
      sys_run_r_propuso: ["Propuesta: Libro propuesto", "Hecha"],
      sys_run_r_si: ["Propuesta aceptada: Libro propuesto", "Hecha"],
      "sys_autorun_a_ejemplo.x_1": ["Pedir libros", "Hecha"],
    });
    expect(Object.keys(got).map(runRowTarget)).toContainEqual({ run: "r_vacia" });
    expect(runRowTarget("sys_autorun_a_ejemplo.x_1")).toEqual({
      automation: "a_ejemplo",
      run: "x_1",
    });
    store.close();
  });

  it("problem 451 · one that failed says so, apart from one its owner or a limit stopped, and one undone whole says that", () => {
    const store = library();
    run(store, "r_falla", {}, "stopped:plan-invalid");
    run(store, "r_limite", {}, "stopped:P12-steps");
    run(store, "r_parada", {}, "stopped:stopped-by-owner");
    run(store, "r_deshecha");
    book(store, "Uno", { actor: "agent", run: "r_deshecha" });
    run(store, "r_media");
    book(store, "Dos", { actor: "agent", run: "r_media" });
    book(store, "Tres", { actor: "agent", run: "r_media" });
    const last = store.version();
    expect(seen(store).sys_run_r_deshecha?.[1]).toBe("Hecha");
    store.undoRun("r_deshecha", { actor: "user" });
    store.undo(last, { actor: "user" });
    expect(Object.fromEntries(Object.entries(seen(store)).map(([id, x]) => [id, x[1]]))).toEqual({
      sys_run_r_falla: "Falló",
      sys_run_r_limite: "Parada",
      sys_run_r_parada: "Parada",
      sys_run_r_deshecha: "Deshecha",
      sys_run_r_media: "Hecha",
    });
    store.close();
  });
});

describe("«Llamadas a modelos»", () => {
  it("problem 339 · a call that gave no answer is there, said to have failed; one charged all the same is once", () => {
    const store = library();
    run(store, "r_1");
    const call = (at: number) =>
      store.journal.modelCall({
        run: "r_1",
        role: "reader",
        provider: "openrouter",
        model: "ejemplo/modelo",
        promptHash: "h",
        request: {},
        response: {},
        usage: { input: 10, output: 5, cost: 0.1 },
        at,
      });
    call(AT);
    const charged = call(AT + 1000);
    const failed = (at: number, n: number | null) =>
      store.audit.record({
        at,
        by: "model:reader:openrouter",
        tool: "model.reader",
        decision: "allow",
        call: n,
        result: { error: "timeout" },
      });
    failed(AT + 1000, charged);
    failed(AT + 2000, null);
    const own = ownOf(store);
    const def = own.types[SYS.calls.id];
    const names = new Map(
      def?.fields.flatMap((f) => (f.options ?? []).map((o) => [o.id, o.name] as const)),
    );
    const rows = own.rows(SYS.calls.id);
    expect(
      rows.map((r) => [
        names.get(String(r.values[SYS.calls.status])),
        names.get(String(r.values[SYS.calls.provider])),
        r.values.f_coste !== undefined,
      ]),
    ).toEqual([
      ["Hecha", "openrouter", true],
      ["Falló", "openrouter", true],
      ["Falló", "openrouter", false],
    ]);
    expect(own.count(SYS.calls.id)).toBe(3);
    store.close();
  });
});
