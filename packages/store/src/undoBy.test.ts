/** «Deshacer lo que hizo este asistente desde ayer» (undoBy.ts): what goes back, what stays and what is told. */
import { label, type SchemaOp, type TypeDef } from "@boni/entities";
import { clock, TIMED, under } from "@boni/pace";
import { afterEach, describe, expect, it } from "vitest";
import { BODY, type OpMeta, openUserStore, StoreError, type UserStore } from "./store.ts";
import { UNDO_BY_MAX } from "./undoBy.ts";

const OWNER = label("user", "public", [{ kind: "turn", id: "t1" }]);
const ana: OpMeta = { actor: "user", device: "portatil" };
const BOT = "mcp:portatil";
const bot = (run: string): OpMeta => ({ actor: "agent", run, by: BOT, device: "portatil" });
const back: OpMeta = { actor: "user", device: "portatil", run: "undo1" };

const tarea = (): TypeDef => ({
  id: "t_tarea",
  key: "tarea",
  name: "Tarea",
  fields: ["a", "b", "c"].map((k) => ({
    id: `f_${k}`,
    key: k,
    name: k,
    type: "text" as const,
    label: OWNER,
  })),
  titleField: "f_a",
  sensitivity: "personal",
  schemaVersion: 1,
  label: OWNER,
});
const open: UserStore[] = [];
afterEach(() => {
  for (const s of open.splice(0)) s.close();
});
/** A store whose clock moves one for each reading, so a moment is between two changes. */
function start(o: { history?: "ops" } = {}) {
  const t = { at: 1_000 };
  const s = openUserStore(":memory:", { now: () => ++t.at, ...o });
  open.push(s);
  s.applySchema({ op: "create_type", type: tarea() }, ana);
  return { s, now: () => ++t.at };
}
const w = (values: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(values).map(([k, value]) => [
      k === BODY ? BODY : `f_${k}`,
      { value, label: OWNER },
    ]),
  );
const values = (s: UserStore, id: string) => {
  const e = s.get(id)?.entity;
  const v = e?.values ?? {};
  return [v.f_a, v.f_b, v.f_c].map((x) => x ?? "-").join("");
};

