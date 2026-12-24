// A turn of the conversation that waits for the owner goes on in a server started since (task 276, A-61): his question or his
// card is kept in the journal (`Agent.keep`), a «Sí» never does twice what it lets through, and a card is checked again
// before anything is done. Each turn runs on both engines; `restart` is another agent over the same store, with nothing
// in memory, as a server started again has. The differential tests hold every other plan to it (`automations/turn.test.ts`).

import {
  Agent,
  type AskView,
  conversation,
  createConversation,
  ensureSystemTypes,
  fakePlanner,
  leaf,
  markCorrected,
  type OriginReader,
  type Plan,
  rec,
  type TurnResult,
  turnViews,
} from "@boni/agent";
import { label } from "@boni/entities";
import type { UserStore } from "@boni/store";
import { afterAll, describe, expect, it } from "vitest";
import { jsBox } from "../../../packages/agent/test/convert.test-util.ts";
import { serverRegistry } from "./actions.ts";
import { folder, HOUR, MINUTE, NOW, PEDIDO, ZONE } from "./automations/run.test-util.ts";
import { turnEngineFor } from "./automations/turn.ts";
import { TURN } from "./automations/turnLived.test-util.ts";

const files = folder("turn-waits");
afterAll(() => files.done());

const DAY = 24 * HOUR;
const OWN = label("user", "personal", [{ kind: "user-edit", id: "cambio" }]);
const lit = (v: unknown) => ({ lit: v });
const ref = (r: string) => ({ ref: r });
const plan = (...steps: unknown[]) => ({ version: 1, steps }) as Plan;
const create = (id: string, title: unknown, more = {}) => ({
  id,
  op: "call",
  tool: "entities.create",
  args: { type: lit("pedido"), values: { fn: "obj", args: [lit("title"), title] } },
  ...more,
});
/** «¿Qué título le pongo?», and a row with it. */
const TITLE = plan(
  { id: "t", op: "ask", control: "text", prompt: lit("¿Qué título le pongo?") },
  create("c", ref("$t")),
);
/** He says yes or no, and only then a row is made. */
const YES = plan(
  { id: "k", op: "ask", control: "yesno", prompt: lit("¿Lo apunto?") },
  create("c", lit("Sillas"), { when: { fn: "eq", args: [ref("$k"), lit(true)] } }),
);
const UNO = {
  id: "q",
  op: "call",
  tool: "entities.query",
  args: { type: lit("pedido"), field: lit("title"), equals: lit("Uno") },
};
const DELETED = {
  id: "r",
  op: "reply",
  component: "text",
  data: { template: lit("Hecho") },
};
/** The delete of the row a query finds, which always asks (P5), and an answer after it. */
const DELETE = plan(
  UNO,
  { id: "d", op: "call", tool: "entities.delete", args: { id: ref("$item.id") }, each: ref("$q") },
  DELETED,
);

/** An account whose server can be started again: its store and its clock stay, and the agent is another. */
function account(p: Plan, onNew: boolean, more: { origin?: OriginReader } = {}) {
  const clock = { now: NOW };
  const store = files.store(() => clock.now);
  ensureSystemTypes(store);
  const chat = createConversation(store, { now: NOW });
  let registry = serverRegistry();
  const start = () =>
    new Agent({
      store,
      registry,
      planner: fakePlanner([p]),
      reader: fakePlanner([]),
      now: () => clock.now,
      tz: ZONE,
      ...more,
      ...(onNew ? { turnEngine: turnEngineFor(store, { zone: ZONE, box: jsBox() }) } : {}),
    });
  const it = {
    store,
    clock,
    chat,
    agent: start(),
    restart(with_?: ReturnType<typeof serverRegistry>) {
      if (with_) registry = with_;
      it.agent = start();
      return it.agent;
    },
    ask: () => it.agent.turn({ text: "Hazlo", origin: TURN, conversation: chat }),
    titles: () => titles(store),
    row: (title: string) => store.list(PEDIDO).find((e) => e.entity.values.f_title === title),
    /** The turn as any device of his reads it. */
    shown: () => turnViews(store, chat).at(-1),
  };
  return it;
}
const titles = (s: UserStore) =>
  s
    .list(PEDIDO)
    .map((e) => String(e.entity.values.f_title))
    .sort();
