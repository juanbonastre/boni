// «Empezar o acabar una situación» (docs/situaciones.md §4.2, D-180): an automation says that one of his situations goes on,
// for some hours or until something ends it; what he says with his hand counts before; nothing that read something from
// outside, nor anything that somebody else started, says it; and no phone rings for it. The parts are the real ones: the
// run, its lane, the situations and what waits for them, joined as agent.ts joins them.
import { BONI_TRIGGERS } from "@boni/automations";
import { label } from "@boni/entities";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mayCall, setIntention } from "../intention.ts";
import {
  addSituation,
  goingOn,
  madeByAutomation,
  removeSituation,
  SITUATION_LIMITS,
  SITUATIONS,
  sayByAutomation,
  situationsView,
  whatBegan,
} from "../situations.ts";
import { lookAtChanges } from "./changes.ts";
import {
  type ArrowSpec,
  answering,
  boxOf,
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
  SHARED,
  type StepSpec,
  scheduler,
  ZONE,
} from "./run.test-util.ts";
import {
  answerAsk,
  onRunEvent,
  retryRun,
  runsOf,
  runView,
  settled,
  startRun,
  undoAutomationRun,
} from "./runs.ts";
import { testAutomation } from "./service.ts";
import {
  byHand,
  forgetBegun,
  type ReadCalendar,
  runMayRing,
  situationsTick,
  toldSign,
  turnsStart,
} from "./situation.ts";
import { askCardId, onPeople } from "./waits.ts";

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
const SECOND = 1_000;
const HIS = label("user", "personal", [{ kind: "user-edit", id: "device:d_portatil" }]);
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
const ONE: StepSpec = ["Una", "limit", { count: 1 }];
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
    async tell(id: string, state: "began" | "ended", ago = 0) {
      const sign = all().find((x) => x.id === id)?.signs[0]?.id;
      await toldSign(store, PHONE, { sign, state, ago }, at());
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

  /** Looks at his changes as the server's scheduler does, until a row has been still. */
  const looked = async (w: ReturnType<typeof world>) => {
    for (let i = 0; i < 30; i++) {
      vi.setSystemTime(Date.now() + SECOND);
      await Promise.all(lookAtChanges(w.store, { now: Date.now(), zone: ZONE }));
      await settled(w.store);
    }
  };
  const CHANGES: StepSpec = ["Cambia", "change", { collection: "pedido", on: ["created"] }];

  it("D-180 · refused when what started it was a change made by a run that read something from outside, or by an assistant; his own, or a run with none of that, does", async () => {
    const w = world();
    fromMail(w);
    const s = w.make("Concentrado");
    const by = w.his([CHANGES, SET(s)]);
    await looked(w);
    const states = () => by.runs().map((r) => r.state);
    // What it writes is all his, by fixed values: only the run that wrote it knows of the mail.
    await w.his([BEGIN, FIND, ONE, CREATE("Fijo")]).go();
    await looked(w);
    expect(states()).toEqual(["failed"]);
    expect(w.why(by.id, by.runs()[0]?.id as string)).toEqual([{ code: "situation.outside" }]);
    // Nor when an assistant wrote it.
    const nota = w.store.schema().types[PEDIDO]?.fields.find((x) => x.key === "nota")?.id as string;
    const add = (meta: Parameters<typeof w.store.create>[2]) =>
      w.store.create(PEDIDO, { [nota]: { value: "Suya", label: HIS } }, meta);
    add({ actor: "agent", by: "mcp:d_ayudante", device: "d_ayudante" });
    await looked(w);
    expect(states()).toEqual(["failed", "failed"]);
    expect(w.is(s)?.[0]).not.toBe(true);
    await w.his([BEGIN, CREATE("Fijo")]).go();
    await looked(w);
    expect(states()[0]).toBe("done");
    await w.hand(s, { on: false });
    add({ actor: "user", device: "d_portatil" });
    await looked(w);
    expect(states()).toHaveLength(4);
    expect(w.is(s)?.[0]).toBe(true);
  });

  it("D-180 · refused after a shared device answered what the run asked, or put it away; answered on his own, it begins", async () => {
    for (const [answer, given, hand, on] of [
      ["yesNo", { yes: true }, SHARED, false],
      ["text", { text: "vale" }, SHARED, false],
      ["yesNo", null, SHARED, false],
      ["yesNo", { yes: true }, OWNER, true],
    ] as const) {
      const w = world();
      const s = w.make("Concentrado");
      const ask: StepSpec = ["Preguntar", "ask", { question: "¿Empiezo?", answer }];
      const a = w.his(
        [BEGIN, ask, SET(s), SET(s, {}, "Sin respuesta")],
        [
          ["Inicio", "Preguntar"],
          ["Preguntar", "Situación"],
          ["Preguntar", "Sin respuesta", "noAnswer"],
        ],
      );
      const r = await a.go();
      expect(r.state).toBe("waiting");
      const card = askCardId(r.id, a.step("Preguntar"), 0);
      expect(answerAsk(w.store, card, given, { ...hand, now: Date.now() })).toMatchObject({
        run: r.id,
      });
      await settled(w.store);
      expect([a.runs()[0]?.state, w.is(s)?.[0]], `${answer} ${hand.device}`).toEqual([
        on ? "done" : "failed",
        on,
      ]);
    }
  });

  it("D-180 · refused when an assistant made the row and an automation of his only filled in what was missing for it to start", async () => {
    const w = world();
    const field = (key: string) =>
      w.store.schema().types[PEDIDO]?.fields.find((x) => x.key === key)?.id as string;
    const s = w.make("Concentrado");
    const by = w.his([
      [
        "Cambia",
        "change",
        {
          collection: "pedido",
          on: ["created"],
          where: [{ field: "importe", op: "gt", value: 5 }],
        },
      ],
      SET(s),
    ]);
    await looked(w);
    w.store.create(
      PEDIDO,
      { [field("nota")]: { value: "Suya", label: HIS } },
      { actor: "agent", by: "mcp:d_ayudante", device: "d_ayudante" },
    );
    await looked(w);
    expect(by.runs()).toHaveLength(0);
    await w
      .his([
        BEGIN,
        [
          "Poner",
          "collection",
          {
            collection: "pedido",
            action: "update",
            target: "matching",
            where: [{ field: "nota", op: "is", value: "Suya" }],
            fields: [{ field: "importe", value: 9 }],
            permission: "yes",
          },
        ],
      ])
      .go();
    await looked(w);
    expect(by.runs().map((r) => r.state)).toEqual(["failed"]);
  });

  it("D-180 · «Reintentar» of one that was called by a run that read a mail is refused as that one was", async () => {
    const w = world();
    fromMail(w);
    const s = w.make("Concentrado");
    const sets = w.his([BEGIN, SET(s)]);
    await w.his([BEGIN, FIND, ["Llamar", "call", { automation: sets.id, fields: [] }]]).go();
    const [r] = sets.runs();
    expect(r?.state).toBe("failed");
    vi.setSystemTime(Date.now() + MINUTE);
    ok(await retryRun(w.store, sets.id, r?.id as string, {}, { ...OWNER, now: Date.now() }));
    await settled(w.store);
    expect(sets.runs()[0]?.state).toBe("failed");
    expect(w.is(s)?.[0]).toBe(false);
  });

  it("D-180 · refused though the steps of the run that read a mail were let go since (AU-103); one that is known to have read nothing still begins it", async () => {
    for (const [mail, when] of [
      [true, "waiting"],
      [true, "before"],
      [false, "waiting"],
    ] as const) {
      const w = world();
      fromMail(w);
      const s = w.make("Concentrado");
      const wait: StepSpec = ["Esperar", "wait", { how: "for", amount: 1, unit: "days" }];
      const by = w.his([CHANGES, ...(when === "waiting" ? [wait] : []), SET(s)]);
      const makes = w.his([BEGIN, ...(mail ? [FIND, ONE] : []), CREATE("Fijo")]);
      const letGo = () => {
        const id = makes.runs()[0]?.id ?? "";
        const all = { keep: 0, since: Date.now() + 1, tests: 0, now: Date.now(), batch: 100 };
        w.store.journal.pruneAutomationRuns(makes.id, all);
        expect(w.store.journal.automationRun(id)?.pruned).not.toBeNull();
      };
      await looked(w);
      await makes.go();
      if (when === "before") letGo();
      await looked(w);
      if (when === "waiting") {
        expect(by.runs()[0]?.state).toBe("waiting");
        letGo();
        vi.setSystemTime(Date.now() + DAY + HOUR);
        await scheduler(w.store).at(Date.now());
      }
      expect([by.runs()[0]?.state, w.is(s)?.[0]], `${mail} ${when}`).toEqual(
        mail ? ["failed", false] : ["done", true],
      );
    }
  });

  it("D-180 · refused when a model decided the way of the run whose row starts it, as in that run itself", async () => {
    const w = world();
    const nota = w.store.schema().types[PEDIDO]?.fields.find((x) => x.key === "nota")?.id as string;
    const [e] = w.store.list(PEDIDO);
    const model = label("model", "personal", []);
    w.store.update(
      e?.entity.id as string,
      { [nota]: { value: "Empieza", label: model } },
      { actor: "agent" },
    );
    const s = w.make("Concentrado");
    const IF: StepSpec = ["Si", "if", { where: [{ field: "nota", op: "is", value: "Empieza" }] }];
    const arrows = (last: string): ArrowSpec[] => [
      ["Inicio", "Buscar"],
      ["Buscar", "Si"],
      ["Si", last, "yes"],
    ];
    expect((await w.his([BEGIN, FIND, IF, SET(s)], arrows("Situación")).go()).state).toBe("failed");
    const by = w.his([CHANGES, SET(s)]);
    await looked(w);
    expect((await w.his([BEGIN, FIND, IF, CREATE("Fija")], arrows("Crear")).go()).state).toBe(
      "done",
    );
    await looked(w);
    expect(by.runs().map((x) => x.state)).toEqual(["failed"]);
    expect(w.is(s)?.[0]).toBe(false);
  });

  it("D-180 · refused in what one calls from inside a «Por tandas» that has read something from outside, though nothing of that is kept yet", async () => {
    const w = world();
    fromMail(w);
    const s = w.make("Concentrado");
    const sets = w.his([BEGIN, SET(s)]);
    const CALL: StepSpec = ["Llamar", "call", { automation: sets.id, fields: [] }];
    const LIST: StepSpec = ["Lista", "code", { mode: "all", source: "return []" }];
    const groups = (inside: StepSpec[]) =>
      w.his([BEGIN, LIST, ["Tandas", "batch", { size: 1 }], ...inside]);
    const { box } = boxOf(() => answering([{ json: { n: 1 } }, { json: { n: 2 } }]));
    const go = async (a: ReturnType<typeof groups>) => {
      const r = await ran(w.store, a.id, a.step("Inicio"), {}, { box });
      return r.state;
    };
    expect(await go(groups([CALL]))).toBe("done");
    expect(w.is(s)?.[0]).toBe(true);
    await w.hand(s, { on: false });
    expect(await go(groups([FIND, CALL]))).toBe("failed");
    expect(w.is(s)?.[0]).toBe(false);
  });

  it("D-180 · refused when a model decided the way, and after a wait what was read before it still counts", async () => {
    const w = world();
    fromMail(w);
    const s = w.make("Concentrado");
    const on = w.his([BEGIN, SET(s)]);
    const own = label("own", "personal", []);
    const path = label("model", "personal", []);
    const turn = { run: "r_turno", label: own, fields: {}, path };
    const asked = { trigger: on.step("Inicio"), fields: {} };
    const r = await startRun(w.store, on.id, asked, OWNER, { turn });
    await settled(w.store);
    expect(ok(runView(w.store, on.id, ok(r).run.id)).run.state).toBe("failed");

    const WAIT: StepSpec = ["Esperar", "wait", { how: "for", amount: 1, unit: "hours" }];
    const waits = w.his([BEGIN, FIND, WAIT, SET(s)]);
    const free = w.his([BEGIN, WAIT, SET(s, {}, "Libre")]);
    expect((await waits.go()).state).toBe("waiting");
    expect((await free.go()).state).toBe("waiting");
    vi.setSystemTime(Date.now() + HOUR + MINUTE);
    await scheduler(w.store).at(Date.now());
    expect(waits.runs()[0]?.state).toBe("failed");
    expect(free.runs()[0]?.state).toBe("done");
    expect(w.is(s)?.[0]).toBe(true);
  });

  it("D-180 · one that he deleted stops the run, which says so; and undoing a run leaves the situation as it was said", async () => {
    const w = world();
    const s = w.make("Concentrado");
    const a = w.his([BEGIN, CREATE("Fijo"), SET(s)]);
    const r = await a.go();
    expect(undoAutomationRun(w.store, a.id, r.id, OWNER)).not.toHaveProperty("refused");
    expect(notes(w.store)).not.toContain("Fijo");
    expect(w.is(s)?.[0]).toBe(true);
    removeSituation(w.store, s);
    const gone = await a.go();
    expect(gone.state).toBe("failed");
    expect(w.why(a.id, gone.id)).toEqual([{ code: "situation.gone", param: "situation" }]);
  });

  it("D-180 · it silences as any other: its rule holds a notice and a call while it goes on by an automation", async () => {
    const w = world();
    const s = w.make("Concentrado");
    expect(setIntention(w.store, { situation: s, rule: { calls: "later" } }, Date.now())).toBe(
      "ok",
    );
    const call = () =>
      mayCall(w.store, {
        now: Date.now(),
        tz: ZONE,
        from: 0,
        to: 24 * 60,
        busy: async () => false,
      });
    expect(await call()).toMatchObject({ say: "yes" });
    await w.his([BEGIN, SET(s)]).go();
    expect(await call()).toMatchObject({ say: "later" });
  });

  it("D-180 · one that its sign began and an automation ended, by its step or at its hour, rings no phone; gone on by its signs, it is theirs again", async () => {
    const w = world();
    const car = w.make("En el coche", [{ kind: "bluetooth" }]);
    const ASK: StepSpec = [
      "Preguntar",
      "ask",
      { question: "¿Qué queda?", answer: "text", via: ["call"] },
    ];
    const over = w.his([WHEN(car, { when: "ended" }), ASK]);
    const may = () => runMayRing(w.store, over.runs()[0]?.id ?? "");
    const begin = w.his([BEGIN, SET(car, { lasts: "1" })]);
    const end = w.his([BEGIN, SET(car, { when: "ended" })]);
    await w.tell(car, "began");
    await begin.go();
    // The car went off meanwhile: it goes on by the automation, which chooses when it ends.
    await w.tell(car, "ended");
    expect(over.runs()).toHaveLength(0);
    await end.go();
    await vi.waitFor(() => expect(over.runs()).toHaveLength(1));
    expect([may(), madeByAutomation(w.store, car)]).toEqual([false, true]);

    await w.later(DAY);
    await w.tell(car, "began");
    await begin.go();
    await w.tell(car, "ended");
    await w.later(HOUR);
    expect(over.runs()).toHaveLength(2);
    expect(may()).toBe(false);

    // Still in the car when the automation's hour passed: from then on it is the car that says it.
    await w.later(DAY);
    await w.tell(car, "began");
    await begin.go();
    await w.later(HOUR + MINUTE);
    expect([w.is(car)?.[1], madeByAutomation(w.store, car)]).toEqual(["sign", false]);
    await w.tell(car, "ended");
    expect(over.runs()).toHaveLength(3);
    expect(may()).toBe(true);
  });

  it("D-180 · after his «No es así» an automation may begin it, and that end counts, though what its sign does then does not", async () => {
    const w = world();
    const car = w.make("En el coche", [{ kind: "bluetooth" }]);
    const over = w.his([WHEN(car, { when: "ended" }), CREATE("Fin")]);
    await w.tell(car, "began");
    await w.hand(car, { on: false });
    await w.later(MINUTE);
    await w.tell(car, "ended");
    expect(over.runs()).toHaveLength(0);
    await w.later(MINUTE);
    await w.his([BEGIN, SET(car, { lasts: "1" })]).go();
    await w.later(HOUR);
    expect(w.is(car)?.[0]).toBe(false);
    expect(over.runs()).toHaveLength(1);
  });

  it("D-180 · begun by an automation and gone on by an event that others write, it says so to what waits for it", async () => {
    const w = world();
    const s = w.make("Concentrado");
    const lesson = w.make("En clase", [LESSONS]);
    const car = w.make("En el coche", [{ kind: "bluetooth" }]);
    const by = w.his([WHEN(car, { only: lesson }), SET(s)]);
    await w.later(DAY, []);
    await w.his([BEGIN, SET(lesson, { lasts: "1" })]).go();
    await w.later(10 * MINUTE, [{ from: Date.now(), to: Date.now() + DAY, outside: true }]);
    expect(w.is(lesson)?.[1]).toBe("automation");
    await w.later(HOUR);
    expect(w.is(lesson)?.[1]).toBe("sign");
    await w.tell(car, "began");
    expect(by.runs().map((r) => r.state)).toEqual(["failed"]);
    expect(w.is(s)?.[0]).not.toBe(true);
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

  it("D-180 · late news of a sign, of before, do not take away that an automation ended it last: what needs it rings no phone", async () => {
    const w = world();
    const car = w.make("En el coche", [{ kind: "bluetooth" }]);
    const work = w.make("En el trabajo", [{ kind: "bluetooth" }]);
    const only = w.his([
      WHEN(work, { only: car }),
      ["Preguntar", "ask", { question: "¿Qué?", answer: "text", via: ["call"] }],
    ]);
    await w.his([BEGIN, SET(car)]).go();
    vi.setSystemTime(NOW + HOUR);
    await w.his([BEGIN, SET(car, { when: "ended" })]).go();
    expect(madeByAutomation(w.store, car)).toBe(true);
    // The phone had no network: two hours ago he was in the car for a while.
    vi.setSystemTime(NOW + HOUR + MINUTE);
    await w.tell(car, "began", 2 * HOUR);
    await w.tell(car, "ended", 1.9 * HOUR);
    await w.tell(work, "began");
    expect(only.runs()).toHaveLength(1);
    expect(runMayRing(w.store, only.runs()[0]?.id ?? "")).toBe(false);
  });

  it("D-180 · the server of before and this one again: a run still says what began it, and the first time of the day is still the first", async () => {
    const w = world();
    const car = w.make("En el coche", [{ kind: "bluetooth" }]);
    const a = w.his([WHEN(car), CREATE("Hola")]);
    await w.tell(car, "began");
    expect(a.runs()).toHaveLength(1);
    const run = a.runs()[0]?.id as string;
    SITUATIONS.on = false;
    forgetBegun(w.store, Date.now());
    SITUATIONS.on = true;
    expect(whatBegan(w.store, run)).not.toBeNull();
    vi.setSystemTime(NOW + HOUR);
    await w.tell(car, "ended");
    vi.setSystemTime(NOW + 2 * HOUR);
    await w.tell(car, "began");
    expect(a.runs()).toHaveLength(1);
  });

  it("D-180 · «Probar» says on a personal device that nothing would change, and on a shared one never how it stands", async () => {
    const w = world();
    const s = w.make("Concentrado");
    const a = w.his([BEGIN, SET(s)]);
    const said = async (hand: typeof OWNER | typeof SHARED) => {
      const o = { ...hand, now: Date.now() };
      const r = await testAutomation(w.store, a.id, { trigger: a.step("Inicio"), fields: {} }, o);
      return JSON.stringify(ok(r)).match(/"situationSet":\{[^}]*\}/)?.[0];
    };
    const before = await said(SHARED);
    expect(before).toContain('"set":false');
    await w.hand(s, { on: true });
    expect(await said(SHARED)).toBe(before);
    expect(await said(OWNER)).toContain('"nothing":true');
  });
});
