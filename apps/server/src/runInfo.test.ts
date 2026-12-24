import { label } from "@boni/entities";
import { cpu, TIMED, under } from "@boni/pace";
import { openUserStore, type RunRow, type UserStore } from "@boni/store";
import { describe, expect, it } from "vitest";
import { proposalsByRun, runInfo, runMark, touchedBy } from "./runInfo.ts";

/** Invented mail and tasks (never real ones), as the journal and the log keep them. */
const l = label("user", "personal", []);
function env(): UserStore {
  const store = openUserStore(":memory:");
  const type = (id: string, key: string, name: string, fields: [string, string][]) =>
    store.applySchema(
      {
        op: "create_type",
        type: {
          id,
          key,
          name,
          fields: fields.map(([fid, fname]) => ({
            id: fid,
            key: fid.slice(2),
            name: fname,
            type: "text" as const,
            label: l,
          })),
          titleField: fields[0]?.[0] ?? "",
          sensitivity: "personal",
          schemaVersion: 1,
          label: l,
        },
      },
      { actor: "agent" },
    );
  type("t_correo", "correo", "Correos", [
    ["f_asunto", "Asunto"],
    ["f_de", "De"],
    ["f_de_nombre", "De (nombre)"],
  ]);
  type("t_tarea", "tarea", "Tareas", [["f_titulo", "Título"]]);
  return store;
}
const mailOf = (store: UserStore, subject: string) =>
  store.create(
    "t_correo",
    {
      f_asunto: { value: subject, label: l },
      f_de: { value: "coordinacion@example.edu", label: l },
      f_de_nombre: { value: "Coordinación de ejemplo", label: l },
    },
    { actor: "agent" },
  ).entity.id;
/** A background reading of a mail as mail.ts plans it: read it, then (with collections) create. */
function reading(store: UserStore, run: string, mail: string, creates = true) {
  store.journal.startRun({ id: run, turn: null, origin: "background", device: null, started: 1 });
  const plan = {
    steps: [
      { id: "m", op: "call", tool: "entities.get", args: { id: { lit: mail } } },
      ...(creates ? [{ id: "c", op: "call", tool: "entities.create", args: {} }] : []),
    ],
  };
  store.journal.setPlan(run, plan);
  store.journal.finishRun(run, "done", plan, 2);
}
const runOf = (store: UserStore, id: string) =>
  store.journal.runs(50).find((r) => r.id === id) as RunRow;

