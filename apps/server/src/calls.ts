/**
 * Boni rings the owner's phone to ask him a «Preguntar» with «Llamada» (docs/llamadas.md, D-127): when it may, which
 * phone, and what becomes of what he says. Off until he turns it on, from the phone that is to ring.
 *
 * What holds here, in code and for every call: only a run of his hour, of what he is doing or of his hand rings (waits.ts tells of no other);
 * only the phone he chose, by a sealed message that says neither what is asked nor its name; so many a day and so far
 * apart, and not too late. Whether he may be interrupted now (his hours, an event of his calendar, a situation, his word
 * for now) is not decided here but asked of intention.ts (D-171), again as the phone is about to ring; told «later», the
 * call waits for that to end. Whatever does not ring leaves a notice that says nothing of the question. A call that nobody takes counts, and the third in a row turns its automation off. The
 * phone asks here for the questions as it rings, and brings each answer: one said with it locked is from anyone there
 * (`overheard`), so all that comes of it is proposed.
 */
import { randomUUID } from "node:crypto";
import { RING_LIMITS } from "@boni/automations";
import { MS_DAY as DAY, fromLocal, toLocal } from "@boni/calendar";
import { type AppLanguage, LIVE, languageOf, type UserStore } from "@boni/store";
import { momentOf, stillDue } from "./automations/moment.ts";
import { answerRunGoing, askGivenOf, cancelWaits, runAsks } from "./automations/runs.ts";
import { runMayRing, situationOfRun } from "./automations/situation.ts";
import type { PeopleEvent } from "./automations/waits.ts";
import { sweepTrials } from "./callTrials.ts";
import {
  type CallAnswer,
  type CallRule,
  dropMissed,
  HOLD_MS,
  mayCall,
  noteMissed,
  settle,
  type Why,
} from "./intention.ts";
import { usedHere } from "./partsUsed.ts";
import { noteCall, type Taken } from "./situationHabits.ts";
import { endedByAutomation } from "./situations.ts";

const SETTING = "calls/setting";
const STATE = "calls/state";
/** Those that wait for a situation to end, by their ids: out of the daily copies, as all that says how he was (`LIVE`). */
const HELD = `${LIVE}calls`;
const MIN = 60_000;
const HOUR_OF_DAY = /^([01]\d|2[0-3]):[0-5]\d$/;

/** How late a call may still ring: after it, its moment is gone. */
export const LATE_MS = 15 * MIN;
/** From when a phone says it rings until it must have said how it ended. */
const RINGING_MS = 2 * MIN;
/** A call lasts ten minutes at most (the phone ends it); this is when it is given up for ended. */
const TALKING_MS = 13 * MIN;
/** An answer kept on a phone with no network still comes in this long after. */
const KEPT_MS = 7 * DAY;
/** A notice nobody took is tried again after this long, for a day. */
const RETRY_MS = 10 * MIN;
/** How long an answer waits for the run to go on, for a question that comes of it. */
const NEXT_MS = 8_000;
/** In a row with nobody taking them: the automation is turned off. */
export const MISSED_IN_A_ROW = 3;
const SOON_MS = 15 * MIN;
const AFTERNOON = 17 * 60;
/** Of those that are over: as many the phone took, whose answers may still come, and as many it never heard of. */
const MOST_KEPT = 50;

export const CALL_CHOICES = { perDay: [1, 2, 3, 4, 5], gapMin: [30, 60, 120, 180] } as const;

/** What he set in «Ajustes». */
interface Setting {
  on: boolean;
  /** The one device that rings, by its id, and its name to say it. */
  device: string | null;
  name: string;
  /** "HH:MM", in the server's zone. */
  from: string;
  to: string;
  perDay: number;
  gapMin: number;
}
const BORN: Setting = {
  on: false,
  device: null,
  name: "",
  from: "09:00",
  to: "21:00",
  perDay: 3,
  gapMin: 60,
};

/** Why a phone did not ring, as it says it: only for the log. */
const REFUSALS = ["silent", "in-call", "no-microphone", "no-voices", "no-screen", "other"] as const;
const LATER = ["soon", "afternoon", "no"] as const;
export type Later = (typeof LATER)[number];
/** A run that asks by a call, as waits.ts tells it. */
type Asks = Omit<Extract<PeopleEvent, { kind: "call" }>, "kind">;

