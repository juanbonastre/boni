/**
 * What a change of his data starts, on the server (docs/automatizaciones.md §5.9, phase F18: AU-113, AU-117, AU-185),
 * over a real store with invented rows: what counts, the limits of a chain and of a flood, and a restart.
 */
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { CHANGE_LIMITS, CHANGE_ON } from "@boni/automations";
import type { Row } from "@boni/calendar";
import { label, newId, type Value } from "@boni/entities";
import { measure, TIMED, under } from "@boni/pace";
import { type OpMeta, openUserStore, SERVER_DEVICE, type UserStore } from "@boni/store";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { automationsCollection } from "../automationsCollection.ts";
import { boniMap } from "../boniMap.ts";
import { StoreCalendar, windowsOf } from "../calendarStore.ts";
import { dropRow, makeRow, offerRow } from "../offlineWrites.ts";
import { seed, typeId } from "../seed.test-util.ts";
import { type UndoByAnswer, undoBy } from "../undoBy.ts";
import { LOOK, lookAtChanges } from "./changes.ts";
import { publishView, setEnabled } from "./publish.ts";
import {
  cite,
  folder,
  HOUR,
  held,
  made,
  NOW,
  OWNER,
  ok,
  type StepSpec,
  ZONE,
} from "./run.test-util.ts";
import {
  interruptRuns,
  type RunSummary,
  retryRun,
  runsOf,
  runView,
  settled,
  startRun,
  undoAutomationRun,
} from "./runs.ts";
import { testAutomation } from "./service.ts";
import { linksOf } from "./starts.ts";

const files = folder("changes");
afterAll(() => files.done());
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: NOW }));
afterEach(() => void vi.useRealTimers());

const GASTO = typeId("gasto");
const TAREA = typeId("tarea");
const PAPEL = typeId("papel");
const HIS = label("user", "personal", [{ kind: "user-edit", id: "device:d_portatil" }]);
const HAND: OpMeta = { actor: "user", device: "d_portatil" };

let n = 0;
/** A store with expenses, tasks and papers, and none of them yet. */
function store(): UserStore {
  const s = openUserStore(join(files.dir, `c${++n}.db`), { now: () => Date.now() });
  seed(
    s,
    [
      {
        key: "gasto",
        name: "Gasto",
        folder: "gastos/",
        fields: { concepto: "text", importe: "number", revisado: "checkbox" },
      },
      {
        key: "tarea",
        name: "Tarea",
        folder: "tareas/",
        fields: { que: "text", dia: "date", hecha: "checkbox", repite: "checkbox" },
      },
      { key: "papel", name: "Papel", folder: "papeles/", fields: { nota: "text", doc: "file" } },
    ],
    {},
  );
  vi.setSystemTime(Date.now() + 1_000);
  return s;
}
const idOf = (s: UserStore, type: string, key: string) =>
  s.schema().types[type]?.fields.find((f) => f.key === key)?.id as string;
const writes = (s: UserStore, type: string, values: Record<string, Value>) =>
  Object.fromEntries(
    Object.entries(values).map(([k, value]) => [idOf(s, type, k), { value, label: HIS }]),
  );
const add = (s: UserStore, type: string, values: Record<string, Value>, meta = HAND) =>
  s.create(type, writes(s, type, values), meta).entity.id;
const set = (s: UserStore, id: string, values: Record<string, Value>, meta = HAND) => {
  s.update(id, writes(s, s.get(id)?.entity.type as string, values), meta);
  return s.version();
};
const rows = (s: UserStore, type: string, key: string) =>
  s.list(type).map((e) => e.entity.values[idOf(s, type, key)] ?? null);

/** Lets the time pass, a look every second as the server's, each run ended before the next look. */
async function pass(s: UserStore, seconds: number) {
  for (let i = 0; i < seconds; i++) {
    vi.setSystemTime(Date.now() + 1_000);
    for (const going of lookAtChanges(s, { now: Date.now(), zone: ZONE })) await going;
    await settled(s);
  }
}
const runs = (s: UserStore, id: string): RunSummary[] => ok(runsOf(s, id, {})).runs;
const states = (s: UserStore, id: string) => runs(s, id).map((r) => r.state);
/** What the trigger of a run gave. */
const given = (s: UserStore, _: string, run: string, step: string) =>
  s.journal.automationRunRows(run, step, "main", 0, 1)[0] as {
    json: Record<string, unknown>;
    label: { integrity: string };
    fields?: Record<string, { label: { integrity: string } }>;
    origin?: object;
    path: { integrity: string } | null;
  };

const WHEN = (
  collection: string,
  on: readonly (typeof CHANGE_ON)[number][],
  more: Record<string, unknown> = {},
): StepSpec => ["Cambia", "change", { collection, on, ...more }];
const LARGE = { where: [{ field: "importe", op: "gt", value: 100 }] };
const TELL: StepSpec = ["Avisar", "notify", { text: cite("$json.concepto"), mode: "perRow" }];
const TELL_NOTE: StepSpec = ["Avisar", "notify", { text: cite("$json.nota"), mode: "perRow" }];
/** «Modificar filas» of the ones that arrive, with «Sí». */
const CHANGE = (
  field: string,
  value: unknown,
  collection = "gasto",
  name = "Cambiar",
): StepSpec => [
  name,
  "collection",
  {
    collection,
    action: "update",
    target: "incoming",
    fields: [{ field, value }],
    permission: "yes",
  },
];
const NEW = (collection: string, values: Record<string, unknown>, name = "Crear"): StepSpec => [
  name,
  "collection",
  {
    collection,
    action: "create",
    fields: Object.entries(values).map(([field, value]) => ({ field, value })),
    permission: "yes",
  },
];
/** «Eliminar filas» of the ones that arrive, with «Sí»; and «Llamar automatización». */
const DROP = (collection: string): StepSpec => [
  "Eliminar",
  "collection",
  { collection, action: "trash", permission: "yes" },
];
const CALL = (automation: string): StepSpec => ["Llamar", "call", { automation, fields: [] }];
function on(s: UserStore, ...steps: StepSpec[]) {
  const a = made(s, steps, { at: Date.now() });
  ok(a.publish(Date.now()));
  return a;
}