describe.each([{}, { history: "ops" as const }])("with the history as %o", (mode) => {
  it("DT-17: what an actor did since a moment goes back, in many runs, and what it did before stays", () => {
    const { s, now } = start(mode);
    const x = s.create("t_tarea", w({ a: "1" }), ana).entity.id;
    const y = s.create("t_tarea", w({ a: "2" }), ana).entity.id;
    s.update(x, w({ b: "v" }), bot("r1"));
    const since = now();
    s.update(x, w({ b: "w" }), bot("r2"));
    s.update(x, w({ c: "z" }), bot("r3"));
    const z = s.create("t_tarea", w({ a: "3" }), bot("r3")).entity.id;
    s.remove(y, bot("r4"));
    expect(s.actorsSince(since)).toMatchObject([{ who: BOT, changes: 4, records: 3 }]);
    const at = s.version();
    const would = s.undoBy(BOT, since, back, { dry: true });
    expect(s.version()).toBe(at);
    const did = s.undoBy(BOT, since, back);
    expect(did).toEqual(would);
    expect(did).toMatchObject({ changes: 4, kept: [] });
    expect(did.records.toSorted()).toEqual([x, y, z].toSorted());
    expect(did.runs.toSorted()).toEqual(["r2", "r3", "r4"]);
    expect(values(s, x)).toBe("1v-");
    expect(s.get(y)?.entity.deleted).toBeUndefined();
    expect(s.get(z)?.entity.deleted).toBeDefined();
    // Again there is nothing left; and it can be taken back itself, as any run.
    expect(s.undoBy(BOT, since, { ...back, run: "undo2" })).toMatchObject({ changes: 0, kept: [] });
    s.undoRun("undo1", ana);
    expect(values(s, x)).toBe("1wz");
    expect(s.get(y)?.entity.deleted).toBeDefined();
  });

  it("DT-17: a field another changed after is not overwritten: it is said which, and the rest goes back", () => {
    const { s, now } = start(mode);
    const x = s.create("t_tarea", w({ a: "1", b: "2", c: "3", [BODY]: "uno" }), ana).entity.id;
    const since = now();
    s.update(x, w({ a: "x", b: "y", [BODY]: "dos" }), bot("r1"));
    s.update(x, w({ b: "mía" }), ana);
    s.update(x, w({ a: "z" }), bot("r2"));
    s.update(x, w({ c: "9" }), ana);
    const r = s.undoBy(BOT, since, back);
    expect(r).toEqual({
      changes: 2,
      records: [x],
      kept: [{ target: x, field: "f_b", by: "user:portatil" }],
      runs: [],
    });
    expect(values(s, x)).toBe("1mía9");
    expect(s.get(x)?.entity.body).toBe("uno");
  });

  it("DT-17: what others wrote before the actor's last stretch is what goes back", () => {
    const { s, now } = start(mode);
    const x = s.create("t_tarea", w({ a: "1" }), ana).entity.id;
    const since = now();
    s.update(x, w({ a: "bot" }), bot("r1"));
    s.update(x, w({ a: "ana" }), ana);
    s.update(x, w({ a: "bot2" }), bot("r2"));
    s.update(x, w({ a: "bot3" }), bot("r2"));
    s.undoBy(BOT, since, back);
    expect(values(s, x)).toBe("ana--");
  });

  it("DT-17: a record of the actor's that another edited since stays whole, and it is said", () => {
    const { s, now } = start(mode);
    const since = now();
    const x = s.create("t_tarea", w({ a: "1" }), bot("r1")).entity.id;
    s.update(x, w({ b: "2" }), ana);
    expect(s.undoBy(BOT, since, back)).toMatchObject({
      changes: 0,
      records: [],
      kept: [{ target: x, field: null, by: "user:portatil" }],
    });
    expect(values(s, x)).toBe("12-");
  });

  it("DT-17: a record it brought back from the trash and another changed after stays, and it is said", () => {
    const { s, now } = start(mode);
    const x = s.create("t_tarea", w({ a: "1" }), ana).entity.id;
    s.remove(x, ana);
    const since = now();
    s.restore(x, bot("r1"));
    s.update(x, w({ b: "2" }), ana);
    expect(s.undoBy(BOT, since, back).kept).toEqual([
      { target: x, field: null, by: "user:portatil" },
    ]);
    expect(s.get(x)?.entity.deleted).toBeUndefined();
    expect(values(s, x)).toBe("12-");
  });

  it("DT-17: nothing goes back into a collection that has no such column, or where it is of another kind", () => {
    const { s, now } = start(mode);
    const [, b, ...rest] = tarea().fields;
    const plain = { ...tarea(), fields: tarea().fields.filter((f) => f.id !== "f_b") };
    s.applySchema(
      { op: "create_type", type: { ...plain, id: "t_sin", key: "sin", name: "Sin" } },
      ana,
    );
    const number = { ...(b as (typeof rest)[number]), type: "number" as const };
    s.applySchema(
      {
        op: "create_type",
        type: {
          ...plain,
          id: "t_num",
          key: "num",
          name: "Num",
          fields: [...plain.fields, number],
        },
      },
      ana,
    );
    for (const to of ["t_sin", "t_num"]) {
      const x = s.create("t_tarea", w({ a: "1", b: "texto" }), ana).entity.id;
      const since = now();
      s.update(x, w({ b: null, a: "bot" }), bot("r1"));
      s.retype(x, to, ana);
      const r = s.undoBy(BOT, since, back);
      expect(r.kept).toEqual([{ target: x, field: "f_b", by: "user:portatil" }]);
      expect(values(s, x)).toBe("1--");
    }
  });

  it("DT-17: a run that did something before that moment is not undone whole", () => {
    const { s, now } = start(mode);
    const x = s.create("t_tarea", w({ a: "1" }), ana).entity.id;
    s.update(x, w({ b: "antes" }), bot("r1"));
    const since = now();
    s.update(x, w({ c: "x" }), bot("r1"));
    s.update(x, w({ a: "2" }), bot("r2"));
    expect(s.undoBy(BOT, since, back).runs).toEqual(["r2"]);
    expect(values(s, x)).toBe("1antes-");
  });

  it("DT-17: a record the actor deleted comes back with what another had written meanwhile", () => {
    const { s, now } = start(mode);
    const x = s.create("t_tarea", w({ a: "1" }), ana).entity.id;
    const since = now();
    s.update(x, w({ b: "bot" }), bot("r1"));
    s.update(x, w({ c: "ana" }), ana);
    s.remove(x, bot("r2"));
    expect(s.undoBy(BOT, since, back)).toMatchObject({ changes: 2, kept: [] });
    expect(s.get(x)?.entity.deleted).toBeUndefined();
    expect(values(s, x)).toBe("1-ana");
  });

  it("DT-17: what was already taken back is neither undone again nor told as another's", () => {
    const { s, now } = start(mode);
    const x = s.create("t_tarea", w({ a: "1" }), ana).entity.id;
    const since = now();
    s.update(x, w({ a: "bot" }), bot("r1"));
    s.undoRun("r1", ana);
    s.update(x, w({ b: "ana" }), ana);
    s.update(x, w({ c: "bot" }), bot("r2"));
    expect(s.undoBy(BOT, since, back)).toMatchObject({ changes: 1, kept: [] });
    expect(values(s, x)).toBe("1ana-");
  });

  it("DT-17: a column it made goes back when nobody used it, and is told when another changed it after", () => {
    const { s, now } = start(mode);
    const since = now();
    const add = (id: string): SchemaOp => ({
      op: "add_field",
      type: "t_tarea",
      field: { id, key: id, name: id, type: "text", label: OWNER },
    });
    s.applySchema(add("f_uno"), bot("r1"));
    const r = s.undoBy(BOT, since, back);
    expect(r).toMatchObject({ changes: 1, records: [], kept: [] });
    const has = () => s.schema().types.t_tarea?.fields.some((f) => f.id === "f_dos" && !f.archived);
    s.applySchema(add("f_dos"), bot("r2"));
    s.applySchema(
      {
        op: "rename_field",
        type: "t_tarea",
        field: "f_dos",
        key: "f_dos",
        name: "Mío",
        label: OWNER,
      },
      ana,
    );
    expect(s.undoBy(BOT, since, { ...back, run: "undo2" }).kept).toMatchObject([
      { target: "t_tarea", field: null },
    ]);
    expect(has()).toBe(true);
  });

  it("DT-17: a column or a collection it made stays while another has something in it, also in the trash, and it is said whose", () => {
    const { s, now } = start(mode);
    const x = s.create("t_tarea", w({ a: "1" }), ana).entity.id;
    const since = now();
    const field = { id: "f_nota", key: "nota", name: "Nota", type: "text" as const, label: OWNER };
    s.applySchema({ op: "add_field", type: "t_tarea", field }, bot("r1"));
    s.update(x, w({ nota: "del robot" }), bot("r1"));
    s.update(x, w({ nota: "mía" }), ana);
    s.remove(x, ana);
    s.applySchema(
      { op: "create_type", type: { ...tarea(), id: "t_nueva", key: "nueva", name: "Nueva" } },
      bot("r2"),
    );
    const y = s.create("t_nueva", w({ a: "mía" }), ana).entity.id;
    const kept = s.undoBy(BOT, since, back).kept;
    expect(kept).toContainEqual({ target: "t_tarea", field: "f_nota", by: "user:portatil" });
    expect(kept).toContainEqual({ target: "t_nueva", field: null, by: "user:portatil" });
    expect(s.schema().types.t_tarea?.fields.find((f) => f.id === "f_nota")?.archived).toBeFalsy();
    expect(s.schema().types.t_nueva?.archived).toBeFalsy();
    expect(s.get(x)?.entity.values.f_nota).toBe("mía");
    expect(values(s, y)).toBe("mía--");
  });

  it("DT-17: a column it made stays for what another wrote in it under its own last word, and its changes there before it are said", () => {
    const { s, now } = start(mode);
    const x = s.create("t_tarea", w({ a: "1" }), ana).entity.id;
    const since = now();
    const field = { id: "f_nota", key: "nota", name: "Nota", type: "text" as const, label: OWNER };
    const name = { op: "rename_field", type: "t_tarea", field: "f_b", key: "b" } as const;
    s.applySchema({ ...name, name: "Otra", label: OWNER }, bot("r1"));
    s.applySchema({ op: "add_field", type: "t_tarea", field }, bot("r2"));
    s.update(x, w({ nota: "mía" }), ana);
    s.update(x, w({ nota: null }), bot("r3"));
    s.update(x, w({ c: "mía" }), ana);
    const r = s.undoBy(BOT, since, back);
    expect(r).toMatchObject({
      changes: 1,
      kept: [
        { target: "t_tarea", field: "f_nota", by: "user:portatil" },
        // The name it gave another column before: nothing of a collection goes back from under a later change.
        { target: "t_tarea", field: null, by: null },
      ],
      runs: ["r3"],
    });
    const fields = s.schema().types.t_tarea?.fields.filter((f) => !f.archived);
    expect(fields?.map((f) => f.name)).toEqual(["a", "Otra", "c", "Nota"]);
    expect(s.get(x)?.entity.values.f_nota).toBe("mía");
  });

  it("DT-17: of a text, what is left of its words though another wrote among them is said; of a value, nothing is", () => {
    const { s, now } = start(mode);
    const x = s.create("t_tarea", w({ a: "1", b: "2027-01-01", [BODY]: "Uno." }), ana).entity.id;
    const since = now();
    const said = "Uno.\n\nLa reserva es a las nueve.";
    s.update(x, w({ b: "2027-03-01", [BODY]: said }), bot("r1"));
    s.update(x, w({ b: "2027-03-05", [BODY]: said.replace("nueve", "diez") }), ana);
    s.update(
      x,
      w({ b: "2027-04-01", [BODY]: `${said.replace("nueve", "diez")}\n\nFin.` }),
      bot("r2"),
    );
    expect(s.undoBy(BOT, since, back).kept).toEqual([
      { target: x, field: BODY, by: "user:portatil" },
    ]);
    expect(s.get(x)?.entity.values.f_b).toBe("2027-03-05");
    expect(s.get(x)?.entity.body).toBe(said.replace("nueve", "diez"));
  });

  it("DT-17: of a text another changed before the actor's words, those words are still said", () => {
    const { s, now } = start(mode);
    const x = s.create("t_tarea", w({ a: "1", [BODY]: "Uno." }), ana).entity.id;
    const since = now();
    s.update(x, w({ [BODY]: "Uno. Del robot" }), bot("r1"));
    s.update(x, w({ [BODY]: "Primero. Del robot" }), ana);
    s.update(x, w({ [BODY]: "Primero. Del robot\n\nFin" }), bot("r2"));
    expect(s.undoBy(BOT, since, back).kept).toEqual([
      { target: x, field: BODY, by: "user:portatil" },
    ]);
  });

  it("DT-17: of a text another wrote whole again, with none of its words left, nothing is said", () => {
    const { s, now } = start(mode);
    const x = s.create("t_tarea", w({ a: "1", [BODY]: "Uno." }), ana).entity.id;
    const since = now();
    s.update(x, w({ [BODY]: "Uno. Del robot" }), bot("r1"));
    s.update(x, w({ [BODY]: "Uno. Mío" }), ana);
    s.update(x, w({ [BODY]: "Uno. Mío\n\nFin" }), bot("r2"));
    expect(s.undoBy(BOT, since, back).kept).toEqual([]);
    expect(s.get(x)?.entity.body).toBe("Uno. Mío");
  });

  it("DT-17: what it wrote in a text under another's words stays with them, and it is said", () => {
    const { s, now } = start(mode);
    const x = s.create("t_tarea", w({ a: "1", [BODY]: "Uno.\n\nDos." }), ana).entity.id;
    const since = now();
    s.update(x, w({ [BODY]: "Uno.\n\nDel robot.\n\nDos." }), bot("r1"));
    s.update(x, w({ [BODY]: "Uno.\n\nDel robot.\n\nDos, mías." }), ana);
    s.update(x, w({ [BODY]: "Uno.\n\nDel robot.\n\nDos, mías.\n\nFin." }), bot("r2"));
    const r = s.undoBy(BOT, since, back);
    expect(s.get(x)?.entity.body).toBe("Uno.\n\nDel robot.\n\nDos, mías.");
    expect(r.kept).toEqual([{ target: x, field: BODY, by: "user:portatil" }]);
    expect(r.runs).toEqual([]);
  });

  it("DT-17: a record it took out of the trash and put back in it stays in it, as another left it", () => {
    const { s, now } = start(mode);
    const x = s.create("t_tarea", w({ a: "1" }), ana).entity.id;
    s.remove(x, ana);
    const since = now();
    s.restore(x, bot("r1"));
    s.remove(x, bot("r2"));
    s.update(x, w({ b: "2" }), ana);
    expect(s.undoBy(BOT, since, back).kept).toEqual([]);
    expect(s.get(x)?.entity.deleted).toBeDefined();
  });

  it("DT-17: undoing what one did, brought back since, does not touch what another did again", () => {
    const { s, now } = start(mode);
    const x = s.create("t_tarea", w({ a: "1", b: "1" }), ana).entity.id;
    const since = now();
    s.update(x, w({ a: "bot" }), bot("r1"));
    s.update(x, w({ b: "ana" }), ana);
    // The person takes back what the assistant did, and then that: both are of its own hand.
    s.undoBy(BOT, since, back);
    expect(values(s, x)).toBe("1ana-");
    s.undoRun("undo1", ana);
    expect(values(s, x)).toBe("botana-");
    s.undoBy("user:portatil", since, { ...back, run: "undo2" });
    expect(values(s, x)).toBe("bot1-");
  });

  it("DT-17: many random lives: each field holds what a plain account of them says", () => {
    let seed = 11;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return (seed >> 8) % n;
    };
    for (let life = 0; life < 40; life++) {
      const { s, now } = start(mode);
      const ids = [0, 1].map((i) => s.create("t_tarea", w({ a: `n${i}` }), ana).entity.id);
      // By record and field: who left each value, in order, since the moment.
      const said = new Map<string, { who: string; v: string }[]>();
      const since = now();
      const first = new Map(ids.map((id) => [id, { ...s.get(id)?.entity.values }]));
      for (let k = 0; k < 14; k++) {
        const id = ids[rnd(2)] as string;
        const mine = rnd(2) === 0;
        const f = ["a", "b", "c"][rnd(3)] as string;
        const v = `v${rnd(4)}`;
        const was = s.get(id)?.entity.values[`f_${f}`] ?? null;
        s.update(id, w({ [f]: v }), mine ? bot(`r${k}`) : ana);
        if (was !== v)
          said.set(`${id}.${f}`, [
            ...(said.get(`${id}.${f}`) ?? []),
            { who: mine ? BOT : "ana", v },
          ]);
      }
      const r = s.undoBy(BOT, since, back);
      for (const id of ids)
        for (const f of ["a", "b", "c"]) {
          const line = said.get(`${id}.${f}`) ?? [];
          const last = line.findLast((x) => x.who === "ana");
          const start = first.get(id)?.[`f_${f}`] ?? null;
          expect(s.get(id)?.entity.values[`f_${f}`] ?? null, `life ${life} ${f}`).toBe(
            last?.v ?? start,
          );
          // Told only when the actor's value there is another's now, and not the one it found.
          if (r.kept.some((k) => k.target === id && k.field === `f_${f}`))
            expect(line.at(-1)?.who).toBe("ana");
        }
    }
  });
});