/** `due`: to ring at `at`; `sent`: the phone was told; `over`: only what is kept of it (a late answer, a notice). */
interface Call {
  id: string;
  automation: string;
  run: string;
  device: string;
  /** The name he gave it; empty, the phone's own words. */
  name: string;
  state: "due" | "sent" | "ringing" | "talking" | "over";
  at: number;
  /** When that state is given up. */
  until: number;
  /** He put it off: neither the day's count nor the time between two stops it. */
  again?: true;
  /** An event that ends within so long is the one he comes from: it is not in the way. */
  leaving?: number;
  /** «Llamar también durante…»: the situations it rings in whatever they, his hours or his calendar say. */
  during?: string[];
  /**
   * Told «later» (intention.ts, whose list says by what), until it rings: since when. `own`: by the very situation that
   * started it, so its end is what the call waits for, not what leaves it with nothing to ask. Kept apart (`HELD`).
   */
  held?: Held;
  /** The phone rang with it: an answer kept there may still come. */
  heard?: true;
  /** A notice still to be told, and from when. */
  tell?: { what: "wanted" | "stopped"; from: number; until: number; quiet?: true };
}
interface Held {
  since: number;
  own?: true;
}
/** Why it does not ring now, and what becomes of it; `wait`: another is on, and this one was put off to now. */
type Stop = { say: CallRule; why: Why } | "wait";
interface State {
  calls: Call[];
  /** Those that rang and count, each one's instant; `put`: he put it off, so it is not one the next has to wait after. */
  rang: { id: string; at: number; put?: true }[];
  /** In a row with nobody taking them, by automation. */
  missed: Record<string, number>;
}

function read<T>(store: Pick<UserStore, "setting">, key: string, born: T): T {
  try {
    return { ...born, ...(JSON.parse(store.setting(key) ?? "{}") as Partial<T>) };
  } catch {
    return born;
  }
}
const settingOf = (store: UserStore) => read(store, SETTING, BORN);
const heldIn = (store: Pick<UserStore, "setting">) => read<Record<string, Held>>(store, HELD, {});
function stateOf(store: UserStore): State {
  const s = read<State>(store, STATE, { calls: [], rang: [], missed: {} });
  const held = heldIn(store);
  for (const c of s.calls) if (held[c.id]) c.held = held[c.id] as Held;
  return s;
}
/** Changes what is kept of the calls, all in one go: nothing else runs between what it reads and what it writes. */
function change<T>(store: UserStore, f: (s: State) => T): T {
  const s = stateOf(store);
  const r = f(s);
  const drop = new Set(
    [true, undefined].flatMap((heard) =>
      s.calls.filter((c) => c.state === "over" && c.heard === heard).slice(0, -MOST_KEPT),
    ),
  );
  s.calls = s.calls.filter((c) => !drop.has(c));
  const held = Object.fromEntries(s.calls.flatMap((c) => (c.held ? [[c.id, c.held]] : [])));
  if (JSON.stringify(held) !== JSON.stringify(heldIn(store)))
    store.setSetting(HELD, JSON.stringify(held));
  store.setSetting(
    STATE,
    JSON.stringify(s, (k, v) => (k === "held" ? undefined : v)),
  );
  return r;
}

const minutes = (hour: string) => Number(hour.slice(0, 2)) * 60 + Number(hour.slice(3));
const idsOf = (calls: readonly Call[]) => calls.map((c) => c.id);
const ringing = (c: Call) => c.state === "sent" || c.state === "ringing";

/** A question as the phone says it aloud. */
export interface CallQuestion {
  step: string;
  i: number;
  answer: string;
  text: string;
  options?: string[];
}

/** The questions a run waits for that are asked by a call, in the order of its steps. */
function questionsOf(store: UserStore, run: string): CallQuestion[] {
  return runAsks(store, run, "shared").flatMap((a) =>
    a.byCall && a.mayAnswer
      ? a.questions.flatMap((q, i) =>
          q.answered
            ? []
            : [
                {
                  step: a.step,
                  i,
                  answer: a.answer,
                  text: q.text,
                  ...(q.options ? { options: q.options.map((o) => o.text ?? o.value) } : {}),
                },
              ],
        )
      : [],
  );
}

const WORDS = {
  es: {
    wanted: "Boni quería preguntarte algo",
    stopped: (name: string) =>
      `${name ? `«${name}»` : "Una automatización que te llama"} se ha apagado: van ${MISSED_IN_A_ROW} llamadas seguidas sin contestar`,
  },
  en: {
    wanted: "Boni wanted to ask you something",
    stopped: (name: string) =>
      `${name ? `“${name}”` : "An automation that calls you"} was turned off: ${MISSED_IN_A_ROW} calls in a row were not taken`,
  },
} satisfies Record<AppLanguage, unknown>;

