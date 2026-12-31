/**
 * The one door by which a notice of Boni's leaves for his devices, his phone's and his computer's alike (docs/situaciones.md
 * §5 and §8, D-171): whoever has something to say hands it here, and before it sounds intention.ts is asked whether it may.
 * It sounds, goes with no sound, waits for what holds it back to end, or only stays in «Lo que no sonó». What waits is
 * kept in the store, so a restart loses nothing, and when it is let go it comes as one. Held back is not refused: who
 * sent it is told that it was taken, and does not send it again. With the switch off, or if the asking itself fails, a
 * notice goes as it always did.
 */
import { randomUUID } from "node:crypto";
import { MS_DAY } from "@boni/calendar";
import { type AppLanguage, languageOf, type UserStore } from "@boni/store";
import { runAsks } from "./automations/runs.ts";
import type { NoticeMore } from "./automations/waits.ts";
import {
  HOLD_MS,
  heldOf,
  type Missed,
  mayNotify,
  type NoticeAnswer,
  noteMissed,
  settle,
  tidyIntention,
  tryAgain,
  type Waits,
} from "./intention.ts";
import { tidyHabits } from "./situationHabits.ts";
import { SITUATIONS, situationNames } from "./situations.ts";

export interface Outgoing {
  text: string;
  integrity: string;
  /** The device it is for: his computer's app (any that listens), or his phones; none, both. */
  where?: "desktop" | "phone";
  /** What it opens, what its buttons answer, and whether one device is enough (`one`: his phone, or else one computer). */
  more?: NoticeMore;
  /** One of the three that never wait (`mayNotify`). */
  must?: boolean;
  /** The same thing said more than once (a phone tried again) goes by one id: one place in «Lo que no sonó». */
  id?: string;
  /** It says that this step of its run asks something, until when. */
  asks?: { step: string; until: number };
  /** What it was for is gone: at most with no sound. */
  quiet?: true;
}

export interface DoorHost {
  hasStore(account: number): boolean;
  store(account: number): UserStore;
  listening(account: number): boolean;
  emit(account: number, event: string, data: unknown): void;
  emitToOne(account: number, event: string, data: unknown): boolean;
  readonly pushNotice:
    | ((account: number, text: string, more?: NoticeMore, alone?: boolean) => unknown)
    | null;
  readonly phones: ((account: number) => boolean) | null;
  now(): number;
}

/** What was let go and nobody took is tried again after this long. */
const RETRY_MS = 10 * 60_000;

const WORDS = {
  es: {
    several: (n: number) => `${n} avisos que esperaban`,
    during: (n: number, name: string) => `${n} avisos mientras duraba «${name}»`,
  },
  en: {
    several: (n: number) => `${n} notifications that were waiting`,
    during: (n: number, name: string) => `${n} notifications during “${name}”`,
  },
} satisfies Record<AppLanguage, unknown>;

type Held = Missed & { waits: Waits };

export class NoticeDoor {
  private readonly host: DoorHost;
  private timer: ReturnType<typeof setInterval> | null = null;
  private letting = new Set<number>();

  constructor(host: DoorHost) {
    this.host = host;
  }

  /**
   * Says it to his devices, now or when it may. Gives what the phones answered, as `pushNotice` does (a promise of false:
   * none took it); for one device alone, whether any took it.
   */
  say(account: number, o: Outgoing): unknown {
    let a: NoticeAnswer = { say: "yes" };
    if (SITUATIONS.on && this.host.hasStore(account))
      try {
        a = this.asked(this.host.store(account), o);
      } catch (e) {
        // Never lost for this: it goes as it would without situations.
        console.error(`intention of account ${account}:`, e);
      }
    if (a.say === "yes") return this.send(account, o);
    if (a.say === "silent") {
      const sent = this.send(account, o, true);
      // Whether or not a computer took it, he finds it in the list.
      return o.more?.one ? Promise.resolve(sent).then(() => true) : sent;
    }
    return o.more?.one ? Promise.resolve(true) : undefined;
  }

  /** What becomes of it, kept in the list when it is not to sound. */
  private asked(store: UserStore, o: Outgoing): NoticeAnswer {
    const now = this.host.now();
    const asked = mayNotify(store, now, o.must);
    const a: NoticeAnswer =
      o.quiet && (asked.say === "yes" || asked.say === "later")
        ? { say: "silent", why: { by: "late" } }
        : asked;
    if (a.say === "yes") return a;
    const { ask, about, opens, one } = o.more ?? {};
    const waits: Waits = {
      until: o.asks?.until ?? now + (one ? one.ttl * 1000 : HOLD_MS),
      integrity: o.integrity,
      ...(o.where ? { where: o.where } : {}),
      more: { ...(ask ? { ask } : {}), ...(opens ? { opens } : {}), ...(one ? { one } : {}) },
      ...(o.asks ? { asks: o.asks.step } : {}),
    };
    // A question may wait for days, and what it says is not worth saying so late.
    waits.until = Math.min(waits.until, now + Math.max(HOLD_MS, one ? one.ttl * 1000 : 0));
    noteMissed(
      store,
      {
        id: o.id ?? one?.id ?? randomUUID(),
        what: "notice",
        text: o.text,
        how: a.say,
        why: a.why,
        ...(about ? { about } : {}),
        ...(a.say === "later" ? { waits } : {}),
      },
      now,
    );
    return a;
  }