it("DT-17: an automation is itself, whatever device its runs were for, and never the person's hand", () => {
  const { s, now } = start();
  const x = s.create("t_tarea", w({ a: "1" }), ana).entity.id;
  const since = now();
  s.journal.createAutomationRun({
    id: "a1",
    automation: "auto1",
    version: 1,
    test: false,
    state: "running",
    trigger: "t",
    fields: "{}",
    startedBy: "schedule",
    device: null,
    retryOf: null,
    at: now(),
    started: now(),
    doc: null,
  });
  s.update(x, w({ b: "auto" }), { actor: "user", device: "portatil", run: "a1" });
  s.update(x, w({ c: "ana" }), ana);
  expect(s.actorsSince(since).map((a) => a.who)).toEqual(["user:portatil", "automation:auto1"]);
  s.undoBy("automation:auto1", since, back);
  expect(values(s, x)).toBe("1-ana");
});

it("DT-17: more changes than it takes at once are refused, and nothing is written", () => {
  const { s, now } = start();
  const since = now();
  const x = s.create("t_tarea", w({ a: "1" }), ana).entity.id;
  s.batch(() => {
    for (let i = 0; i <= UNDO_BY_MAX; i++) s.update(x, w({ a: `${i}` }), bot("r1"));
  });
  const at = s.version();
  let code = "";
  try {
    s.undoBy(BOT, since, back);
  } catch (e) {
    code = e instanceof StoreError ? e.code : "";
  }
  expect([code, s.version()]).toEqual(["too-big", at]);
});

it("DT-17: the most it takes back at once, over a big store, is done in a moment", {
  ...TIMED,
  timeout: 120_000,
}, () => {
  const { s, now } = start();
  const ids = s.batch(() =>
    Array.from(
      { length: 5_000 },
      (_, i) => s.create("t_tarea", w({ a: `n${i}`, [BODY]: "x".repeat(2_000) }), ana).entity.id,
    ),
  );
  const since = now();
  s.batch(() => {
    for (const [i, id] of ids.slice(0, UNDO_BY_MAX / 2).entries()) {
      s.update(id, w({ b: "x" }), bot(`r${i}`));
      if (i % 2) s.update(id, w({ c: "ana" }), ana);
      s.update(id, w({ a: "y" }), bot(`r${i}`));
    }
  });
  const t = clock();
  expect(s.undoBy(BOT, since, back).changes).toBe(UNDO_BY_MAX);
  under(clock() - t, 3_000, "clock", "undoBy");
});