export interface CallsOptions {
  host: {
    hasStore(account: number): boolean;
    store(account: number): UserStore;
    notifyOne(
      account: number,
      text: string,
      opens: null,
      one: { id: string; ttl: number },
      about: { automation: string; run: string },
      /** With no sound: what it was for is gone. */
      how?: "quiet" | null,
    ): Promise<boolean>;
  };
  /** Tells that phone, sealed; false when it did not take it. `counts`: among the hour's notices. */
  push: (
    account: number,
    device: string,
    message: Record<string, unknown>,
    o: { ttl: number; counts: boolean },
  ) => Promise<boolean>;
  /** The calls he tried (callTrials.ts, D-186): where the sounds he sent are, and whether that phone has a session. */
  trials?: {
    sounds: (account: number) => string | null;
    signedIn: (account: number, device: string) => boolean;
  };
  /** Whether that device takes Boni's notices, so it can be told to ring. */
  reaches: (account: number, device: string) => boolean;
  /** Whether an event with an hour is going on now in his calendars; `leaving`: one that ends within so long is not. */
  busy: (account: number, leaving: number) => Promise<boolean>;
  tz: string;
  now?: () => number;
  log?: (line: string) => void;
}

/** Who asks or changes something: the device of a session. */
export interface CallDevice {
  id: string;
  name: string;
}

export class Calls {
  private readonly o: CallsOptions;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** One thing at a time for each account: two calls that come together do not both pass the same limit. */
  private lanes = new Map<number, Promise<void>>();

  constructor(o: CallsOptions) {
    this.o = o;
  }
  private now(): number {
    return this.o.now?.() ?? Date.now();
  }
  private log(account: number, id: string, what: string): void {
    this.o.log?.(`call ${account} ${id.slice(0, 8)}: ${what}`);
  }
  private lane(account: number, job: () => Promise<void>): Promise<void> {
    const next = (this.lanes.get(account) ?? Promise.resolve()).then(job).catch((e) => {
      this.o.log?.(`call ${account}: ${(e as Error).message.slice(0, 120)}`);
    });
    this.lanes.set(account, next);
    return next;
  }
  /** What was started so far, for a test to wait for. */
  async settled(): Promise<void> {
    await Promise.all(this.lanes.values());
  }

  /** A run asks by a call (waits.ts). Told as it is about to wait: its questions are read once it does. */
  asks(account: number, e: Asks): void {
    void this.lane(account, async () => {
      await new Promise((done) => setImmediate(done));
      await this.asked(account, this.o.host.store(account), e);
    });
  }
  /** How a run goes on. Told of every step of every run: only one with a call under way is looked at. */
  ran(account: number, store: UserStore, e: { run: string; state: string }): void {
    if (e.state === "waiting" || !store.setting(STATE)?.includes(e.run)) return;
    void this.lane(account, () => this.elsewhere(account, store, e.run));
  }

  // ---------------------------------------------------------------- «Ajustes»

  view(account: number, me: CallDevice) {
    const k = settingOf(this.o.host.store(account));
    return {
      on: k.on,
      from: k.from,
      to: k.to,
      perDay: k.perDay,
      gapMin: k.gapMin,
      zone: this.o.tz,
      /** The phone that rings, whether it is this one, and whether it can still be told. */
      device: k.device ? k.name : null,
      here: k.device === me.id,
      reached: k.device !== null && this.o.reaches(account, k.device),
      /** Whether this device could be it. */
      could: this.o.reaches(account, me.id),
    };
  }

  /**
   * What he changed there, each thing alone. Turned on only from the phone that is to ring (it has shown him what it
   * needs), which takes the place of any other; off, from any of his. Turned off, what was ringing stops.
   */
  async set(account: number, me: CallDevice, body: unknown): Promise<"ok" | "bad" | "no-phone"> {
    const store = this.o.host.store(account);
    const b = (body ?? {}) as Record<string, unknown>;
    const keys = Object.keys(b);
    const k = settingOf(store);
    const next = { ...k };
    if (!keys.length) return "bad";
    for (const key of keys) {
      const v = b[key];
      if (key === "on" && typeof v === "boolean") next.on = v;
      else if ((key === "from" || key === "to") && typeof v === "string" && HOUR_OF_DAY.test(v))
        next[key] = v;
      else if (
        (key === "perDay" || key === "gapMin") &&
        (CALL_CHOICES[key] as readonly unknown[]).includes(v)
      )
        next[key] = v as number;
      else return "bad";
    }
    if (minutes(next.to) <= minutes(next.from)) return "bad";
    if (b.on === true) {
      if (!this.o.reaches(account, me.id)) return "no-phone";
      next.device = me.id;
      next.name = me.name;
    }
    store.setSetting(SETTING, JSON.stringify(next));
    if (!next.on || next.device !== k.device) await this.quiet(account, store);
    return "ok";
  }

