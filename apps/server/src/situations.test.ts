// What tells that a situation of his begins or ends (docs/situaciones.md §4, D-179): his phone in a place, the hours and
// what his calendar has, all of them or one enough, with news late and out of order; «Solo si también está en curso»; what
// may ring by its signs; and what is forgotten with a stretch of his places. The calls themselves are in calls.test.ts.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CREATE,
  folder,
  HOUR,
  MINUTE,
  made,
  NOW,
  ok,
  type StepSpec,
  ZONE,
} from "./automations/run.test-util.ts";
import { onRunEvent, settled } from "./automations/runs.ts";
import {
  byHand,
  type ReadCalendar,
  runMayRing,
  situationsTick,
  toldSign,
} from "./automations/situation.ts";
import { newPlace } from "./observations/service.ts";
import { dice } from "./observations/test-util.ts";
import type { Stretch } from "./signTimes.ts";
import {
  addSituation,
  changeSituation,
  forgetStretch,
  goingOn,
  lookAtSigns,
  noteSign,
  placesInUse,
  SITUATION_LIMITS,
  SITUATIONS,
  sayByAutomation,
  situationNames,
  situationsView,
} from "./situations.ts";

const files = folder("situations");
afterAll(files.done);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  SITUATIONS.on = true;
});
afterEach(() => {
  vi.useRealTimers();
  SITUATIONS.on = false;
});

const PHONE = { id: "d_movil", name: "Móvil de ejemplo" };
const LAPTOP = { id: "d_portatil", name: "Portátil de ejemplo" };
/** A Tuesday at 10:00 in Madrid. */
const TEN = NOW;
const DAY = 24 * HOUR;
const CAR = { kind: "bluetooth" };
const WORKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday"];
const HOURS = { kind: "hours", days: WORKDAYS, from: "09:00", to: "14:00" };
const LESSONS = { kind: "event", calendars: ["cal_clases"], lasts: "timed" };

/** `store`: one of before, as a server that starts again finds it. */
function world(store = files.store()) {
  const at = (now: number) => {
    vi.setSystemTime(now);
    return { now, zone: ZONE };
  };
  at(TEN - HOUR);
  /** What his calendar has; null, that it cannot be read. */
  let events: Stretch[] | null = [];
  const read: ReadCalendar = async (signs) => new Map(signs.map((s) => [s.id, events]));
  const view = (now = Date.now()) =>
    situationsView(store, { me: PHONE, now, signedIn: () => true, starts: () => [] }).situations;
  const w = {
    store,
    view,
    /** Its id, and its signs' in the order given. */
    make(name: string, signs: object[], every = false, me = PHONE) {
      const r = addSituation(store, me, { name, signs, ...(every ? { every } : {}) });
      if (typeof r === "string") throw new Error(r);
      return {
        id: r.id,
        signs:
          view()
            .find((s) => s.id === r.id)
            ?.signs.map((s) => s.id) ?? [],
      };
    },
    place: (name: string, lat = 40) =>
      store.observations.putPlace(newPlace(name, lat, 0)).id as string,
    on: (id: string, now?: number) => view(now).find((s) => s.id === id)?.on,
    async told(sign: string | undefined, state: string, t: number, ago = 0, more: object = {}) {
      const r = await toldSign(store, PHONE, { sign, state, ago, ...more }, { ...at(t), read });
      await settled(store);
      return r;
    },
    /** What his calendar has, not looked at yet. */
    has(now: Stretch[] | null) {
      events = now;
    },
    async tick(t: number, has?: Stretch[] | null) {
      if (has !== undefined) events = has;
      await Promise.all(situationsTick(store, at(t), read));
      await settled(store);
    },
    /** Every run: how it went, and when what started it happened. */
    runs: () =>
      store.journal
        .automations()
        .flatMap((a) => store.journal.automationRuns(a.id, { filter: "all", limit: 99 }))
        .map((r) => {
          const { fields } = store.journal.automationRun(r.id) ?? {};
          return [r.state, (JSON.parse(fields ?? "{}") as { date?: number }).date];
        }),
    async hand(id: string, now: object, t: number) {
      expect(await byHand(store, id, now, at(t))).toBe("ok");
      await settled(store);
    },
    /** One that starts as it begins or ends, whatever the hour; gives how many times it has. */
    waits(id: string, params: object = {}) {
      const a = made(store, [WHILE(id, params), CREATE("Hecho")], { at: TEN - 10 * DAY });
      ok(a.publish());
      return () => store.journal.automationRuns(a.id, { filter: "all", limit: 99 }).length;
    },
  };
  return w;
}
const WHILE = (situation: string, params: object = {}): StepSpec => [
  "Situación",
  "situation",
  { situation, from: "00:00", to: "23:59", ...params },
];

