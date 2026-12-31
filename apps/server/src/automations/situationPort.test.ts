// «Empezar o acabar una situación» (docs/situaciones.md §4.2, D-180): an automation says that one of his situations goes on,
// for some hours or until something ends it; what he says with his hand counts before; nothing that read something from
// outside, nor anything that somebody else started, says it; and no phone rings for it. The parts are the real ones: the
// run, its lane, the situations and what waits for them, joined as agent.ts joins them.
import { BONI_TRIGGERS } from "@boni/automations";
import { label } from "@boni/entities";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mayCall } from "../intention.ts";
import {
  addSituation,
  goingOn,
  madeByAutomation,
  SITUATION_LIMITS,
  SITUATIONS,
  sayByAutomation,
  situationsView,
} from "../situations.ts";
import {
  type ArrowSpec,
  CREATE,
  folder,
  HOUR,
  MINUTE,
  made,
  NOW,
  notes,
  OUTSIDE,
  OWNER,
  ok,
  PEDIDO,
  ran,
  type StepSpec,
  ZONE,
} from "./run.test-util.ts";
import { onRunEvent, runsOf, runView, settled, startRun } from "./runs.ts";
import { testAutomation } from "./service.ts";
import {
  byHand,
  type ReadCalendar,
  runMayRing,
  situationsTick,
  toldSign,
  turnsStart,
} from "./situation.ts";
import { onPeople } from "./waits.ts";

const files = folder("situation-set");
afterAll(files.done);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  SITUATIONS.on = true;
});
afterEach(() => {
  vi.useRealTimers();
  SITUATIONS.on = false;
});

const PHONE = { id: "d_movil", name: "Móvil de ejemplo" };
const DAY = 24 * HOUR;
const BEGIN: StepSpec = [
  "Inicio",
  "manual",
  { fields: [], startFrom: ["automation", "assistant"] },
];
const SET = (situation: string, params: object = {}, name = "Situación"): StepSpec => [
  name,
  "situationSet",
  { situation, ...params },
];
const WHEN = (situation: string, params: object = {}): StepSpec => [
  "Cuando",
  "situation",
  { situation, from: "00:00", to: "23:59", ...params },
];
const FIND: StepSpec = ["Buscar", "collection", { collection: "pedido", action: "find" }];
const LESSONS = { kind: "event", calendars: ["cal_clases"], lasts: "timed" };

function world() {
  const store = files.store(() => Date.now());
  const at = () => ({ now: Date.now(), zone: ZONE });
  let events: { from: number; to: number; outside?: true }[] = [];
  const read: ReadCalendar = async (signs) => new Map(signs.map((s) => [s.id, events]));
  // As agent.ts does.
  onPeople(store, (e) => {
    if (e.kind === "situation")
      void Promise.all(turnsStart(store, e.turns, { ...at(), now: e.now }));
  });
  const all = () =>
    situationsView(store, { me: PHONE, now: Date.now(), signedIn: () => true, starts: () => [] })
      .situations;
  return {
    store,
    make(name: string, signs: object[] = []) {
      const r = addSituation(store, PHONE, { name, signs });
      if (typeof r === "string") throw new Error(r);
      return r.id;
    },
    is: (id: string) => {
      const s = all().find((x) => x.id === id);
      return s && [s.on, s.by, s.until];
    },
    sign: (id: string) => all().find((x) => x.id === id)?.signs[0]?.id ?? "",
    async tell(id: string, state: "began" | "ended") {
      const sign = all().find((x) => x.id === id)?.signs[0]?.id;
      await toldSign(store, PHONE, { sign, state, ago: 0 }, at());
      await settled(store);
    },
    async hand(id: string, now: object) {
      expect(await byHand(store, id, now, at())).toBe("ok");
      await settled(store);
    },
    async later(ms: number, has: typeof events = events) {
      events = has;
      vi.setSystemTime(Date.now() + ms);
      await Promise.all(situationsTick(store, at(), read));
      await settled(store);
    },
    /** A published automation of his with these steps; gives its runs, the last one first. */
    his(steps: StepSpec[], arrows?: ArrowSpec[]) {
      const a = made(store, steps, { at: NOW - 10 * DAY, ...(arrows ? { arrows } : {}) });
      ok(a.publish());
      const runs = () => ok(runsOf(store, a.id, {})).runs;
      return { ...a, runs, go: () => ran(store, a.id, a.step("Inicio")) };
    },
    why: (id: string, run: string) =>
      Object.values(ok(runView(store, id, run)).steps ?? {}).flatMap((s) => s.error?.people ?? []),
  };
}