  /** Nothing more rings of what was under way; one he is talking in goes on to its end. */
  private async quiet(account: number, store: UserStore): Promise<void> {
    const gone = change(store, (s) => {
      const live = s.calls.filter((c) => c.state === "due" || ringing(c));
      const told = live.map((c) => ({ ...c }));
      for (const c of live) this.end(c);
      return told;
    });
    // One that waited does not ring any more, and the list says so.
    for (const c of gone) if (c.held) this.missed(store, c, "no", { by: "off" });
    await Promise.all(gone.filter(ringing).map((c) => this.hush(account, c)));
  }

  private end(c: Call): void {
    delete c.held;
    c.state = "over";
    c.at = this.now();
    c.until = c.at + KEPT_MS;
  }
  private hush(account: number, c: Call): Promise<boolean> {
    return this.o.push(
      account,
      c.device,
      { kind: "hush", id: c.id },
      { ttl: LATE_MS / 1000, counts: false },
    );
  }

  // ---------------------------------------------------------------- when it rings

  private async asked(account: number, store: UserStore, e: Asks): Promise<void> {
    if (!questionsOf(store, e.run).length) return;
    const now = this.now();
    const k = settingOf(store);
    const r = store.journal.automationRun(e.run);
    /** What it was for, when something other than his hand started it, and how late a call of it may be. */
    const due = r && momentOf(r);
    const most = due?.late ?? LATE_MS;
    const id = change(store, (s) => {
      // Asked while he talks in it, or before it rings: the phone takes it with the others.
      if (s.calls.some((c) => c.run === e.run && c.state !== "over")) return null;
      const call: Call = {
        id: randomUUID(),
        automation: e.automation,
        run: e.run,
        device: k.device ?? "",
        name: e.name,
        state: "due",
        at: now,
        until: due?.late ? due.at + due.late : now + LATE_MS,
        ...(due?.leaving ? { leaving: due.leaving } : {}),
        ...(e.during ? { during: e.during } : {}),
      };
      s.calls.push(call);
      return call.id;
    });
    if (!id) return;
    // Something from outside decided that it asks: a mail does not make his phone ring.
    if (e.outside || !runMayRing(store, e.run))
      return this.instead(account, store, id, "from outside", { why: { by: "outside" } });
    // Its hour was missed (the server was off, or he took hours to answer what it asked before): its moment is gone,
    // though the run went on.
    const began = r ? (r.started ?? r.at) : now;
    if ((due && began - due.at > most) || (e.after && now - (due?.at ?? began) > most))
      return this.instead(account, store, id, "late", { why: { by: "late" } });
    await this.ring(account, store, id);
  }

  /** Why this call may not ring now, or null. */
  private async stops(account: number, store: UserStore, c: Call): Promise<Stop | null> {
    const k = settingOf(store);
    const now = this.now();
    const no = (by: Why["by"]): Stop => ({ say: "notice", why: { by } });
    if (!k.on || !k.device) return no("off");
    if (c.device !== k.device || !this.o.reaches(account, k.device)) return no("unreached");
    if (now > c.until) return no("late");
    const m = await this.moment(account, k, c);
    // What only waits for a situation to end is not left for a limit that may have passed by then.
    if (m && m.say !== "notice") return m;
    const s = stateOf(store);
    if (s.calls.some((x) => x.id !== c.id && (ringing(x) || x.state === "talking")))
      return c.again ? "wait" : no("another");
    if (!c.again) {
      if (s.rang.some((x) => !x.put && now - x.at < k.gapMin * MIN)) return no("gap");
      const here = toLocal(now, this.o.tz);
      const today = s.rang.filter((x) => toLocal(x.at, this.o.tz).day === here.day);
      if (today.length >= k.perDay) return no("day");
    }
    return m;
  }