describe("what a change starts (AU-113)", () => {
  it("AU-113 · the criterion of task 88: one notice per expense over 100 €, whatever else is typed in it", async () => {
    const s = store();
    add(s, GASTO, { concepto: "de antes", importe: 900 });
    vi.setSystemTime(Date.now() + 1_000);
    const a = on(s, WHEN("gasto", ["created"], LARGE), TELL);
    const cena = add(s, GASTO, { concepto: "Cena" });
    await pass(s, 15);
    expect(runs(s, a.id)).toEqual([]);
    // Its amount comes later, and is put right after: it is still one new expense.
    set(s, cena, { importe: 120 });
    await pass(s, 12);
    set(s, cena, { importe: 130, concepto: "Cena de equipo" });
    add(s, GASTO, { concepto: "Pan", importe: 2 });
    add(s, GASTO, { concepto: "Vuelo", importe: 300 });
    await pass(s, 90);
    expect(states(s, a.id)).toEqual(["done", "done"]);
    const told = runs(s, a.id).map((r) => given(s, a.id, r.id, a.step("Cambia")).json);
    expect(told.map((r) => [r.concepto, r.importe, r._change]).sort()).toEqual([
      ["Cena", 120, "created"],
      ["Vuelo", 300, "created"],
    ]);
    expect(runs(s, a.id)[0]).toMatchObject({
      startedBy: "change",
      change: { what: "created", collection: "gasto", name: "Gasto" },
    });
  });

  it("AU-113 · the criterion of task 88: a repeated task marked done makes the next one, once, and «Deshacer lo que hizo» takes it back", async () => {
    const s = store();
    const a = on(
      s,
      WHEN("tarea", ["updated"], {
        fields: [{ field: "hecha" }],
        where: [
          { field: "hecha", op: "checked" },
          { field: "repite", op: "checked" },
        ],
      }),
      [
        "Siguiente",
        "date",
        { action: "add", date: cite("$json.dia"), amount: 7, unit: "days", to: "dia" },
      ],
      NEW("tarea", { que: cite("$json.que"), dia: cite("$json.dia"), repite: true }),
    );
    const id = add(s, TAREA, { que: "Regar", dia: "2026-11-17", repite: true });
    add(s, TAREA, { que: "Una vez", dia: "2026-11-17" });
    await pass(s, 20);
    set(s, id, { hecha: true });
    await pass(s, 60);
    expect(states(s, a.id)).toEqual(["done"]);
    expect(rows(s, TAREA, "dia").sort()).toEqual(["2026-11-17", "2026-11-17", "2026-11-24"]);
    const [r] = runs(s, a.id);
    // It tells him what it saved, as anything that starts alone (AU-102).
    expect(r?.notice).toMatchObject({
      kind: "wrote",
      text: "Revisar pedidos creó 1 fila en Tarea.",
    });
    ok(undoAutomationRun(s, a.id, r?.id as string, OWNER));
    await pass(s, 60);
    expect(rows(s, TAREA, "que").sort()).toEqual(["Regar", "Una vez"]);
    expect(states(s, a.id)).toEqual(["done"]);
  });

  it("AU-113 · gives the row with what it held before, which a later step changes with no search, and hears only the fields it names", async () => {
    const s = store();
    const id = add(s, GASTO, { concepto: "Luz", importe: 40 });
    vi.setSystemTime(Date.now() + 1_000);
    const a = on(
      s,
      WHEN("gasto", ["updated"], { fields: [{ field: "importe" }] }),
      CHANGE("concepto", { expr: "{{ $json.concepto }}: antes {{ $json._before_importe }}" }),
    );
    set(s, id, { concepto: "Luz de mayo" });
    await pass(s, 10);
    expect(runs(s, a.id)).toEqual([]);
    // Two changes in a row are one, against what there was before the first.
    set(s, id, { importe: 45 });
    await pass(s, 1);
    set(s, id, { importe: 50 });
    await pass(s, 20);
    expect(states(s, a.id)).toEqual(["done"]);
    const row = given(s, a.id, runs(s, a.id)[0]?.id as string, a.step("Cambia"));
    expect(row.json).toMatchObject({ _change: "updated", importe: 50, _before_importe: 40 });
    expect(row.json).not.toHaveProperty("_before_concepto");
    expect(row.origin).toMatchObject({ collection: "gasto", id });
    expect(rows(s, GASTO, "concepto")).toEqual(["Luz de mayo: antes 40"]);
  });

  it("AU-113 · hears what goes to the trash, with its values and no row to change", async () => {
    const s = store();
    const id = add(s, GASTO, { concepto: "Repetido", importe: 10 });
    vi.setSystemTime(Date.now() + 1_000);
    const a = on(s, WHEN("gasto", ["trashed"]), TELL);
    s.remove(id, HAND);
    await pass(s, 10);
    const row = given(s, a.id, runs(s, a.id)[0]?.id as string, a.step("Cambia"));
    expect(row.json).toMatchObject({ _change: "trashed", concepto: "Repetido" });
    expect(row.origin).toBeUndefined();
  });

  it("AU-113 · starts nothing: an undo, a redo, an import, a connector, a move, a return from the trash, what is taken back at once, or the text of a note", async () => {
    const s = store();
    const id = add(s, GASTO, { concepto: "Gas", importe: 10 });
    const gone = add(s, GASTO, { concepto: "Borrado", importe: 10 });
    s.remove(gone, HAND);
    vi.setSystemTime(Date.now() + 1_000);
    const a = on(s, WHEN("gasto", CHANGE_ON), TELL);
    const heard = async (what: string) => {
      await pass(s, 30);
      expect(states(s, a.id), what).toEqual([]);
    };
    for (const actor of ["import", "connector", "system"] as const) {
      add(s, GASTO, { concepto: actor, importe: 500 }, { actor });
      set(s, id, { importe: 11 }, { actor });
    }
    await heard("others");
    s.restore(gone, HAND);
    s.retype(
      add(s, TAREA, { que: "Se muda" }),
      GASTO,
      HAND,
      writes(s, GASTO, { concepto: "Mudado" }),
    );
    await heard("a move and a return");
    // Marked and unmarked, or done and undone, before the server looks at it for good.
    set(s, id, { revisado: true });
    await pass(s, 1);
    set(s, id, { revisado: false });
    s.undo(set(s, id, { importe: 77 }), HAND);
    const brief = add(s, GASTO, { concepto: "Me equivoqué", importe: 1 });
    await pass(s, 2);
    s.remove(brief, HAND);
    await heard("taken back");
    s.update(id, { $body: { value: "Un texto largo", label: HIS } }, HAND);
    await heard("its text");
    // An undo of what did start it, and its redo, start nothing more.
    const seq = set(s, id, { importe: 99 });
    await pass(s, 10);
    expect(states(s, a.id)).toEqual(["done"]);
    const undo = s.undo(seq, HAND);
    await pass(s, 10);
    s.undo(undo, HAND);
    await pass(s, 10);
    expect(states(s, a.id)).toEqual(["done"]);
  });

  it("AU-113 · DT-17 · «Deshacer lo que hizo…» of a row others changed too starts nothing, nor do the days of a series the server makes", async () => {
    const s = store();
    const id = add(s, GASTO, { concepto: "Gas", importe: 10 });
    const since = Date.now();
    set(s, id, { importe: 500 }, { actor: "agent" });
    // One it brought back from the trash and one it put there, which it takes back too (task 264).
    const [back, away] = [1, 2].map((importe) => add(s, GASTO, { concepto: "Luz", importe }));
    s.remove(back as string, HAND);
    s.restore(back as string, { actor: "agent" });
    s.remove(away as string, { actor: "agent" });
    vi.setSystemTime(Date.now() + 1_000);
    set(s, id, { concepto: "Gas de enero" });
    vi.setSystemTime(Date.now() + 1_000);
    const a = on(s, WHEN("gasto", CHANGE_ON), TELL);
    const gone = () => [back, away].map((x) => s.get(x as string)?.entity.deleted !== undefined);
    const undone = () =>
      undoBy(s, "d_portatil", { by: "agent", since }, Date.now(), () => {}) as UndoByAnswer;
    const { changes, run } = undone();
    expect([changes, s.get(id)?.entity.values[idOf(s, GASTO, "importe")], gone()]).toEqual([
      3,
      10,
      [true, false],
    ]);
    expect(s.get(id)?.entity.values[idOf(s, GASTO, "concepto")]).toBe("Gas de enero");
    await pass(s, 30);
    undoBy(s, "d_portatil", { back: run }, Date.now(), () => {});
    expect([s.get(id)?.entity.values[idOf(s, GASTO, "importe")], gone()]).toEqual([
      500,
      [false, true],
    ]);
    await pass(s, 30);
    add(s, GASTO, { concepto: "Otro día" }, { actor: "user", device: SERVER_DEVICE });
    await pass(s, 30);
    expect(states(s, a.id)).toEqual([]);
  });

  it("AU-113 · DT-15 · a calendar's change joined with another's is heard for the field it wrote, once; sent again or refused, not at all", async () => {
    const s = openUserStore(":memory:", { now: () => Date.now() });
    const columns = [
      { id: "title", name: "Título", type: "text" },
      { id: "date", name: "Fecha", type: "date" },
      { id: "startTime", name: "Inicio", type: "time" },
      { id: "endTime", name: "Fin", type: "time" },
    ];
    const when = { kind: "split", date: "date", startTime: "startTime", endTime: "endTime" };
    const calendar = {
      id: "clase",
      name: "Clases",
      folder: "clases",
      account: "Agenda",
      color: "#60a5fa",
      columns,
      mapping: { title: "title", when },
    };
    const note =
      '---\ntitle: "Ejemplo"\ndate: "2026-11-20"\nstartTime: "10:00"\nendTime: "11:30"\n---\n';
    const at = seed(s, [{ key: "clase", name: "Clase", folder: "clases/", calendar }], {
      "clases/ejemplo.md": note,
    });
    const id = at.get("clases/ejemplo.md") as string;
    const cal = new StoreCalendar(s, { write: true, pollMs: 60_000 });
    try {
      vi.setSystemTime(Date.now() + 1_000);
      const say: StepSpec = ["Avisar", "notify", { text: "Cambió", mode: "all" }];
      const title = on(s, WHEN("clase", ["updated"], { fields: [{ field: "title" }] }), say);
      const hour = on(s, WHEN("clase", ["updated"], { fields: [{ field: "starttime" }] }), say);
      const seen = () => [title, hour].map((a) => states(s, a.id).length);
      const { version, rows: shown } = await cal.snapshot();
      const row = shown.find((r) => r.id === id) as Row;
      const send = (values: Row["values"], window: string) =>
        cal.apply(
          version,
          [{ op: "upsert", row: { ...row, values: { ...row.values, ...values } } }],
          windowsOf("t", [window]),
        );
      const type = s.get(id)?.entity.type as string;
      s.update(id, writes(s, type, { title: "De otra" }), { actor: "agent" });
      await pass(s, 30);
      expect(seen()).toEqual([1, 0]);
      // Its copy still says the title of before: only the hour is its change.
      expect(await send({ startTime: "12:00" }, "a")).toMatchObject({ ok: true });
      expect(rows(s, type, "title")).toEqual(["De otra"]);
      await pass(s, 30);
      expect(seen()).toEqual([1, 1]);
      expect(await send({ startTime: "12:00" }, "a")).toMatchObject({ ok: true });
      expect(await send({ startTime: "13:00" }, "b")).toMatchObject({ ok: false });
      await pass(s, 30);
      expect(seen()).toEqual([1, 1]);
    } finally {
      cal.close();
      s.close();
    }
  });

  it("AU-113 · hears only what comes after it was published and turned on; off, nothing", async () => {
    const s = store();
    const a = made(s, [WHEN("gasto", ["created"]), TELL], { at: Date.now() });
    add(s, GASTO, { concepto: "Antes", importe: 1 });
    await pass(s, 15);
    ok(a.publish(Date.now()));
    await pass(s, 15);
    expect(runs(s, a.id)).toEqual([]);
    add(s, GASTO, { concepto: "Con ella", importe: 1 });
    await pass(s, 15);
    expect(states(s, a.id)).toEqual(["done"]);
    const at = (now: number) => ({ ...OWNER, now });
    ok(setEnabled(s, a.id, false, at(Date.now())));
    add(s, GASTO, { concepto: "Apagada", importe: 1 });
    await pass(s, 15);
    ok(setEnabled(s, a.id, true, at(Date.now())));
    await pass(s, 15);
    expect(states(s, a.id)).toEqual(["done"]);
  });
});