describe("what each run of the Registro was, and what came of it", () => {
  it("counts every run's proposals in one go, never reading them (task 43: 3,000 of them in ms)", {
    ...TIMED,
    timeout: 120_000,
  }, () => {
    const store = env();
    const mail = mailOf(store, "Actas");
    const states = ["pending", "accepted", "rejected", "postponed", "stale"] as const;
    for (let r = 0; r < 300; r++) {
      reading(store, `r${r}`, mail);
      for (let i = 0; i < 10; i++) {
        const id = `p${r}_${i}`;
        store.journal.addProposal({
          id,
          run: `r${r}`,
          tool: "entities.create",
          args: { values: { big: "x".repeat(2000) }, origins: [] },
          view: { tool: "entities.create", title: "Crear", rows: [] },
          sources: [],
          created: 2,
        });
        const status = states[(r + i) % states.length] as (typeof states)[number];
        if (status !== "pending") store.journal.setProposal(id, status, 3);
      }
    }
    const t0 = cpu();
    const counts = proposalsByRun(store);
    const ms = cpu() - t0;
    console.log(`proposals of 300 runs counted: ${ms.toFixed(1)} ms`);
    under(ms, 100, "cpu", "it");
    expect(counts.size).toBe(300);
    // The same the proposals themselves say.
    const slow = new Map<string, Record<string, number>>();
    for (const p of store.journal.proposals()) {
      const c = slow.get(p.run) ?? { pending: 0, accepted: 0, rejected: 0, postponed: 0, stale: 0 };
      c[p.status] = (c[p.status] ?? 0) + 1;
      slow.set(p.run, c);
    }
    expect(Object.fromEntries(counts)).toEqual(Object.fromEntries(slow));
    expect(counts.get("r0")).toEqual({
      pending: 2,
      accepted: 2,
      rejected: 2,
      postponed: 2,
      stale: 2,
    });
  });

  it("a mail read in the background: its subject and sender, and its proposals by what the owner decided", () => {
    const store = env();
    reading(store, "r1", mailOf(store, "Actas de FUP 1"));
    for (const [id, status] of [
      ["p1", "pending"],
      ["p2", "rejected"],
    ] as const) {
      store.journal.addProposal({
        id,
        run: "r1",
        tool: "entities.create",
        args: { values: {}, origins: [] },
        view: { tool: "entities.create", title: "Crear", rows: [] },
        sources: [],
        created: 2,
      });
      if (status !== "pending") store.journal.setProposal(id, status, 3);
    }
    expect(
      runInfo(store, runOf(store, "r1"), {
        proposals: proposalsByRun(store),
        mailAccount: "ejemplo@example.edu",
      }),
    ).toEqual({
      what: {
        kind: "mail",
        subject: "Actas de FUP 1",
        from: "Coordinación de ejemplo",
        account: "ejemplo@example.edu",
      },
      proposals: { pending: 1, accepted: 0, rejected: 1, postponed: 0, stale: 0 },
      changes: [],
      changed: 0,
    });
  });

  it("a mail read again to measure a guide, and the reviewer, are told apart from a new mail", () => {
    const store = env();
    reading(store, "r2", mailOf(store, "Horario inventado"), false);
    expect(runInfo(store, runOf(store, "r2")).what).toEqual({
      kind: "measure",
      subject: "Horario inventado",
    });
    store.journal.startRun({
      id: "r3",
      turn: null,
      origin: "background",
      device: null,
      started: 1,
    });
    store.journal.setPlan("r3", { steps: [{ id: "r", op: "read", reader: "review_reading" }] });
    expect(runInfo(store, runOf(store, "r3")).what).toEqual({ kind: "review" });
  });

  it("an accepted proposal and a request: what they changed, by title and collection, undone or not", () => {
    const store = env();
    store.journal.startRun({ id: "r4", turn: null, origin: "accepted", device: null, started: 1 });
    const meta = { actor: "agent" as const, run: "r4" };
    const t = store.create("t_tarea", { f_titulo: { value: "Revisar actas", label: l } }, meta);
    store.update(t.entity.id, { f_titulo: { value: "Revisar actas de FUP", label: l } }, meta);
    expect(runInfo(store, runOf(store, "r4"))).toMatchObject({
      what: { kind: "accepted" },
      changes: [
        { action: "create", title: "Revisar actas de FUP", collection: "Tareas", undone: false },
        { action: "update", title: "Revisar actas de FUP", collection: "Tareas", undone: false },
      ],
      changed: 2,
    });
    store.undoRun("r4", { actor: "user" });
    expect(runInfo(store, runOf(store, "r4")).changes.every((c) => c.undone)).toBe(true);

    store.journal.startRun({
      id: "r5",
      turn: "t5",
      origin: "turn",
      device: "portatil",
      started: 1,
    });
    store.journal.modelCall({
      run: "r5",
      role: "planner",
      provider: "fake",
      model: "fake",
      promptHash: "x",
      request: { input: { request: "Apunta una tarea: llamar al taller" } },
      response: null,
      usage: null,
      at: 1,
    });
    expect(runInfo(store, runOf(store, "r5")).what).toEqual({
      kind: "request",
      text: "Apunta una tarea: llamar al taller",
    });
  });

  it("a hand edit from the retired mirror: no vault path, only its origin (D-17)", () => {
    const store = env();
    store.journal.startRun({ id: "r6", turn: null, origin: "mirror", device: null, started: 1 });
    store.journal.addProposal({
      id: "p6",
      run: "r6",
      tool: "entities.delete",
      args: { values: {}, origins: [] },
      view: {
        tool: "entities.delete",
        title: "Nota borrada en Obsidian",
        rows: [{ arg: "note", value: "proyectos/ejemplo.md" }],
      },
      sources: [],
      created: 2,
    });
    expect(runInfo(store, runOf(store, "r6")).what).toEqual({ kind: "other" });
  });

  it("a run of one of his flows, on its schedule or by hand, is named by the flow (F8)", () => {
    const store = env();
    store.journal.saveFlow({
      id: "repaso-k3",
      name: "Repaso semanal",
      trigger: { schedule: { every: "day", at: "02:30" } },
      inputs: [],
      plan: { version: 1, steps: [] },
      layout: null,
      by: "user",
      enabled: true,
      created: 1,
    });
    const start = (id: string, origin: string) =>
      store.journal.startRun({
        id,
        turn: null,
        origin,
        device: null,
        started: 2,
        flow: "repaso-k3",
        flowVersion: 1,
      });
    start("r7", "background");
    start("r8", "turn");
    for (const id of ["r7", "r8"])
      expect(runInfo(store, runOf(store, id)).what).toEqual({
        kind: "flow",
        flow: "Repaso semanal",
      });
  });
});