  /** Why now is no moment to ring, whatever has rung before, or null. */
  private async moment(
    account: number,
    k: Setting,
    c: Call,
  ): Promise<Exclude<Stop, "wait"> | null> {
    const store = this.o.host.store(account);
    const now = this.now();
    // It waited for the end of the situation that began it, and an automation of his chose that end (D-180).
    const r = c.held?.own && !c.again ? store.journal.automationRun(c.run) : null;
    const by = r && situationOfRun(store, r)?.id;
    if (by && endedByAutomation(store, by, now)) return { say: "notice", why: { by: "outside" } };
    // Put off, it is for the moment he chose.
    if (!c.again && !c.held?.own && !stillDue(store, c.run, now))
      return { say: "notice", why: { by: "over" } };
    if (!c.again && !runMayRing(store, c.run)) return { say: "notice", why: { by: "outside" } };
    const leaving = c.again || c.held ? 0 : (c.leaving ?? 0);
    const asked = mayCall(store, {
      now,
      tz: this.o.tz,
      during: c.during,
      from: minutes(k.from),
      to: minutes(k.to),
      // A calendar that cannot be read says nothing of whether he can talk: it does not ring.
      busy: () => this.o.busy(account, leaving),
    });
    const a = await asked.catch((e): CallAnswer => {
      // It leaves its notice, never nothing (docs/situaciones.md §10).
      this.log(account, c.id, `not known whether it may (${(e as Error).message.slice(0, 80)})`);
      return { say: "notice", why: { by: "other" } };
    });
    return a.say === "yes" ? null : a;
  }

  /** In «Lo que no sonó»: why his phone did not ring for this one, and what became of it. */
  private missed(store: UserStore, c: Call, how: CallRule, why?: Why): void {
    const m = { id: c.id, what: "call" as const, text: c.name, how, ...(why ? { why } : {}) };
    const about = { automation: c.automation, run: c.run };
    try {
      noteMissed(store, { ...m, about }, this.now());
    } catch (e) {
      // What becomes of the call does not hang on it.
      this.o.log?.(`call ${c.id.slice(0, 8)} not listed: ${(e as Error).message.slice(0, 80)}`);
    }
  }

  /** What becomes of one that may not ring: it waits, leaves its notice, or is only in the list. */
  private async stopped(
    account: number,
    store: UserStore,
    id: string,
    stop: Exclude<Stop, "wait">,
    still: (c: Call) => boolean,
  ): Promise<void> {
    const { why } = stop;
    const now = this.now();
    if (stop.say === "notice") return this.instead(account, store, id, why.by, { why, still });
    const c = stateOf(store).calls.find((x) => x.id === id);
    if (!c || !still(c)) return;
    // One that waits already goes on waiting while something says that no call rings at all.
    const say = c.held ? "later" : stop.say;
    if (say === "later") {
      const r = store.journal.automationRun(c.run);
      const own = c.held?.own ?? (!!why.id && !!r && situationOfRun(store, r)?.id === why.id);
      const since = c.held?.since ?? now;
      const held: Held = { since, ...(own ? { own: true } : {}) };
      // Asked again at each look: what has not changed is not written.
      if (c.state !== "due" || JSON.stringify(c.held) !== JSON.stringify(held)) {
        change(store, (s) => {
          const x = s.calls.find((y) => y.id === id);
          if (!x) return;
          x.state = "due";
          x.held = held;
          x.until = since + HOLD_MS;
          s.rang = s.rang.filter((y) => y.id !== id);
        });
        this.log(account, id, `waits (${why.by})`);
      }
    } else {
      change(store, (s) => {
        const x = s.calls.find((y) => y.id === id);
        if (x) this.end(x);
        s.rang = s.rang.filter((y) => y.id !== id);
      });
      this.log(account, id, `not said (${why.by})`);
    }
    this.missed(store, c, say, why);
  }

  private async ring(account: number, store: UserStore, id: string): Promise<void> {
    const find = (s: State) => s.calls.find((c) => c.id === id && c.state === "due");
    const c = find(stateOf(store));
    if (!c) return;
    const stop = await this.stops(account, store, c);
    if (stop === "wait") return;
    if (stop) return this.stopped(account, store, id, stop, (x) => x.state === "due");
    const now = this.now();
    // What it waits for may have changed while the calendar was read.
    const told = change(store, (s) => {
      const mine = find(s);
      if (!mine || !settingOf(store).on || !questionsOf(store, mine.run).length) return null;
      mine.state = "sent";
      // It waited for this moment: from here it is as late as any other.
      if (mine.held) mine.until = now + LATE_MS;
      if (!mine.again) s.rang.push({ id, at: now });
      return { ...mine };
    });
    if (!told) return;
    const taken = await this.o.push(
      account,
      told.device,
      { kind: "call", id, at: now, until: told.until },
      { ttl: Math.max(1, Math.ceil((told.until - now) / 1000)), counts: true },
    );
    this.log(account, id, taken ? "sent" : "the phone did not take it");
    // The phone may have it though its answer was lost, and be ringing already.
    if (!taken)
      await this.instead(account, store, id, "not taken", {
        why: { by: "unreached" },
        still: (x) => x.state === "sent",
      });
  }