describe("the limits of what a change starts (AU-113, AU-185)", () => {
  it("AU-113 AU-185 · D-90 · never by its own writes, nor by those of one it started: a circle of two goes round once", async () => {
    const s = store();
    const own = on(
      s,
      WHEN("gasto", CHANGE_ON),
      CHANGE("revisado", true),
      NEW("gasto", { concepto: "otro" }),
    );
    add(s, GASTO, { concepto: "Uno", importe: 1 });
    await pass(s, 60);
    expect(states(s, own.id)).toEqual(["done"]);
    ok(setEnabled(s, own.id, false, { ...OWNER, now: Date.now() }));

    const ida = on(s, WHEN("gasto", ["created"]), NEW("tarea", { que: cite("$json.concepto") }));
    const vuelta = on(s, WHEN("tarea", ["created"]), NEW("gasto", { concepto: cite("$json.que") }));
    add(s, GASTO, { concepto: "Rueda", importe: 1 });
    await pass(s, 120);
    expect([states(s, ida.id), states(s, vuelta.id)]).toEqual([["done"], ["done"]]);
    expect(rows(s, GASTO, "concepto").filter((x) => x === "Rueda")).toHaveLength(2);
  });

  it("AU-113 · three automations in a chain at most: the fourth does not start", async () => {
    const s = store();
    const step = (from: string, to: string) =>
      on(
        s,
        WHEN("gasto", ["created"], { where: [{ field: "concepto", op: "is", value: from }] }),
        NEW("gasto", { concepto: to }),
      );
    const chain = [step("a", "b"), step("b", "c"), step("c", "d"), step("d", "e")];
    add(s, GASTO, { concepto: "a", importe: 1 });
    await pass(s, 120);
    expect(chain.map((a) => states(s, a.id))).toEqual([["done"], ["done"], ["done"], []]);
    expect(rows(s, GASTO, "concepto").sort()).toEqual(["a", "b", "c", "d"]);
  });

  it("AU-113 AU-112 · what a called automation writes counts its caller, and «Reintentar» keeps the chain", async () => {
    const s = store();
    const inner = on(
      s,
      ["Inicio", "manual", { startFrom: ["automation"], fields: [] }],
      NEW("gasto", { concepto: "de la llamada", importe: 1 }),
    );
    const a = on(s, WHEN("gasto", ["created"]), [
      "Llamar",
      "call",
      { automation: inner.id, fields: [] },
    ]);
    add(s, GASTO, { concepto: "Uno", importe: 1 });
    await pass(s, 60);
    expect(states(s, a.id)).toEqual(["done"]);
    const [first] = runs(s, a.id);
    ok(await retryRun(s, a.id, first?.id as string, {}, { ...OWNER, now: Date.now() }));
    await settled(s);
    await pass(s, 60);
    expect(states(s, a.id)).toEqual(["done", "done"]);
    expect(runs(s, a.id)[0]).toMatchObject({ startedBy: "change", retryOf: first?.id });
  });

  it("AU-113 AU-118 · a failure that writes a row, whose change fails, starts no other: it makes no chain", async () => {
    const s = store();
    const oye = on(
      s,
      ["Oye", "failure", { which: "all" }],
      NEW("gasto", { concepto: "ha fallado" }),
    );
    const a = on(s, WHEN("gasto", ["created"]), ["Falla", "stop", { message: "no" }]);
    add(s, GASTO, { concepto: "Uno", importe: 1 });
    await pass(s, 120);
    // His row's fails and is heard; the row that one writes comes through both, so it starts neither.
    expect([states(s, a.id), states(s, oye.id)]).toEqual([["failed"], ["done"]]);
    // One his hand starts fails and is heard; the row it writes starts the other, whose failure nobody hears.
    const byHand = on(
      s,
      ["Inicio", "manual", { fields: [] }],
      ["Falla", "stop", { message: "no" }],
    );
    ok(await startRun(s, byHand.id, { trigger: byHand.step("Inicio"), fields: {} }, OWNER));
    await settled(s);
    await pass(s, 120);
    expect([states(s, a.id), states(s, oye.id)]).toEqual([
      ["failed", "failed"],
      ["done", "done"],
    ]);
  });

  it("AU-113 · D-90 · many rows at once: one run at a time, ten a minute, a hundred waiting, and one line says how many were left out", async () => {
    const s = store();
    const a = on(s, WHEN("gasto", ["created"], LARGE), TELL);
    s.batch(() => {
      for (let i = 0; i < LOOK + 140; i++)
        add(s, GASTO, { concepto: `n${i}`, importe: i < LOOK ? 1 : 500 });
    });
    await pass(s, 40);
    const now = runs(s, a.id);
    expect(now.filter((r) => r.state === "done")).toHaveLength(CHANGE_LIMITS.perMinute);
    const missed = now.filter((r) => r.state === "missed");
    expect(missed.map((r) => r.error)).toEqual([{ message: "changes.many", step: null, left: 40 }]);
    expect(missed[0]?.notice?.text).toBe(
      "Revisar pedidos no corrió con 40 filas: cambiaron demasiadas a la vez.",
    );
    await pass(s, 11 * 60);
    expect(s.journal.automationRuns(a.id, { filter: "all", limit: 500 })).toHaveLength(101);
    expect(new Set(told(s, a)).size).toBe(100);
  });

  it("AU-113 · D-90 · a clock put back holds nothing: neither the ten starts of its minute, nor a row made while it was ahead", async () => {
    const s = store();
    const a = on(s, WHEN("gasto", ["created"]), TELL);
    for (let i = 0; i < 12; i++) add(s, GASTO, { concepto: `g${i}` });
    await pass(s, 25);
    expect(runs(s, a.id)).toHaveLength(CHANGE_LIMITS.perMinute);
    // Made now, and waiting, as the hour is put right.
    add(s, GASTO, { concepto: "adelantado" });
    vi.setSystemTime(Date.now() - HOUR);
    // The ten of before are of this minute, whatever their hour says: not forgotten, nor held until that hour.
    await pass(s, 20);
    expect(runs(s, a.id)).toHaveLength(CHANGE_LIMITS.perMinute);
    await pass(s, 60);
    expect(runs(s, a.id)).toHaveLength(13);
    // Heard already, and not yet still, when it is put back again.
    add(s, GASTO, { concepto: "oído" });
    await pass(s, 2);
    vi.setSystemTime(Date.now() - HOUR);
    await pass(s, 70);
    expect(runs(s, a.id)).toHaveLength(14);
  });

  it("AU-113 · D-90 · one published after the clock was put right does not start by what was made while it was ahead", async () => {
    const s = store();
    vi.setSystemTime(Date.now() + HOUR);
    add(s, GASTO, { concepto: "adelantado" });
    await pass(s, 2);
    vi.setSystemTime(Date.now() - HOUR);
    const later = on(s, WHEN("gasto", ["created"]), TELL);
    await pass(s, 20);
    expect(runs(s, later.id)).toEqual([]);
    add(s, GASTO, { concepto: "de ahora" });
    await pass(s, 20);
    expect(runs(s, later.id)).toHaveLength(1);
  });

  it("AU-113 AU-118 · rows left out because of what a failure wrote: nobody hears that line, as no failure of its runs", async () => {
    const s = store();
    s.batch(() => {
      for (let i = 0; i < CHANGE_LIMITS.waiting + 20; i++) add(s, GASTO, { concepto: "x" });
    });
    const floods = on(s, WHEN("papel", ["created"]), TELL_NOTE);
    on(
      s,
      ["Oye", "failure", { which: "all" }],
      ["Buscar", "collection", { collection: "gasto", action: "find", limit: 500 }],
      NEW("papel", { nota: "x" }),
    );
    const other = on(
      s,
      ["Oye", "failure", { which: "all" }],
      ["Avisar", "notify", { text: "Falló", mode: "all" }],
    );
    const fails = on(s, ["Inicio", "manual", { fields: [] }], ["Falla", "stop", { message: "no" }]);
    ok(await startRun(s, fails.id, { trigger: fails.step("Inicio"), fields: {} }, OWNER));
    await pass(s, 60);
    expect(runs(s, floods.id).filter((r) => r.state === "missed")).toHaveLength(1);
    expect(states(s, other.id)).toEqual(["done"]);
  });

  it("AU-113 · a hundred rows wait among all the triggers of an automation, and 500 new ones still empty are remembered", async () => {
    const s = store();
    const two = made(
      s,
      [
        ["Gasto", "change", { collection: "gasto", on: ["created"] }],
        ["Tarea", "change", { collection: "tarea", on: ["created"] }],
        ["Avisar", "notify", { text: "x", mode: "all" }],
      ],
      {
        at: Date.now(),
        arrows: [
          ["Gasto", "Avisar"],
          ["Tarea", "Avisar"],
        ],
      },
    );
    ok(two.publish(Date.now()));
    s.batch(() => {
      for (let i = 0; i < 70; i++) {
        add(s, GASTO, { concepto: "x" });
        add(s, TAREA, { que: "x" });
      }
    });
    await pass(s, 40);
    const left = runs(s, two.id).flatMap((r) => (r.state === "missed" ? [r.error] : []));
    expect(left).toEqual([{ message: "changes.many", step: null, left: 40 }]);

    const notes = on(s, WHEN("papel", ["created"]), TELL_NOTE);
    const empty = Array.from({ length: 501 }, () => add(s, PAPEL, {}));
    await pass(s, 30);
    set(s, empty[0] as string, { nota: "la primera" });
    set(s, empty[500] as string, { nota: "la última" });
    await pass(s, 90);
    expect(runs(s, notes.id).map((r) => r.change?.row)).toEqual([empty[500]]);
  });

  it("AU-113 AU-118 · what a line of rows left out starts comes through the ones that wrote them: none of them starts again", async () => {
    const s = store();
    const many = CHANGE_LIMITS.waiting + 20;
    s.batch(() => {
      for (let i = 0; i < many; i++) add(s, GASTO, { concepto: `n${i}`, importe: 1 });
    });
    const writes = on(
      s,
      WHEN("tarea", ["created"]),
      ["Buscar", "collection", { collection: "gasto", action: "find", limit: 500 }],
      NEW("papel", { nota: "x" }),
    );
    const floods = on(s, WHEN("papel", ["created"]), TELL_NOTE);
    const hears = on(s, ["Oye", "failure", { which: "all" }], NEW("tarea", { que: "mirar" }));
    add(s, TAREA, { que: "Empieza" });
    await pass(s, 60);
    expect(rows(s, PAPEL, "nota")).toHaveLength(many);
    expect(runs(s, floods.id).filter((r) => r.state === "missed")).toHaveLength(1);
    expect(states(s, hears.id)).toEqual(["done"]);
    expect(states(s, writes.id)).toEqual(["done"]);
  });
});

