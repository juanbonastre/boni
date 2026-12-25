/** What a call names is put by the names the tools go by before anything judges it, keeps it or shows it (D-103). */
import { afterEach, describe, expect, it } from "vitest";
import { fakePlanner } from "../src/providers.ts";
import { asNamed } from "../src/tools.ts";
import { codeLabel, leaf, plain, rec, type Val } from "../src/values.ts";
import { type Env, makeEnv } from "./fixture.ts";

let env: Env;
afterEach(() => env?.close());
const code = codeLabel("prueba");
const NAME = "Lista de cosas";
/** The fixture's tasks, called another thing than their key. */
const renamed = () => {
  const label = env.store.schema().types.t_tarea?.label;
  if (!label) throw new Error("no tasks");
  env.store.applySchema(
    { op: "rename_type", type: "t_tarea", key: "tarea", name: NAME, label },
    { actor: "user" },
  );
};
const said = (tool: string, args: Record<string, Val>) => {
  const def = env.registry.get(tool);
  if (!def) throw new Error(tool);
  const out = asNamed(env.store as never, def, args);
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, plain(v)]));
};
const v = (x: string) => leaf(x, code);

describe("the names of a call (D-103)", () => {
  it("D-103 · a collection and its fields are put by their keys however they are said; what is none stays, and is refused by the tool", () => {
    env = makeEnv([]);
    renamed();
    for (const type of ["lista de COSAS", "lista_de_cosas", "Tarea", "tarea", "t_tarea"]) {
      expect(
        said("entities.create", {
          type: v(type),
          values: rec({ Título: v("a"), HECHO: v("b") }, code),
        }),
        type,
      ).toEqual({ type: "tarea", values: { titulo: "a", hecho: "b" } });
      expect(said("entities.query", { type: v(type), field: v("Fecha"), equals: v("x") })).toEqual({
        type: "tarea",
        field: "fecha",
        equals: "x",
      });
    }
    expect(
      said("entities.update", { id: v("e_tarea1"), values: rec({ FECHA: v("x") }, code) }),
    ).toEqual({ id: "e_tarea1", values: { fecha: "x" } });
    expect(said("entities.query", { type: v("Otra cosa"), field: v("Fecha") })).toEqual({
      type: "Otra cosa",
      field: "Fecha",
    });
  });

  it("D-103 · DT-21 · what one may only read by a filter it does not propose either, said by the option's name", async () => {
    env = makeEnv([]);
    const label = env.store.schema().types.t_tarea?.label;
    if (!label) throw new Error("no tasks");
    const options = ["Privado", "Abierto"].map((name) => ({ id: `o_${name}`, name, label }));
    const field = { id: "f_estado", key: "estado", name: "Estado", type: "select", options, label };
    env.store.applySchema(
      { op: "add_field", type: "t_tarea", field: field as never },
      { actor: "user" },
    );
    const actor = "automation:a_ejemplo";
    const filter = [{ field: "f_estado", op: "is", value: "o_Privado" }];
    env.store.access.setPart({ actor, type: "t_tarea", filter, level: "read" }, "user:portatil");
    const make = async (estado: string) => {
      const values = { fn: "obj", args: [{ lit: "titulo" }, { lit: "a" }, { lit: "estado" }] };
      const args = {
        type: { lit: "tarea" },
        values: { ...values, args: [...values.args, { lit: estado }] },
      };
      const plan = { version: 1, steps: [{ id: "c", op: "call", tool: "entities.create", args }] };
      return (await env.agent(fakePlanner([])).boniCall(plan, {}, false, false, [actor])).error;
    };
    expect(await make("privado")).toBe("tool-not-let");
    expect(await make("abierto")).toBeNull();
  });

  it("D-103 · DT-21 · where one may do nothing it leaves no card, however the collection is called, and it is told so", async () => {
    env = makeEnv([]);
    renamed();
    const actor = "automation:a_ejemplo";
    env.store.access.setGrant(actor, "t_tarea", "none", "user:portatil");
    const says = async (type: string, as = actor) => {
      const args = {
        type: { lit: type },
        values: { fn: "obj", args: [{ lit: "title" }, { lit: "a" }] },
      };
      const plan = { version: 1, steps: [{ id: "c", op: "call", tool: "entities.create", args }] };
      const r = await env.agent(fakePlanner([])).boniCall(plan, {}, false, false, [as]);
      return [r.error, r.proposals.length];
    };
    for (const name of ["tarea", "t_tarea", "Lista de cosas", "lista de cosas", "LISTA DE COSAS "])
      expect([name, ...(await says(name))]).toEqual([name, "tool-not-let", 0]);
    expect(await says("Lista de cosas", "automation:a_otra")).toEqual([null, 1]);
  });

  it("D-103 · a proposal keeps the collection's key and says its name, whatever the planner called it", async () => {
    env = makeEnv([{ asunto: "Pan integral", de: "alguien@example.com", cuerpo: "Compra pan" }]);
    renamed();
    const lit = (x: string) => ({ lit: x });
    const plan = {
      version: 1,
      steps: [
        { id: "m", op: "call", tool: "entities.query", args: { type: lit("correo") } },
        {
          id: "c",
          op: "call",
          tool: "entities.create",
          args: {
            type: lit("lista de cosas"),
            values: { fn: "obj", args: [lit("Título"), { ref: "$m.items[0].asunto" }] },
          },
        },
      ],
    };
    const agent = env.agent(fakePlanner([plan]));
    const r = await agent.turn({
      text: "apunta lo del correo",
      origin: { kind: "background", trust: "personal" },
    });
    const p = env.store.journal.proposal(r.proposals[0] as string);
    const rows = (p?.view as { rows: { arg: string }[] } | undefined)?.rows ?? [];
    expect(rows.find((x) => x.arg === "type")).toMatchObject({ value: "tarea", detail: NAME });
    expect(rows.map((x) => x.arg)).toContain("values.titulo");
  });
});