describe("an automation begins and ends one of his situations (D-180)", () => {
  it("D-180 · it begins and what waits for that starts; ended by another run, it ends; its rows pass on and the run says what it did", async () => {
    const w = world();
    const s = w.make("Concentrado");
    const began = w.his([WHEN(s), CREATE("Ha empezado")]);
    const ended = w.his([WHEN(s, { when: "ended" }), CREATE("Ha acabado")]);
    const on = w.his([BEGIN, SET(s), CREATE("Después")]);
    const off = w.his([BEGIN, SET(s, { when: "ended" })]);
    const r = await on.go();
    expect(r.state).toBe("done");
    expect(w.is(s)).toEqual([true, "automation", null]);
    await vi.waitFor(() => expect(began.runs()).toHaveLength(1));
    await settled(w.store);
    expect(notes(w.store)).toEqual(expect.arrayContaining(["Después", "Ha empezado"]));
    const kept = ok(runView(w.store, on.id, r.id)).steps;
    expect(JSON.stringify(kept)).toContain('"situationSet":{"when":"began","set":true}');
    // Which one it was is in its document, not in the run, which stays for good.
    expect(JSON.stringify(kept)).not.toContain(s);
    // Again, as it goes on: nothing begins twice.
    vi.setSystemTime(NOW + MINUTE);
    await on.go();
    expect(began.runs()).toHaveLength(1);
    await off.go();
    await vi.waitFor(() => expect(ended.runs()).toHaveLength(1));
    expect(w.is(s)?.[0]).toBe(false);
  });

  it("D-180 · for some hours it ends by itself, and what waits for its end starts; its signs may keep it going", async () => {
    const w = world();
    const s = w.make("En casa", [{ kind: "bluetooth" }]);
    const ended = w.his([WHEN(s, { when: "ended" }), CREATE("Fin")]);
    const on = w.his([BEGIN, SET(s, { lasts: "2" })]);
    await on.go();
    expect(w.is(s)).toEqual([true, "automation", NOW + 2 * HOUR]);
    await w.later(2 * HOUR - 1);
    expect(w.is(s)?.[0]).toBe(true);
    await w.later(1);
    expect(w.is(s)?.[0]).not.toBe(true);
    expect(ended.runs()).toHaveLength(1);
    await w.later(DAY);
    await on.go();
    await w.tell(s, "began");
    await w.later(2 * HOUR);
    expect(w.is(s)).toEqual([true, "sign", null]);
    expect(ended.runs()).toHaveLength(1);
    await w.tell(s, "ended");
    expect(ended.runs()).toHaveLength(2);
  });

  it("D-180 · his hand counts before: what he began is not an automation's to end or to shorten, and what he ends stays ended", async () => {
    const w = world();
    const s = w.make("Concentrado");
    const on = w.his([BEGIN, SET(s, { lasts: "1" })]);
    const off = w.his([BEGIN, SET(s, { when: "ended" })]);
    await w.hand(s, { on: true });
    for (const a of [on, off]) {
      const r = await a.go();
      expect(JSON.stringify(ok(runView(w.store, a.id, r.id)).steps)).toContain('"nothing":true');
      expect(w.is(s)).toEqual([true, "hand", null]);
    }
    await w.hand(s, { on: false });
    expect(w.is(s)?.[0]).toBe(false);
    // Said after his word, it begins again; «No es así» takes it away at once.
    vi.setSystemTime(NOW + HOUR);
    await on.go();
    expect(w.is(s)?.slice(0, 2)).toEqual([true, "automation"]);
    await w.hand(s, { on: false });
    expect(w.is(s)?.slice(0, 2)).toEqual([false, "hand"]);
    await w.later(HOUR);
    expect(w.is(s)?.[0]).toBe(false);
    // What a sign began is not an automation's to end either.
    const car = w.make("En el coche", [{ kind: "bluetooth" }]);
    await w.tell(car, "began");
    await w.his([BEGIN, SET(car, { when: "ended" })]).go();
    expect(w.is(car)?.slice(0, 2)).toEqual([true, "sign"]);
  });

  it("D-180 · begun more than six times in an hour, it starts nothing more; tried, or with the switch off, it changes nothing", async () => {
    const w = world();
    const s = w.make("Concentrado");
    const say = (when: "began" | "ended", now: number, test = false) =>
      sayByAutomation(w.store, s, { when, until: null, test }, now);
    const turns: number[] = [];
    for (let i = 0; i <= SITUATION_LIMITS.turns; i++) {
      const r = say("began", NOW + i * MINUTE);
      if (r !== "gone") turns.push(r.turns.length);
      say("ended", NOW + i * MINUTE + 1);
    }
    expect(turns).toEqual([...Array(SITUATION_LIMITS.turns).fill(1), 0]);
    const on = w.his([BEGIN, SET(s)]);
    vi.setSystemTime(NOW + 2 * HOUR);
    const tried = ok(
      await testAutomation(w.store, on.id, { trigger: on.step("Inicio"), fields: {} }, OWNER),
    );
    expect(JSON.stringify(tried)).toContain('"situationSet":{"when":"began","set":false}');
    expect(w.is(s)?.[0]).toBe(false);
    SITUATIONS.on = false;
    const r = await on.go();
    expect(r.state).toBe("failed");
    SITUATIONS.on = true;
    expect(w.is(s)?.[0]).toBe(false);
  });
});