describe("a row whose turn has not come (AU-113, D-90)", () => {
  /** Runs `a` over a slow run of another, `meanwhile` before its turn comes. */
  async function behind(s: UserStore, meanwhile: () => void) {
    const slow = on(
      s,
      ["Inicio", "manual", { fields: [] }],
      ["Código", "code", { mode: "all", source: "return []" }],
    );
    const { box, arrived, open } = held();
    const asked = { trigger: slow.step("Inicio"), fields: {} };
    const going = startRun(s, slow.id, asked, OWNER, { box });
    await arrived;
    for (let i = 0; i < 15; i++) {
      vi.setSystemTime(Date.now() + 1_000);
      lookAtChanges(s, { now: Date.now(), zone: ZONE });
    }
    meanwhile();
    open();
    await going;
    await pass(s, 15);
  }

  it("AU-113 · D-90 · is judged as its run begins: put right, in the trash or changed again while another runs, it starts as it is then, or not at all", async () => {
    const s = store();
    const a = on(s, WHEN("gasto", ["created"], LARGE), TELL);
    const b = on(s, WHEN("gasto", ["updated"]), TELL);
    const old = add(s, GASTO, { concepto: "viejo", importe: 10 });
    await pass(s, 15);
    const wrong = add(s, GASTO, { concepto: "mal", importe: 500 });
    const thrown = add(s, GASTO, { concepto: "tirado", importe: 500 });
    add(s, GASTO, { concepto: "bien", importe: 500 });
    set(s, old, { importe: 20 });
    await behind(s, () => {
      set(s, wrong, { importe: 5 });
      s.remove(thrown, HAND);
      set(s, old, { importe: 30 });
    });
    expect(told(s, a)).toEqual(["bien"]);
    expect(told(s, b).filter((x) => x === "viejo")).toEqual(["viejo"]);
  });

  it("AU-113 · takes its place behind the run under way, not behind all that are asked for later; a new one deleted meanwhile is told as deleted", async () => {
    const s = store();
    const a = on(s, WHEN("gasto", ["created", "trashed"]), TELL);
    const slow = on(
      s,
      ["Inicio", "manual", { fields: [] }],
      ["Código", "code", { mode: "all", source: "return []" }],
    );
    const asked = { trigger: slow.step("Inicio"), fields: {} };
    const first = held();
    const going = startRun(s, slow.id, asked, OWNER, { box: first.box });
    await first.arrived;
    add(s, GASTO, { concepto: "uno", importe: 1 });
    const gone = add(s, GASTO, { concepto: "dos", importe: 1 });
    for (let i = 0; i < 15; i++) {
      vi.setSystemTime(Date.now() + 1_000);
      lookAtChanges(s, { now: Date.now(), zone: ZONE });
    }
    s.remove(gone, HAND);
    // Another is asked for behind it, as a batch of mails does, and holds the account in its turn.
    const next = held();
    const other = on(
      s,
      ["Inicio", "manual", { fields: [] }],
      ["Código", "code", { mode: "all", source: "return []" }],
    );
    const later = { trigger: other.step("Inicio"), fields: {} };
    const behind = startRun(s, other.id, later, OWNER, { box: next.box });
    first.open();
    await going;
    await next.arrived;
    expect(told(s, a)).toEqual(["uno"]);
    next.open();
    await behind;
    await pass(s, 15);
    expect(runs(s, a.id).map((r) => r.change?.what)).toEqual(["trashed", "created"]);
  });

  it("AU-113 · by the version that runs then: another one published, or off, while it waits", async () => {
    const s = store();
    const a = on(s, WHEN("gasto", ["created"]), TELL);
    const b = on(s, WHEN("gasto", ["created"]), TELL);
    add(s, GASTO, { concepto: "pan", importe: 3 });
    await behind(s, () => {
      a.edit([WHEN("gasto", ["created"], LARGE), TELL]);
      ok(a.publish(Date.now()));
      ok(setEnabled(s, b.id, false, { ...OWNER, now: Date.now() }));
    });
    expect(runs(s, a.id)).toEqual([]);
    expect(runs(s, b.id)).toEqual([]);
  });

  it("AU-113 · D-90 · with more changes than one look reads, the two halves of a row's changes start it once, or not at all", async () => {
    const s = store();
    const a = on(s, WHEN("gasto", ["updated"], { fields: [{ field: "importe" }] }), TELL);
    const twice = add(s, GASTO, { concepto: "dos", importe: 10 });
    const back = add(s, GASTO, { concepto: "ida y vuelta", importe: 10 });
    await pass(s, 65);
    set(s, twice, { importe: 20 });
    set(s, back, { importe: 20 });
    s.batch(() => {
      for (let i = 0; i < LOOK * 2; i++) set(s, back, { revisado: i % 2 === 0 });
    });
    set(s, twice, { importe: 30 });
    set(s, back, { importe: 10 });
    vi.setSystemTime(Date.now() + 30_000);
    await pass(s, 30);
    expect(told(s, a)).toEqual(["dos"]);
  });

  it("AU-113 · one that cannot begin says so in «Ejecuciones», though nobody waits for its answer", async () => {
    const s = store();
    const a = on(s, WHEN("gasto", ["created"]), NEW("tarea", { que: "Revisar" }));
    s.applySchema({ op: "archive_type", type: TAREA, archived: true }, HAND);
    add(s, GASTO, { concepto: "caro", importe: 500 });
    await pass(s, 15);
    expect(runs(s, a.id)).toMatchObject([{ state: "failed", notice: { kind: "failed" } }]);
  });

  it("AU-113 · a collection deleted starts nothing, and brought back it starts nothing of before", async () => {
    const s = store();
    const a = on(s, WHEN("gasto", ["created", "trashed"]), TELL);
    const id = add(s, GASTO, { concepto: "uno", importe: 1 });
    await pass(s, 15);
    s.remove(id, HAND);
    await pass(s, 15);
    expect(runs(s, a.id)).toHaveLength(2);
    // Made as the collection goes: what it hears is no longer there.
    add(s, GASTO, { concepto: "tarde", importe: 1 });
    s.applySchema({ op: "archive_type", type: GASTO, archived: true }, HAND);
    await pass(s, 5);
    s.applySchema({ op: "archive_type", type: GASTO, archived: false }, HAND);
    s.restore(id, HAND);
    await pass(s, 15);
    expect(runs(s, a.id)).toHaveLength(2);
    add(s, GASTO, { concepto: "dos", importe: 1 });
    await pass(s, 15);
    expect(runs(s, a.id)).toHaveLength(3);
  });

  it("AU-113 AU-100 · «Reintentar» gives the row as it is now, and says so when it is no longer there", async () => {
    const s = store();
    const a = on(s, WHEN("gasto", ["created"]), TELL);
    const id = add(s, GASTO, { concepto: "uno", importe: 1 });
    await pass(s, 15);
    const first = runs(s, a.id)[0]?.id as string;
    set(s, id, { concepto: "otro" });
    ok(await retryRun(s, a.id, first, {}, OWNER));
    await settled(s);
    expect(told(s, a)).toEqual(["otro", "uno"]);
    s.remove(id, HAND);
    expect(await retryRun(s, a.id, first, {}, OWNER)).toEqual({ refused: "no-row" });
    expect(runs(s, a.id)).toHaveLength(2);
  });
});