describe("leaving a place by car (D-179)", () => {
  const inTown = () => {
    const w = world();
    const place = w.place("Oficina inventada");
    const there = w.make("En la oficina", [{ kind: "place", place }]);
    const car = w.make("En el coche", [CAR]);
    const left = w.waits(there.id, { when: "ended", only: car.id });
    return { w, left, there: there.signs[0], car: car.signs[0], ids: { there, car } };
  };

  it("D-179 · by car it starts, by bus it does not, and the day is not used up by the bus", async () => {
    const { w, left, there, car } = inTown();
    await w.told(there, "began", TEN);
    // By bus.
    await w.told(there, "ended", TEN + HOUR);
    expect(left()).toBe(0);
    await w.told(there, "began", TEN + 2 * HOUR);
    // By car: joined before the phone sees that he has left.
    await w.told(car, "began", TEN + 4 * HOUR);
    await w.told(there, "ended", TEN + 4 * HOUR + 6 * MINUTE);
    expect(left()).toBe(1);
    // Again that day: once is enough.
    await w.told(there, "began", TEN + 5 * HOUR);
    await w.told(there, "ended", TEN + 6 * HOUR);
    expect(left()).toBe(1);
  });

  it("D-179 · the car left up to half an hour before counts, and not before that nor when nobody knows of it", async () => {
    for (const [ago, n] of [
      [29 * MINUTE, 1],
      [31 * MINUTE, 0],
    ] as const) {
      const { w, left, there, car } = inTown();
      await w.told(there, "began", TEN - HOUR);
      await w.told(car, "began", TEN + HOUR);
      await w.told(car, "ended", TEN + 2 * HOUR);
      await w.told(there, "ended", TEN + 2 * HOUR + ago);
      expect(left(), `${ago}`).toBe(n);
    }
    const { w, left, there, car } = inTown();
    await w.told(there, "began", TEN);
    await w.told(car, "began", TEN - HOUR);
    // His phone says nothing of the car for twelve hours.
    await w.told(there, "ended", TEN + 12 * HOUR);
    expect(left()).toBe(0);
  });

  it("D-179 · both told late, with no network, they start it all the same if the car's news is first", async () => {
    const { w, left, there, car } = inTown();
    await w.told(there, "began", TEN);
    const t = TEN + 3 * HOUR;
    await w.told(car, "began", t, 62 * MINUTE);
    await w.told(there, "ended", t, 60 * MINUTE);
    expect(left()).toBe(1);
  });

  it("D-179 · told late, what counts is how the car stood as he left: joined half an hour later, it starts nothing", async () => {
    const { w, left, there, car } = inTown();
    await w.told(there, "began", TEN);
    await w.told(car, "ended", TEN, 0, { still: true });
    await w.told(car, "began", TEN + 2.5 * HOUR);
    await w.told(there, "ended", TEN + 3 * HOUR, HOUR);
    expect(left()).toBe(0);
    // Nor with the car already left again.
    await w.told(there, "began", TEN + DAY);
    await w.told(car, "began", TEN + DAY + 2.5 * HOUR);
    await w.told(car, "ended", TEN + DAY + 2.7 * HOUR);
    await w.told(there, "ended", TEN + DAY + 3 * HOUR, HOUR);
    expect(left()).toBe(0);
    // A minute after leaving it, in the car: he left by car.
    await w.told(there, "began", TEN + 2 * DAY);
    await w.told(car, "began", TEN + 2 * DAY + 2 * HOUR + MINUTE);
    await w.told(there, "ended", TEN + 2 * DAY + 3 * HOUR, HOUR);
    expect(left()).toBe(1);
  });

  it("D-179 · a place he has forgotten is nowhere: its phone is told so, and nobody knows of it", async () => {
    const { w, left, there, ids } = inTown();
    await w.told(there, "began", TEN);
    expect(w.on(ids.there.id)).toBe(true);
    const [place = ""] = placesInUse(w.store);
    w.store.observations.dropPlaces([place]);
    expect(w.on(ids.there.id)).toBeNull();
    expect(w.view()[0]?.signs[0]).toMatchObject({ kind: "place", place: null, on: null });
    expect(await w.told(there, "ended", TEN + HOUR)).toEqual({ gone: true });
    expect(left()).toBe(0);
  });
});

