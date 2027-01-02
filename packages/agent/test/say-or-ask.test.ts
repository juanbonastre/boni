// D-195: a thing to do written down twice is said, an appointment does not move with the tasks of its day unless he says
// so, and a card asked again leaves one that waits, not two.
import { afterEach, describe, expect, it } from "vitest";
import { createConversation } from "../src/conversations.ts";
import type { ChatAnswer } from "../src/providers.ts";
import { ScriptedProvider } from "../src/providers.ts";
import { namesIt } from "../src/sayOrAsk.ts";
import { type Env, field, makeEnv, OWNER, PERSONAL, type } from "./fixture.ts";

const envs: Env[] = [];
afterEach(() => {
  for (const e of envs.splice(0)) e.close();
});
const calls = (...cs: [string, Record<string, unknown>][]): ChatAnswer => ({
  text: "",
  calls: cs.map(([name, args], i) => ({ id: `t${i}`, name, args })),
});
const says = (text: string): ChatAnswer => ({ text, calls: [] });
const own = (value: unknown) => ({ value, label: OWNER });
const TODAY = "2026-10-20";

/** An account with tasks and a calendar, and a conversation whose model answers these in turn. */
function start(answers: ChatAnswer[]) {
  const env = makeEnv();
  envs.push(env);
  const sys = { actor: "import" as const };
  env.store.applySchema(
    { op: "set_roles", type: "t_tarea", roles: { done: "f_hecho", date: "f_fecha" } },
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
        ]),
        roles: { date: "f_dia", time: "f_hora", endTime: "f_fin" },
      },
    },
    sys,
  );
  const make = (t: string, values: Record<string, unknown>) =>
    env.store.create(t, Object.fromEntries(Object.entries(values).map(([k, v]) => [k, own(v)])), {
      actor: "user",
    }).entity.id;
  let n = 0;
  const m = new ScriptedProvider("anthropic/inventado", () => answers[n++] ?? says("Vale."));
  // Each look at the clock is a second later: which turn came before is known by its time.
  let at = Date.UTC(2026, 9, 20, 10);
  const agent = env.agent(m, undefined, { now: () => (at += 1000) });
  const conversation = createConversation(env.store, { now: 1 });
  const say = (text: string) => agent.turn({ text, origin: PERSONAL, looks: true, conversation });
  const told = (r: { notices: { code: string }[] }, code: string) =>
    r.notices.filter((x) => x.code === code);
  return { env, make, m, agent, say, told };
}

describe("D-195 · the same thing to do, written down twice", () => {
  const add = (titulo: string, more = {}) =>
    calls(["entities_create", { type: "tarea", values: { titulo, ...more } }]);

  it("is said by its title, whatever its capitals and accents", async () => {
    const { make, say, told } = start([add("Limon"), says("Añadido.")]);
    make("t_tarea", { f_titulo: "limón" });
    expect(told(await say("apunta limon"), "twice")).toEqual([
      { code: "twice", n: 1, in: ["Limon"] },
    ]);
  });

  it("not when the other is done, of another day, or deleted, nor for two made in one turn", async () => {
    const { env, make, say, told } = start([
      add("Leche"),
      says("Añadida."),
      add("Regar", { fecha: "2026-10-22" }),
      says("Añadido."),
      add("Pilas"),
      says("Añadidas."),
      calls(
        ["entities_create", { type: "tarea", values: { titulo: "Estirar" } }],
        ["entities_create", { type: "tarea", values: { titulo: "Estirar" } }],
      ),
      says("Dos veces, como pediste."),
    ]);
    make("t_tarea", { f_titulo: "Leche", f_hecho: true });
    make("t_tarea", { f_titulo: "Regar", f_fecha: "2026-10-21" });
    env.store.remove(make("t_tarea", { f_titulo: "Pilas" }), { actor: "user" });
    for (const text of ["leche", "regar el jueves", "pilas", "estirar dos veces"])
      expect(told(await say(text), "twice")).toEqual([]);
  });

  it("not for two appointments of one name", async () => {
    const { make, say, told } = start([
      calls(["entities_create", { type: "plan", values: { que: "Comida", dia: TODAY } }]),
      says("Puesta."),
    ]);
    make("t_plan", { f_que: "Comida", f_dia: TODAY });
    expect(told(await say("otra comida hoy"), "twice")).toEqual([]);
  });
});