/** The concept of the row each run that ended was started with. */
const told = (s: UserStore, a: { id: string; step: (n: string) => string }) =>
  s.journal
    .automationRuns(a.id, { filter: "all", limit: 500 })
    .filter((r) => r.state === "done")
    .map((r) => given(s, a.id, r.id, a.step("Cambia")).json.concepto);

describe("a restart (AU-113, AU-190)", () => {
  const again = (s: UserStore) => {
    const path = join(files.dir, `c${n}.db`);
    s.close();
    const next = openUserStore(path, { now: () => Date.now() });
    interruptRuns(next, Date.now());
    return next;
  };

  it("AU-113 AU-190 · D-90 · before the server looks, while a row waits, or while its run is queued: each starts once", async () => {
    let s = store();
    const a = on(s, WHEN("gasto", ["created"]), TELL);
    add(s, GASTO, { concepto: "sin mirar", importe: 1 });
    s = again(s);
    await pass(s, 4);
    expect(runs(s, a.id)).toEqual([]);
    // It waits to be still.
    s = again(s);
    await pass(s, 15);
    expect(told(s, a)).toEqual(["sin mirar"]);
    // With another running, its row waits; the server stops there.
    const slow = on(
      s,
      ["Inicio", "manual", { fields: [] }],
      ["Código", "code", { mode: "all", source: "return []" }],
    );
    const { box, arrived, open } = held();
    const going = startRun(s, slow.id, { trigger: slow.step("Inicio"), fields: {} }, OWNER, {
      box,
    });
    await arrived;
    add(s, GASTO, { concepto: "en cola", importe: 1 });
    for (let i = 0; i < 15; i++) {
      vi.setSystemTime(Date.now() + 1_000);
      lookAtChanges(s, { now: Date.now(), zone: ZONE });
    }
    expect(states(s, a.id)).toEqual(["done"]);
    const waits = copied("waits");
    open();
    await going;
    await settled(s);
    expect(told(s, a)).toEqual(["en cola", "sin mirar"]);
    // The run of a third one is written and has not begun; the server stops there.
    add(s, GASTO, { concepto: "al empezar", importe: 1 });
    vi.setSystemTime(Date.now() + 1_000);
    lookAtChanges(s, { now: Date.now(), zone: ZONE });
    vi.setSystemTime(Date.now() + 10_000);
    const begins = lookAtChanges(s, { now: Date.now(), zone: ZONE });
    expect(states(s, a.id)).toEqual(["queued", "done", "done"]);
    const queued = copied("queued");
    await Promise.all(begins);
    await settled(s);
    // Each copy is the store as the server left it, cut there.
    for (const [path, left, all] of [
      [waits, ["done"], ["en cola", "sin mirar"]],
      [queued, ["queued", "done", "done"], ["al empezar", "en cola", "sin mirar"]],
    ] as const) {
      const cut = openUserStore(path, { now: () => Date.now() });
      interruptRuns(cut, Date.now());
      expect(states(cut, a.id)).toEqual(left);
      await pass(cut, 30);
      expect(told(cut, a)).toEqual(all);
      cut.close();
      const once = openUserStore(path, { now: () => Date.now() });
      interruptRuns(once, Date.now());
      await pass(once, 30);
      expect(told(once, a)).toEqual(all);
      expect(runs(once, a.id)).toHaveLength(all.length);
    }
  });
  /** A copy of the store as it is on disk now. */
  const copied = (name: string) => {
    const path = join(files.dir, `${name}${n}.db`);
    const db = new DatabaseSync(join(files.dir, `c${n}.db`));
    db.exec(`VACUUM INTO '${path}'`);
    db.close();
    return path;
  };

  it("AU-113 AU-190 · a row made and changed while the server was stopped: its change starts, and its making alone does not", async () => {
    const s = store();
    const changed = on(s, WHEN("tarea", ["updated"]), NEW("papel", { nota: "cambiada" }));
    const both = on(s, WHEN("tarea", ["created", "updated"]), NEW("papel", { nota: "dos" }));
    vi.setSystemTime(Date.now() + 1_000);
    const task = add(s, TAREA, { que: "Regar" });
    vi.setSystemTime(Date.now() + 5_000);
    set(s, task, { repite: true });
    // Filled in all along: made, and nothing else happened to it.
    const other = add(s, TAREA, { que: "Podar" });
    vi.setSystemTime(Date.now() + 5_000);
    set(s, other, { repite: true });
    vi.setSystemTime(Date.now() + 60_000);
    set(s, task, { hecha: true });
    await pass(s, 30);
    expect(runs(s, changed.id).map((r) => r.change?.row)).toEqual([task]);
    expect(runs(s, both.id)).toHaveLength(2);
  });

  it("AU-113 · a new expense still without its amount goes on being new after a restart, and for an hour", async () => {
    let s = store();
    const a = on(s, WHEN("gasto", ["created"], LARGE), TELL);
    const [early, late] = [
      add(s, GASTO, { concepto: "Taxi" }),
      add(s, GASTO, { concepto: "Hotel" }),
    ];
    await pass(s, 15);
    s = again(s);
    set(s, early, { importe: 150 });
    await pass(s, 12);
    expect(told(s, a)).toEqual(["Taxi"]);
    vi.setSystemTime(Date.now() + HOUR);
    set(s, late, { importe: 900 });
    await pass(s, 15);
    expect(told(s, a)).toEqual(["Taxi"]);
  });
});