describe("all its signs, or one enough (D-179)", () => {
  it("D-179 · with all, it begins with the last and ends with the first; with one enough, the other way", async () => {
    const w = world();
    const place = w.place("Oficina inventada");
    const signs = [CAR, { kind: "place", place }];
    const both = w.make("Las dos", signs, true);
    const any = w.make("Una", signs);
    const ran = [both, any].flatMap((s) => [w.waits(s.id), w.waits(s.id, { when: "ended" })]);
    const now = () => ran.map((n) => n());
    const tell = async (i: number, state: string, t: number) => {
      await w.told(both.signs[i], state, t);
      await w.told(any.signs[i], state, t);
    };
    // Not known of one of them, all of them are not; and one alone is enough.
    await tell(0, "began", TEN);
    expect([w.on(both.id), w.on(any.id), now()]).toEqual([null, true, [0, 0, 1, 0]]);
    await tell(1, "began", TEN + MINUTE);
    expect([w.on(both.id), now()]).toEqual([true, [1, 0, 1, 0]]);
    expect(w.view()[0]).toMatchObject({ since: TEN + MINUTE, every: true });
    await tell(0, "ended", TEN + 2 * MINUTE);
    expect([w.on(both.id), w.on(any.id), now()]).toEqual([false, true, [1, 1, 1, 0]]);
    await tell(1, "ended", TEN + 3 * MINUTE);
    expect([w.on(both.id), w.on(any.id), now()]).toEqual([false, false, [1, 1, 1, 1]]);
  });

  it("D-179 · told in the other order, each counts at its own moment, and none twice", async () => {
    const w = world();
    const place = w.place("Oficina inventada");
    const s = w.make("Las dos", [CAR, { kind: "place", place }], true);
    const began = w.waits(s.id);
    const ended = w.waits(s.id, { when: "ended" });
    const [car, there] = s.signs;
    // He was there from 10:00, and it is told after the car's 10:20.
    await w.told(car, "began", TEN + 20 * MINUTE);
    expect([began(), ended()]).toEqual([0, 0]);
    await w.told(there, "began", TEN + 40 * MINUTE, 40 * MINUTE);
    expect([w.on(s.id), began()]).toEqual([true, 1]);
    expect(w.view()[0]?.since).toBe(TEN + 20 * MINUTE);
    // The end of before its beginning, told now: it is as it was.
    await w.told(there, "ended", TEN + 50 * MINUTE, 70 * MINUTE);
    expect([w.on(s.id), began(), ended()]).toEqual([true, 1, 0]);
  });

  it("D-179 · an end told late does not hide that another sign began it again since, and the same news twice are one", async () => {
    const w = world();
    const s = w.make("Trabajando", [CAR, HOURS]);
    const began = w.waits(s.id);
    // It ends at 14:00 by the hours; the car, joined at 13:00 and left at 15:00, begins again at 16:00.
    const [car] = s.signs;
    await w.tick(TEN);
    await w.told(car, "began", TEN + 3 * HOUR);
    await w.tick(TEN + 4 * HOUR);
    await w.told(car, "began", TEN + 7 * HOUR, HOUR);
    expect(w.on(s.id)).toBe(true);
    expect(w.view()[0]?.since).toBe(TEN + 6 * HOUR);
    const was = began();
    for (let i = 0; i < 9; i++)
      await w.told(car, "began", TEN + 7 * HOUR + i * 1000, HOUR + i * 990);
    expect([began(), w.view()[0]?.restless]).toEqual([was, false]);
  });

  it("D-179 · however late the phone's news come, one after another, no beginning and no end is lost among them and the hours", () => {
    const rnd = dice(7);
    for (let life = 0; life < 40; life++) {
      vi.setSystemTime(TEN);
      const store = files.store();
      const every = life % 4 > 1;
      const noon = { ...HOURS, from: "12:00" };
      const signs = [...Array(1 + (life % 2)).fill(CAR), HOURS, ...(life % 3 ? [noon] : [])];
      addSituation(store, PHONE, { name: "Inventada", signs, every });
      const view = (now: number) =>
        situationsView(store, { me: PHONE, now, signedIn: () => true, starts: () => [] })
          .situations[0];
      const cars = view(TEN)?.signs.flatMap((x) => (x.kind === "bluetooth" ? x.id : [])) ?? [];
      const state = new Map(cars.map((id) => [id, false]));
      for (const id of cars)
        noteSign(store, PHONE, id, "ended", { at: TEN, now: TEN, still: true });
      lookAtSigns(store, TEN);
      let [at, now] = [TEN, TEN];
      const all: { at: number; of: string }[] = [
        { at: TEN + 4 * HOUR, of: "hours" },
        ...(life % 3 ? [2, 4].map((h) => ({ at: TEN + h * HOUR, of: "noon" })) : []),
      ];
      const got = new Set<string>();
      const look = (to: number) => {
        for (; now < to; now = Math.min(to, now + 30 * MINUTE))
          for (const t of lookAtSigns(store, now)) got.add(`${t.when} ${t.at}`);
        for (const t of lookAtSigns(store, now)) got.add(`${t.when} ${t.at}`);
      };
      for (let i = 0; i < 8; i++) {
        at += Math.ceil(15 + rnd() * 60) * MINUTE;
        const car = cars[Math.floor(rnd() * cars.length)] as string;
        all.push({ at, of: car });
        look(Math.max(now, at + (rnd() < 0.5 ? 0 : Math.floor(rnd() * 3 * HOUR))));
        const on = !state.get(car);
        state.set(car, on);
        for (const t of noteSign(store, PHONE, car, on ? "began" : "ended", {
          at,
          now,
          still: false,
        }) ?? [])
          got.add(`${t.when} ${t.at}`);
      }
      const told = new Map<string, boolean>([
        ...cars.map((id) => [id, false] as const),
        ["hours", true],
        ...(life % 3 ? [["noon", false] as const] : []),
      ]);
      const joined = () =>
        every ? [...told.values()].every(Boolean) : [...told.values()].some(Boolean);
      let is = joined();
      const past = all.filter((x) => x.at <= now);
      for (const t of [...new Set(past.map((x) => x.at))].sort((a, b) => a - b)) {
        for (const x of past.filter((y) => y.at === t)) told.set(x.of, !told.get(x.of));
        if (joined() === is) continue;
        is = !is;
        expect([...got], `life ${life}`).toContain(`${is ? "began" : "ended"} ${t}`);
      }
      expect(view(now)?.on, `life ${life}`).toBe(is);
    }
  });

  it("D-179 · more than six beginnings in an hour start nothing until the next one, and it is said", async () => {
    const w = world();
    const s = w.make("En el coche", [CAR]);
    const other = w.waits(s.id, { when: "ended" });
    const [car] = s.signs;
    for (let i = 0; i < SITUATION_LIMITS.turns; i++) {
      await w.told(car, "began", TEN + i * 4 * MINUTE);
      await w.told(car, "ended", TEN + (i * 4 + 2) * MINUTE);
    }
    expect([other(), w.view()[0]?.restless]).toEqual([1, false]);
    const late = w.waits(s.id);
    await w.told(car, "began", TEN + 40 * MINUTE);
    expect([late(), w.view()[0]?.restless, w.on(s.id)]).toEqual([0, true, true]);
    await w.told(car, "ended", TEN + 50 * MINUTE);
    await w.told(car, "began", TEN + 61 * MINUTE);
    expect([late(), w.view()[0]?.restless]).toEqual([1, false]);
  });

  it("D-179 · changed, it keeps what its other signs had said, and neither begins nor ends; a sign goes away from any device", async () => {
    const w = world();
    const s = w.make("Trabajando", [CAR, HOURS]);
    const ran = [w.waits(s.id), w.waits(s.id, { when: "ended" })];
    const [car, hours] = s.signs;
    await w.tick(TEN + 5 * HOUR);
    await w.told(car, "began", TEN + 5 * HOUR);
    const put = (body: object) => changeSituation(w.store, LAPTOP, s.id, body);
    expect(put({ signs: [{ id: car }] })).toBe("ok");
    expect([w.on(s.id), w.view()[0]?.signs.map((x) => x.id)]).toEqual([true, [car]]);
    expect(put({ signs: [] })).toBe("ok");
    expect(w.on(s.id)).toBe(false);
    expect(ran.map((n) => n())).toEqual([1, 0]);
    for (const bad of [
      { signs: [{ id: hours }] },
      { signs: [{ ...CAR, device: "d_otro" }] },
      { signs: [{ kind: "place" }] },
      { signs: [{ kind: "place", place: "p_otro" }] },
      { signs: [{ kind: "app" }] },
      { signs: Array(SITUATION_LIMITS.signs + 1).fill(CAR) },
      { signs: [{ ...HOURS, days: [] }] },
      { signs: [{ ...HOURS, days: ["tuesday", "tuesday"] }] },
      { signs: [{ ...HOURS, to: "24:00" }] },
      { signs: [{ ...LESSONS, calendars: [] }] },
      { signs: [{ ...LESSONS, title: " " }] },
      { signs: [{ ...LESSONS, title: "a".repeat(101) }] },
      { signs: [{ ...LESSONS, lasts: "always" }] },
      { signs: {} },
      { every: "yes" },
      {},
    ])
      expect(put(bad), JSON.stringify(bad)).toBe("bad");
  });
});

