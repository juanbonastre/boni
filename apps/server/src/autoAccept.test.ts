import { leaf, rec } from "@boni/agent";
import { label } from "@boni/entities";
import { openUserStore, type ProposalRow, type UserStore } from "@boni/store";
import { describe, expect, it } from "vitest";
import {
  AUTO_AREA,
  aloneRuns,
  autoOn,
  autoStates,
  decisionHistory,
  JUDGE_AFTER,
  judgeAlone,
  MIN,
  measure,
  setAutoState,
  WINDOW,
  wouldAccept,
} from "./autoAccept.ts";

/** Proposals from invented mail and the owner's decisions on them, as the journal keeps them. */
const l = label("external", "personal", [{ kind: "mail", id: "x" }]);
function env(): UserStore {
  const store = openUserStore(":memory:");
  const u = label("user", "personal", []);
  store.applySchema(
    {
      op: "create_type",
      type: {
        id: "t_tarea",
        key: "tarea",
        name: "Tareas",
        fields: [{ id: "f_title", key: "title", name: "Título", type: "text", label: u }],
        titleField: "f_title",
        sensitivity: "personal",
        schemaVersion: 1,
        label: u,
      },
    },
    { actor: "agent" },
  );
  return store;
}
let n = 0;
function proposal(
  store: UserStore,
  sender: string,
  decided?: { accept: boolean; corrected?: boolean },
  /** The sources before the sender's, as the reading gives them (its extension, the code). */
  before: readonly string[] = [],
): ProposalRow {
  const id = `p${++n}`;
  store.journal.startRun({
    id: `r${n}`,
    turn: null,
    origin: "background",
    device: null,
    started: n,
  });
  store.journal.addProposal({
    id,
    run: `r${n}`,
    tool: "entities.create",
    args: {
      values: { type: leaf("tarea", l), values: rec({ title: leaf("Tarea inventada", l) }, l) },
      origins: [],
    },
    view: {
      tool: "entities.create",
      title: "Crear",
      rows: [
        { arg: "type", role: "type", value: "tarea", detail: "Tareas" },
        { arg: "values.title", value: "Tarea inventada" },
      ],
    },
    sources: [...before, `mail:${sender}`],
    created: n,
  });
  if (decided)
    store.journal.setProposal(
      id,
      decided.accept ? "accepted" : "rejected",
      n,
      decided.corrected ? { values: { title: { from: "Tarea inventada", to: "Otra" } } } : null,
    );
  return store.journal.proposal(id) as ProposalRow;
}

describe("when Boni would accept a proposal alone (measured, not done)", () => {
  it("knows a mail's proposals by their sender wherever it is among their sources, as the reading makes them", () => {
    // 2026-11-05 (F7): a reading's proposal carries its extension's and the code's sources before its sender's; only
    // the first one was read, so no real mail's proposal counted and all of a collection were "like" each other.
    const store = env();
    const reading = ["code:extension:correo", "code:mail"];
    for (let i = 0; i < 3; i++)
      proposal(store, "ana.ejemplo@example.com", { accept: true }, reading);
    proposal(store, "otro.ejemplo@example.com", { accept: false }, reading);
    const history = decisionHistory(store);
    expect([...history.values()].map((v) => v.length).sort()).toEqual([1, 3]);
    expect([...history.keys()].every((k) => k.includes("mail:"))).toBe(true);
  });

  it("problem 241 · counts only what was taken from a mail, as the «Registro» says", () => {
    const store = env();
    proposal(store, "ana.ejemplo@example.com", { accept: true });
    const p = proposal(store, "ana.ejemplo@example.com");
    store.journal.addProposal({ ...p, id: "p-sin-correo", sources: ["user:portatil-ejemplo"] });
    store.journal.setProposal("p-sin-correo", "accepted", 9, null);
    expect(measure(store).decided).toBe(1);
  });

  it("the rule: at least MIN decided like it, the last WINDOW all accepted as proposed", () => {
    expect(MIN).toBe(3);
    expect(WINDOW).toBe(5);
    expect(wouldAccept([true, true])).toBe(false);
    expect(wouldAccept([true, true, true])).toBe(true);
    expect(wouldAccept([false, true, true, true, true, true])).toBe(true); // an old "no" left the window
    expect(wouldAccept([true, true, true, false])).toBe(false);
  });

  it("replays the rule over past decisions: a corrected one is a miss", () => {
    const store = env();
    for (let i = 0; i < 3; i++) proposal(store, "boletin@example.edu", { accept: true });
    proposal(store, "boletin@example.edu", { accept: true }); // would: right
    proposal(store, "boletin@example.edu", { accept: true, corrected: true }); // would: wrong
    proposal(store, "boletin@example.edu", { accept: true }); // the window has a miss: would not
    proposal(store, "boletin@example.edu", { accept: false });
    expect(measure(store)).toEqual({ decided: 7, would: 2, right: 1 });
  });
});

