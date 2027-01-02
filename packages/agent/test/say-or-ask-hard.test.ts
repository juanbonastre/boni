/**
 * D-195 in the hard cases: what its independent review broke, and the same told to the model whatever is closed to it (R1).
 */
import { afterEach, describe, expect, it } from "vitest";
import { createConversation } from "../src/conversations.ts";
import { didOf } from "../src/did.ts";
import type { ChatAnswer } from "../src/providers.ts";
import { ScriptedProvider } from "../src/providers.ts";
import { type Env, field, makeEnv, OWN, OWNER, PERSONAL, type } from "./fixture.ts";

const envs: Env[] = [];
afterEach(() => {
  for (const e of envs.splice(0)) e.close();
});
type C = [string, Record<string, unknown>];
const calls = (...cs: C[]): ChatAnswer => ({
  text: "",
  calls: cs.map(([name, args], i) => ({ id: `t${i}`, name, args })),
});
const says = (text: string): ChatAnswer => ({ text, calls: [] });
const TODAY = "2026-10-20";
const MONDAY = "2026-10-26";
const own = (value: unknown) => ({ value, label: OWNER });

function start(answers: ChatAnswer[]) {
  const env = makeEnv();
  envs.push(env);
  const sys = { actor: "import" as const };
  env.store.applySchema(
    { op: "set_roles", type: "t_tarea", roles: { done: "f_hecho", date: "f_fecha" } },
    sys,
  );
  env.store.applySchema(
    { op: "add_field", type: "t_tarea", field: field("f_nota", "nota", "text") } as never,
    sys,
  );
  env.store.applySchema(
    {
      op: "create_type",
      type: {
        ...type("t_plan", "plan", [
          field("f_que", "que", "text"),
          field("f_dia", "dia", "date"),
          field("f_hora", "hora", "time"),
          field("f_fin", "fin", "time"),
          field("f_apunte", "apunte", "text"),
        ]),
        roles: { date: "f_dia", time: "f_hora", endTime: "f_fin" },
      },
    },
    sys,
  );
  env.store.applySchema(
    {
      op: "create_type",
      type: {
        ...type("t_rec", "recado", [
          field("f_r", "que", "text"),
          field("f_ini", "inicio", "datetime"),
          field("f_ok", "listo", "checkbox"),
        ]),
        roles: { start: "f_ini", done: "f_ok" },
      },
    },
    sys,
  );
  let n = 0;
  const m = new ScriptedProvider("anthropic/inventado", () => answers[n++] ?? says("Vale."));
  // Each look at the clock is a second later: which turn came before is known by its time.
  let at = Date.UTC(2026, 9, 20, 10);
  const agent = env.agent(m, undefined, { now: () => (at += 1000) });
  const conversation = createConversation(env.store, { now: 1 });
  const say = (text: string) => agent.turn({ text, origin: PERSONAL, looks: true, conversation });
  const make = (t: string, id: string, values: Record<string, unknown>) =>
    env.store.create(
      t,
      Object.fromEntries(Object.entries(values).map(([k, v]) => [k, own(v)])),
      { actor: "user" },
      id,
    ).entity.id;
  const told = () =>
    m.requests
      .filter((q) => q.chat)
      .map((q) =>
        JSON.stringify(q.input).replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, "p"),
      );
  const day = (id: string, f = "f_dia") => env.store.get(id)?.entity.values[f];
  const left = (r: { notices: { code: string; in?: string[] }[] }) =>
    r.notices.filter((x) => x.code === "left-appointment").flatMap((x) => x.in ?? []);
  const twice = (r: { notices: { code: string }[] }) =>
    r.notices.filter((x) => x.code === "twice").length;
  return { env, agent, say, make, told, day, left, twice };
}
const plan = (id: string): C => ["entities_update", { id, values: { dia: MONDAY } }];
const task = (id: string): C => ["entities_update", { id, values: { fecha: MONDAY } }];