describe("what a run changed, for the app to light by itself (task 104, I-46)", () => {
  const by = (run: string) => ({ actor: "agent" as const, run });
  const title = (value: string) => ({ f_titulo: { value, label: l } });

  it("I-46: the records it wrote that are still there, each once, by the key the code makes", () => {
    const store = env();
    const made = store.create("t_tarea", title("Comprar pan"), by("r1")).entity.id;
    const other = store.create("t_tarea", title("De antes"), { actor: "user" }).entity.id;
    const gone = store.create("t_tarea", title("Sobra"), by("r1")).entity.id;
    store.update(other, title("De antes, cambiada"), by("r1"));
    store.update(made, title("Comprar pan y leche"), by("r1"));
    store.remove(gone, by("r1"));
    expect(touchedBy(store, "r1")).toEqual([`row:${other}`, `row:${made}`]);
    // Nobody else's change is this run's.
    store.update(other, title("Mía"), { actor: "user" });
    expect(touchedBy(store, "r2")).toEqual([]);
    store.close();
  });

  it("of a run that goes on, only what it wrote since: what was changed again is new again", () => {
    const store = env();
    const a = store.create("t_tarea", title("Una"), by("r1")).entity.id;
    const kept = store.create("t_tarea", title("Se queda"), by("r1")).entity.id;
    const from = runMark(store, "r1");
    expect(touchedBy(store, "r1", from)).toEqual([]);
    const b = store.create("t_tarea", title("Otra"), by("r1")).entity.id;
    store.update(a, title("Una, otra vez"), by("r1"));
    expect(touchedBy(store, "r1", from)).toEqual([`row:${b}`, `row:${a}`]);
    expect(touchedBy(store, "r1")).toEqual([`row:${kept}`, `row:${b}`, `row:${a}`]);
    // Also past the changes read one by one.
    for (let i = 0; i < 195; i++) store.create("t_tarea", title(`Tarea ${i}`), by("r1"));
    const later = runMark(store, "r1");
    const last = [1, 2, 3].map(
      (n) => store.create("t_tarea", title(`Última ${n}`), by("r1")).entity.id,
    );
    expect(touchedBy(store, "r1", later)).toEqual(last.map((id) => `row:${id}`));
    store.close();
  });

  it("a record brought back from the trash is one of them", () => {
    const store = env();
    const id = store.create("t_tarea", title("De antes"), { actor: "user" }).entity.id;
    store.remove(id, { actor: "user" });
    store.restore(id, by("r1"));
    expect(touchedBy(store, "r1")).toEqual([`row:${id}`]);
    store.close();
  });

  it("says nothing of what was undone since", () => {
    const store = env();
    const id = store.create("t_tarea", title("De antes"), { actor: "user" }).entity.id;
    store.update(id, title("Cambiada"), by("r1"));
    expect(touchedBy(store, "r1")).toEqual([`row:${id}`]);
    store.undoRun("r1", { actor: "user" });
    expect(touchedBy(store, "r1")).toEqual([]);
    store.close();
  });

  it("names the latest 20 of a run that wrote 3,000 records, in a moment (A-15)", {
    ...TIMED,
    timeout: 120_000,
  }, () => {
    const store = env();
    const ids = Array.from(
      { length: 3000 },
      (_, i) => store.create("t_tarea", title(`Tarea ${i}`), by("r1")).entity.id,
    );
    const t0 = cpu();
    const last = touchedBy(store, "r1");
    const ms = cpu() - t0;
    expect(last).toEqual(ids.slice(-20).map((id) => `row:${id}`));
    under(ms, 200, "cpu", "it");
    store.close();
  });
});