  /** It does not ring, or nobody took it: a notice that says nothing of what is asked. */
  private async instead(
    account: number,
    store: UserStore,
    id: string,
    why: string,
    o: {
      what?: "wanted" | "stopped";
      /** It rang: it counts among the day's. */
      rang?: boolean;
      /** What it has to be still for this to be so; it may have gone on while something else was waited for. */
      still?: (c: Call) => boolean;
      /** Why it did not ring, for «Lo que no sonó»; none, it did. */
      why?: Why;
    } = {},
  ): Promise<void> {
    const now = this.now();
    const ended = change(store, (s) => {
      const c = s.calls.find((x) => x.id === id);
      if (!c || (o.still && !o.still(c))) return null;
      // It waited until its term passed: what he may still read of it does not sound (docs/situaciones.md §5).
      const quiet = !!c.held && o.why?.by === "late";
      this.end(c);
      c.tell = {
        what: o.what ?? "wanted",
        from: now,
        until: now + DAY,
        ...(quiet ? { quiet: true as const } : {}),
      };
      if (!o.rang) s.rang = s.rang.filter((x) => x.id !== id);
      return { ...c };
    });
    if (!ended) return;
    // One whose term passed is still in the list by what it waited for.
    if (o.why) this.missed(store, ended, "notice", ended.tell?.quiet ? undefined : o.why);
    this.log(account, id, `notice instead (${why})`);
    await this.tell(account, store, id);
  }

  private async tell(account: number, store: UserStore, id: string): Promise<void> {
    const c = stateOf(store).calls.find((x) => x.id === id);
    if (!c?.tell) return;
    const { what, until, quiet } = c.tell;
    const keep = (tell: Call["tell"]) =>
      change(store, (s) => {
        const mine = s.calls.find((x) => x.id === id);
        if (!mine) return;
        if (tell) mine.tell = tell;
        else delete mine.tell;
      });
    // Answered meanwhile, there is nothing left to say.
    if (this.now() > until || (what === "wanted" && !questionsOf(store, c.run).length))
      return keep(undefined);
    const words = WORDS[languageOf(store)];
    const taken = await this.o.host
      .notifyOne(
        account,
        what === "wanted" ? words.wanted : words.stopped(c.name),
        null,
        { id, ttl: DAY / 1000 },
        { automation: c.automation, run: c.run },
        ...(quiet ? (["quiet"] as const) : []),
      )
      .catch(() => false);
    keep(taken ? undefined : { ...c.tell, from: this.now() + RETRY_MS });
  }

  /** Its run went on, ended or was cancelled from elsewhere: with nothing left to ask, the phone stops. */
  private async elsewhere(account: number, store: UserStore, run: string): Promise<void> {
    if (questionsOf(store, run).length) return;
    // Its notice may still wait to be said.
    const over = stateOf(store).calls.filter((c) => c.run === run && c.state === "over");
    settle(store, idsOf(over), this.now(), "moot");
    const told = change(store, (s) => {
      const c = s.calls.find((x) => x.run === run && (x.state === "due" || ringing(x)));
      if (!c) return null;
      const was = { ...c };
      this.end(c);
      return was;
    });
    if (told?.held) dropMissed(store, told.id, this.now());
    if (told && ringing(told)) {
      this.log(account, told.id, "answered elsewhere");
      await this.hush(account, told);
    }
  }

  // ---------------------------------------------------------------- what the phone says

  private mine(store: UserStore, me: CallDevice, id: string): Call | null {
    return stateOf(store).calls.find((c) => c.id === id && c.device === me.id) ?? null;
  }

  /** When it can be put off to: only what falls within his hours. `before`: how long before the afternoon it is still offered. */
  private later(k: Setting, before = 30): Later[] {
    const now = this.now();
    const { day, minute } = toLocal(now, this.o.tz);
    const within = (m: number) => m >= minutes(k.from) && m < minutes(k.to);
    return [
      ...(within(toLocal(now + SOON_MS, this.o.tz).minute) ? (["soon"] as const) : []),
      ...(minute + before <= AFTERNOON &&
      within(AFTERNOON) &&
      fromLocal(day, AFTERNOON, this.o.tz) > now
        ? (["afternoon"] as const)
        : []),
      "no",
    ];
  }