describe("D-195 · what there is to do today, moved, and its appointments", () => {
  const move = (id: string, values: Record<string, unknown>): [string, Record<string, unknown>] => [
    "entities_update",
    { id, values },
  ];
  /** Two tasks and the dentist, moved in this order by a model that moves all three. */
  async function moved(text: string, first: "task" | "appointment", then?: string) {
    const answers: ChatAnswer[] = [];
    const s = start(answers);
    const bank = s.make("t_tarea", { f_titulo: "Llamar al banco", f_fecha: TODAY });
    const paint = s.make("t_tarea", { f_titulo: "Comprar pintura", f_fecha: TODAY });
    const dentist = s.make("t_plan", { f_que: "Dentista", f_dia: TODAY, f_hora: "10:00" });
    const tasks = [bank, paint].map((id) => move(id, { fecha: "2026-10-26" }));
    const it = move(dentist, { dia: "2026-10-26" });
    answers.push(calls(...(first === "task" ? [...tasks, it] : [it, ...tasks])), says("Hecho."));
    // Told that the dentist is back on its day, it answers again.
    if (!/dentista/.test(text)) answers.push(says("Hecho."));
    answers.push(calls(it), says("Pasado también."));
    const day = (id: string, f: string) => s.env.store.get(id)?.entity.values[f];
    const r = await s.say(text);
    const at = {
      tasks: [day(bank, "f_fecha"), day(paint, "f_fecha")],
      dentist: day(dentist, "f_dia"),
    };
    const next = then ? await s.say(then) : null;
    return { ...s, r, at, next, after: day(dentist, "f_dia") };
  }
  const MONDAY = "2026-10-26";

  it.each(["task", "appointment"] as const)(
    "stay when he does not name them, %s first, and he is told; moved when he then says so",
    async (first) => {
      const x = await moved("pasa lo de hoy al lunes", first, "sí, también");
      expect(x.at).toEqual({ tasks: [MONDAY, MONDAY], dentist: TODAY });
      expect(x.told(x.r, "left-appointment")).toEqual([
        { code: "left-appointment", n: 1, in: ["Dentista"] },
      ]);
      expect(x.after).toBe(MONDAY);
      expect(x.next && x.told(x.next, "left-appointment")).toEqual([]);
    },
  );

  it("go when he names them", async () => {
    const x = await moved("pasa al lunes el banco, la pintura y el dentista", "task");
    expect(x.at.dentist).toBe(MONDAY);
    expect(x.told(x.r, "left-appointment")).toEqual([]);
  });

  it("one alone is moved with nothing asked", async () => {
    const answers: ChatAnswer[] = [];
    const s = start(answers);
    const id = s.make("t_plan", { f_que: "Dentista", f_dia: TODAY });
    answers.push(calls(move(id, { dia: MONDAY })), says("Hecho."));
    await s.say("pásala al lunes");
    expect(s.env.store.get(id)?.entity.values.f_dia).toBe(MONDAY);
  });

  it("a title is named by a word of it, however it ends", () => {
    expect(namesIt("pasa las reuniones al lunes", "Reunión de vecinos")).toBe(true);
    expect(namesIt("pasa lo de hoy al lunes", "Dentista")).toBe(false);
    expect(namesIt("pasa lo de hoy al lunes", "Cena")).toBe(false);
  });
});

describe("D-195 · a card asked again", () => {
  it("leaves one that waits: the earlier says where, and its «Sí» does nothing", async () => {
    const answers: ChatAnswer[] = [];
    const s = start(answers);
    const id = s.make("t_tarea", { f_titulo: "Leche" });
    const other = s.make("t_tarea", { f_titulo: "Pan" });
    const del = (x: string) => calls(["entities_delete", { id: x }]);
    answers.push(del(id), del(other), del(id), says("Borrada."));
    const first = await s.say("quita la leche");
    const bread = await s.say("y el pan");
    expect(bread.asksAgain).toBeUndefined();
    const again = await s.say("sí sí, borra la leche");
    expect(again.status).toBe("waiting");
    expect(again.asksAgain).toEqual([first.run]);
    const late = await s.agent.confirm(first.run, first.pending?.id as string, "personal");
    expect(late.status).toBe("stopped");
    expect(s.env.store.get(id)?.entity.deleted).toBeUndefined();
    await s.agent.confirm(again.run, again.pending?.id as string, "personal");
    expect(s.env.store.get(id)?.entity.deleted).toBeDefined();
    // The one that asks another thing still waits.
    await s.agent.confirm(bread.run, bread.pending?.id as string, "personal");
    expect(s.env.store.get(other)?.entity.deleted).toBeDefined();
  });
});
