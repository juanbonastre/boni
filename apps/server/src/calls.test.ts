// Boni rings his phone to ask a «Preguntar» with «Llamada» (docs/llamadas.md, D-127): when it rings, what goes to the
// phone, and what becomes of what he says. The rules are tried over a real store and a real «Programada», with a phone
// and a calendar made up by the test and its own clock; at the end, once through the server's routes and a real sealed
// message, as his phone would.
import { mkdtempSync, rmSync } from "node:fs";
import { createServer as createHttp } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fromLocal, todayIn } from "@boni/calendar";
import { timeouts } from "@boni/pace";
import type { UserStore } from "@boni/store";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import {
  CREATE,
  cite,
  folder,
  HOUR,
  MINUTE,
  made,
  NOW,
  notes,
  OUTSIDE,
  ok,
  PEDIDO,
  SCHEDULE,
  START,
  type StepSpec,
  scheduler,
  seeded,
  ZONE,
} from "./automations/run.test-util.ts";
import {
  answerRun,
  cancelWaits,
  onRunEvent,
  runAsks,
  settled,
  startRun,
} from "./automations/runs.ts";
import { onPeople } from "./automations/waits.ts";
import { type CallDevice, type CallQuestion, Calls, LATE_MS, MISSED_IN_A_ROW } from "./calls.ts";
import { openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { makeServer } from "./http.ts";
import { Push } from "./reminders.ts";
import { loadKey } from "./secret.ts";
import { decrypt, deviceKeys } from "./webpush.test-util.ts";

const files = folder("calls");
afterAll(files.done);
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"] }));
afterEach(() => void vi.useRealTimers());

const PHONE: CallDevice = { id: "d_movil", name: "Móvil de ejemplo" };
const LAPTOP: CallDevice = { id: "d_portatil", name: "Portátil de ejemplo" };
/** 10:00 in Madrid, a run's hour (`SCHEDULE`'s rules are by the hour). */
const TEN = NOW;
const ASK = (params: Record<string, unknown> = {}): StepSpec => [
  "Preguntar",
  "ask",
  { question: "¿Qué ha quedado pendiente?", answer: "text", via: ["call"], ...params },
];
const PERSONAL = { device: LAPTOP.name, trust: "personal" as const, zone: ZONE };

interface World {
  store: UserStore;
  sched: ReturnType<typeof scheduler>;
  /** What the phone was told, and the notices that went instead. */
  told: Record<string, unknown>[];
  notices: { text: string; id: string; about: unknown }[];
  busy: boolean | "unknown";
  /** Whether the phone takes what is sent to it, and anybody a notice. */
  takes: boolean;
  hears: boolean;
  /** What the phone does with a message it got and the server does not know of, and what it was told. */
  lost: (() => Promise<unknown>) | null;
  lostSaid: Promise<unknown> | null;
  now: number;
  calls: Calls;
  /** Another server over the same store. */
  again(): Calls;
  /** The hour comes: its automations run, and what they ask is asked. */
  at(t: number): Promise<void>;
  /** The last call the phone was told of. */
  id(): string;
  say(body: object, id?: string, me?: CallDevice): ReturnType<Calls["report"]>;
  rings(id?: string): Promise<{ questions: CallQuestion[]; later: string[] }>;
  talks(): Promise<CallQuestion[]>;
}

/** An account with calls on, its phone and its calendar, and a clock the test moves. */
async function world(o: { on?: boolean } = {}) {
  const store = files.store();
  let now = TEN - HOUR;
  // The engine and the scheduler date a run by the machine's clock.
  vi.setSystemTime(now);
  const w: World = {
    store,
    sched: scheduler(store),
    told: [],
    notices: [],
    busy: false,
    takes: true,
    hears: true,
    lost: null,
    lostSaid: null,
    set now(t: number) {
      now = t;
      vi.setSystemTime(t);
    },
    get now() {
      return now;
    },
    calls: null as unknown as Calls,
    again: null as unknown as () => Calls,
    async at(t) {
      w.now = t;
      await w.sched.at(t);
      await w.calls.settled();
      await w.calls.tick([1]);
    },
    id: () => w.told.filter((m) => m.kind === "call").at(-1)?.id as string,
    say: (body, id = w.id(), me = PHONE) => w.calls.report(1, me, id, body),
    async rings(id = w.id()) {
      expect(await w.say({ what: "ringing" }, id)).toEqual({ ok: true });
      return w.calls.open(1, PHONE, id) as Awaited<ReturnType<World["rings"]>>;
    },
    async talks() {
      const o = await w.rings();
      expect(await w.say({ what: "answered" })).toEqual({ ok: true });
      return o.questions;
    },
  };
  w.again = () =>
    new Calls({
      host: {
        hasStore: () => true,
        store: () => store,
        notifyOne: async (_, text, _opens, one, about) => {
          if (w.hears) w.notices.push({ text, id: one.id, about });
          return w.hears;
        },
      },
      push: async (_, device, message) => {
        if ((w.takes || w.lost) && device === PHONE.id) w.told.push(message);
        if (w.lost) {
          w.lostSaid = w.lost();
          await w.lostSaid;
        }
        return w.takes;
      },
      reaches: (_, device) => device === PHONE.id,
      busy: async () => {
        if (w.busy === "unknown") throw new Error("no calendar");
        return w.busy;
      },
      tz: ZONE,
      now: () => now,
    });
  w.calls = w.again();
  onPeople(store, (e) => {
    if (e.kind === "call") w.calls.asks(1, e);
  });
  onRunEvent(store, (e) => w.calls.ran(1, store, e));
  if (o.on !== false) expect(await w.calls.set(1, PHONE, { on: true })).toBe("ok");
  return w;
}
const answering = (w: World, q: CallQuestion | undefined, answer: object, locked = true) =>
  w.calls.answer(1, PHONE, w.id(), { step: q?.step, i: 0, answer, locked });
/** The orders' note `was` says now something that came in a mail. */
const mailed = (s: UserStore, was: string, now: string) => {
  const nota = s.schema().types[PEDIDO]?.fields.find((f) => f.key === "nota")?.id as string;
  const row = s.list(PEDIDO).find((e) => e.entity.values[nota] === was);
  s.update(
    row?.entity.id as string,
    { [nota]: { value: now, label: OUTSIDE } },
    { actor: "agent" },
  );
};
/** The orders whose note is this one. */
const FIND = (is: string, extra: Record<string, unknown> = {}): StepSpec => [
  "Buscar",
  "collection",
  { collection: "pedido", action: "find", where: [{ field: "nota", op: "is", value: is }] },
  extra,
];
const ONLY = (is: string): StepSpec => [
  "Filtrar",
  "filter",
  { where: [{ field: "nota", op: "is", value: is }] },
];
/** An automation of his that rings at its hour with this question, and saves what he answers. */
const ringing = (w: World, params: Record<string, unknown> = {}, rest: StepSpec[] = []) => {
  const a = made(w.store, [SCHEDULE(), ASK(params), ...rest], { at: TEN - 3 * HOUR });
  ok(a.publish());
  return a;
};
const lastRun = (w: World, id: string) => {
  const r = w.store.journal.automationRuns(id, { filter: "all", limit: 1 })[0];
  if (!r) throw new Error("no run");
  return r;
};

describe("when his phone rings (D-127)", () => {
  it("D-127 · it is born off, and only the phone that is to ring turns it on; any of his turns it off", async () => {
    const w = await world({ on: false });
    expect(w.calls.view(1, PHONE)).toMatchObject({
      on: false,
      device: null,
      could: true,
      from: "09:00",
      to: "21:00",
      perDay: 3,
      gapMin: 60,
    });
    expect(await w.calls.set(1, LAPTOP, { on: true })).toBe("no-phone");
    expect(w.calls.view(1, LAPTOP)).toMatchObject({ on: false, could: false });
    // Off, a question that asks for a call leaves its notice and rings nowhere.
    ringing(w);
    await w.at(TEN);
    expect(w.told).toEqual([]);
    expect(w.notices).toHaveLength(1);

    expect(await w.calls.set(1, PHONE, { on: true })).toBe("ok");
    expect(w.calls.view(1, PHONE)).toMatchObject({ on: true, here: true, reached: true });
    expect(w.calls.view(1, LAPTOP)).toMatchObject({ on: true, here: false, device: PHONE.name });
    for (const bad of [
      {},
      { on: "sí" },
      { from: "25:00" },
      { from: "21:00" },
      { perDay: 50 },
      { gapMin: 0 },
      { device: "d_otro" },
      { from: "10:00", otra: 1 },
    ])
      expect(await w.calls.set(1, PHONE, bad), JSON.stringify(bad)).toBe("bad");
    expect(await w.calls.set(1, LAPTOP, { on: false })).toBe("ok");
    expect(w.calls.view(1, PHONE)).toMatchObject({ on: false });
  });

  it("D-127 · at its hour it rings on the chosen phone, with a message that says neither what is asked nor its name", async () => {
    const w = await world();
    const a = ringing(w, { callName: "Clases" });
    await w.at(TEN);
    expect(w.told).toEqual([{ kind: "call", id: w.id(), at: TEN, until: TEN + LATE_MS }]);
    expect(w.notices).toEqual([]);
    // What it is asked, the phone asks for: that one alone, and nobody else.
    expect(w.calls.open(1, LAPTOP, w.id())).toEqual({ gone: true });
    expect(await w.say({ what: "ringing" }, w.id(), LAPTOP)).toEqual({ gone: true });
    expect(w.calls.open(1, PHONE, w.id())).toMatchObject({
      name: "Clases",
      language: "es",
      later: ["soon", "afternoon", "no"],
      automation: a.id,
      questions: [{ i: 0, answer: "text", text: "¿Qué ha quedado pendiente?" }],
    });
  });

  it("D-127 · nothing rings out of his hours, too soon after another, past the day's, during an event, or with a calendar that cannot be read: a notice that says nothing of the question", async () => {
    const w = await world();
    ringing(w, { callName: "Clases" });
    await w.calls.set(1, PHONE, { gapMin: 120, perDay: 2 });
    const rang = () => w.told.filter((m) => m.kind === "call").length;
    const hours: [number, () => void, number][] = [
      // 09:00 is within his hours and 08:00 is not.
      [-2, () => {}, 0],
      [0, () => {}, 1],
      [1, () => {}, 1],
      [2, () => (w.busy = true), 1],
      [3, () => (w.busy = "unknown"), 1],
      [4, () => (w.busy = false), 2],
      // The third of the day.
      [7, () => {}, 2],
      // 21:00: his hours are over; the next day counts anew.
      [11, () => {}, 2],
      [24, () => {}, 3],
    ];
    for (const [h, set, n] of hours) {
      set();
      const before = w.notices.length;
      await w.at(TEN + h * HOUR);
      expect(rang(), `${h}`).toBe(n);
      if (w.told.length && rang() === n && w.told.at(-1)?.at === w.now) {
        await w.talks();
        await w.say({ what: "over" });
      } else expect(w.notices.length, `${h}`).toBeGreaterThan(before);
    }
    expect(new Set(w.notices.map((n) => n.text))).toEqual(
      new Set(["Boni quería preguntarte algo"]),
    );
  });

  it("D-127 · a run whose hour was missed by more than 15 minutes does not ring; one just late does", async () => {
    for (const [late, n] of [
      [10 * MINUTE, 1],
      [20 * MINUTE, 0],
    ] as const) {
      const w = await world();
      ringing(w);
      await w.at(TEN + late);
      expect([w.told.length, w.notices.length], `${late}`).toEqual([n, 1 - n]);
    }
  });

  it("D-127 · of two that come together the second leaves a notice; a run of his own hand rings too", async () => {
    const w = await world();
    ringing(w);
    ringing(w);
    await w.at(TEN);
    expect([w.told.length, w.notices.length]).toEqual([1, 1]);

    const by = await world();
    by.now = TEN;
    const a = made(by.store, [START, ASK()]);
    ok(a.publish());
    ok(
      await startRun(
        by.store,
        a.id,
        { trigger: a.step("Inicio"), fields: {} },
        { ...PERSONAL, now: TEN },
      ),
    );
    await settled(by.store);
    await by.calls.settled();
    expect(by.told).toHaveLength(1);
  });

  it("D-127 · a question that something from outside decided does not ring: a condition on what a mail wrote", async () => {
    for (const [text, rang] of [
      ["primero", 1],
      ["del correo", 0],
    ] as const) {
      const w = await world();
      if (!rang) mailed(w.store, "primero", text);
      const a = made(w.store, [SCHEDULE(), FIND(text), ONLY(text), ASK()], { at: TEN - 3 * HOUR });
      ok(a.publish());
      await w.at(TEN);
      expect([w.told.length, w.notices.length], text).toEqual([rang, 1 - rang]);
    }
  });

  it("D-127 · what it asks hours after its hour, once something else was answered, does not ring", async () => {
    for (const [late, rang] of [
      [5 * MINUTE, 1],
      [3 * HOUR, 0],
    ] as const) {
      const w = await world();
      const a = made(
        w.store,
        [
          SCHEDULE(),
          ["Antes", "ask", { question: "¿Llamo?", answer: "yesNo", via: ["inbox"] }],
          ASK(),
        ],
        { at: TEN - 3 * HOUR },
      );
      ok(a.publish());
      await w.at(TEN);
      expect(w.told).toEqual([]);
      w.now = TEN + late;
      ok(
        answerRun(
          w.store,
          a.id,
          lastRun(w, a.id).id,
          a.step("Antes"),
          0,
          { yes: true },
          { ...PERSONAL, now: w.now },
        ),
      );
      await settled(w.store);
      await w.calls.settled();
      expect([w.told.length, w.notices.length], `${late}`).toEqual([rang, 1 - rang]);
    }
  });

  it("D-127 · the moment is looked at again as the phone is about to ring: his hours over or an event begun, it does not", async () => {
    for (const change of [{ busy: true }, { now: TEN + 5 * MINUTE }]) {
      const w = await world();
      ringing(w);
      await w.calls.set(1, PHONE, { to: "10:05" });
      await w.at(TEN);
      expect(w.told).toHaveLength(1);
      Object.assign(w, change);
      expect(await w.say({ what: "ringing" })).toEqual({ gone: true });
      expect(w.notices).toHaveLength(1);
      expect(w.calls.open(1, PHONE, w.id())).toEqual({ gone: true });
    }
  });

  it("D-127 · a phone that rings though the server never heard that it took the message goes on ringing", async () => {
    const w = await world();
    ringing(w);
    w.takes = false;
    w.lost = () => w.say({ what: "ringing" });
    await w.at(TEN);
    expect(await w.lostSaid).toEqual({ ok: true });
    expect(w.notices).toEqual([]);
    expect(await w.say({ what: "answered" })).toEqual({ ok: true });
  });

  it("D-127 · a phone that does not take it, says it cannot ring or never says anything leaves a notice, and takes no place of the day's", async () => {
    const w = await world();
    ringing(w);
    w.takes = false;
    await w.at(TEN);
    expect(w.notices).toHaveLength(1);
    w.takes = true;
    await w.at(TEN + HOUR);
    expect(await w.say({ what: "refused", why: "lo que sea" })).toBe("bad");
    expect(await w.say({ what: "refused", why: "silent" })).toEqual({ ok: true });
    expect(w.notices).toHaveLength(2);
    // An hour after, that one did not count: it rings; nobody hears of it again.
    await w.at(TEN + 2 * HOUR - MINUTE);
    await w.at(TEN + 2 * HOUR);
    expect(w.told).toHaveLength(2);
    w.now = TEN + 2 * HOUR + LATE_MS + 1;
    expect(await w.say({ what: "ringing" })).toEqual({ gone: true });
    await w.calls.tick([1]);
    expect(w.notices).toHaveLength(3);
    // A notice that nobody took is tried again.
    w.hears = false;
    await w.at(TEN + 3 * HOUR);
    await w.say({ what: "refused", why: "no-voices" });
    w.hears = true;
    w.now += 5 * MINUTE;
    await w.calls.tick([1]);
    expect(w.notices).toHaveLength(3);
    w.now += 6 * MINUTE;
    await w.calls.tick([1]);
    expect(w.notices).toHaveLength(4);
  });
});

describe("not to be a nuisance (D-127)", () => {
  it("D-127 · put off, it rings again when he said, whatever the hour between two; «Hoy no» ends it with no notice", async () => {
    const w = await world();
    ringing(w);
    await w.at(TEN);
    await w.rings();
    expect(await w.say({ what: "later", when: "luego" })).toBe("bad");
    expect(await w.say({ what: "later", when: "soon" })).toEqual({ ok: true });
    await w.at(TEN + 14 * MINUTE);
    expect(w.told).toHaveLength(1);
    await w.at(TEN + 15 * MINUTE);
    expect(w.told).toHaveLength(2);
    // The same call, so on the phone it takes its own place.
    expect(w.told[1]?.id).toBe(w.told[0]?.id);
    await w.rings();
    await w.say({ what: "later", when: "no" });
    await w.calls.tick([1]);
    expect(w.notices).toEqual([]);
    expect(w.calls.open(1, PHONE, w.id())).toEqual({ gone: true });
    // «Ahora no» and nothing more: the question waits, with its notice, and it is none that he missed.
    for (let day = 1; day <= MISSED_IN_A_ROW; day++) {
      await w.at(TEN + day * 24 * HOUR);
      await w.rings();
      await w.say({ what: "over" });
      expect(w.notices).toHaveLength(day);
    }
  });

  it("D-127 · one he put off is none that the next has to wait after, and what was kept goes on after the server starts again", async () => {
    const w = await world();
    ringing(w);
    await w.at(TEN);
    await w.rings();
    await w.say({ what: "later", when: "afternoon" });
    w.now = TEN + 30 * MINUTE;
    const a = made(w.store, [START, ASK()]);
    ok(a.publish());
    await startRun(
      w.store,
      a.id,
      { trigger: a.step("Inicio"), fields: {} },
      { ...PERSONAL, now: w.now },
    );
    await settled(w.store);
    await w.calls.settled();
    expect(w.told).toHaveLength(2);
    await w.talks();
    await w.say({ what: "over" });
    w.calls = w.again();
    w.now = fromLocal(todayIn(ZONE, TEN), 17 * 60, ZONE);
    await w.calls.tick([1]);
    expect(w.told).toHaveLength(3);
    expect(w.told[2]?.id).toBe(w.told[0]?.id);
    expect(await w.rings()).toMatchObject({ questions: [{ i: 0 }] });
  });

  it("D-127 · only what falls within his hours is offered, and an event keeps the one put off from ringing", async () => {
    const w = await world();
    ringing(w);
    await w.calls.set(1, PHONE, { to: "10:10" });
    await w.at(TEN);
    expect((await w.rings()).later).toEqual(["no"]);
    expect(await w.say({ what: "later", when: "soon" })).toBe("bad");
    await w.calls.set(1, PHONE, { to: "18:00" });
    await w.say({ what: "later", when: "afternoon" });
    w.now = fromLocal(todayIn(ZONE, TEN), 17 * 60, ZONE);
    w.busy = true;
    await w.calls.tick([1]);
    expect([w.told.length, w.notices.length]).toEqual([1, 1]);
  });

  it("D-127 · three in a row that nobody takes turn that automation off, and it is said by the call's name", async () => {
    const w = await world();
    const a = ringing(w, { callName: "Clases" });
    for (let day = 0; day < MISSED_IN_A_ROW; day++) {
      expect(w.store.journal.automation(a.id)?.enabled).toBe(true);
      await w.at(TEN + day * 24 * HOUR);
      await w.rings();
      await w.say({ what: "missed" });
      // Said twice, it counts once.
      expect(await w.say({ what: "missed" })).toEqual({ gone: true });
    }
    expect(w.store.journal.automation(a.id)?.enabled).toBe(false);
    expect(w.store.journal.waitingAutomationRuns(a.id)).toEqual([]);
    expect(w.notices.map((n) => n.text)).toEqual([
      "Boni quería preguntarte algo",
      "Boni quería preguntarte algo",
      "«Clases» se ha apagado: van 3 llamadas seguidas sin contestar",
    ]);
  });

  it("D-127 · one he takes or puts off starts the count again", async () => {
    const w = await world();
    const a = ringing(w);
    for (const [day, said] of ["missed", "missed", "later", "missed", "missed"].entries()) {
      await w.at(TEN + day * 24 * HOUR);
      await w.rings();
      await w.say({ what: said, when: "no" });
    }
    expect(w.store.journal.automation(a.id)?.enabled).toBe(true);
  });

  it("D-127 · answered elsewhere, cancelled or turned off, the phone is told to stop", async () => {
    const w = await world();
    const a = ringing(w);
    await w.at(TEN);
    const r = lastRun(w, a.id);
    const [ask] = runAsks(w.store, r.id, "personal");
    ok(
      answerRun(
        w.store,
        a.id,
        r.id,
        ask?.step as string,
        0,
        { text: "Nada" },
        { ...PERSONAL, now: w.now },
      ),
    );
    await settled(w.store);
    await w.calls.settled();
    expect(w.told.at(-1)).toEqual({ kind: "hush", id: w.id() });

    await w.at(TEN + 24 * HOUR);
    await w.rings();
    cancelWaits(w.store, a.id, w.now);
    await w.calls.settled();
    expect(w.told.at(-1)).toEqual({ kind: "hush", id: w.id() });

    await w.at(TEN + 48 * HOUR);
    await w.calls.set(1, LAPTOP, { on: false });
    expect(w.told.at(-1)).toEqual({ kind: "hush", id: w.id() });
    expect(await w.say({ what: "ringing" })).toEqual({ gone: true });
    expect(w.notices).toEqual([]);
  });
});

describe("what he says (D-127)", () => {
  /** What he answered is kept in a record: with «Sí», it is written; proposed, it waits in the Bandeja. */
  const SAVE = CREATE(cite("$json.respuesta"), "yes");
  const pending = (s: UserStore) => s.journal.proposals("pending").length;

  it("D-127 · said with the phone locked it writes nothing: whatever follows is only proposed, also after «Sí»; unlocked, it is his as if written", async () => {
    for (const [params, answer, said] of [
      [{}, { text: "Corregir los ejercicios" }, "Corregir los ejercicios"],
      [{ answer: "one", options: ["pagar", "esperar"] }, { choice: 0 }, "pagar"],
    ] as const)
      for (const locked of [true, undefined, false]) {
        const w = await world();
        ringing(w, params, [SAVE]);
        await w.at(TEN);
        const [q] = await w.talks();
        const r = await w.calls.answer(1, PHONE, w.id(), {
          step: q?.step,
          i: 0,
          answer,
          ...(locked === undefined ? {} : { locked }),
        });
        expect(r).toEqual({ questions: [], taken: true });
        await settled(w.store);
        const written = notes(w.store).includes(said);
        // A phone that does not say how it was, was locked.
        expect([written, pending(w.store)], `${said} ${locked}`).toEqual(
          locked === false ? [true, 0] : [false, 1],
        );
        expect(await w.say({ what: "over" })).toEqual({ ok: true });
        expect(w.notices).toEqual([]);
      }
  });

  it("D-127 · what is written after a locked phone's answer is only proposed also when it says nothing of it", async () => {
    const w = await world();
    ringing(w, { answer: "yesNo" }, [CREATE("Repasar", "yes")]);
    await w.at(TEN);
    const [q] = await w.talks();
    await w.calls.answer(1, PHONE, w.id(), { step: q?.step, i: 0, answer: { yes: true } });
    await settled(w.store);
    expect([notes(w.store).includes("Repasar"), pending(w.store)]).toEqual([false, 1]);
  });

  it("D-127 · from a locked phone's answer on, every «Sí» of the run asks: joined with a mail's words, with no rows left or in what it calls", async () => {
    const flows: [string, (w: World) => void, string][] = [
      [
        "joined with a mail's",
        (w) => {
          mailed(w.store, "segundo", "del correo");
          ringing(w, {}, [
            FIND("del correo"),
            CREATE({ expr: "{{ $('Preguntar').first().respuesta }} y {{ $json.nota }}" }, "yes"),
          ]);
        },
        "Ya y del correo",
      ],
      [
        "with no rows",
        (w) =>
          void ringing(w, {}, [
            FIND("no hay", { settings: { continueEmpty: true } }),
            CREATE("Sin filas", "yes"),
          ]),
        "Sin filas",
      ],
      [
        "in what it calls",
        (w) => {
          const other = made(w.store, [
            ["Inicio", "manual", { fields: [], startFrom: ["automation"] }],
            CREATE("Desde otra", "yes"),
          ]);
          ok(other.publish());
          ringing(w, {}, [["Llamar", "call", { automation: other.id, fields: [] }]]);
        },
        "Desde otra",
      ],
    ];
    for (const [what, build, wrote] of flows)
      for (const locked of [true, false]) {
        const w = await world();
        build(w);
        await w.at(TEN);
        const [q] = await w.talks();
        expect(await answering(w, q, { text: "Ya" }, locked)).toMatchObject({ taken: true });
        await settled(w.store);
        expect([notes(w.store).includes(wrote), pending(w.store)], `${what} ${locked}`).toEqual(
          locked ? [false, 1] : [true, 0],
        );
      }
  });

  it("D-127 · what follows his own answer to another question of that run, in a branch of its own, asks too", async () => {
    for (const locked of [true, false]) {
      const w = await world();
      const a = made(
        w.store,
        [
          SCHEDULE(),
          ASK(),
          ["Aparte", "ask", { question: "¿Lo apunto?", answer: "yesNo", via: ["inbox"] }],
          CREATE("De la otra rama", "yes"),
        ],
        {
          at: TEN - 3 * HOUR,
          arrows: [
            ["A su hora", "Preguntar"],
            ["A su hora", "Aparte"],
            ["Aparte", "Crear"],
          ],
        },
      );
      ok(a.publish());
      await w.at(TEN);
      const [q] = await w.talks();
      await answering(w, q, { text: "Ya" }, locked);
      await settled(w.store);
      const by = { ...PERSONAL, now: w.now };
      ok(answerRun(w.store, a.id, lastRun(w, a.id).id, a.step("Aparte"), 0, { yes: true }, by));
      await settled(w.store);
      expect([notes(w.store).includes("De la otra rama"), pending(w.store)], `${locked}`).toEqual(
        locked ? [false, 1] : [true, 0],
      );
    }
  });

  it("D-127 · an answer said aloud may be as long as two thousand characters, and no longer", async () => {
    const w = await world();
    ringing(w, {}, [SAVE]);
    await w.at(TEN);
    const [q] = await w.talks();
    expect(await answering(w, q, { text: "a".repeat(2001) }, false)).toBe("bad");
    const long = "a".repeat(2000);
    expect(await answering(w, q, { text: long }, false)).toMatchObject({ taken: true });
    await settled(w.store);
    expect(notes(w.store)).toContain(long);
  });

  it("D-127 · an answer kept on the phone outlives the many calls that never got to it", async () => {
    const w = await world();
    ringing(w, { waitDays: 5 }, [SAVE]);
    await w.at(TEN);
    const [q] = await w.talks();
    const id = w.id();
    await w.say({ what: "over" });
    // One an hour and none takes it, for two days and a half.
    w.takes = false;
    for (let h = 1; h <= 60; h++) await w.at(TEN + h * HOUR);
    const late = { step: q?.step, i: 0, answer: { text: "Lo de antes" }, locked: false };
    expect(await w.calls.answer(1, PHONE, id, late)).toMatchObject({ taken: true });
    await settled(w.store);
    expect(notes(w.store)).toContain("Lo de antes");
  });

  it("D-127 · what the run asks next by a call is asked in the same one; what it does not ask by a call is neither said nor answered there", async () => {
    const w = await world();
    const a = ringing(w, {}, [
      ["Otra", "ask", { question: "¿Lo apunto?", answer: "yesNo", via: ["inbox", "call"] }],
      ["Escrita", "ask", { question: "¿Y esto?", answer: "yesNo", via: ["inbox"] }],
    ]);
    await w.at(TEN);
    const [q] = await w.talks();
    const next = await w.calls.answer(1, PHONE, w.id(), {
      step: q?.step,
      i: 0,
      answer: { text: "Una" },
      locked: false,
    });
    expect(next).toMatchObject({
      taken: true,
      questions: [{ step: a.step("Otra"), answer: "yesNo", text: "¿Lo apunto?" }],
    });
    // It rang once.
    expect(w.told).toHaveLength(1);
    // The same again was said already; an answer that does not fit is refused.
    const say = (step: string, answer: unknown) =>
      w.calls.answer(1, PHONE, w.id(), { step, i: 0, answer, locked: false });
    expect(await say(q?.step as string, { text: "Dos" })).toMatchObject({ taken: false });
    expect(await say(a.step("Otra"), { text: "sí" })).toBe("bad");
    expect(await say(a.step("Otra"), { yes: true })).toEqual({ questions: [], taken: true });
    expect(await say(a.step("Escrita"), { yes: true })).toEqual({ questions: [], taken: false });
    expect(runAsks(w.store, lastRun(w, a.id).id, "personal")).toHaveLength(1);
  });

  it("D-127 · cut with something left to ask, it leaves the notice; an answer kept on a phone with no network still comes days after", async () => {
    const w = await world();
    const a = ringing(w, { waitDays: 5 }, [SAVE]);
    await w.at(TEN);
    const [q] = await w.talks();
    w.now = TEN + 14 * MINUTE;
    await w.calls.tick([1]);
    expect(w.notices).toHaveLength(1);
    w.now = TEN + 48 * HOUR;
    const late = { step: q?.step, i: 0, answer: { text: "Lo de ayer" }, locked: false };
    expect(await w.calls.answer(1, LAPTOP, w.id(), late)).toEqual({ gone: true });
    expect(await w.calls.answer(1, PHONE, w.id(), late)).toMatchObject({ taken: true });
    await settled(w.store);
    expect(lastRun(w, a.id).state).toBe("done");
    expect(notes(w.store)).toContain("Lo de ayer");
  });
});

it("D-127 · by the server's routes: his phone turns it on, hears it sealed for it alone, and answers", async () => {
  vi.setSystemTime(TEN);
  const dir = mkdtempSync(join(tmpdir(), "boni-calls-http-"));
  const db = openDb(join(dir, "db.sqlite"));
  const PASSWORD = "una contraseña larga de ejemplo";
  addUser(db, "elena", PASSWORD);
  const agent = new AgentHost({ dataDir: dir, providers: null });
  // Opened before the server is: it hears its calls all the same.
  const store = agent.store(1);
  seeded(store);
  const posted: { url: string; body: Buffer }[] = [];
  const distributor = createHttp((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      posted.push({ url: req.url ?? "", body: Buffer.concat(chunks) });
      res.writeHead(200).end();
    });
  });
  await new Promise<void>((r) => distributor.listen(0, "127.0.0.1", () => r()));
  const host = `127.0.0.1:${(distributor.address() as AddressInfo).port}`;
  const push = new Push(db, { hosts: [host], delayMs: 50, log: () => {} });
  const server = makeServer({
    db,
    key: loadKey(join(dir, "db.sqlite")),
    feeds: new Feeds(async () => ""),
    push,
    agent,
    write: true,
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const call = async (token: string, method: string, path: string, body?: unknown) => {
      const r = await fetch(`${base}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}` },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: r.status, body: await r.json() };
    };
    const login = async (device: string) =>
      (await call("", "POST", "/api/login", { user: "elena", password: PASSWORD, device })).body
        .token;
    const [phone, laptop] = [await login("Móvil"), await login("Portátil")];
    const keys = deviceKeys();
    expect((await call("nadie", "GET", "/api/data/calls")).status).toBe(401);
    expect(await call(phone, "PUT", "/api/data/calls", { on: true })).toEqual({
      status: 409,
      body: { error: "no-phone" },
    });
    const topic = { endpoint: `http://${host}/upMovil`, for: "notices", keys: keys.keys };
    await call(phone, "PUT", "/api/push", topic);
    expect(await call(phone, "PUT", "/api/data/calls", { on: true })).toMatchObject({
      status: 200,
      body: { on: true, here: true, reached: true, device: "Móvil" },
    });
    expect((await call(phone, "PUT", "/api/data/calls", { perDay: 99 })).status).toBe(400);

    const a = made(store, [START, ASK({ callName: "Clases" })]);
    ok(a.publish());
    await call(laptop, "POST", `/api/agent/automations/${a.id}/run`, {
      trigger: a.step("Inicio"),
      fields: {},
    });
    await vi.waitFor(() => expect(posted).toHaveLength(1), { timeout: timeouts().testTimeout / 2 });
    const told = JSON.parse(
      decrypt(posted[0]?.body as Buffer, keys.keys, keys.privateKey).toString(),
    );
    expect(Object.keys(told).sort()).toEqual(["at", "id", "kind", "until"]);
    const path = `/api/data/calls/${told.id}`;
    expect((await call(laptop, "GET", path)).body).toEqual({ gone: true });
    const open = (await call(phone, "GET", path)).body;
    expect(open).toMatchObject({
      name: "Clases",
      questions: [{ text: "¿Qué ha quedado pendiente?" }],
    });
    expect((await call(phone, "POST", path, { what: "?" })).status).toBe(400);
    await call(phone, "POST", path, { what: "ringing" });
    await call(phone, "POST", path, { what: "answered" });
    const said = { step: open.questions[0].step, i: 0, answer: { text: "Nada" }, locked: true };
    expect((await call(phone, "POST", `${path}/answer`, said)).body).toEqual({
      questions: [],
      taken: true,
    });
    expect((await call(phone, "POST", path, { what: "over" })).body).toEqual({ ok: true });
    // Its session closed, there is no phone to ring.
    await call(phone, "POST", "/api/logout");
    expect((await call(laptop, "GET", "/api/data/calls")).body).toMatchObject({
      on: true,
      reached: false,
    });
  } finally {
    push.close();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    distributor.close();
    await agent.calls?.close();
    agent.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