  /** What the phone needs to ring: asked as it is told, so what is asked is never in the message. */
  open(account: number, me: CallDevice, id: string) {
    const store = this.o.host.store(account);
    const c = this.mine(store, me, id);
    const questions = c ? questionsOf(store, c.run) : [];
    if (!c || c.state === "over" || c.state === "due" || !questions.length) return { gone: true };
    return {
      id,
      name: c.name,
      until: c.until,
      language: languageOf(store),
      later: this.later(settingOf(store)),
      automation: c.automation,
      run: c.run,
      questions,
    };
  }

  /** How it goes: each only from the state it follows, so a message that comes twice or late changes nothing. */
  async report(
    account: number,
    me: CallDevice,
    id: string,
    body: unknown,
  ): Promise<{ ok: true } | { gone: true } | "bad"> {
    const store = this.o.host.store(account);
    const b = (body ?? {}) as { what?: unknown; when?: unknown; why?: unknown };
    const now = this.now();
    const c = this.mine(store, me, id);
    const gone = { gone: true } as const;
    /** From one of these states, to what `f` leaves; false when it is in none. */
    const from = (states: Call["state"][], f: (c: Call, s: State) => void): boolean =>
      change(store, (s) => {
        const x = s.calls.find((y) => y.id === id && y.device === me.id);
        if (!x || !states.includes(x.state)) return false;
        f(x, s);
        return true;
      });
    if (b.what === "ringing") {
      if (!c || now > c.until || !settingOf(store).on || !questionsOf(store, c.run).length)
        return gone;
      // The message may have taken its time: the moment is looked at again.
      const stop = await this.moment(account, settingOf(store), c);
      if (stop) {
        const still = (x: Call) => x.state === "sent";
        await this.lane(account, () => this.stopped(account, store, id, stop, still));
        return gone;
      }
      const ok = from(["sent"], (x, s) => {
        x.state = "ringing";
        delete x.held;
        x.heard = true;
        x.at = now;
        x.until = now + RINGING_MS;
        for (const r of s.rang) if (r.id === id) r.at = now;
      });
      if (ok) dropMissed(store, id, now);
      return ok ? { ok: true } : gone;
    }
    if (b.what === "answered") {
      const ok = from(["ringing"], (x, s) => {
        x.state = "talking";
        x.at = now;
        x.until = now + TALKING_MS;
        delete s.missed[x.automation];
      });
      if (ok) usedHere(store, "voice.call", now, this.o.tz);
      return ok ? { ok: true } : gone;
    }
    /** How he took it, counted for what he is doing now (D-180). */
    const taken = (how: Taken) => noteCall(store, how, now, c?.during);
    if (b.what === "missed") {
      let n = 0;
      const ok = from(["ringing"], (x, s) => {
        n = (s.missed[x.automation] ?? 0) + 1;
        s.missed[x.automation] = n;
        this.end(x);
        if (n >= MISSED_IN_A_ROW) delete s.missed[x.automation];
      });
      if (!ok || !c) return gone;
      taken("passed");
      if (n >= MISSED_IN_A_ROW) {
        store.journal.setAutomationEnabled(c.automation, false, now);
        cancelWaits(store, c.automation, now);
      }
      await this.lane(account, () =>
        this.instead(account, store, id, "missed", {
          what: n >= MISSED_IN_A_ROW ? "stopped" : "wanted",
          rang: true,
        }),
      );
      return { ok: true };
    }
    if (b.what === "refused") {
      const why = REFUSALS.find((x) => x === b.why);
      if (!why) return "bad";
      // Also once it said that it rings: another call came first.
      if (!from(["sent", "ringing"], (x) => this.end(x))) return gone;
      await this.lane(account, () => this.instead(account, store, id, why, { why: { by: why } }));
      return { ok: true };
    }
    if (b.what === "later") {
      const when = LATER.find((x) => x === b.when);
      if (!when) return "bad";
      const k = settingOf(store);
      // Offered some minutes ago: what is still ahead is good.
      if (!this.later(k, 0).includes(when)) return "bad";
      const ok = from(["ringing", "talking"], (x, s) => {
        // He was there: it was not one that nobody took.
        delete s.missed[x.automation];
        if (when === "no") return this.end(x);
        x.state = "due";
        x.again = true;
        for (const r of s.rang) if (r.id === id) r.put = true;
        x.at =
          when === "soon"
            ? now + SOON_MS
            : fromLocal(toLocal(now, this.o.tz).day, AFTERNOON, this.o.tz);
        x.until = x.at + LATE_MS;
      });
      if (ok) taken(when !== "no" ? "later" : c?.state === "talking" ? "taken" : "passed");
      return ok ? { ok: true } : gone;
    }
    if (b.what === "over") {
      // From one that rings too: «Ahora no», and not when to call again. He was there, so it is none that he missed.
      const ok = from(["ringing", "talking"], (x, s) => {
        delete s.missed[x.automation];
        this.end(x);
      });
      if (!ok || !c) return gone;
      taken(c.state === "talking" ? "taken" : "passed");
      // Cut, or nothing understood: what is left waits, and he is told.
      if (questionsOf(store, c.run).length)
        await this.lane(account, () =>
          this.instead(account, store, id, "ended with questions left", { rang: true }),
        );
      return { ok: true };
    }
    return "bad";
  }

