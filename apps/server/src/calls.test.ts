// Boni rings his phone to ask a «Preguntar» with «Llamada» (docs/llamadas.md, D-127): when it rings, what goes to the
// phone, and what becomes of what he says. The rules are tried over a real store and a real «Programada», with a phone
// and a calendar made up by the test and its own clock; at the end, once through the server's routes and a real sealed
// message, as his phone would.
import { randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer as createHttp } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fromLocal, todayIn } from "@boni/calendar";
import { issueSession } from "@boni/identity";
import { timeouts } from "@boni/pace";
import { restoreBackup, type UserStore } from "@boni/store";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentHost } from "./agent.ts";
import { addUser } from "./auth.ts";
import { runsForMcp } from "./automations/mcpTools.ts";
import { pagesAndAutomations } from "./automations/pages.ts";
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
  retryRun,
  runAsks,
  runView,
  settled,
  startRun,
} from "./automations/runs.ts";
import { byHand, forgetBegun, toldSign } from "./automations/situation.ts";
import { onPeople } from "./automations/waits.ts";
import { type CallDevice, type CallQuestion, Calls, LATE_MS, MISSED_IN_A_ROW } from "./calls.ts";
import { openDb } from "./db.ts";
import { Feeds } from "./feeds.ts";
import { makeServer } from "./http.ts";
import {
  HOLD_MS,
  heldOf,
  intentionView,
  noteMissed,
  type Rule,
  setIntention,
} from "./intention.ts";
import { partsUsed } from "./partsUsed.ts";
import { Push } from "./reminders.ts";
import { loadKey } from "./secret.ts";
import { habitCounts } from "./situationHabits.ts";
import * as situations from "./situations.ts";
import {
  addSituation,
  changeSituation,
  endedByHour,
  removeSituation,
  SITUATIONS,
  sayByAutomation,
  sayByHand,
  situationNames,
  situationsView,
} from "./situations.ts";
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
  notices: { text: string; id: string; about: unknown; how?: string }[];
  busy: boolean | "unknown";
  /** How soon the event going on ends, when only that says whether it takes him. */
  ends: number | null;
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
    ends: null,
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
        notifyOne: async (_, text, _opens, one, about, how) => {
          if (w.hears) w.notices.push({ text, id: one.id, about, ...(how ? { how } : {}) });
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
      busy: async (_, leaving) => {
        if (w.busy === "unknown") throw new Error("no calendar");
        if (w.ends !== null) return w.ends > leaving;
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

/** «Cuando empieza o acaba una situación», on those days and between those hours. */
const WHILE = (situation: string, params: object = {}): StepSpec => [
  "En el coche",
  "situation",
  { situation, from: "09:00", to: "21:00", ...params },
];

describe("when a situation of his begins: he gets in his car (D-127)", () => {
  beforeEach(() => {
    SITUATIONS.on = true;
  });
  afterEach(() => {
    SITUATIONS.on = false;
  });

  it("D-127 · turned off, there are none: not told to the page, not read, and nothing that waits for one is published or begins", async () => {
    const w = await world();
    const c = inCar(w);
    expect(pagesAndAutomations(w.store, true).knows).toContain("situations");
    SITUATIONS.on = false;
    expect(pagesAndAutomations(w.store, true)).toMatchObject({ situations: null });
    expect(pagesAndAutomations(w.store, true).knows).not.toContain("situations");
    expect(situationNames(w.store)).toEqual([]);
    expect(changeSituation(w.store, PHONE, c.id, { name: "Otra" })).toBe("gone");
    expect(JSON.stringify(made(w.store, [WHILE(c.id), ASK()]).publish())).toContain(
      "situation.unknown",
    );
  });

  const BLUETOOTH = [{ kind: "bluetooth" }];
  /** The situation he made on his phone, and its sign. */
  const made1 = (w: World, me = PHONE) => {
    const r = addSituation(w.store, me, { name: "En el coche", signs: BLUETOOTH });
    if (typeof r === "string") throw new Error(r);
    return { id: r.id, sign: viewed(w).find((s) => s.id === r.id)?.signs[0]?.id ?? "" };
  };
  const viewed = (w: World, me = PHONE) =>
    situationsView(w.store, { me, now: w.now, signedIn: () => true, starts: () => [] }).situations;
  /** NOW is a Tuesday at 10:00. */
  const inCar = (w: World, params: object = {}, steps: StepSpec[] = [ASK()]) => {
    const s = made1(w);
    const a = made(w.store, [WHILE(s.id, params), ...steps], { at: TEN - 3 * HOUR });
    ok(a.publish());
    return { ...s, auto: a.id };
  };
  const told = (w: World, body: unknown, me = PHONE) =>
    toldSign(w.store, me, body, { now: w.now, zone: "Europe/Madrid" });
  /** The phone says at `t` that it joined the car, or left it, `ago` before. */
  const joins = async (w: World, sign: string, t: number, ago = 0, state = "began") => {
    w.now = t;
    const r = await told(w, { sign, state, ago });
    await settled(w.store);
    await w.calls.settled();
    return r;
  };
  const runs = (w: World, id: string) =>
    w.store.journal.automationRuns(id, { filter: "all", limit: 9 });

  it("D-127 · it rings the first time of each day that it begins, on his days and within his hours", async () => {
    const w = await world();
    const c = inCar(w, { days: ["tuesday", "thursday"], from: "10:00", to: "14:00" });
    for (const [t, n] of [
      [-1 * MINUTE, 0],
      [0, 1],
      // After a stop: once is enough.
      [2 * HOUR, 1],
      // Wednesday is none of his days, and Thursday is, until 14:00.
      [24 * HOUR, 1],
      [48 * HOUR + 3 * HOUR, 2],
      [7 * 24 * HOUR + 4 * HOUR, 2],
    ] as const) {
      await w.calls.tick([1]);
      expect(await joins(w, c.sign, TEN + t), `${t}`).toEqual({ ok: true });
      await joins(w, c.sign, TEN + t + MINUTE / 2, 0, "ended");
      expect(runs(w, c.auto).length, `${t}`).toBe(n);
    }
    expect(runs(w, c.auto)[0]).toMatchObject({ startedBy: "situation", device: null });
    expect(JSON.parse(runs(w, c.auto)[0]?.fields ?? "{}")).toEqual({ date: TEN + 51 * HOUR });
    expect(w.told.filter((m) => m.kind === "call")).toHaveLength(2);
  });

  it("D-127 · with no days chosen it is every day; told twice at once, it starts once; its end starts what waits for it, and no other", async () => {
    const w = await world();
    const c = inCar(w);
    const out = made(w.store, [WHILE(c.id, { when: "ended" }), ASK()], { at: TEN - 3 * HOUR });
    ok(out.publish());
    const other = made1Named(w, "En el gimnasio");
    const its = made(w.store, [WHILE(other), ASK()], { at: TEN - 3 * HOUR });
    ok(its.publish());
    w.now = TEN;
    const began = { sign: c.sign, state: "began", ago: 0 };
    await Promise.all([1, 2].map(() => told(w, began)));
    expect([runs(w, c.auto).length, runs(w, out.id).length]).toEqual([1, 0]);
    await joins(w, c.sign, TEN + HOUR, 0, "ended");
    expect([runs(w, c.auto).length, runs(w, out.id).length]).toEqual([1, 1]);
    // Told again, as a phone that starts may do, it was over already: that is no end.
    await joins(w, c.sign, TEN + 25 * HOUR, 0, "ended");
    expect(runs(w, out.id)).toHaveLength(1);
    await joins(w, c.sign, TEN + 5 * 24 * HOUR);
    expect([runs(w, c.auto).length, runs(w, its.id).length]).toEqual([2, 0]);
  });
  const made1Named = (w: World, name: string) => {
    const r = addSituation(w.store, PHONE, { name, signs: BLUETOOTH });
    return typeof r === "string" ? r : r.id;
  };

  it("D-127 · only the device of the sign may say so; nothing starts by what happened before he published it or turned it on", async () => {
    const w = await world();
    const c = inCar(w);
    const good = { sign: c.sign, state: "began", ago: 0 };
    w.now = TEN;
    expect(await told(w, good, LAPTOP)).toEqual({ gone: true });
    expect(await told(w, { ...good, sign: c.id })).toEqual({ gone: true });
    for (const wrong of [
      { ago: -1 },
      { ago: "0" },
      { ago: 48 * HOUR },
      { ago: null },
      { state: "on" },
      { sign: 3 },
    ])
      expect(await told(w, { ...good, ...wrong }), JSON.stringify(wrong)).toBe("bad");
    expect(await told(w, null)).toBe("bad");
    expect(runs(w, c.auto)).toEqual([]);
    w.store.journal.setAutomationEnabled(c.auto, false, TEN);
    await joins(w, c.sign, TEN);
    w.store.journal.setAutomationEnabled(c.auto, true, TEN + MINUTE);
    await joins(w, c.sign, TEN + 2 * MINUTE, 2 * MINUTE);
    expect(runs(w, c.auto)).toEqual([]);
    await joins(w, c.sign, TEN + 3 * MINUTE);
    expect(runs(w, c.auto)).toHaveLength(1);
  });

  it("D-127 · told late, for want of network, it still rings within half an hour; later it leaves the notice, and past three hours it does not run and says so", async () => {
    for (const [ago, calls, notices, state] of [
      [20 * MINUTE, 1, 0, "waiting"],
      [40 * MINUTE, 0, 1, "waiting"],
      [4 * HOUR, 0, 0, "missed"],
    ] as const) {
      const w = await world();
      const c = inCar(w);
      await joins(w, c.sign, TEN + 5 * HOUR, ago);
      expect([w.told.length, w.notices.length], `${ago}`).toEqual([calls, notices]);
      expect(lastRun(w, c.auto).state, `${ago}`).toBe(state);
      // It counts as that day's.
      await joins(w, c.sign, TEN + 6 * HOUR);
      expect(runs(w, c.auto), `${ago}`).toHaveLength(1);
    }
  });

  it("D-127 · what ends within half an hour is what he comes from: it rings, but for one he put off", async () => {
    const w = await world();
    const c = inCar(w);
    w.ends = 31 * MINUTE;
    await joins(w, c.sign, TEN);
    expect([w.told.length, w.notices.length]).toEqual([0, 1]);
    const v = await world();
    const d = inCar(v);
    v.ends = 30 * MINUTE;
    await joins(v, d.sign, TEN);
    await v.rings();
    expect(await v.say({ what: "later", when: "soon" })).toEqual({ ok: true });
    v.now = TEN + 15 * MINUTE;
    await v.calls.tick([1]);
    expect([v.told.length, v.notices.length]).toEqual([1, 1]);
    // An hour of his looks at any event.
    const u = await world();
    ringing(u);
    u.ends = 10 * MINUTE;
    await u.at(TEN);
    expect([u.told.length, u.notices.length]).toEqual([0, 1]);
  });

  it("D-127 · it is looked at again as it is about to ring: out of the car already, or gone from Ajustes, it leaves the notice; put off, it rings when he said", async () => {
    // Its end arrived first, and what the phone had kept after.
    const w = await world();
    const c = inCar(w);
    await joins(w, c.sign, TEN, 0, "ended");
    await joins(w, c.sign, TEN, 5 * MINUTE);
    expect([w.told.length, w.notices.length]).toEqual([0, 1]);
    // Between the message and the phone's own question.
    const v = await world();
    const d = inCar(v);
    await joins(v, d.sign, TEN);
    expect(v.told).toHaveLength(1);
    await joins(v, d.sign, TEN + MINUTE, 0, "ended");
    expect(await v.say({ what: "ringing" })).toEqual({ gone: true });
    await v.calls.settled();
    expect(v.notices).toHaveLength(1);
    const u = await world();
    const e = inCar(u);
    await joins(u, e.sign, TEN);
    await u.rings();
    await u.say({ what: "later", when: "soon" });
    await joins(u, e.sign, TEN + MINUTE, 0, "ended");
    u.now = TEN + 15 * MINUTE;
    await u.calls.tick([1]);
    expect([u.told.length, u.notices.length]).toEqual([2, 0]);
    // Its trigger changed while the message was on its way: it goes by the one that began it.
    for (const [to, state, rings] of [
      ["ended", "began", true],
      ["ended", "ended", false],
      ["hour", "began", true],
      ["hour", "ended", false],
    ] as const) {
      const x = await world();
      const { id, sign } = made1(x);
      const a = made(x.store, [WHILE(id), ASK()], { at: TEN - 3 * HOUR });
      ok(a.publish());
      await joins(x, sign, TEN);
      a.edit([to === "hour" ? SCHEDULE() : WHILE(id, { when: "ended" }), ASK()]);
      ok(a.publish());
      if (state === "ended") await joins(x, sign, TEN + MINUTE, 0, "ended");
      const said = await x.say({ what: "ringing" });
      expect(said, `${to} ${state}`).toEqual(rings ? { ok: true } : { gone: true });
    }
    // Gone from «Ajustes», nothing starts.
    expect(removeSituation(u.store, e.id)).toBe(true);
    expect(await joins(u, e.sign, TEN + 48 * HOUR)).toEqual({ gone: true });
    expect(runs(u, e.auto)).toHaveLength(1);
  });

  it("D-127 · a situation is his: none until he makes one, by its name, told of by one device; twelve hours with no news, nobody knows", async () => {
    const w = await world();
    w.now = TEN;
    expect(viewed(w)).toEqual([]);
    const c = made1(w);
    expect(viewed(w)).toMatchObject([
      { name: "En el coche", on: null, since: null, signs: [{ kind: "bluetooth", here: true }] },
    ]);
    for (const [body, why] of [
      [{ name: "en el COCHE " }, "taken"],
      [{ name: " " }, "bad"],
      [{ name: "a".repeat(61) }, "bad"],
      [{ name: "Otra", on: true }, "bad"],
      [{ name: "Otra", signs: ["bluetooth"] }, "bad"],
      [null, "bad"],
    ] as const)
      expect(addSituation(w.store, PHONE, body), JSON.stringify(body)).toBe(why);
    await joins(w, c.sign, TEN);
    // Begun again without its end, which was lost: it is another.
    await joins(w, c.sign, TEN + HOUR);
    expect(viewed(w)[0]).toMatchObject({ on: true, since: TEN + HOUR });
    w.now = TEN + 13 * HOUR + MINUTE;
    expect(viewed(w)[0]).toMatchObject({ on: null, since: null });
    await joins(w, c.sign, w.now, 0, "ended");
    expect(viewed(w)[0]).toMatchObject({ on: false, since: w.now });
    // Another device takes its place: the first tells of nothing.
    expect(changeSituation(w.store, LAPTOP, c.id, { signs: BLUETOOTH })).toBe("ok");
    expect(await joins(w, c.sign, w.now)).toEqual({ gone: true });
    expect(viewed(w)[0]).toMatchObject({ on: null, signs: [{ here: false }] });
    expect(changeSituation(w.store, PHONE, c.id, { name: "Conduciendo" })).toBe("ok");
    expect(changeSituation(w.store, PHONE, c.id, { signs: [{ id: c.sign }] })).toBe("bad");
    expect(changeSituation(w.store, PHONE, "s_otra", { name: "Otra" })).toBe("gone");
    for (let i = 1; i < 30; i++) addSituation(w.store, PHONE, { name: `Otra ${i}` });
    expect(addSituation(w.store, PHONE, { name: "Una más" })).toBe("full");
    expect(situationNames(w.store)).toHaveLength(30);
    // What they are called is not for a shared device.
    expect(pagesAndAutomations(w.store, true).situations).toHaveLength(30);
    expect(pagesAndAutomations(w.store).situations).toBeNull();
  });

  const says = async (w: World, id: string, t: number, now: unknown) => {
    w.now = t;
    const r = await byHand(w.store, id, now, { now: t, zone: ZONE });
    await settled(w.store);
    await w.calls.settled();
    return r;
  };
  /** One of his, and what waits for its beginning and for its end. */
  const both = (w: World, s: { id: string; sign: string }) => {
    const [a, b] = ["began", "ended"].map((when) =>
      made(w.store, [WHILE(s.id, { when }), ASK()], { at: TEN - 3 * HOUR }),
    ) as [ReturnType<typeof made>, ReturnType<typeof made>];
    ok(a.publish());
    ok(b.publish());
    return { ...s, ran: () => [runs(w, a.id).length, runs(w, b.id).length] };
  };

  it("D-127 · he begins and ends it by hand, with an end or without; until its hour it goes on, and then it ends by itself", async () => {
    const w = await world();
    const made = addSituation(w.store, LAPTOP, { name: "Estudiando" });
    if (typeof made === "string") throw new Error(made);
    const s = both(w, { id: made.id, sign: "" });
    expect(viewed(w)).toMatchObject([{ on: false, since: null, by: null, signs: [] }]);
    for (const no of [
      null,
      {},
      { on: "yes" },
      { on: true, until: TEN },
      { on: true, until: "13:00" },
      { on: true, until: TEN + 32 * 24 * HOUR },
      { on: false, until: TEN + HOUR },
      { on: true, from: 1 },
    ])
      expect(await says(w, s.id, TEN, no), JSON.stringify(no)).toBe("bad");
    expect(await says(w, "s_otra", TEN, { on: true })).toBe("gone");
    // Not begun, there is nothing to end.
    expect(await says(w, s.id, TEN, { on: false })).toBe("ok");
    expect(s.ran()).toEqual([0, 0]);
    expect(await says(w, s.id, TEN, { on: true, until: TEN + 2 * HOUR })).toBe("ok");
    expect(s.ran()).toEqual([1, 0]);
    // Another end for the same one: it does not begin again.
    await says(w, s.id, TEN + HOUR, { on: true, until: TEN + 3 * HOUR });
    expect(viewed(w)[0]).toMatchObject({ on: true, by: "hand", since: TEN, until: TEN + 3 * HOUR });
    await w.at(TEN + 3 * HOUR - MINUTE);
    expect([viewed(w)[0]?.on, s.ran()]).toEqual([true, [1, 0]]);
    await w.at(TEN + 3 * HOUR);
    expect(s.ran()).toEqual([1, 1]);
    expect(viewed(w)[0]).toMatchObject({
      on: false,
      by: "hand",
      since: TEN + 3 * HOUR,
      until: null,
    });
    await w.at(TEN + 3 * HOUR + MINUTE);
    expect(s.ran()).toEqual([1, 1]);
    // With no end, until he ends it, a day later too.
    await says(w, s.id, TEN + 24 * HOUR, { on: true });
    w.now = TEN + 52 * HOUR;
    expect(viewed(w)[0]).toMatchObject({ on: true, until: null });
    await says(w, s.id, TEN + 52 * HOUR, { on: false });
    expect(s.ran()).toEqual([2, 2]);
  });

  it("D-127 · «No es así»: it ends, nothing that waits for its end starts, and it begins again only once its sign has gone and come back", async () => {
    const w = await world();
    const s = both(w, made1(w));
    const off = { on: false, by: "hand" };
    await joins(w, s.sign, TEN);
    expect(viewed(w)[0]).toMatchObject({ on: true, by: "sign", waits: false });
    await says(w, s.id, TEN + MINUTE, { on: false });
    expect(viewed(w)[0]).toMatchObject({ ...off, waits: true });
    expect(s.ran()).toEqual([1, 0]);
    // The phone repeats that it is joined: it is as he said all the same.
    await still(w, s.sign, TEN + 5 * HOUR, "began", TEN);
    expect(viewed(w)[0]).toMatchObject({ ...off, waits: true });
    // What it had told before he said so, and arrives after.
    await joins(w, s.sign, TEN + 5 * HOUR, 5 * HOUR);
    expect(viewed(w)[0]).toMatchObject(off);
    // Nor that it went and came back, all of it before his word.
    await joins(w, s.sign, TEN + 5 * HOUR, 5 * HOUR - 10_000, "ended");
    await joins(w, s.sign, TEN + 5 * HOUR, 5 * HOUR - 20_000);
    expect(viewed(w)[0]).toMatchObject({ ...off, waits: true });
    expect(s.ran()).toEqual([1, 0]);
    // Gone, that is no end; and back, it begins.
    await joins(w, s.sign, TEN + 24 * HOUR, 0, "ended");
    expect([viewed(w)[0]?.waits, s.ran()]).toEqual([false, [1, 0]]);
    await joins(w, s.sign, TEN + 25 * HOUR);
    expect(viewed(w)[0]).toMatchObject({ on: true, by: "sign" });
    expect(s.ran()).toEqual([2, 0]);
    // Back, with the news that it went lost on the way: the same.
    await says(w, s.id, TEN + 48 * HOUR, { on: false });
    await joins(w, s.sign, TEN + 49 * HOUR);
    expect([viewed(w)[0]?.on, s.ran()]).toEqual([true, [3, 0]]);
  });

  it("D-127 · what he does by hand wins over its sign, which takes over at its hour if it goes on", async () => {
    const w = await world();
    const s = both(w, made1(w));
    await says(w, s.id, TEN, { on: true, until: TEN + 2 * HOUR });
    await joins(w, s.sign, TEN + MINUTE);
    await joins(w, s.sign, TEN + HOUR, 0, "ended");
    expect(viewed(w)[0]).toMatchObject({ on: true, by: "hand", since: TEN });
    expect(s.ran()).toEqual([1, 0]);
    await joins(w, s.sign, TEN + 90 * MINUTE);
    await w.at(TEN + 2 * HOUR);
    expect(viewed(w)[0]).toMatchObject({ on: true, by: "sign", since: TEN + 90 * MINUTE });
    expect(s.ran()).toEqual([1, 0]);
    // Joined before its hour, and told after: it goes on by its sign, and did not begin again.
    const v = await world();
    const u = both(v, made1(v));
    await says(v, u.id, TEN, { on: true, until: TEN + HOUR });
    await v.at(TEN + HOUR);
    await joins(v, u.sign, TEN + 70 * MINUTE, 40 * MINUTE);
    expect(viewed(v)[0]).toMatchObject({ on: true, by: "sign", since: TEN + 30 * MINUTE });
    expect(u.ran()).toEqual([1, 1]);
    // Past its hour and not looked at yet, what comes first is its end.
    await says(w, s.id, TEN + 24 * HOUR, { on: true, until: TEN + 25 * HOUR });
    await joins(w, s.sign, TEN + 24.5 * HOUR, 0, "ended");
    await joins(w, s.sign, TEN + 25 * HOUR + 1000);
    expect(viewed(w)[0]).toMatchObject({ on: true, by: "sign" });
    expect(s.ran()[1]).toBe(1);
  });

  const still = (w: World, sign: string, t: number, state: string, since: number) => {
    w.now = t;
    return told(w, { sign, state, ago: t - since, still: true });
  };

  it("D-127 · twelve hours are counted from the phone's last word, on or off; its repeating says how it is and begins or ends nothing", async () => {
    const w = await world();
    const s = both(w, made1(w));
    // Of one that nobody had told of, it says how it is.
    await still(w, s.sign, TEN, "began", TEN - 40 * HOUR);
    expect(viewed(w)[0]).toMatchObject({ on: true, since: TEN - 40 * HOUR });
    await still(w, s.sign, TEN + 11 * HOUR, "began", TEN - 40 * HOUR);
    w.now = TEN + 23 * HOUR;
    expect(viewed(w)[0]).toMatchObject({ on: true, since: TEN - 40 * HOUR });
    w.now = TEN + 23 * HOUR + 1;
    expect(viewed(w)[0]).toMatchObject({ on: null, since: null, by: null });
    // The end was lost: it is over, and nothing starts by it.
    await still(w, s.sign, TEN + 24 * HOUR, "ended", TEN + 20 * HOUR);
    expect(viewed(w)[0]).toMatchObject({ on: false, since: TEN + 20 * HOUR });
    await joins(w, s.sign, TEN + 25 * HOUR, 0, "ended");
    expect(s.ran()).toEqual([0, 0]);
    w.now = TEN + 37 * HOUR + 1;
    expect(viewed(w)[0]?.on).toBeNull();
    // What he ended stays ended for as long, and no more, with nothing heard of the phone.
    await joins(w, s.sign, TEN + 48 * HOUR);
    await says(w, s.id, TEN + 50 * HOUR, { on: false });
    w.now = TEN + 61 * HOUR;
    expect(viewed(w)[0]).toMatchObject({ on: false, by: "hand" });
    w.now = TEN + 63 * HOUR;
    expect(viewed(w)[0]).toMatchObject({ on: null, by: null });
    // An end told late is one if it was known to go on as it happened, though nothing was heard for long after.
    const v = await world();
    const u = both(v, made1(v));
    await joins(v, u.sign, TEN - 30 * MINUTE);
    await joins(v, u.sign, TEN + 12 * HOUR, 2 * HOUR, "ended");
    expect(u.ran()).toEqual([1, 1]);
    for (const wrong of [{ still: false }, { still: 1 }, { ago: -1 }, { ago: 1e300 }])
      expect(await told(w, { sign: s.sign, state: "began", ago: 0, still: true, ...wrong })).toBe(
        "bad",
      );
  });

  it("D-127 · a run no longer says that a situation began it a month later, nor once that one is deleted; one still open, when it ends", async () => {
    const w = await world();
    const c = inCar(w, {}, [CREATE("En marcha")]);
    await joins(w, c.sign, TEN);
    const [first] = runs(w, c.auto);
    const again = await retryRun(
      w.store,
      c.auto,
      first?.id ?? "",
      { undo: false },
      { ...PERSONAL, now: w.now },
    );
    if ("refused" in again || "error" in again) throw new Error(JSON.stringify(again));
    await settled(w.store);
    // To a connected assistant, that it was a situation: neither which one nor when it was.
    const heard = JSON.stringify(runsForMcp({ store: w.store, as: [] } as never, {}));
    expect(heard).toContain('"startedBy":"situation"');
    for (const no of [c.id, c.sign, "En el coche"]) expect(heard).not.toContain(no);
    const DAYS = 24 * HOUR;
    await w.at(TEN + 30 * DAYS - MINUTE);
    expect(runs(w, c.auto).map((r) => r.startedBy)).toEqual(["situation", "situation"]);
    await w.at(TEN + 30 * DAYS + MINUTE);
    for (const r of runs(w, c.auto)) {
      expect(r).toMatchObject({ startedBy: "forgotten", trigger: "", fields: "{}", state: "done" });
      expect(runView(w.store, c.auto, r.id)).toMatchObject({ trigger: "", fields: {} });
      expect(Object.keys((runView(w.store, c.auto, r.id) as { steps: object }).steps)).toHaveLength(
        1,
      );
      expect(
        await retryRun(w.store, c.auto, r.id, { undo: false }, { ...PERSONAL, now: w.now }),
      ).toEqual({
        refused: "pruned",
      });
    }
    // One that waits for his answer is left until it ends.
    const v = await world();
    const d = inCar(v);
    await joins(v, d.sign, TEN);
    expect(lastRun(v, d.auto)).toMatchObject({ state: "waiting", startedBy: "situation" });
    removeSituation(v.store, d.id);
    forgetBegun(v.store, v.now);
    expect(lastRun(v, d.auto)).toMatchObject({ state: "waiting", startedBy: "situation" });
    cancelWaits(v.store, d.auto, v.now);
    await v.at(TEN + HOUR);
    expect(lastRun(v, d.auto)).toMatchObject({ state: "cancelled", startedBy: "forgotten" });
  });

  it("D-127 · a daily copy has his situations, and not which of them goes on", async () => {
    const w = await world();
    const c = made1(w);
    await joins(w, c.sign, TEN);
    const key = randomBytes(32);
    const [sealed, plain] = ["copia.sealed", "copia.db"].map((n) => join(files.dir, n)) as [
      string,
      string,
    ];
    w.store.backupTo(sealed, key);
    restoreBackup(sealed, key, plain);
    expect(readFileSync(plain).includes(c.sign)).toBe(true);
    expect(readFileSync(plain).includes("live:situations")).toBe(false);
    expect(viewed(w)[0]?.on).toBe(true);
  });

  it("D-127 · one that waits for a situation he no longer has is not published", async () => {
    const w = await world();
    const a = made(w.store, [WHILE("s_ninguna"), ASK()], { at: TEN - 3 * HOUR });
    expect(JSON.stringify(a.publish())).toContain("situation.unknown");
  });
});

describe("whether a call may interrupt him now (D-171)", () => {
  beforeEach(() => {
    SITUATIONS.on = true;
  });
  afterEach(() => {
    SITUATIONS.on = false;
  });
  /** One of his that goes on, begun by hand, with this rule. */
  const during = (w: World, name: string, rule?: Rule): string => {
    const s = addSituation(w.store, PHONE, { name });
    if (typeof s === "string") throw new Error(s);
    sayByHand(w.store, s.id, { on: true }, w.now);
    if (rule) expect(setIntention(w.store, { situation: s.id, rule }, w.now), name).toBe("ok");
    return s.id;
  };
  const says = (w: World, id: string, on: boolean) => sayByHand(w.store, id, { on }, w.now);
  const word = (w: World, mode: "quiet" | "open", ms: number) =>
    expect(setIntention(w.store, { now: { mode, until: w.now + ms } }, w.now)).toBe("ok");
  const list = (w: World) => intentionView(w.store, w.now).missed;
  const looks = async (w: World, t: number) => {
    w.now = t;
    await w.calls.tick([1]);
  };
  const calls = (w: World) => w.told.filter((m) => m.kind === "call").length;

  it("D-180 · how he takes each call counts for the situation that goes on: put off, let go or taken; one that never rang, for none", async () => {
    const w = await world();
    const car = during(w, "En el coche");
    const counts = () => habitCounts(w.store)[car] ?? { taken: 0, later: 0, passed: 0 };
    ringing(w);
    await w.at(TEN);
    await w.rings();
    expect(counts()).toEqual({ taken: 0, later: 0, passed: 0 });
    expect(await w.say({ what: "later", when: "soon" })).toMatchObject({ ok: true });
    expect(counts()).toEqual({ taken: 0, later: 1, passed: 0 });
    await looks(w, TEN + 15 * MINUTE);
    await w.rings();
    expect(await w.say({ what: "missed" })).toEqual({ ok: true });
    expect(counts()).toEqual({ taken: 0, later: 1, passed: 1 });
    await w.at(TEN + 2 * HOUR);
    await w.talks();
    expect(await w.say({ what: "over" })).toEqual({ ok: true });
    expect(counts()).toEqual({ taken: 1, later: 1, passed: 1 });
    // The phone does not take the next one: he never heard it.
    w.takes = false;
    await w.at(TEN + 4 * HOUR);
    expect(counts()).toEqual({ taken: 1, later: 1, passed: 1 });
  });

  it("D-171 · with nothing that says otherwise each call rings or leaves its notice as before: turned off, on with no situation, and with one that has no rule", async () => {
    const traced = async (set: (w: World) => void) => {
      const all: unknown[] = [];
      for (const [what, go] of [
        ["rings", async (w: World) => void (await w.at(TEN))],
        [
          "not taken",
          async (w: World) => {
            w.takes = false;
            await w.at(TEN);
          },
        ],
        [
          "an event",
          async (w: World) => {
            w.busy = true;
            await w.at(TEN);
          },
        ],
        [
          "a calendar not read",
          async (w: World) => {
            w.busy = "unknown";
            await w.at(TEN);
          },
        ],
        [
          "out of hours",
          async (w: World) => {
            await w.calls.set(1, PHONE, { from: "11:00" });
            await w.at(TEN);
          },
        ],
        [
          "the next too soon",
          async (w: World) => {
            ringing(w);
            await w.at(TEN);
            await w.say({ what: "ringing" });
            await w.say({ what: "over" });
            await looks(w, TEN + 5 * MINUTE);
          },
        ],
        [
          "an event as it is to ring",
          async (w: World) => {
            await w.at(TEN);
            w.busy = true;
            expect(await w.say({ what: "ringing" })).toEqual({ gone: true });
          },
        ],
        [
          "silent",
          async (w: World) => {
            await w.at(TEN);
            await w.say({ what: "refused", why: "silent" });
          },
        ],
        [
          "put off",
          async (w: World) => {
            await w.at(TEN);
            await w.say({ what: "ringing" });
            await w.say({ what: "later", when: "soon" });
            await looks(w, TEN + 15 * MINUTE);
          },
        ],
      ] as [string, (w: World) => Promise<void>][]) {
        const w = await world();
        set(w);
        ringing(w);
        await go(w);
        all.push([
          what,
          w.told.map((m) => [m.kind, m.at, m.until]),
          w.notices.map((n) => [n.text, n.how]),
        ]);
      }
      return all;
    };
    const off = await traced(() => {
      SITUATIONS.on = false;
    });
    const wanted = ["Boni quería preguntarte algo", undefined];
    const [call, soon] = [TEN, TEN + 15 * MINUTE].map((t) => ["call", t, t + LATE_MS]);
    expect(off).toEqual([
      ["rings", [call], []],
      ["not taken", [], [wanted]],
      ["an event", [], [wanted]],
      ["a calendar not read", [], [wanted]],
      ["out of hours", [], [wanted]],
      ["the next too soon", [call], [wanted, wanted]],
      ["an event as it is to ring", [call], [wanted]],
      ["silent", [call], [wanted]],
      ["put off", [call, soon], []],
    ]);
    expect(
      await traced(() => {
        SITUATIONS.on = true;
      }),
    ).toEqual(off);
    expect(
      await traced((w) => {
        SITUATIONS.on = true;
        during(w, "En clase");
      }),
    ).toEqual(off);
  });

  it("D-171 · «luego»: it waits for the situation to end, over a restart, and rings then; what it asks answered meanwhile, it does not", async () => {
    const w = await world();
    ringing(w, { callName: "Clases" });
    const id = during(w, "En clase", { calls: "later" });
    await w.at(TEN);
    expect([w.told, w.notices]).toEqual([[], []]);
    const row = { what: "call", text: "Clases", how: "later", at: TEN };
    expect(list(w)).toMatchObject([{ ...row, why: { by: "situation", name: "En clase" } }]);
    w.calls = w.again();
    await looks(w, TEN + HOUR);
    expect([calls(w), w.notices.length, list(w).length]).toEqual([0, 0, 1]);
    says(w, id, false);
    await looks(w, TEN + 2 * HOUR);
    expect(w.told).toMatchObject([{ kind: "call", until: TEN + 2 * HOUR + LATE_MS }]);
    // It rang in the end: there is nothing to say of it.
    await w.rings();
    expect(list(w)).toEqual([]);

    const a = ringing(w);
    says(w, id, true);
    await w.at(TEN + 24 * HOUR);
    expect(list(w).length).toBeGreaterThan(0);
    const [q] = runAsks(w.store, lastRun(w, a.id).id, "personal");
    const by = { ...PERSONAL, now: w.now };
    ok(answerRun(w.store, a.id, lastRun(w, a.id).id, q?.step ?? "", 0, { text: "Ya" }, by));
    await settled(w.store);
    await w.calls.settled();
    says(w, id, false);
    const before = calls(w);
    await looks(w, TEN + 25 * HOUR);
    // Only the other one, of the first automation, which nobody answered.
    expect(calls(w)).toBe(before + 1);
  });

  it("D-171 · past twelve hours it leaves its notice with no sound, still with why it waited", async () => {
    const w = await world();
    ringing(w);
    during(w, "En clase", { calls: "later" });
    await w.at(TEN);
    await looks(w, TEN + HOLD_MS);
    expect(w.notices).toEqual([]);
    await looks(w, TEN + HOLD_MS + MINUTE);
    expect(w.notices).toMatchObject([{ text: "Boni quería preguntarte algo", how: "quiet" }]);
    expect(list(w)).toMatchObject([{ how: "notice", why: { name: "En clase" } }]);
  });

  it("D-171 · «solo un aviso» and «no»; the hours and an event of his calendar say why too", async () => {
    const world1 = async (rule?: Rule, o: Partial<World> = {}) => {
      const w = await world();
      ringing(w);
      if (rule) during(w, "En clase", rule);
      return Object.assign(w, o);
    };
    for (const [w, how, by, notices] of [
      [await world1({ calls: "notice" }), "notice", "situation", 1],
      [await world1({ calls: "no" }), "no", "situation", 0],
      [await world1(undefined, { busy: true }), "notice", "event", 1],
      [await world1(undefined, { takes: false }), "notice", "unreached", 1],
    ] as const) {
      await w.at(TEN);
      expect([calls(w), w.notices.length], by).toEqual([0, notices]);
      expect(list(w)).toMatchObject([{ what: "call", how, why: { by } }]);
    }
    const w = await world1();
    await w.calls.set(1, PHONE, { from: "11:00" });
    await w.at(TEN);
    expect(list(w)).toMatchObject([{ how: "notice", why: { by: "hours" } }]);
  });

  it("D-171 · «Ahora sí» and «Llamar también durante…» pass over the situations, his hours and his calendar, and never over how many ring", async () => {
    for (const open of [true, false]) {
      const w = await world();
      const id = during(w, "En clase", { calls: "no" });
      for (let i = 0; i < 2; i++) ringing(w, open ? {} : { callDuring: [id] });
      if (open) word(w, "open", 10 * HOUR);
      await w.calls.set(1, PHONE, { from: "11:00" });
      w.busy = true;
      await w.at(TEN);
      // The two at once: one rings, and the other leaves its notice.
      expect([calls(w), w.notices.length], `${open}`).toEqual([1, 1]);
      expect(list(w)).toMatchObject([{ how: "notice", why: { by: "another" } }]);
      await w.rings();
    }
  });

  it("D-171 · «No me interrumpas hasta…» holds it whatever its question says, and it rings at that hour", async () => {
    const w = await world();
    const id = during(w, "En clase");
    ringing(w, { callDuring: [id] });
    word(w, "quiet", 3 * HOUR);
    await w.at(TEN);
    expect(calls(w)).toBe(0);
    expect(list(w)).toMatchObject([{ how: "later", why: { by: "now" } }]);
    await looks(w, TEN + 2 * HOUR);
    expect(calls(w)).toBe(1);
  });

  it("D-171 · asked again as the phone is about to ring: a situation that began meanwhile makes it wait, and it does not count among the day's", async () => {
    const w = await world();
    ringing(w);
    await w.calls.set(1, PHONE, { perDay: 1 });
    await w.at(TEN);
    const id = during(w, "En clase", { calls: "later" });
    expect(await w.say({ what: "ringing" })).toEqual({ gone: true });
    expect([calls(w), w.notices.length]).toEqual([1, 0]);
    says(w, id, false);
    await looks(w, TEN + HOUR);
    expect(calls(w)).toBe(2);
    await w.rings();
  });

  it("D-171 · begun by getting in the car: held by the car it rings as he gets out; held by another, only if he is still in it", async () => {
    for (const [by, still, rings] of [
      ["car", false, 1],
      ["other", false, 0],
      ["other", true, 1],
    ] as const) {
      const w = await world();
      const car = addSituation(w.store, PHONE, { name: "En el coche" }) as { id: string };
      const a = made(w.store, [WHILE(car.id), ASK()], { at: TEN - 3 * HOUR });
      ok(a.publish());
      const held = by === "car" ? car.id : during(w, "En clase", { calls: "later" });
      if (by === "car")
        setIntention(w.store, { situation: car.id, rule: { calls: "later" } }, w.now);
      const at = { zone: ZONE };
      w.now = TEN;
      await byHand(w.store, car.id, { on: true }, { ...at, now: w.now });
      await settled(w.store);
      await w.calls.settled();
      expect([calls(w), list(w)[0]?.how]).toEqual([0, "later"]);
      w.now = TEN + HOUR;
      if (!still) await byHand(w.store, car.id, { on: false }, { ...at, now: w.now });
      if (by !== "car") says(w, held, false);
      await looks(w, TEN + HOUR);
      expect([calls(w), w.notices.length], `${by} ${still}`).toEqual([rings, 1 - rings]);
    }
  });

  it("D-180 · held by the situation that started it, it does not ring at the hour an automation of his chose for its end", async () => {
    const w = await world();
    const car = addSituation(w.store, PHONE, {
      name: "En el coche",
      signs: [{ kind: "bluetooth" }],
    }) as { id: string };
    const sign = situationsView(w.store, {
      me: PHONE,
      now: w.now,
      signedIn: () => true,
      starts: () => [],
    }).situations[0]?.signs[0]?.id;
    const a = made(w.store, [WHILE(car.id), ASK()], { at: TEN - 3 * HOUR });
    ok(a.publish());
    setIntention(w.store, { situation: car.id, rule: { calls: "later" } }, w.now);
    w.now = TEN;
    await toldSign(w.store, PHONE, { sign, state: "began", ago: 0 }, { now: TEN, zone: ZONE });
    await settled(w.store);
    await w.calls.settled();
    expect([calls(w), list(w)[0]?.how]).toEqual([0, "later"]);
    sayByAutomation(
      w.store,
      car.id,
      { when: "began", until: TEN + HOUR, test: false },
      TEN + 5 * MINUTE,
    );
    w.now = TEN + 10 * MINUTE;
    await toldSign(w.store, PHONE, { sign, state: "ended", ago: 0 }, { now: w.now, zone: ZONE });
    await w.calls.tick([1]);
    expect(calls(w)).toBe(0);
    w.now = TEN + HOUR;
    expect(endedByHour(w.store, w.now)).toMatchObject([{ when: "ended", auto: true }]);
    await w.calls.tick([1]);
    expect([calls(w), w.notices.length]).toEqual([0, 1]);
  });

  it("D-171 · turned off while one waited, it rings no more, and the list says so", async () => {
    const w = await world();
    ringing(w);
    const id = during(w, "En clase", { calls: "later" });
    await w.at(TEN);
    await w.calls.set(1, LAPTOP, { on: false });
    says(w, id, false);
    await looks(w, TEN + HOUR);
    expect(calls(w)).toBe(0);
    expect(list(w)).toMatchObject([{ how: "no", why: { by: "off" } }]);
  });

  it("D-171 · «Ahora sí» does not pass over how many ring a day", async () => {
    const w = await world();
    for (let i = 0; i < 2; i++) ringing(w);
    await w.calls.set(1, PHONE, { perDay: 1, gapMin: 30 });
    word(w, "open", 10 * HOUR);
    await w.at(TEN);
    await w.rings();
    await w.say({ what: "missed" });
    ringing(w);
    await w.at(TEN + 24 * HOUR - 1);
    expect(list(w).every((m) => m.how === "notice")).toBe(true);
    expect(calls(w)).toBe(1);
  });

  it("D-171 · his notice that waits is not said once he has answered it", async () => {
    const w = await world();
    const a = ringing(w);
    during(w, "En clase", { calls: "notice" });
    await w.at(TEN);
    const m = list(w)[0] as { id: string };
    // As the notices' door leaves it while they wait too.
    const waits = { until: w.now + HOUR, integrity: "own", more: {} };
    noteMissed(w.store, { id: m.id, what: "notice", text: "x", how: "later", waits }, w.now);
    expect(heldOf(w.store)).toHaveLength(1);
    const run = lastRun(w, a.id).id;
    const [q] = runAsks(w.store, run, "personal");
    const by = { ...PERSONAL, now: w.now };
    ok(answerRun(w.store, a.id, run, q?.step ?? "", 0, { text: "Ya" }, by));
    await settled(w.store);
    await w.calls.settled();
    expect(heldOf(w.store)).toEqual([]);
    expect(list(w)).toMatchObject([{ what: "call", how: "moot" }]);
  });

  it("D-171 · if asking whether it may fails, it leaves its notice at once", async () => {
    const w = await world();
    ringing(w);
    vi.spyOn(situations, "goingOn").mockImplementation(() => {
      throw new Error("broken");
    });
    await w.at(TEN);
    vi.restoreAllMocks();
    expect([calls(w), w.notices.length]).toEqual([0, 1]);
  });

  it("D-171 · what it waited by is in no setting that the daily copy takes, and is over once it rings: put off, it waits anew", async () => {
    const w = await world();
    ringing(w);
    const id = during(w, "En clase", { calls: "later" });
    await w.at(TEN);
    const copied = () => w.store.setting("calls/state") ?? "";
    expect(copied()).not.toMatch(/held|s_/);
    expect(w.store.setting("live:calls")).toContain("since");
    says(w, id, false);
    await looks(w, TEN + 5 * HOUR);
    await w.rings();
    expect(w.store.setting("live:calls")).toBe("{}");
    await w.say({ what: "later", when: "soon" });
    says(w, id, true);
    await looks(w, TEN + 5 * HOUR + 15 * MINUTE);
    expect(list(w)[0]).toMatchObject({ how: "later" });
    // Twelve hours from now, not from the morning.
    await looks(w, TEN + HOLD_MS + HOUR);
    expect(w.notices).toEqual([]);
  });

  it("D-171 · one that waits goes on waiting while another situation says that none rings", async () => {
    const w = await world();
    ringing(w);
    const id = during(w, "En clase", { calls: "later" });
    await w.at(TEN);
    const other = during(w, "Durmiendo", { calls: "no" });
    says(w, id, false);
    await looks(w, TEN + HOUR);
    expect(list(w)).toMatchObject([{ how: "later", why: { name: "Durmiendo" } }]);
    says(w, other, false);
    await looks(w, TEN + 2 * HOUR);
    expect(calls(w)).toBe(1);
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
    // D-199: a call picked up is one use, however many times it is said and whatever it asks.
    await call(phone, "POST", path, { what: "answered" });
    const calls = () =>
      partsUsed(store, Date.now(), "Europe/Madrid").parts.find((p) => p.part === "voice.call");
    expect(calls()).toMatchObject({ times: 1 });
    const said = { step: open.questions[0].step, i: 0, answer: { text: "Nada" }, locked: true };
    expect((await call(phone, "POST", `${path}/answer`, said)).body).toEqual({
      questions: [],
      taken: true,
    });
    expect((await call(phone, "POST", path, { what: "over" })).body).toEqual({ ok: true });
    expect(calls()).toMatchObject({ times: 1 });
    // The logs of the calls he tried, and the sound of the one he sends (D-186): what an assistant of his reads.
    const trials = "/api/data/calls/trials";
    const began = Date.now();
    const tried = (body: unknown) => call(phone, "PUT", trials, body);
    expect((await tried({ trials: [{ id: "t-1", began: "ayer" }] })).status).toBe(400);
    expect((await tried({ trials: [{ id: "t-1", began, mark: "bad" }] })).status).toBe(200);
    const sound = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(40 + 3200, 1)]);
    const given = { sound: sound.toString("base64") };
    expect((await call(laptop, "PUT", `${trials}/t-1/sound`, given)).status).toBe(404);
    expect((await call(phone, "PUT", `${trials}/t-1/sound`, {})).status).toBe(400);
    expect((await call(phone, "PUT", `${trials}/t-1/sound`, given)).status).toBe(200);
    const assistant = issueSession(db, "elena", "Asistente", {
      listener: "tailnet",
      scope: ["read"],
    })?.token;
    const asked = async (name: string, args: object = {}) =>
      JSON.parse(
        (
          await call(assistant ?? "", "POST", "/api/mcp", {
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: { name, arguments: args },
          })
        ).body.result.content[0].text,
      );
    expect(await asked("call_trials")).toEqual({ trials: [{ id: "t-1", began, mark: "bad" }] });
    expect(await asked("call_trial_sound", { id: "t-1", from: 90 })).toEqual({
      ms: 100,
      from: 90,
      rate: 16_000,
      pcm_base64: Buffer.alloc(320, 1).toString("base64"),
    });
    // Another phone's go once it has no session: it may have left before it said what was deleted on it.
    const other = await login("Otro móvil");
    const its = { trials: [{ id: "t-2", began }] };
    expect((await call(other, "PUT", trials, its)).status).toBe(200);
    expect((await call(other, "PUT", `${trials}/t-2/sound`, given)).status).toBe(200);
    await agent.calls?.tick([1]);
    expect((await asked("call_trials")).trials).toHaveLength(2);
    await call(other, "POST", "/api/logout");
    await agent.calls?.tick([1]);
    expect((await asked("call_trials")).trials).toEqual([{ id: "t-1", began, mark: "bad" }]);
    expect(readdirSync(agent.trialSounds(1) as string)).toHaveLength(1);
    // A situation, by its own routes: the laptop's word counts for nothing. Turned off, there are no such routes.
    const at = "/api/data/situations";
    expect((await call(phone, "POST", at, { name: "En el coche" })).status).toBe(404);
    expect((await call(phone, "GET", at)).status).toBe(404);
    SITUATIONS.on = true;
    expect((await call(phone, "POST", at, { name: "" })).status).toBe(400);
    const signs = [{ kind: "bluetooth" }];
    const here = await call(phone, "POST", at, { name: "En el coche", signs });
    const [car] = here.body.situations;
    expect(car).toMatchObject({ id: here.body.made, signs: [{ here: true, reached: true }] });
    expect((await call(laptop, "POST", at, { name: "En el coche" })).status).toBe(409);
    const drive = made(store, [WHILE(car.id, { from: "00:00", to: "23:59" })]);
    ok(drive.publish());
    const ran = () => store.journal.automationRuns(drive.id, { filter: "all", limit: 9 }).length;
    const joined = (who: string, ago: unknown) =>
      call(who, "POST", `${at}/signs`, { sign: car.signs[0].id, state: "began", ago });
    expect((await joined(laptop, 0)).body).toEqual({ gone: true });
    expect((await joined(phone, "?")).status).toBe(400);
    expect(ran()).toBe(0);
    expect(await joined(phone, 0)).toEqual({ status: 200, body: { ok: true } });
    expect(ran()).toBe(1);
    const renamed = await call(laptop, "PUT", `${at}/${car.id}`, { name: "Conduciendo" });
    expect(renamed.body.situations).toMatchObject([
      { name: "Conduciendo", on: true, starts: [expect.any(String)] },
    ]);
    // By hand, from any personal device; «No es así» there is so everywhere.
    const say = (id: string, now: unknown) => call(laptop, "PUT", `${at}/${id}`, { now });
    expect((await say(car.id, { on: false })).body.situations).toMatchObject([
      { on: false, by: "hand", waits: true },
    ]);
    const until = TEN + HOUR;
    expect((await say(car.id, { on: true, until })).body.situations).toMatchObject([
      { on: true, by: "hand", until, waits: false },
    ]);
    expect((await say(car.id, null)).status).toBe(400);
    expect((await say("otra", { on: true })).status).toBe(404);
    expect((await call(laptop, "DELETE", `${at}/otra`)).status).toBe(404);
    // Its session closed, there is no phone to ring.
    await call(phone, "POST", "/api/logout");
    expect((await call(laptop, "GET", "/api/data/calls")).body).toMatchObject({
      on: true,
      reached: false,
    });
    expect((await call(laptop, "GET", at)).body.situations[0].signs).toMatchObject([
      { here: false, reached: false },
    ]);
    expect((await call(laptop, "DELETE", `${at}/${car.id}`)).body).toEqual({ situations: [] });
  } finally {
    SITUATIONS.on = false;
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