describe("the hours and the calendar (D-179)", () => {
  it("D-179 · some days between two hours; an end not after its start is of the next day; made within them, it does not begin", async () => {
    const w = world();
    const s = w.make("Mañanas", [HOURS]);
    const night = w.make("De noche", [{ ...HOURS, days: ["friday"], from: "22:00", to: "06:00" }]);
    const ran = [w.waits(s.id), w.waits(s.id, { when: "ended" }), w.waits(night.id)];
    const now = () => ran.map((n) => n());
    await w.tick(TEN);
    expect([w.on(s.id), w.view()[0]?.since, now()]).toEqual([true, TEN - HOUR, [0, 0, 0]]);
    await w.tick(TEN + 4 * HOUR);
    expect([w.on(s.id), now()]).toEqual([false, [0, 1, 0]]);
    await w.tick(TEN + 23 * HOUR);
    expect(now()).toEqual([1, 1, 0]);
    // Friday at 22:00, until Saturday at 6:00.
    const friday = TEN + 3 * DAY + 12 * HOUR;
    await w.tick(friday - MINUTE);
    expect(w.on(night.id)).toBe(false);
    await w.tick(friday);
    expect([w.on(night.id), ran[2]?.()]).toEqual([true, 1]);
    expect(w.on(night.id, friday + 8 * HOUR - 1)).toBe(true);
    expect(w.on(night.id, friday + 8 * HOUR)).toBe(false);
  });

  it("D-179 · the server off as it began, it is told at its own moment; two days off, nothing begins by what is over", async () => {
    const w = world();
    const s = w.make("Mañanas", [HOURS]);
    const [began, ended] = [w.waits(s.id), w.waits(s.id, { when: "ended" })];
    await w.tick(TEN - 2 * HOUR);
    await w.tick(TEN + 10 * MINUTE);
    expect(began()).toBe(1);
    expect(w.view()[0]?.since).toBe(TEN - HOUR);
    // Back on Saturday: of what it missed, only the end of Friday is of the last day, and it is said that it did not run.
    await w.tick(TEN + 4 * DAY);
    expect([w.on(s.id), began(), ended()]).toEqual([false, 1, 1]);
    expect(w.runs()).toContainEqual(["missed", TEN + 3 * DAY + 4 * HOUR]);
    // From a Monday to a Sunday, all of it is older: nobody is told, and it does not go on.
    await w.tick(TEN + 6 * DAY);
    const was = [began(), ended()];
    expect(w.on(s.id)).toBe(true);
    await w.tick(TEN + 12 * DAY);
    expect([w.on(s.id), began(), ended()]).toEqual([false, was[0], was[1]]);
  });

  it("D-179 · two signs that change in the same minute are one beginning and one end; on by turns, they are none", async () => {
    const w = world();
    const lesson = { from: TEN + HOUR, to: TEN + 4 * HOUR };
    const from11 = { ...HOURS, from: "11:00" };
    const one = w.make("Una de las dos", [from11, LESSONS]);
    const both = w.make("Las dos", [HOURS, LESSONS], true);
    const ran = [one, both].flatMap((s) => [w.waits(s.id), w.waits(s.id, { when: "ended" })]);
    const now = () => ran.map((n) => n());
    await w.tick(TEN, [lesson]);
    await w.tick(TEN + HOUR);
    expect(now()).toEqual([1, 0, 1, 0]);
    await w.tick(TEN + 4 * HOUR);
    expect(now()).toEqual([1, 1, 1, 1]);
    // The server off meanwhile: the lesson was over before the hours began.
    const v = world();
    const never = v.make("Las dos", [{ ...HOURS, from: "13:00" }, LESSONS], true);
    const began = v.waits(never.id);
    const short = { from: TEN + HOUR, to: TEN + 1.5 * HOUR };
    await v.tick(TEN, [short]);
    await v.tick(TEN + 3 * HOUR + 6 * MINUTE);
    expect([v.on(never.id), began()]).toEqual([false, 0]);
  });

  it("D-179 · after «No es así» nothing ends until it has begun again, whichever sign goes and whenever it is told", async () => {
    const w = world();
    const noon = { ...HOURS, from: "12:00", to: "13:45" };
    const any = w.make("Una de las dos", [CAR, noon]);
    const every = w.make("Las dos", [CAR, noon], true);
    const ended = [any, every].map((s) => w.waits(s.id, { when: "ended" }));
    const told = async (state: string, t: number, ago = 0) => {
      for (const s of [any, every]) await w.told(s.signs[0], state, t, ago);
    };
    await w.tick(TEN);
    await told("began", TEN + MINUTE);
    await w.hand(any.id, { on: false }, TEN + HOUR);
    await w.tick(TEN + 2 * HOUR);
    await w.hand(every.id, { on: false }, TEN + 2.5 * HOUR);
    await w.tick(TEN + 3 * HOUR);
    expect([w.on(any.id), w.on(every.id)]).toEqual([false, false]);
    await w.tick(TEN + 3.75 * HOUR);
    await told("ended", TEN + 4 * HOUR, HOUR / 2);
    expect(ended.map((n) => n())).toEqual([0, 0]);
    // The next day it is as any other.
    await told("began", TEN + DAY + HOUR);
    await w.tick(TEN + DAY + 2 * HOUR);
    await w.tick(TEN + DAY + 3.75 * HOUR);
    await told("ended", TEN + DAY + 4 * HOUR);
    expect(ended.map((n) => n())).toEqual([1, 1]);
  });

  it("D-179 · with the clock put back, what has begun goes on and starts nothing", async () => {
    const w = world();
    const s = w.make("Mañanas", [HOURS]);
    const ended = w.waits(s.id, { when: "ended" });
    await w.tick(TEN - 2 * HOUR);
    await w.tick(TEN - HOUR);
    await w.tick(TEN - HOUR - 3 * MINUTE);
    await w.tick(TEN);
    expect([w.on(s.id), ended()]).toEqual([true, 0]);
  });

  it("D-179 · a calendar that cannot be read for a while is as it was, and what was read of it still holds", async () => {
    const w = world();
    const lesson = { from: TEN + HOUR, to: TEN + 5 * HOUR };
    const s = w.make("Dando clase", [LESSONS, CAR], true);
    const began = w.waits(s.id);
    await w.told(s.signs[1], "ended", TEN, 0, { still: true });
    await w.tick(TEN, [lesson]);
    await w.tick(TEN + 59 * MINUTE, null);
    await w.tick(TEN + HOUR);
    await w.told(s.signs[1], "began", TEN + 2 * HOUR);
    expect([w.on(s.id), began()]).toEqual([true, 1]);
    expect(w.view()[0]?.since).toBe(TEN + 2 * HOUR);
    await w.tick(TEN + 3 * HOUR, [lesson]);
    expect(began()).toBe(1);
  });

  it("D-179 · the server back as an event has begun, neither what his phone tells at once nor an automation of his ends it", async () => {
    const before = world();
    const lesson = { from: TEN + 45 * MINUTE, to: TEN + 90 * MINUTE };
    const s = before.make("Dando clase", [CAR, LESSONS]);
    const auto = before.make("Concentrado", [LESSONS]);
    for (const { id } of [s, auto]) before.waits(id, { when: "ended" });
    await before.told(s.signs[0], "ended", TEN);
    await before.tick(TEN, [lesson]);
    await before.told(s.signs[0], "began", TEN + 40 * MINUTE);
    sayByAutomation(before.store, auto.id, { when: "began", until: null, test: false }, TEN);
    for (const has of [[lesson], []]) {
      const on = has.length > 0;
      // Both before the server's first look; where the calendar has nothing any more, both are over.
      const w = world(files.copy(before.store));
      w.has(has);
      const now = TEN + 46 * MINUTE;
      vi.setSystemTime(now);
      const said = { when: "ended", until: null, test: false } as const;
      expect(sayByAutomation(w.store, auto.id, said, now)).toEqual({ did: true, turns: [] });
      await w.told(s.signs[0], "ended", now + 1000);
      await w.tick(now + 20_000);
      expect([w.on(s.id), w.on(auto.id), w.runs().length]).toEqual([on, on, on ? 0 : 2]);
    }
  });

  it("D-179 · an event going on in his calendar begins it and ends it; two in a row are one; what cannot be read changes nothing", async () => {
    const w = world();
    const s = w.make("En clase", [LESSONS]);
    const ran = [w.waits(s.id), w.waits(s.id, { when: "ended" })];
    const now = () => ran.map((n) => n());
    expect(w.on(s.id)).toBeNull();
    const [a, b] = [
      { from: TEN + HOUR, to: TEN + 2 * HOUR },
      { from: TEN + 2 * HOUR, to: TEN + 3 * HOUR },
    ];
    await w.tick(TEN, [a, b]);
    expect([w.on(s.id), now()]).toEqual([false, [0, 0]]);
    await w.tick(TEN + HOUR);
    expect([w.on(s.id), now()]).toEqual([true, [1, 0]]);
    await w.tick(TEN + 2 * HOUR, null);
    expect(now()).toEqual([1, 0]);
    await w.tick(TEN + 2 * HOUR + MINUTE, [a, b]);
    expect([w.on(s.id), w.view()[0]?.since, now()]).toEqual([true, TEN + HOUR, [1, 0]]);
    // Taken from the calendar while it goes on: it ends now.
    await w.tick(TEN + 150 * MINUTE, [a]);
    expect([w.on(s.id), now()]).toEqual([false, [1, 1]]);
    // Written on a past hour: it begins nothing.
    await w.tick(TEN + 4 * HOUR, [a, { from: TEN + 3 * HOUR, to: TEN + 3.5 * HOUR }]);
    expect(now()).toEqual([1, 1]);
  });

  it("D-171 D-179 · what others may have written makes it go on from outside, and what is his own beside it does not", async () => {
    const w = world();
    const any = w.make("En clase", [LESSONS, CAR]);
    const all = w.make("De viaje", [LESSONS, CAR], true);
    const outside = (now = Date.now()) =>
      goingOn(w.store, now).map((s) => [s.id === any.id ? "any" : "all", s.outside]);
    const his = { from: TEN, to: TEN + 5 * HOUR };
    const theirs = { from: TEN - HOUR, to: TEN + 5 * HOUR, outside: true };
    await w.tick(TEN, [theirs]);
    expect(outside()).toEqual([["any", true]]);
    await w.told(any.signs[1], "began", TEN + MINUTE);
    await w.told(all.signs[1], "began", TEN + MINUTE);
    expect(outside()).toEqual([
      ["any", false],
      ["all", true],
    ]);
    // One of his at the same time: with it alone it would go on too.
    await w.tick(TEN + 2 * MINUTE, [theirs, his]);
    expect(outside()).toEqual([
      ["any", false],
      ["all", false],
    ]);
    await w.told(any.signs[1], "ended", TEN + 3 * MINUTE);
    expect(outside()).toEqual([
      ["any", false],
      ["all", false],
    ]);
    // His own hand is his, whatever the calendar says.
    await w.tick(TEN + 4 * MINUTE, [theirs]);
    expect(outside()).toContainEqual(["any", true]);
    await w.hand(any.id, { on: true }, TEN + 5 * MINUTE);
    expect(outside()).toContainEqual(["any", false]);
  });

  it("D-179 · «No es así» holds against the calendar and the hours until they end and begin again", async () => {
    const w = world();
    const s = w.make("En clase", [LESSONS]);
    const ran = [w.waits(s.id), w.waits(s.id, { when: "ended" })];
    const now = () => ran.map((n) => n());
    const has = [
      { from: TEN + HOUR, to: TEN + 2 * HOUR },
      { from: TEN + DAY, to: TEN + DAY + HOUR },
    ];
    await w.tick(TEN, has);
    await w.tick(TEN + HOUR);
    await w.hand(s.id, { on: false }, TEN + 70 * MINUTE);
    await w.tick(TEN + 71 * MINUTE);
    expect(w.view()[0]).toMatchObject({ on: false, by: "hand", waits: true });
    await w.tick(TEN + 2 * HOUR);
    expect([w.view()[0]?.waits, now()]).toEqual([false, [1, 0]]);
    await w.tick(TEN + DAY);
    expect([w.on(s.id), now()]).toEqual([true, [2, 0]]);
  });
});

