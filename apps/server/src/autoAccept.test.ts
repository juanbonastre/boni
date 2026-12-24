import { leaf, rec, type TurnResult } from "@boni/agent";
import { label } from "@boni/entities";
import { openUserStore, type ProposalRow, type UserStore } from "@boni/store";
import { describe, expect, it } from "vitest";
import {
  AUTO_AREA,
  acceptAlone,
  aloneRuns,
  autoOn,
  autoStates,
  confidence,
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

/** Every mail from who it says, as his provider would have it. */
const sure = () => true;

/** An agent that accepts as the real one does: the proposal accepted, one entry created in a run of its own. */
function acceptor(store: UserStore, at: number) {
  const runs: string[] = [];
  return {
    runs,
    async acceptProposal(id: string): Promise<TurnResult> {
      const run = `acc-${id}`;
      store.journal.startRun({
        id: run,
        turn: null,
        origin: "accepted",
        device: null,
        started: at,
      });
      store.journal.setProposal(id, "accepted", at, null);
      store.create(
        "t_tarea",
        { f_title: { value: "Tarea inventada", label: l } },
        { actor: "agent", run },
      );
      runs.push(run);
      return {
        run,
        status: "done",
        replies: [],
        pending: null,
        proposals: [],
        notices: [],
        error: null,
        changed: true,
      };
    },
  };
}

describe("accepting alone, with «Solo» on (docs/fiabilidad.md §3.4, F3)", () => {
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

  it("the rule as a confidence: no basis below MIN, then the share of the last WINDOW kept as proposed", () => {
    expect(confidence([true, true])).toBe(0);
    expect(confidence([true, true, true])).toBe(1);
    expect(confidence([true, true, true, false])).toBe(0.75);
    expect(confidence([false, true, true, true, true, true])).toBe(1);
  });

  it("off: nothing is accepted and nothing written; on: the sure one is accepted, the other waits, both as decisions", async () => {
    const store = env();
    for (let i = 0; i < 3; i++) proposal(store, "boletin@example.edu", { accept: true });
    const like = proposal(store, "boletin@example.edu");
    const unknown = proposal(store, "otro@example.edu");
    const agent = acceptor(store, 100);
    expect(await acceptAlone(store, agent, [like.id, unknown.id], 100, sure)).toBe(0);
    expect(store.journal.decisions(AUTO_AREA)).toEqual([]);
    expect(store.journal.proposal(like.id)?.status).toBe("pending");

    setAutoState(store, AUTO_AREA, true, "owner", 50);
    expect(autoOn(store, AUTO_AREA)).toBe(true);
    expect(await acceptAlone(store, agent, [like.id, unknown.id], 100, sure)).toBe(1);
    expect(store.journal.proposal(like.id)?.status).toBe("accepted");
    expect(store.journal.proposal(unknown.id)?.status).toBe("pending");
    const rows = store.journal.decisions(AUTO_AREA);
    expect(rows.map((d) => [d.area, d.cost, d.p, d.outcome, d.result, d.run])).toEqual([
      [AUTO_AREA, "B", 1, "do", null, like.run],
      [AUTO_AREA, "B", 0, "ask", null, unknown.run],
    ]);
    expect(rows[0]?.detail).toEqual({ proposal: like.id, run: agent.runs[0] });
    expect(aloneRuns(store)).toEqual(new Set(agent.runs));
    // Boni's own acceptance vouches for nothing: the history and the replay leave it out until the owner judges it.
    const key = [...decisionHistory(store).keys()].find((k) => k.includes("boletin@example.edu"));
    expect(decisionHistory(store).get(key ?? "")).toEqual([true, true, true]);
    expect(measure(store)).toEqual({ decided: 3, would: 0, right: 0 });
    // Accepting again changes nothing: the proposal is no longer pending.
    expect(await acceptAlone(store, agent, [like.id], 101, sure)).toBe(0);
  });

  it("AU-251 · a row card of a run is never accepted alone, however sure; a proposal of before (a flow that did not convert, or went back) counts his decisions on row cards", async () => {
    const store = env();
    // One row of a «Leer correo» run's proposal, as proposal.ts `proposeRun` keeps it (AU-251).
    const row = (sender: string, decided?: boolean): ProposalRow => {
      const id = `p${++n}`;
      store.journal.startRun({
        id: `r${n}`,
        turn: null,
        origin: "automation",
        device: null,
        started: n,
      });
      store.journal.addProposal({
        id,
        run: `r${n}`,
        tool: "automations.accept_run",
        args: { values: { run: leaf(`ar${n}`, l), row: leaf("0", l) }, origins: [] },
        view: {
          tool: "automations.accept_run",
          title: "Guardar lo que propuso una automatización",
          rows: [
            { arg: "type", role: "type", value: "tarea", detail: "Tareas" },
            { arg: "values.title", value: "Tarea inventada" },
          ],
          run: { automation: "leer-correo", run: `ar${n}`, row: 0 },
        },
        sources: ["model:leer-correo:p-reader", `mail:${sender}`],
        created: n,
      });
      if (decided !== undefined)
        store.journal.setProposal(id, decided ? "accepted" : "rejected", n, null);
      return store.journal.proposal(id) as ProposalRow;
    };
    for (let i = 0; i < 3; i++) row("boletin@example.edu", true);
    setAutoState(store, AUTO_AREA, true, "owner", 50);
    const agent = acceptor(store, 100);
    // Sure by his three row decisions, a waiting row card stays his to decide: «Solo» accepts only cards of before.
    const waiting = row("boletin@example.edu");
    expect(await acceptAlone(store, agent, [waiting.id], 100, sure)).toBe(0);
    expect(store.journal.proposal(waiting.id)?.status).toBe("pending");
    expect(store.journal.decisions(AUTO_AREA)).toEqual([]);
    // The flow of before's proposal of that sender, made when «Leer correo» runs on the engine of before: the row
    // decisions are its history (`likeKey`), so «Solo», which he switched on, accepts it.
    const before = proposal(store, "boletin@example.edu");
    expect(await acceptAlone(store, agent, [before.id], 100, sure)).toBe(1);
    expect(store.journal.proposal(before.id)?.status).toBe("accepted");
  });

  it("judging: undone or deleted is wrong at once, kept a week is right (the reading's own decisions too); then the back-off", async () => {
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
    const agent = acceptor(store, 100);
    expect(await acceptAlone(store, agent, [a.id, b.id, c.id], 100, sure)).toBe(3);
    const results = () =>
      store.journal
        .decisions(AUTO_AREA)
        .filter((d) => d.outcome === "do")
        .map((d) => d.result);
    judgeAlone(store, 100 + 3_600_000);
    expect(results()).toEqual([null, null, null]);
    // a: undone; b: its entry deleted by hand.
    store.undoRun(agent.runs[0] as string, { actor: "user" });
    const made = store.runOps(agent.runs[1] as string).find((o) => o.kind === "create");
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
    // Two wrong of three is over a fifth: Boni turns «Solo» off itself, and accepts nothing more.
    expect(autoOn(store, AUTO_AREA)).toBe(false);
    expect(autoStates(store)[AUTO_AREA]).toEqual({ on: false, at: 100 + JUDGE_AFTER, by: "boni" });
    const d = proposal(store, "c@example.edu");
    expect(await acceptAlone(store, agent, [d.id], 200 + JUDGE_AFTER, sure)).toBe(0);
    expect(store.journal.proposal(d.id)?.status).toBe("pending");
    // Judged, the three count in the replay like the owner's own decisions.
    expect(measure(store)).toEqual({ decided: 12, would: 3, right: 1 });
  });

  /** A sender known by three acceptances, with «Solo» on since 50. */
  const known = (store: UserStore) => {
    for (let i = 0; i < 3; i++) proposal(store, "boletin@example.edu", { accept: true });
    setAutoState(store, AUTO_AREA, true, "owner", 50);
    return () => proposal(store, "boletin@example.edu");
  };

  it("turned off while it accepts, it stops at once: the rest of that mail waits", async () => {
    const store = env();
    const next = known(store);
    const ids = [next().id, next().id, next().id];
    const real = acceptor(store, 100);
    const agent = {
      async acceptProposal(id: string) {
        const r = await real.acceptProposal(id);
        setAutoState(store, AUTO_AREA, false, "owner", 100);
        return r;
      },
    };
    expect(await acceptAlone(store, agent, ids, 100, sure)).toBe(1);
    expect(ids.map((id) => store.journal.proposal(id)?.status)).toEqual([
      "accepted",
      "pending",
      "pending",
    ]);
  });

  it("a mail that only says it is from a sender he knows, one that changes something already proposed and one read again after he decided on it all wait for him", async () => {
    const store = env();
    const next = known(store);
    const agent = acceptor(store, 100);
    const forged = next();
    expect(await acceptAlone(store, agent, [forged.id], 100, () => false)).toBe(0);
    const moved = next();
    store.journal.setProposalBefore(moved.id, {
      proposal: "p0",
      day: "2026-11-21",
      start: null,
      end: null,
    });
    expect(await acceptAlone(store, agent, [moved.id], 100, sure)).toBe(0);
    // Two readings of one mail: the first he rejected, the second says it again.
    const of = (p: ProposalRow) => {
      const step = { id: "s", op: "call", tool: "entities.get", args: { id: { lit: "m1" } } };
      store.journal.setPlan(p.run, { version: 1, steps: [step] } as never);
      return p;
    };
    // Three more kept after it, so its sender is still as known as before.
    store.journal.setProposal(of(next()).id, "rejected", 60, null);
    for (let i = 0; i < 5; i++)
      store.journal.setProposal(
        proposal(store, "boletin@example.edu").id,
        "accepted",
        70 + i,
        null,
      );
    const again = of(next());
    expect(await acceptAlone(store, agent, [again.id], 100, sure)).toBe(0);
    for (const p of [forged, moved, again])
      expect(store.journal.proposal(p.id)?.status).toBe("pending");
    // Another mail of that sender goes in alone.
    expect(await acceptAlone(store, agent, [next().id], 100, sure)).toBe(1);
  });

  it("turned on again after Boni turned it off, the misses it was turned off for do not turn it off once more", async () => {
    const store = env();
    const next = known(store);
    const agent = acceptor(store, 100);
    const three = [next().id, next().id, next().id];
    expect(await acceptAlone(store, agent, three, 100, sure)).toBe(3);
    for (const run of agent.runs) store.undoRun(run, { actor: "user" });
    judgeAlone(store, 200);
    expect(autoStates(store)[AUTO_AREA]).toMatchObject({ on: false, by: "boni" });
    setAutoState(store, AUTO_AREA, true, "owner", 300);
    judgeAlone(store, 400);
    expect(autoOn(store, AUTO_AREA)).toBe(true);
  });
});