describe("«Probar» and what a run gets (AU-113)", () => {
  it("AU-113 · is tried with the latest row it would hear, or the one chosen, and saves nothing", async () => {
    const s = store();
    const a = made(s, [WHEN("gasto", ["created"], LARGE), CHANGE("revisado", true)]);
    const tryIt = async (fields = {}) => {
      const r = ok(await testAutomation(s, a.id, { trigger: a.step("Cambia"), fields }, OWNER));
      return [
        r.state,
        (
          s.journal.automationTestRows(a.id, a.step("Cambia"), "main", 0, 1)[0] as {
            json: Record<string, unknown>;
          }
        )?.json.concepto,
      ];
    };
    expect(await tryIt()).toEqual(["failed", null]);
    const vuelo = add(s, GASTO, { concepto: "Vuelo", importe: 300 });
    vi.setSystemTime(Date.now() + 1_000);
    const pan = add(s, GASTO, { concepto: "Pan", importe: 2 });
    expect(await tryIt()).toEqual(["done", "Vuelo"]);
    expect(await tryIt({ id: pan })).toEqual(["done", "Pan"]);
    expect(await tryIt({ id: vuelo })).toEqual(["done", "Vuelo"]);
    // The one chosen deleted meanwhile: the latest that would count.
    const otro = add(s, GASTO, { concepto: "Otro", importe: 1 });
    s.remove(otro, HAND);
    expect(await tryIt({ id: otro })).toEqual(["done", "Vuelo"]);
    expect(rows(s, GASTO, "revisado")).toEqual([null, null]);
  });

  it("AU-113 AU-164 · what an outside value decided counts as from outside, and nobody starts it by hand", async () => {
    const s = store();
    const a = on(
      s,
      WHEN("gasto", ["created"], { where: [{ field: "concepto", op: "contains", value: "x" }] }),
      TELL,
    );
    const mail = label("external", "personal", [{ kind: "mail", id: "m_1" }]);
    s.create(GASTO, { [idOf(s, GASTO, "concepto")]: { value: "caja x", label: mail } }, HAND);
    await pass(s, 15);
    const row = given(s, a.id, runs(s, a.id)[0]?.id as string, a.step("Cambia"));
    expect(row.path?.integrity).toBe("external");
    expect(await startRun(s, a.id, { trigger: a.step("Cambia"), fields: {} }, OWNER)).toMatchObject(
      {
        refused: "invalid",
      },
    );
    expect(runView(s, a.id, runs(s, a.id)[0]?.id as string)).toMatchObject({
      run: { state: "done" },
    });
  });
});