/** Proposals Boni accepted alone, as the engine of before kept each: accepted, one entry made in a run of its own. */
function acceptedAlone(store: UserStore, ps: readonly ProposalRow[], at: number): string[] {
  return ps.map((p) => {
    const run = `acc-${p.id}`;
    store.journal.startRun({ id: run, turn: null, origin: "accepted", device: null, started: at });
    store.journal.setProposal(p.id, "accepted", at, null);
    store.create(
      "t_tarea",
      { f_title: { value: "Tarea inventada", label: l } },
      { actor: "agent", run },
    );
    store.journal.addDecision({
      id: `d-${p.id}`,
      run: p.run,
      area: AUTO_AREA,
      cost: "B",
      p: 1,
      outcome: "do",
      detail: { proposal: p.id, run },
      at,
    });
    return run;
  });
}

describe("what Boni accepted alone before «Solo» went with its engine (docs/fiabilidad.md §3.4, F3)", () => {
  it("who turned «Solo» last is read by shape: a value kept from before task 193, in an older spelling, is the owner", () => {
    const store = openUserStore(":memory:");
    store.setSetting(
      "decisions/auto",
      JSON.stringify({
        a: { on: true, at: 5, by: "an-older-spelling" },
        b: { on: false, at: 6, by: "boni" },
        c: { on: true, at: 7 },
      }),
    );
    expect(autoStates(store)).toEqual({
      a: { on: true, at: 5, by: "owner" },
      b: { on: false, at: 6, by: "boni" },
      c: { on: true, at: 7, by: "owner" },
    });
  });

  it("vouches for nothing: the history and the replay leave it out until the owner judges it", () => {
    const store = env();
    for (let i = 0; i < 3; i++) proposal(store, "boletin@example.edu", { accept: true });
    const runs = acceptedAlone(store, [proposal(store, "boletin@example.edu")], 100);
    expect(aloneRuns(store)).toEqual(new Set(runs));
    const key = [...decisionHistory(store).keys()].find((k) => k.includes("boletin@example.edu"));
    expect(decisionHistory(store).get(key ?? "")).toEqual([true, true, true]);
    expect(measure(store)).toEqual({ decided: 3, would: 0, right: 0 });
  });

  it("judging: undone or deleted is wrong at once, kept a week is right (the reading's own decisions too); then the back-off", () => {
    const store = env();
    const senders = ["a@example.edu", "b@example.edu", "c@example.edu"];
    for (const s of senders) for (let i = 0; i < 3; i++) proposal(store, s, { accept: true });
    const [a, b, c] = senders.map((s) => proposal(store, s)) as [
      ProposalRow,
      ProposalRow,
      ProposalRow,
    ];
    // The reading of c also chose its collection alone, unjudged until the owner decides.
    store.journal.addDecision({
      id: "choice-c",
      run: c.run,
      area: "choice",
      cost: "A",
      p: 0.9,
      outcome: "do",
      detail: null,
      at: 90,
    });
    setAutoState(store, AUTO_AREA, true, "owner", 50);
    const runs = acceptedAlone(store, [a, b, c], 100);
    const results = () =>
      store.journal
        .decisions(AUTO_AREA)
        .filter((d) => d.outcome === "do")
        .map((d) => d.result);
    judgeAlone(store, 100 + 3_600_000);
    expect(results()).toEqual([null, null, null]);
    // a: undone; b: its entry deleted by hand.
    store.undoRun(runs[0] as string, { actor: "user" });
    const made = store.runOps(runs[1] as string).find((o) => o.kind === "create");
    store.remove(made?.target as string, { actor: "user" });
    judgeAlone(store, 100 + 7_200_000);
    expect(results()).toEqual(["wrong", "wrong", null]);
    expect(autoOn(store, AUTO_AREA)).toBe(true); // two judged: too few to back off
    // c: kept a week, right, and its reading's choice with it.
    judgeAlone(store, 100 + JUDGE_AFTER);
    expect(results()).toEqual(["wrong", "wrong", "right"]);
    expect(store.journal.decisionsOf(c.run).map((d) => [d.area, d.result])).toEqual([
      ["choice", "right"],
      [AUTO_AREA, "right"],
    ]);
    // Two wrong of three is over a fifth: Boni turns «Solo» off itself.
    expect(autoOn(store, AUTO_AREA)).toBe(false);
    expect(autoStates(store)[AUTO_AREA]).toEqual({ on: false, at: 100 + JUDGE_AFTER, by: "boni" });
    // Judged, the three count in the replay like the owner's own decisions.
    expect(measure(store)).toEqual({ decided: 12, would: 3, right: 1 });
  });

  it("turned on again after Boni turned it off, the misses it was turned off for do not turn it off once more", () => {
    const store = env();
    const next = () => proposal(store, "boletin@example.edu");
    for (let i = 0; i < 3; i++) proposal(store, "boletin@example.edu", { accept: true });
    setAutoState(store, AUTO_AREA, true, "owner", 50);
    for (const run of acceptedAlone(store, [next(), next(), next()], 100))
      store.undoRun(run, { actor: "user" });
    judgeAlone(store, 200);
    expect(autoStates(store)[AUTO_AREA]).toMatchObject({ on: false, by: "boni" });
    setAutoState(store, AUTO_AREA, true, "owner", 300);
    judgeAlone(store, 400);
    expect(autoOn(store, AUTO_AREA)).toBe(true);
  });
});