  /**
   * One answer said in the call, kept as any other of that question (runs.ts), and what it asks next. `locked`: the
   * phone was at some moment of it, and unless it says it was not, it was. It may come days after, from a phone that had
   * no network.
   */
  async answer(
    account: number,
    me: CallDevice,
    id: string,
    body: unknown,
  ): Promise<{ questions: CallQuestion[]; taken: boolean } | { gone: true } | "bad"> {
    const store = this.o.host.store(account);
    const b = (body ?? {}) as { step?: unknown; i?: unknown; answer?: unknown; locked?: unknown };
    const c = this.mine(store, me, id);
    if (!c || c.state === "due" || c.state === "sent") return { gone: true };
    const given = askGivenOf(b.answer, RING_LIMITS.spoken);
    if (typeof b.step !== "string" || typeof b.i !== "number" || !given) return "bad";
    // Only what is asked by the call, whatever else its run waits for.
    if (!questionsOf(store, c.run).some((q) => q.step === b.step && q.i === b.i))
      return { questions: questionsOf(store, c.run), taken: false };
    const locked = b.locked !== false;
    const r = answerRunGoing(store, c.automation, c.run, b.step, b.i, given, {
      trust: locked ? "shared" : "personal",
      ...(locked ? { overheard: true as const } : {}),
      device: me.name,
      zone: this.o.tz,
      now: this.now(),
    });
    if ("gone" in r) return { questions: questionsOf(store, c.run), taken: false };
    if (!("run" in r)) return "bad";
    if ("going" in r && r.going) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        r.going.catch(() => null),
        new Promise((done) => {
          timer = setTimeout(done, NEXT_MS);
        }),
      ]);
      clearTimeout(timer);
    }
    return { questions: questionsOf(store, c.run), taken: true };
  }

  // ---------------------------------------------------------------- the clock

  /** What each account's calls wait for: one put off, one the phone never answered of, a notice nobody took. */
  async tick(accounts: Iterable<number>): Promise<void> {
    const { host } = this.o;
    const all: Promise<void>[] = [];
    for (const account of accounts) {
      if (!host.hasStore(account)) continue;
      const store = host.store(account);
      const { trials } = this.o;
      if (trials)
        sweepTrials(store, trials.sounds(account), this.now(), (d) => trials.signedIn(account, d));
      if (!stateOf(store).calls.length) continue;
      all.push(this.lane(account, () => this.look(account, store)));
    }
    await Promise.all(all);
  }

  private async look(account: number, store: UserStore): Promise<void> {
    const now = this.now();
    for (const c of stateOf(store).calls) {
      if (c.state === "due" && now >= c.at) await this.ring(account, store, c.id);
      else if ((ringing(c) || c.state === "talking") && now > c.until)
        await this.instead(account, store, c.id, "nothing more heard of it", {
          rang: c.state !== "sent",
          ...(c.state === "sent" ? { why: { by: "unreached" as const } } : {}),
          still: (x) => x.state === c.state && x.until === c.until,
        });
      else if (c.tell && now >= c.tell.from) await this.tell(account, store, c.id);
    }
    change(store, (s) => {
      s.calls = s.calls.filter((c) => c.state !== "over" || now <= c.until);
      s.rang = s.rang.filter((x) => now - x.at < 2 * DAY);
    });
  }

  start(accounts: () => number[], everyMs = 30_000): void {
    const tick = () => void this.tick(accounts());
    this.timer = setInterval(tick, everyMs);
    this.timer.unref();
    setTimeout(tick, 15_000).unref();
  }
  async close(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.settled();
  }
}