describe("a file uploaded (AU-117)", () => {
  const UPLOAD = (kind = "any"): StepSpec => ["Cambia", "upload", { collection: "papel", kind }];
  const put = (s: UserStore, text: string, mime = "text/plain") =>
    s.putFile(new TextEncoder().encode(text), mime);

  it("AU-117 · gives the row with its file, of the kind chosen, once per new file, and what is read of it is from outside", async () => {
    const s = store();
    const a = on(s, UPLOAD("text"), NEW("gasto", { concepto: cite("$json._text") }));
    const id = add(s, PAPEL, { nota: "Recibo", doc: put(s, "Total: 12") });
    add(s, PAPEL, { nota: "Foto", doc: put(s, "no es una foto", "image/png") });
    add(s, PAPEL, { nota: "Sin nada" });
    await pass(s, 10);
    expect(states(s, a.id)).toEqual(["done"]);
    const row = given(s, a.id, runs(s, a.id)[0]?.id as string, a.step("Cambia"));
    expect(row.json).toMatchObject({ nota: "Recibo", _kind: "text", _text: "Total: 12" });
    expect(row.fields?._text?.label.integrity).toBe("external");
    expect(row.origin).toMatchObject({ collection: "papel", id });
    // What it wrote from it stays from outside (AU-170), and its line says so.
    const [made] = s.list(GASTO);
    expect(made?.labels[idOf(s, GASTO, "concepto")]?.integrity).toBe("external");
    expect(runs(s, a.id)[0]?.line?.outside).toBe(true);
    // Its note is not its file; another file is.
    set(s, id, { nota: "Recibo de luz" });
    await pass(s, 10);
    set(s, id, { doc: put(s, "Total: 15") });
    await pass(s, 10);
    expect(states(s, a.id)).toEqual(["done", "done"]);
  });

  it("AU-117 · two files put at once in one row start it once each", async () => {
    const s = store();
    s.applySchema(
      {
        op: "add_field",
        type: PAPEL,
        field: { id: "f_copia", key: "copia", name: "Copia", type: "file", label: HIS },
      },
      HAND,
    );
    const a = on(s, UPLOAD(), TELL);
    add(s, PAPEL, { nota: "Recibo", doc: put(s, "uno"), copia: put(s, "dos") });
    await pass(s, 20);
    const texts = runs(s, a.id).map(
      (r) => given(s, a.id, r.id, a.step("Cambia")).json._text as string,
    );
    expect(texts.sort()).toEqual(["dos", "uno"]);
  });

  it("AU-117 · with «Preguntar», what it writes from a file waits for his yes", async () => {
    const s = store();
    const [name, type, params] = NEW("gasto", { concepto: cite("$json._text") });
    const a = on(s, UPLOAD(), [name, type, { ...params, permission: "ask" }]);
    add(s, PAPEL, { nota: "Recibo", doc: put(s, "Total: 12") });
    await pass(s, 10);
    expect(runs(s, a.id)[0]).toMatchObject({ state: "done", proposal: expect.any(String) });
    expect(s.list(GASTO)).toEqual([]);
  });
});