describe("what may ring, and what is forgotten (D-179)", () => {
  const RINGS = (id: string, params: object = {}): StepSpec[] => [
    WHILE(id, params),
    ["Preguntar", "ask", { question: "¿Qué queda pendiente?", answer: "text", via: ["call"] }],
  ];
  it("D-179 · one that the calendar begins, or that needs one that it does, does not publish a call; his hand, the car, a place and the hours do", async () => {
    const w = world();
    const place = w.place("Oficina inventada");
    const good = [[], [CAR], [{ kind: "place", place }], [HOURS]].map(
      (signs, i) => w.make(`Buena ${i}`, signs).id,
    );
    const event = w.make("En clase", [CAR, LESSONS]).id;
    const said = (steps: StepSpec[]) => JSON.stringify(made(w.store, steps).publish());
    for (const id of good) expect(said(RINGS(id))).not.toContain("call.situation");
    expect(said(RINGS(event))).toContain("call.situation");
    expect(said(RINGS(good[1] ?? "", { only: event }))).toContain("call.situation");
    // A notice of the same is fine.
    expect(said([WHILE(event), CREATE("Hecho")])).not.toContain("call.situation");
    expect(situationNames(w.store).map((s) => s.rings)).toEqual([true, true, true, true, false]);
  });

  it("D-179 · given the calendar's sign after it was published, its runs no longer ring", async () => {
    const w = world();
    const s = w.make("En el coche", [CAR]);
    const a = made(w.store, RINGS(s.id), { at: TEN - DAY });
    ok(a.publish());
    const runs: string[] = [];
    onRunEvent(w.store, (e) => void runs.push(e.run));
    await w.told(s.signs[0], "began", TEN);
    const [run = ""] = runs;
    expect(runMayRing(w.store, run)).toBe(true);
    expect(changeSituation(w.store, PHONE, s.id, { signs: [{ id: s.signs[0] }, LESSONS] })).toBe(
      "ok",
    );
    expect(runMayRing(w.store, run)).toBe(false);
  });

  it("D-179 · a stretch deleted for good takes what the runs of then said of a place, and only of a place", async () => {
    const w = world();
    const place = w.place("Oficina inventada");
    const there = w.make("En la oficina", [{ kind: "place", place }]);
    const car = w.make("En el coche", [CAR]);
    const began = (id: string) => {
      const a = made(w.store, [WHILE(id), CREATE("Hecho")], { at: TEN - DAY });
      ok(a.publish());
      return () =>
        w.store.journal.automationRuns(a.id, { filter: "all", limit: 9 }).map((r) => r.startedBy);
    };
    const [a, b] = [began(there.id), began(car.id)];
    await w.told(there.signs[0], "began", TEN);
    await w.told(car.signs[0], "began", TEN);
    await w.told(there.signs[0], "ended", TEN + HOUR);
    await w.told(there.signs[0], "began", TEN + DAY);
    forgetStretch(w.store, { from: TEN - HOUR, to: TEN + HOUR }, (run) =>
      w.store.journal.forgetWhatStarted(run),
    );
    expect([a(), b()]).toEqual([["situation", "forgotten"], ["situation"]]);
  });
});