describe("D-195 · R1 · the model is told the same", () => {
  const shut = { value: "x", label: { ...OWN, noModel: true as const } };
  async function run(steps: ChatAnswer[], on?: [string, string, unknown]) {
    const s = start([...steps, says("Hecho.")]);
    s.make("t_tarea", "e_a", { f_titulo: "Banco", f_fecha: TODAY });
    s.make("t_plan", "e_d", { f_que: "Dentista", f_dia: TODAY });
    if (on) s.env.store.update(on[0], { [on[1]]: on[2] } as never, { actor: "user" });
    await s.say("pasa lo de hoy al lunes");
    return { told: s.told(), day: s.day("e_d") };
  }
  const both = [calls(task("e_a"), plan("e_d"))];
  it.each([["closed", shut]])("control, %s: an appointment alone", async (_n, v) => {
    expect((await run([calls(plan("e_d"))], ["e_d", "f_apunte", v])).told).toEqual(
      (await run([calls(plan("e_d"))])).told,
    );
  });
  it.each([["closed", shut]])("%s: a field of the appointment", async (_n, v) => {
    expect((await run(both, ["e_d", "f_apunte", v])).told).toEqual((await run(both)).told);
  });
  it.each([["closed", shut]])("%s: a field of the TASK moved before it", async (_n, v) => {
    expect((await run(both, ["e_a", "f_nota", v])).told).toEqual((await run(both)).told);
  });
  const closed = (value: unknown) => ({ value, label: { ...OWN, noModel: true as const } });
  it.each([
    ["the appointment's title, one he named", "e_d", "f_que", "Lunes", "Notaría"],
    ["its day", "e_d", "f_dia", TODAY, "2026-10-21"],
    ["its hour", "e_d", "f_hora", "10:00", "18:30"],
    ["its end", "e_d", "f_fin", "11:00", "19:00"],
    ["the task's day", "e_a", "f_fecha", TODAY, MONDAY],
    ["the task's box", "e_a", "f_hecho", true, false],
  ])("closed, one value or another: %s", async (_n, id, f, one, other) => {
    const x = await run(both, [id, f, closed(one)]);
    expect(x.told).toEqual((await run(both, [id, f, closed(other)])).told);
    // And the appointment stays in both: what it is called or when it was decides nothing.
    if (f !== "f_dia") expect(x.day).toBe(TODAY);
  });
});