describe("what the screens say of it (AU-61, AU-96, AU-47)", () => {
  it("AU-113 · «Publicar» says what its writes start, and a circle; the list and the map say what starts it", () => {
    const s = store();
    // One hears the expenses and writes tasks; the other hears the tasks and writes expenses, and hears expenses too.
    const a = on(s, WHEN("gasto", ["created"]), NEW("tarea", { que: "Revisar" }));
    const b = on(s, WHEN("tarea", ["created"]), NEW("gasto", { concepto: "x" }));
    const c = on(s, WHEN("tarea", ["updated"]), CHANGE("hecha", true, "tarea"), TELL);
    on(
      s,
      ["Cambia", "upload", { collection: "papel" }],
      ["Avisar", "notify", { text: "Llegó", mode: "all" }],
    );
    const starts = (id: string) => ok(publishView(s, id)).starts;
    expect(starts(a.id)).toEqual([{ collection: "tarea", name: expect.any(String), back: true }]);
    expect(starts(b.id)).toEqual([{ collection: "gasto", name: expect.any(String), back: true }]);
    expect(starts(c.id)).toEqual([{ collection: "tarea", name: null, back: true }]);
    ok(setEnabled(s, a.id, false, { ...OWNER, now: Date.now() }));
    expect(starts(b.id)).toEqual([]);
    // Through a third one, by one it calls, and a file it puts in a row; a note put in it is no file.
    const name = expect.any(String);
    const mine = (id: string) => starts(id).filter((x) => x.collection === "papel");
    const third = on(s, WHEN("papel", ["trashed"]), NEW("gasto", { concepto: "x" }));
    const second = on(s, WHEN("tarea", ["trashed"]), DROP("papel"));
    const first = on(s, WHEN("gasto", ["created"]), DROP("tarea"));
    expect(starts(first.id)).toEqual([{ collection: "tarea", name, back: true }]);
    expect(mine(second.id)).toEqual([{ collection: "papel", name, back: true }]);
    ok(setEnabled(s, third.id, false, { ...OWNER, now: Date.now() }));
    expect(starts(first.id)).toEqual([{ collection: "tarea", name }]);
    expect(mine(on(s, WHEN("gasto", ["trashed"]), NEW("papel", { nota: "x" })).id)).toEqual([]);
    const files = on(s, WHEN("papel", ["trashed"]), NEW("papel", { doc: cite("$json.doc") }));
    expect(mine(files.id)).toEqual([{ collection: "papel", name }]);
    const byOthers: StepSpec = ["Inicio", "manual", { startFrom: ["automation"], fields: [] }];
    const called = on(s, byOthers, NEW("papel", { doc: "x" }));
    const caller = on(s, WHEN("gasto", ["trashed"]), CALL(called.id));
    expect(mine(caller.id)).toContainEqual({ collection: "papel", name });

    // The one list the assistant and the MCP read too (AU-139): the collection it hears, by its key.
    expect(linksOf(s).get(b.id)?.starts).toEqual([{ by: "change", collection: "tarea" }]);
    expect(linksOf(s).get(files.id)?.starts).toEqual([{ by: "change", collection: "papel" }]);
    const map = boniMap(s, {
      now: Date.now(),
      days: 7,
      tz: ZONE,
      mailType: null,
      mailAccount: null,
    });
    expect(map.edges).toContainEqual(
      expect.objectContaining({ from: `col:${TAREA}`, to: `auto:${b.id}`, kind: "starts" }),
    );
    expect(map.edges.filter((e) => e.kind === "reads" && e.to === `auto:${b.id}`)).toEqual([]);
    const { type, rows: list } = automationsCollection(s);
    const said = new Map(
      type.fields.flatMap((f) => f.options ?? []).map((o) => [o.id, o.name] as const),
    );
    const how = list.map((r) => Object.values(r.values).map((v) => said.get(String(v))));
    expect(how.flat()).toEqual(
      expect.arrayContaining(["Cuando cambia una colección", "Al subir un archivo"]),
    );
  });
});

describe("how long a look takes (A-15)", TIMED, () => {
  it("AU-113 · with 3,000 rows and ten automations that hear them, a look with nothing new is not felt", () => {
    const s = store();
    for (let i = 0; i < 10; i++) on(s, WHEN("gasto", CHANGE_ON, LARGE), TELL);
    s.batch(() => {
      for (let i = 0; i < 3_000; i++) add(s, GASTO, { concepto: `n${i}`, importe: i });
    });
    const look = () => lookAtChanges(s, { now: Date.now(), zone: ZONE });
    look();
    for (let i = 0; i < 8; i++) {
      vi.setSystemTime(Date.now() + 1_000);
      look();
    }
    under(measure(look, { on: "cpu", runs: 5 }), 5, "a look with nothing new");
  });
});

describe("what was written without a connection (docs/datos.md §11.2)", () => {
  it("D-106 · AU-113 · each thing starts its automations once, however many times it is sent; what waits in the Bandeja, none", async () => {
    const s = store();
    const born = on(s, WHEN("gasto", ["created"]), TELL);
    const amount = on(s, WHEN("gasto", ["updated"], { fields: [{ field: "importe" }] }), TELL);
    const gone = on(s, WHEN("gasto", ["trashed"]), TELL);
    const its = (concepto: string, importe: number) => ({
      [idOf(s, GASTO, "concepto")]: concepto,
      [idOf(s, GASTO, "importe")]: importe,
    });
    /** Sent, its answer lost, and sent again when its automations have run. */
    const twice = async (send: () => unknown) => {
      send();
      await pass(s, 40);
      send();
      await pass(s, 40);
      return [born, amount, gone].map((a) => runs(s, a.id).length);
    };
    const id = newId("e");
    const first = its("Cena", 10);
    const make = (values: typeof first, sent: object[] = []) =>
      makeRow(s, GASTO, { id, values, sent }, "movil", Date.now());
    expect(await twice(() => make(first))).toEqual([1, 0, 0]);
    const later = () => make(its("Cena", 20), [{ values: first, body: "" }]);
    expect(await twice(later)).toEqual([1, 1, 0]);
    const importe = idOf(s, GASTO, "importe");
    const change = (value: number, was: number, entry: string) =>
      offerRow(
        s,
        id,
        { values: { [importe]: value }, was: { [importe]: [was] }, entry },
        "movil",
        Date.now(),
      );
    expect(await twice(() => change(30, 20, "x"))).toEqual([1, 2, 0]);
    // Another wrote there since what this one had read.
    expect(await twice(() => change(99, 20, "y"))).toEqual([1, 2, 0]);
    const seen = s.version();
    const drop = { seen, mark: s.changeMark(seen) as string, own: [], entry: "z" };
    expect(await twice(() => dropRow(s, id, drop, "movil", Date.now()))).toEqual([1, 2, 1]);
  });
});