const idOf = (r: TurnResult) => {
  if (!r.pending) throw new Error(`nothing waits: ${r.status} ${r.error}`);
  return r.pending.id;
};
const said = (r: TurnResult) => [r.status, r.error];

describe.each([
  ["the new engine", true],
  ["the engine of before", false],
])("a turn that waits, and a server started since, on %s", (_name, onNew) => {
  it("A-61 · his answer two days and a restart later goes on with the turn, once", async () => {
    const a = account(TITLE, onNew);
    const r = await a.ask();
    expect(said(r)).toEqual(["waiting", null]);
    a.restart();
    // The card is there for any device, as it was.
    expect(a.shown()).toMatchObject({ status: "waiting", pending: { id: idOf(r) } });
    a.clock.now += 2 * DAY;
    // Two devices at once: one is taken.
    const two = await Promise.all([
      a.agent.answer(r.run, idOf(r), { text: "Mesas" }),
      a.agent.answer(r.run, idOf(r), { text: "Mesas" }),
    ]);
    expect(two.map(said).sort()).toEqual([
      ["done", null],
      ["stopped", "nothing-pending"],
    ]);
    expect(a.titles()).toEqual(["Dos", "Mesas", "Uno"]);
    expect(a.shown()).toMatchObject({ status: "done", pending: null });
    // Nor in a server started after.
    const late = await a.restart().answer(r.run, idOf(r), { text: "Mesas" });
    expect(said(late)).toEqual(["stopped", "nothing-pending"]);
    expect(a.titles()).toEqual(["Dos", "Mesas", "Uno"]);
    expect(a.store.journal.runState(r.run)).toBeNull();
    // What it did after the restart is of the same turn: its «Deshacer» takes it back.
    a.agent.undoRun(r.run);
    expect(a.titles()).toEqual(["Dos", "Uno"]);
  });

  it("A-61 · an answer that does not fit leaves the card waiting, also for the server after", async () => {
    const a = account(YES, onNew);
    const r = await a.ask();
    expect(said(await a.restart().answer(r.run, idOf(r), { text: "sí" }))).toEqual([
      "waiting",
      "wrong-answer",
    ]);
    expect(said(await a.restart().answer(r.run, idOf(r), { yes: true }))).toEqual(["done", null]);
    expect(a.titles()).toEqual(["Dos", "Sillas", "Uno"]);
  });

  it("A-61 · his «Sí» after a restart does what its card showed, once: said again to the same server or to another, nothing runs", async () => {
    const a = account(DELETE, onNew);
    const r = await a.ask();
    a.restart();
    a.clock.now += MINUTE;
    const [one, two] = await Promise.all([
      a.agent.confirm(r.run, idOf(r), "personal"),
      a.agent.confirm(r.run, idOf(r), "personal"),
    ]);
    expect(said(one as TurnResult)).toEqual(["done", null]);
    expect(two).toBe(one);
    expect(a.titles()).toEqual(["Dos"]);
    a.agent.undoRun(r.run);
    expect(a.titles()).toEqual(["Dos", "Uno"]);
    const again = await a.restart().confirm(r.run, idOf(r), "personal");
    expect(said(again)).toEqual(["stopped", "nothing-pending"]);
    expect(a.titles()).toEqual(["Dos", "Uno"]);
  });

  it("A-61 · a server that stopped in the middle of what he said «Sí» to leaves nothing to say «Sí» to: it is not done twice", async () => {
    const a = account(DELETE, onNew);
    const r = await a.ask();
    // The delete is done and the server stops before the turn goes on: the promise never settles.
    const registry = serverRegistry();
    const real = registry.get("entities.delete");
    if (!real) throw new Error("no delete");
    let did = 0;
    const cut = Object.create(registry) as typeof registry;
    cut.get = (name) =>
      name === "entities.delete"
        ? {
            ...real,
            run: async (...x: Parameters<typeof real.run>) => {
              did++;
              await real.run(...x);
              return new Promise<never>(() => {});
            },
          }
        : registry.get(name);
    const before = a.restart(cut);
    void before.confirm(r.run, idOf(r), "personal");
    await expect.poll(() => a.titles()).toEqual(["Dos"]);
    const after = a.restart(registry);
    // He takes the row out of the trash by hand; the same «Sí», sent again, must not put it back there.
    const uno = a.store
      .list(PEDIDO, { includeDeleted: true })
      .find((x) => x.entity.values.f_title === "Uno");
    a.store.restore(uno?.entity.id ?? "", { actor: "user" });
    expect(said(await after.confirm(r.run, idOf(r), "personal"))).toEqual([
      "stopped",
      "nothing-pending",
    ]);
    expect(a.titles()).toEqual(["Dos", "Uno"]);
    if (!onNew) expect(did).toBe(1);
  });

  it("A-61 · a «Sí» past its minutes does nothing and says so: the card is made again, and its own «Sí» goes on", async () => {
    const a = account(DELETE, onNew);
    const r = await a.ask();
    a.restart();
    // Five times over, as nobody counts them against the three cards of a turn (P5).
    let last = r;
    for (let i = 0; i < 5; i++) {
      a.clock.now += HOUR;
      const again = await a.agent.confirm(r.run, idOf(last), "personal");
      expect(said(again)).toEqual(["waiting", "card-expired"]);
      expect(idOf(again)).not.toBe(idOf(last));
      // Read again, there or on another device, the card says it too.
      expect(a.shown()).toMatchObject({ error: "card-expired", pending: { id: idOf(again) } });
      expect(again.pending).toMatchObject({
        kind: "confirm",
        view: last.pending?.kind === "confirm" ? last.pending.view : {},
      });
      expect(a.titles()).toEqual(["Dos", "Uno"]);
      last = again;
      a.restart();
    }
    // The card of before no longer counts for anything.
    expect(said(await a.agent.confirm(r.run, idOf(r), "personal"))).toEqual([
      "stopped",
      "nothing-pending",
    ]);
    expect(said(await a.agent.confirm(r.run, idOf(last), "personal"))).toEqual(["done", null]);
    expect(a.titles()).toEqual(["Dos"]);
  });

  it("A-61 · a row that changed, went or was closed to the models while the server was off is not touched by the «Sí» of before: the turn ends saying so", async () => {
    for (const what of ["changed", "gone", "closed"] as const) {
      const a = account(DELETE, onNew);
      const r = await a.ask();
      const uno = a.row("Uno")?.entity.id ?? "";
      if (what === "changed")
        a.store.update(uno, { f_title: { value: "Uno y medio", label: OWN } }, { actor: "user" });
      else if (what === "gone") a.store.remove(uno, { actor: "user" });
      else a.store.setAiAccess(PEDIDO, "private", "d_portatil", { unlock: true });
      const before = a.titles();
      const x = await a.restart().confirm(r.run, idOf(r), "personal");
      expect(said(x)).toEqual(["stopped", "card-stale"]);
      expect(JSON.stringify(x.replies)).not.toContain("Hecho");
      expect(a.shown()).toMatchObject({ status: "stopped", error: "card-stale", pending: null });
      expect(a.titles()).toEqual(before);
      expect(said(await a.restart().confirm(r.run, idOf(r), "personal"))).toEqual([
        "stopped",
        "nothing-pending",
      ]);
      expect(a.titles()).toEqual(before);
    }
  });

  it("A-61 · one that changed while a question before the card waited is not asked about: the turn ends saying so; what the turn itself changed is no such change", async () => {
    const it_ = { id: ref("$item.id") };
    const del = { id: "d", op: "call", tool: "entities.delete", args: it_, each: ref("$q") };
    const a = account(
      plan(UNO, { id: "k", op: "ask", control: "yesno", prompt: lit("¿Sigo?") }, del),
      onNew,
    );
    const r = await a.ask();
    const uno = a.row("Uno")?.entity.id ?? "";
    a.store.update(uno, { f_title: { value: "Uno y medio", label: OWN } }, { actor: "user" });
    const x = await a.restart().answer(r.run, idOf(r), { yes: true });
    expect(said(x)).toEqual(["stopped", "card-stale"]);
    expect(a.titles()).toEqual(["Dos", "Uno y medio"]);

    const title = { fn: "obj", args: [lit("title"), lit("Otra")] };
    const b = account(
      plan(
        UNO,
        {
          id: "u",
          op: "call",
          tool: "entities.update",
          args: { ...it_, values: title },
          each: ref("$q"),
        },
        del,
      ),
      onNew,
    );
    const c = await b.ask();
    expect(said(await b.restart().confirm(c.run, idOf(c), "personal"))).toEqual(["done", null]);
    expect(b.titles()).toEqual(["Dos"]);
  });

  it("A-61 · one that changed after its card had expired is not touched either", async () => {
    const a = account(DELETE, onNew);
    const r = await a.ask();
    a.clock.now += HOUR;
    a.store.remove(a.row("Uno")?.entity.id ?? "", { actor: "user" });
    expect(said(await a.restart().confirm(r.run, idOf(r), "personal"))).toEqual([
      "stopped",
      "card-stale",
    ]);
  });

  it("A-61 · away from a personal device a «Sí» does nothing, and an answer goes on with no more than that device may do", async () => {
    const a = account(DELETE, onNew);
    const r = await a.ask();
    expect(said(await a.restart().confirm(r.run, idOf(r), "shared"))).toEqual([
      "waiting",
      "confirm-on-a-personal-device",
    ]);
    expect(a.titles()).toEqual(["Dos", "Uno"]);

    // The delete after his yes, which on his own device asks for a card, is only proposed.
    const b = account(
      plan({ id: "k", op: "ask", control: "yesno", prompt: lit("¿Lo borro?") }, UNO, {
        id: "d",
        op: "call",
        tool: "entities.delete",
        args: { id: ref("$item.id") },
        each: ref("$q"),
      }),
      onNew,
    );
    const q = await b.ask();
    const done = await b.restart().answer(q.run, idOf(q), { yes: true }, { trust: "shared" });
    expect(said(done)).toEqual(["done", null]);
    expect(done.proposals).toHaveLength(1);
    expect(b.titles()).toEqual(["Dos", "Uno"]);
  });

  it("A-61 · «No», «Parar» and taking the message back end a turn a server before this one left waiting", async () => {
    for (const end of ["no", "stop", "correct"] as const) {
      const a = account(DELETE, onNew);
      const r = await a.ask();
      const next = a.restart();
      if (end === "no") expect(said(next.decline(r.run, idOf(r)))).toEqual(["stopped", "declined"]);
      else if (end === "stop")
        expect(next.stop(r.run)).toMatchObject({ status: "stopped", error: "stopped-by-owner" });
      else expect(next.correct(r.run)).toBe(0);
      expect(a.shown()).toMatchObject({ status: "stopped", pending: null });
      expect(said(await a.restart().confirm(r.run, idOf(r), "personal"))).toEqual([
        "stopped",
        "nothing-pending",
      ]);
      expect(a.titles()).toEqual(["Dos", "Uno"]);
    }
  });

  it("A-61 · past its seven days it is over and the conversation says so; what is kept of it goes", async () => {
    const a = account(TITLE, onNew);
    const r = await a.ask();
    const forgotten = await a.ask();
    a.restart();
    a.clock.now += 7 * DAY + MINUTE;
    const late = await a.agent.answer(r.run, idOf(r), { text: "Mesas" });
    expect(said(late)).toEqual(["stopped", "run-expired"]);
    expect(turnViews(a.store, a.chat).map((t) => [t.status, t.error])).toEqual([
      ["stopped", "run-expired"],
      ["waiting", null],
    ]);
    expect(a.titles()).toEqual(["Dos", "Uno"]);
    // One nobody answers ends too, as the conversation is read, in this server or in one started since: no card is left
    // that looks alive, and nothing of it is kept.
    expect(a.store.journal.runState(forgotten.run)).not.toBeNull();
    a.restart().expireTurns();
    expect(a.shown()).toMatchObject({ status: "stopped", error: "run-expired", pending: null });
    expect(a.store.journal.runState(forgotten.run)).toBeNull();
    // One within its days is left as it is.
    const fresh = await a.ask();
    a.clock.now += 6 * DAY;
    a.agent.expireTurns();
    expect(a.shown()).toMatchObject({ status: "waiting", pending: { id: idOf(fresh) } });
  });

  it("A-61 · a turn kept in a way this server does not know is said to be gone, and nothing of it runs", async () => {
    const a = account(TITLE, onNew);
    const r = await a.ask();
    const kept = a.store.journal.runState(r.run) as object;
    a.store.journal.saveRunState(r.run, { ...kept, format: 99 }, NOW);
    expect(said(await a.restart().answer(r.run, idOf(r), { text: "Mesas" }))).toEqual([
      "stopped",
      "nothing-pending",
    ]);
    expect(a.titles()).toEqual(["Dos", "Uno"]);
    // The card goes from the conversation, for every device, instead of asking again for ever.
    expect(a.shown()).toMatchObject({ status: "stopped", error: "nothing-pending", pending: null });
  });

  it("A-61 · a turn that cannot be kept still waits in this server, and its answer goes on", async () => {
    const a = account(TITLE, onNew);
    const { journal } = a.store;
    const save = journal.saveRunState;
    journal.saveRunState = () => {
      throw new Error("disk full");
    };
    try {
      const r = await a.ask();
      expect(said(r)).toEqual(["waiting", null]);
      expect(journal.runState(r.run)).toBeNull();
      expect(said(await a.agent.answer(r.run, idOf(r), { text: "Mesas" }))).toEqual(["done", null]);
      expect(a.titles()).toEqual(["Dos", "Mesas", "Uno"]);
    } finally {
      journal.saveRunState = save;
    }
  });

  it("A-61 · a question whose rows changed while the server was off comes back made again, with nothing answered", async () => {
    const a = account(
      plan(
        { id: "q", op: "call", tool: "entities.query", args: { type: lit("pedido") } },
        { id: "p", op: "ask", control: "choice", prompt: lit("¿Cuál?"), options: ref("$q") },
        create("c", ref("$p.title")),
      ),
      onNew,
    );
    const r = await a.ask();
    a.store.remove(a.row("Uno")?.entity.id ?? "", { actor: "user" });
    const again = await a.restart().answer(r.run, idOf(r), { choice: 0 });
    expect(said(again)).toEqual(["waiting", "changed"]);
    expect((again.pending as AskView).options).toHaveLength(1);
    expect(a.shown()).toMatchObject({ status: "waiting", error: "changed" });
    // And that card, too, waits for the server after.
    const done = await a.restart().answer(r.run, idOf(r), { choice: 0 });
    expect(said(done)).toEqual(["done", null]);
    expect(a.titles()).toEqual(["Dos", "Dos"]);
  });

  it("A-61 · a conversation in the trash keeps its question, which goes on once it is back", async () => {
    const a = account(TITLE, onNew);
    const r = await a.ask();
    a.store.remove(a.chat, { actor: "user" });
    a.restart();
    a.store.restore(a.chat, { actor: "user" });
    expect(conversation(a.store, a.chat)).not.toBeNull();
    expect(said(await a.agent.answer(r.run, idOf(r), { text: "Mesas" }))).toEqual(["done", null]);
  });

  it("A-61 · two servers over one store: one of them goes on with the turn, and what one ended the other does not do", async () => {
    // The one of before still has the turn in memory when the one after answers it.
    const two = async (p: Plan) => {
      const a = account(p, onNew);
      const r = await a.ask();
      const before = a.agent;
      return { a, r, before, after: a.restart() };
    };
    const gone = ["stopped", "nothing-pending"];
    for (const at of ["one after the other", "at once"]) {
      const { a, r, before, after } = await two(TITLE);
      const mesas = { text: "Mesas" };
      const first = after.answer(r.run, idOf(r), mesas);
      if (at !== "at once") await first;
      expect(said(await before.answer(r.run, idOf(r), mesas))).toEqual(gone);
      expect(said(await first)).toEqual(["done", null]);
      expect(a.titles()).toEqual(["Dos", "Mesas", "Uno"]);
      expect(a.shown()).toMatchObject({ status: "done", error: null });
    }
    // His «No» to one is a «No» to both, and so is «Parar».
    for (const end of ["no", "stop"]) {
      const { a, r, before, after } = await two(DELETE);
      if (end === "no") after.decline(r.run, idOf(r));
      else after.stop(r.run);
      const { error } = a.shown() ?? {};
      expect(said(await before.confirm(r.run, idOf(r), "personal"))).toEqual(gone);
      expect(before.stop(r.run)).toBeNull();
      expect(a.titles()).toEqual(["Dos", "Uno"]);
      expect(a.shown()).toMatchObject({ status: "stopped", error });
    }
    // The card one of them made again is the one that waits, for both.
    const { a, r, before, after } = await two(DELETE);
    a.clock.now += HOUR;
    const again = await after.confirm(r.run, idOf(r), "personal");
    expect(said(await before.confirm(r.run, idOf(again), "personal"))).toEqual(["done", null]);
    expect(said(await after.confirm(r.run, idOf(again), "personal"))).toEqual(gone);
    expect(a.titles()).toEqual(["Dos"]);
  });

  it("A-61 · a «Sí» is to what its card said: a proposal it names that was corrected, or whose word is another now, is not accepted, and one that stays as it was is, after a restart too", async () => {
    type Says = { title: string; word: "past" | null };
    const was: Says = { title: "Mesas", word: "past" };
    const cases: [string, Says, boolean][] = [
      ["as it was", was, true],
      ["its word is gone", { ...was, word: null }, false],
      ["corrected", { ...was, title: "Sillas" }, false],
    ];
    for (const [name, now, holds] of cases)
      for (const restarts of [true, false]) {
        let says = was;
        const steps: unknown[] = [];
        const origin: OriginReader = {
          of: () => null,
          pending: () =>
            a.store.journal
              .proposals("pending")
              .map((p) => ({ id: p.id, title: says.title, type: PEDIDO }) as never),
          wordsOf: (ids) => new Map(says.word ? ids.map((id) => [id, says.word as "past"]) : []),
        };
        const a = account({ version: 1, steps } as unknown as Plan, onNew, { origin });
        const id = a.agent.propose({
          tool: "entities.create",
          args: { type: leaf("pedido", OWN), values: rec({ title: leaf("Mesas", OWN) }, OWN) },
          origin: "turn",
        });
        const proposals = { fn: "list", args: [lit(id)] };
        steps.push({ id: "a", op: "call", tool: "inbox.accept", args: { proposals } });
        const r = await a.ask();
        says = now;
        if (restarts) a.restart();
        const x = await a.agent.confirm(r.run, idOf(r), "personal");
        const which = `${name}, ${restarts ? "another server" : "the same server"}`;
        expect(said(x), which).toEqual(
          holds ? ["done", null] : ["stopped", "tool-proposal-changed"],
        );
        expect(a.titles(), which).toEqual(holds ? ["Dos", "Mesas", "Uno"] : ["Dos", "Uno"]);
      }
  });

  it("A-61 · a turn taken back by a release that did not keep what waits is over, though its state is still there", async () => {
    for (const p of [DELETE, TITLE]) {
      const a = account(p, onNew);
      const r = await a.ask();
      markCorrected(a.store, a.shown()?.id ?? "");
      const now = a.restart();
      const x =
        p === DELETE
          ? await now.confirm(r.run, idOf(r), "personal")
          : await now.answer(r.run, idOf(r), { text: "Mesas" });
      expect(said(x)).toEqual(["stopped", "nothing-pending"]);
      expect(a.titles()).toEqual(["Dos", "Uno"]);
      expect(a.shown()).toMatchObject({ status: "stopped", pending: null });
    }
  });
});