describe("D-195 · appointments, however the model groups its calls", () => {
  const acc = (answers: ChatAnswer[]) => {
    const s = start(answers);
    s.make("t_tarea", "e_a", { f_titulo: "Banco", f_fecha: TODAY });
    s.make("t_tarea", "e_b", { f_titulo: "Pintura", f_fecha: TODAY });
    s.make("t_plan", "e_d", { f_que: "Dentista", f_dia: TODAY });
    s.make("t_plan", "e_n", { f_que: "Notaria", f_dia: TODAY });
    return s;
  };
  it("the appointment in a round of its own, the tasks in the next", async () => {
    const s = acc([calls(plan("e_d")), calls(task("e_a"), task("e_b")), says("Hecho.")]);
    await s.say("pasa lo de hoy al lunes");
    expect(s.day("e_d")).toBe(TODAY);
  });
  it("the turn undone: the tasks go back too, and the appointment is where it always was", async () => {
    const s = acc([calls(task("e_a"), plan("e_d")), says("Hecho.")]);
    const r = await s.say("pasa lo de hoy al lunes");
    expect([s.day("e_a", "f_fecha"), s.day("e_d")]).toEqual([MONDAY, TODAY]);
    // What it did is the task alone: the appointment is as it was, and there is nothing to choose.
    expect(didOf(s.env.store, r.run)).toEqual([{ id: "e_a", action: "update" }]);
    s.agent.undoRun(r.run);
    expect([s.day("e_a", "f_fecha"), s.day("e_d")]).toEqual([TODAY, TODAY]);
    expect(didOf(s.env.store, r.run)).toEqual([]);
  });
  it("of three moved, one is taken back alone, and the rest after with the whole Undo", async () => {
    const s = acc([
      calls(task("e_a"), task("e_b"), ["entities_delete", { id: "e_n" }]),
      says("Hecho."),
    ]);
    const w = await s.say("pasa el banco y la pintura al lunes y quita la notaria");
    const r = await s.agent.confirm(w.run, w.pending?.id as string, "personal");
    expect(r.several).toBe(true);
    expect(didOf(s.env.store, r.run).map((d) => d.action)).toEqual(["update", "update", "delete"]);
    s.env.store.undoRun(r.run, { actor: "user" }, ["e_a", "e_n"]);
    expect([s.day("e_a", "f_fecha"), s.day("e_b", "f_fecha")]).toEqual([TODAY, MONDAY]);
    expect(s.env.store.get("e_n")?.entity.deleted).toBeUndefined();
    expect(didOf(s.env.store, r.run)).toEqual([{ id: "e_b", action: "update" }]);
    s.agent.undoRun(r.run);
    expect(s.day("e_b", "f_fecha")).toBe(TODAY);
  });
  it("one he changed by hand while the turn waited for his card stays as he left it", async () => {
    const s = acc([
      calls(task("e_a"), plan("e_d"), ["entities_delete", { id: "e_b" }]),
      says("Hecho."),
    ]);
    const r = await s.say("pasa lo de hoy al lunes y quita la pintura");
    s.env.store.update("e_d", { f_dia: own("2026-10-29") } as never, { actor: "user" });
    const end = await s.agent.confirm(r.run, r.pending?.id as string, "personal");
    expect([end.status, s.day("e_d"), s.left(end)]).toEqual(["done", "2026-10-29", []]);
  });
  it("two appointments and no task: both the same", async () => {
    const s = acc([calls(plan("e_d"), plan("e_n")), says("Hecho.")]);
    const r = await s.say("pasa lo de hoy al lunes");
    expect([s.day("e_d"), s.day("e_n"), s.left(r)]).toEqual([
      TODAY,
      TODAY,
      ["Dentista", "Notaria"],
    ]);
  });
  it("the model insists after «not moved»: what he is told is true", async () => {
    const s = acc([calls(plan("e_d"), plan("e_n")), calls(plan("e_d")), says("Hecho.")]);
    const r = await s.say("pasa lo de hoy al lunes");
    expect(s.left(r).includes("Dentista")).toBe(s.day("e_d") === TODAY);
  });
  it("one appointment alone, its day and its hour in two calls, is moved", async () => {
    const s = acc([
      calls(plan("e_d"), ["entities_update", { id: "e_d", values: { hora: "11:00" } }]),
      says("Hecho."),
    ]);
    const r = await s.say("pásala al lunes a las 11");
    expect([s.day("e_d"), s.left(r)]).toEqual([MONDAY, []]);
  });
  it("one moved and a task only ticked", async () => {
    const s = acc([
      calls(plan("e_d"), ["entities_update", { id: "e_a", values: { hecho: true } }]),
      says("Hecho."),
    ]);
    await s.say("pásala al lunes, y lo del banco ya está");
    expect(s.day("e_d")).toBe(MONDAY);
  });
  it("named by a short title", async () => {
    const s = acc([calls(task("e_a"), plan("e_i")), says("Hecho.")]);
    s.make("t_plan", "e_i", { f_que: "ITV", f_dia: TODAY });
    await s.say("pasa el banco y la ITV al lunes");
    expect(s.day("e_i")).toBe(MONDAY);
  });
  it("walked with for_each", async () => {
    const s = acc([
      calls(["entities_query", { type: "plan" }]),
      calls(["entities_update", { id: "$item.id", values: { dia: MONDAY }, for_each: "$c1" }]),
      says("Hecho."),
    ]);
    const r = await s.say("pasa lo de hoy al lunes");
    expect([s.day("e_d"), s.day("e_n"), s.left(r).length]).toEqual([TODAY, TODAY, 2]);
  });
});