describe("nobody else has a say (D-180)", () => {
  /** An order whose note came in a mail. */
  const fromMail = (w: ReturnType<typeof world>) => {
    const f = w.store.schema().types[PEDIDO]?.fields.find((x) => x.key === "nota")?.id as string;
    const [e] = w.store.list(PEDIDO);
    w.store.update(
      e?.entity.id as string,
      { [f]: { value: "Hola", label: OUTSIDE } },
      { actor: "agent" },
    );
  };

  it("D-180 · refused in a run that read something from outside, on another branch too, before a wait, or in one that it calls or that calls it", async () => {
    const w = world();
    fromMail(w);
    const s = w.make("Concentrado");
    const refused = async (a: { id: string; go: () => ReturnType<typeof ran> }) => {
      const r = await a.go();
      expect(r.state).toBe("failed");
      expect(w.is(s)?.[0]).not.toBe(true);
      return r;
    };
    const next = w.his([BEGIN, FIND, SET(s)]);
    const r = await refused(next);
    expect(w.why(next.id, r.id)).toEqual([{ code: "situation.outside" }]);
    // Of two branches ready at once, the one whose id sorts first goes first.
    const apart = () =>
      w.his(
        [BEGIN, FIND, ["Otro", "limit", { count: 1 }], SET(s)],
        [
          ["Inicio", "Buscar"],
          ["Inicio", "Otro"],
          ["Otro", "Situación"],
        ],
      );
    let beside = apart();
    while (beside.step("Buscar") > beside.step("Otro")) beside = apart();
    await refused(beside);
    const sets = w.his([BEGIN, SET(s)]);
    const CALL = (id: string): StepSpec => ["Llamar", "call", { automation: id, fields: [] }];
    await refused(w.his([BEGIN, FIND, CALL(sets.id)]));
    // The one called read it, and gave nothing back.
    const reads = w.his([BEGIN, FIND]);
    await refused(w.his([BEGIN, CALL(reads.id), SET(s)]));
    // With none of that, called too.
    expect((await w.his([BEGIN, CALL(sets.id)]).go()).state).toBe("done");
    expect(w.is(s)?.[0]).toBe(true);
  });

  it("D-180 · after a mail, a file or a web it is not even published", () => {
    const w = world();
    const s = w.make("Concentrado");
    const said = (steps: StepSpec[]) => JSON.stringify(made(w.store, steps).publish());
    const WEB: StepSpec = ["Web", "web", {}];
    expect(said([["Archivo", "upload", { collection: "pedido" }], SET(s)])).toContain(
      "situation.outside",
    );
    expect(said([["Correo", BONI_TRIGGERS.mail, {}], SET(s)])).toContain("situation.outside");
    expect(said([BEGIN, WEB, SET(s)])).toContain("situation.outside");
    expect(said([BEGIN, SET(s), WEB])).toContain("situation.outside");
    expect(said([BEGIN, SET(s)])).not.toContain("situation.outside");
    expect(said([BEGIN, SET("s_borrada")])).toContain("situation.unknown");
  });

  it("D-180 · refused when the assistant decided it by something it read, when another's failure starts it, and when a situation that others write does", async () => {
    const w = world();
    const s = w.make("Concentrado");
    const on = w.his([BEGIN, SET(s)]);
    const own = label("own", "personal", []);
    const go = async (path: typeof OUTSIDE | null) => {
      const turn = { run: "r_turno", label: own, fields: {}, path };
      const r = await startRun(w.store, on.id, { trigger: on.step("Inicio"), fields: {} }, OWNER, {
        turn,
      });
      await settled(w.store);
      return ok(runView(w.store, on.id, ok(r).run.id)).run.state;
    };
    expect(await go(OUTSIDE)).toBe("failed");
    expect(w.is(s)?.[0]).not.toBe(true);
    expect(await go(null)).toBe("done");
    await w.hand(s, { on: false });

    const lesson = w.make("En clase", [LESSONS]);
    const by = w.his([WHEN(lesson), SET(s)]);
    await w.later(DAY, []);
    await w.later(MINUTE, [{ from: Date.now(), to: Date.now() + HOUR, outside: true }]);
    expect(by.runs().map((r) => r.state)).toEqual(["failed"]);
    // In a calendar only he writes in, it does.
    await w.later(DAY, []);
    await w.later(MINUTE, [{ from: Date.now(), to: Date.now() + HOUR }]);
    expect(by.runs().map((r) => r.state)).toEqual(["done", "failed"]);
    expect(w.is(s)?.[0]).toBe(true);
    await w.hand(s, { on: false });

    const fails = w.his([BEGIN, ["Falla", "stop", { message: "No" }]]);
    const hears = w.his([["Oye", "failure", { which: "all" }], SET(s)]);
    await fails.go();
    await vi.waitFor(() => expect(hears.runs()[0]?.state).toBe("failed"));
    expect(w.is(s)?.[0]).toBe(false);
  });

  it("D-180 · never a way to ring: what it starts rings no phone, nor «Llamar también durante», and by its sign again it does", async () => {
    const w = world();
    const car = w.make("En el coche", [{ kind: "bluetooth" }]);
    const work = w.make("En el trabajo", [{ kind: "bluetooth" }]);
    const ASK: StepSpec = [
      "Preguntar",
      "ask",
      { question: "¿Qué queda?", answer: "text", via: ["call"] },
    ];
    const rings = w.his([WHEN(car), ASK]);
    const only = w.his([WHEN(work, { only: car }), ASK]);
    const started: string[] = [];
    onRunEvent(w.store, (e) => {
      if (e.state === "waiting") started.push(e.run);
    });
    const may = () => runMayRing(w.store, started.at(-1) ?? "");
    const call = () =>
      mayCall(w.store, {
        now: Date.now(),
        tz: ZONE,
        from: 0,
        to: 1,
        busy: async () => false,
        during: [car],
      });
    await w.his([BEGIN, SET(car)]).go();
    await vi.waitFor(() => expect(started).toHaveLength(1));
    expect(may()).toBe(false);
    expect(goingOn(w.store, Date.now())).toMatchObject([{ id: car, auto: true }]);
    expect(await call()).toMatchObject({ say: "notice" });
    // It is what lets another start: that one does not ring either.
    await w.tell(work, "began");
    expect(only.runs()).toHaveLength(1);
    expect(may()).toBe(false);
    expect(madeByAutomation(w.store, car)).toBe(true);
    await w.hand(car, { on: false });
    await w.later(DAY);
    await w.tell(car, "began");
    expect(rings.runs()).toHaveLength(2);
    expect(may()).toBe(true);
    expect(await call()).toMatchObject({ say: "yes" });
  });
});