  /** To his devices, now. */
  private send(account: number, o: Outgoing, silent = false): unknown {
    const { host } = this;
    const { text, integrity, where } = o;
    const more: NoticeMore = { ...o.more, ...(silent ? { silent: true as const } : {}) };
    const { about, opens, own, one } = more;
    const event = {
      text,
      integrity,
      ...(opens ? { opens } : {}),
      ...(about ? { about } : {}),
      ...(own ? { own } : {}),
      ...(silent ? { silent: true } : {}),
    };
    if (one) return this.toOne(account, text, more, event);
    if (where !== "phone") host.emit(account, "notify", event);
    if (where === "desktop") return undefined;
    const extra = Object.keys(more).length ? more : undefined;
    return host.pushNotice?.(account, text, extra, where === "phone");
  }
  /** The phone, which goes with him, and one computer only when no phone took it (task 331). */
  private async toOne(account: number, text: string, more: NoticeMore, event: unknown) {
    const { host } = this;
    if (host.phones?.(account)) {
      const taken = await host.pushNotice?.(account, text, { ...more, again: true });
      if (taken) return true;
    }
    return host.emitToOne(account, "notify", event);
  }

  // ---------------------------------------------------------------- what waited

  /**
   * Lets go what no longer has to wait: what held it back ended, nobody knows any more, or its term passed. While
   * something says that no notice comes at all it goes on waiting, as it was told that it would.
   */
  async tick(accounts: Iterable<number>): Promise<void> {
    await Promise.all(
      [...accounts].map((account) =>
        this.release(account).catch((e) =>
          console.error(`notices of account ${account} that waited:`, e),
        ),
      ),
    );
  }
  async release(account: number): Promise<void> {
    const { host } = this;
    if (!host.hasStore(account) || this.letting.has(account)) return;
    this.letting.add(account);
    try {
      const store = host.store(account);
      const now = host.now();
      tidyIntention(store, now);
      if (tidyHabits(store, now)) this.host.emit(account, "requests", {});
      const held = heldOf(store);
      if (!held.length) return;
      const answered = held.filter((m) => !stillAsks(store, m));
      settle(store, idsOf(answered), now, "moot");
      const a = mayNotify(store, now);
      const free = a.say === "yes" || a.say === "silent";
      const late = (m: Held) => now >= m.waits.until;
      const due = held.filter(
        (m) => !answered.includes(m) && now >= (m.waits.next ?? 0) && (free || late(m)),
      );
      if (a.say === "no") return settle(store, idsOf(due), now, "no", a.why);
      const silent = (m: Held) => late(m) || a.say === "silent";
      for (const quiet of [false, true]) {
        const some = due.filter((m) => silent(m) === quiet);
        if (some.length) await this.together(account, store, some, quiet);
      }
    } finally {
      this.letting.delete(account);
    }
  }

  /** One goes as it was; several, in one that says how many they were and opens the list. */
  private async together(account: number, store: UserStore, held: Held[], silent: boolean) {
    const { host } = this;
    const ids = idsOf(held);
    // Before it goes: a server that stops halfway says it again after, and on the phone it takes the place of itself.
    tryAgain(store, ids, host.now(), host.now() + RETRY_MS);
    const o = held.length === 1 ? itself(held[0] as Held) : several(store, held);
    // Tried again from here, not by who sends it, nor counted as one that the hour left out.
    const more: NoticeMore = { ...o.more, id: ids[0] as string, again: true };
    const heard = !more.one && o.where !== "phone" && host.listening(account);
    const sent = await this.send(account, { ...o, more }, silent);
    // `pushNotice` says yes also with no phone to send it to.
    const phone = o.where !== "desktop" && host.phones?.(account) === true && sent === true;
    // With no sound, the list has it already.
    if (silent) settle(store, ids, host.now(), "silent");
    else if (heard || phone || (more.one && sent === true)) settle(store, ids, host.now(), "came");
  }

  start(accounts: () => number[], everyMs = 30_000): void {
    const tick = () => void this.tick(accounts());
    this.timer = setInterval(tick, everyMs);
    this.timer.unref();
    setTimeout(tick, 15_000).unref();
  }
  close(): void {
    if (this.timer) clearInterval(this.timer);
  }
}

/** Whether what it says is still so: that a question of its run waits for an answer. */
function stillAsks(store: UserStore, m: Held): boolean {
  const { asks } = m.waits;
  if (!asks || !m.about) return true;
  return runAsks(store, m.about.run, "shared").some(
    (a) => a.step === asks && a.questions.some((q) => !q.answered),
  );
}

const idsOf = (held: readonly Held[]) => held.map((m) => m.id);

const itself = (m: Held): Outgoing => ({
  text: m.waits.text ?? m.text,
  integrity: m.waits.integrity,
  ...(m.waits.where ? { where: m.waits.where } : {}),
  more: { ...m.waits.more, ...(m.about ? { about: m.about } : {}) },
});

function several(store: UserStore, held: Held[]): Outgoing {
  const words = WORDS[languageOf(store)];
  const n = held.length;
  // Said only when it was one alone, and only on a device of his own.
  const ids = new Set(held.map((m) => m.why?.id));
  const name = ids.size === 1 && situationNames(store).find((s) => ids.has(s.id))?.name;
  const where = held.every((m) => m.waits.where === held[0]?.waits.where)
    ? held[0]?.waits.where
    : undefined;
  return {
    text: words.several(n),
    integrity: "own",
    ...(where ? { where } : {}),
    more: {
      opens: "settings:notices",
      ...(name ? { own: words.during(n, name) } : {}),
      // Each was for one device alone.
      ...(held.every((m) => m.waits.more.one)
        ? { one: { id: held[0]?.id ?? "", ttl: MS_DAY / 1000 } }
        : {}),
    },
  };
}