describe("D-195 · the same thing twice", () => {
  const add = calls([
    "entities_create",
    { type: "recado", values: { que: "Leche", inicio: "2026-10-20T16:00:00Z" } },
  ]);
  it("the same day at another hour, in a collection whose day is an instant", async () => {
    const s = start([add, says("Hecho.")]);
    s.make("t_rec", "e_l", { f_r: "Leche", f_ini: "2026-10-20T09:00:00Z" });
    expect(s.twice(await s.say("apunta leche"))).toBe(1);
  });
  it("control: the same instant", async () => {
    const s = start([add, says("Hecho.")]);
    s.make("t_rec", "e_l", { f_r: "Leche", f_ini: "2026-10-20T16:00:00Z" });
    expect(s.twice(await s.say("apunta leche"))).toBe(1);
  });
  it("in a daughter collection", async () => {
    const s = start([
      calls(["entities_create", { type: "tarea", values: { titulo: "Leche" } }]),
      says("Hecho."),
    ]);
    s.env.store.applySchema(
      {
        op: "create_type",
        type: { ...type("t_hija", "hija", []), titleField: "f_titulo", parent: "t_tarea" },
      } as never,
      { actor: "import" },
    );
    s.make("t_hija", "e_h", { f_titulo: "Leche" });
    expect(s.twice(await s.say("apunta leche"))).toBe(1);
  });
});

describe("D-195 · a card asked again", () => {
  const del = (id: string): C => ["entities_delete", { id }];
  const acc = (answers: ChatAnswer[]) => {
    const s = start(answers);
    s.make("t_tarea", "e_l", { f_titulo: "Leche" });
    s.make("t_tarea", "e_p", { f_titulo: "Pan" });
    s.make("t_tarea", "e_a", { f_titulo: "Banco", f_fecha: TODAY });
    s.make("t_plan", "e_d", { f_que: "Dentista", f_dia: TODAY });
    return s;
  };
  it("the earlier turn had another thing to do after its card: it is not lost in silence", async () => {
    const s = acc([calls(del("e_l"), del("e_p")), calls(del("e_l")), says("Hecho.")]);
    const one = await s.say("quita la leche y el pan");
    const two = await s.say("sí, la leche");
    const end = await s.agent.confirm(two.run, two.pending?.id as string, "personal");
    const late = await s.agent.confirm(one.run, one.pending?.id as string, "personal");
    // Its card stays, for there was more to do after it; pressed late, it says that it is of before.
    expect([two.asksAgain, end.status, late.error]).toEqual([undefined, "done", "card-stale"]);
  });
  it("the earlier turn left an appointment before its card: he is told", async () => {
    const s = acc([calls(task("e_a"), plan("e_d"), del("e_l")), calls(del("e_l")), says("Hecho.")]);
    const one = await s.say("pasa lo de hoy al lunes y quita la leche");
    const two = await s.say("sí");
    const end = await s.agent.confirm(two.run, two.pending?.id as string, "personal");
    expect([two.asksAgain, s.day("e_d"), s.left(end)]).toEqual([[one.run], TODAY, ["Dentista"]]);
  });
  it("an earlier turn that reaches the card of a later one does not close the later", async () => {
    const s = acc([
      calls(del("e_l"), del("e_p")),
      calls(del("e_p")),
      says("Hecho."),
      says("Hecho."),
    ]);
    const one = await s.say("quita la leche y el pan");
    await s.say("quita el pan");
    const on = await s.agent.confirm(one.run, one.pending?.id as string, "personal");
    expect(on.asksAgain).toBeUndefined();
  });
  it("the earlier turn walked a list with for_each and waits on its first: the rest is not lost in silence", async () => {
    const s = acc([
      calls(["entities_query", { type: "tarea", field: "titulo", contains: "a" }]),
      calls(["entities_delete", { id: "$item.id", for_each: "$c1" }]),
      calls(del("e_tarea1")),
      says("Hecho."),
    ]);
    const one = await s.say("borra esas");
    expect(one.pending?.kind).toBe("confirm");
    const two = await s.say("sí, el pan");
    expect(two.asksAgain).toBeUndefined();
  });
  it("two turns at once: a card replaced while its «Sí» runs is done once", async () => {
    const s = acc([calls(del("e_l")), calls(del("e_l")), says("a"), says("b")]);
    const one = await s.say("quita la leche");
    const yes = s.agent.confirm(one.run, one.pending?.id as string, "personal");
    await s.say("sí");
    const r = await yes;
    expect(r.status).toBe("done");
  });
});
