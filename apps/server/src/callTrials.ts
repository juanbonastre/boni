/**
 * The logs of the test calls that his phone keeps (docs/llamadas.md §13, D-186), for an assistant that looks at why one
 * went wrong: what Boni said, what was understood of each piece, with what, how long it took and how he says it went. The
 * phone gives all those it has each time, so what is deleted there goes here. The sound of one comes only when he sends
 * that one, and goes with its log. A week at most, and out of the daily copies (`LIVE`).
 */
import { MS_DAY as DAY } from "@boni/calendar";
import { LIVE, type UserStore } from "@boni/store";

const KEY = `${LIVE}call-trials`;
/** Whose sound is here, each a phone's id and the call's. */
const SENT = `${LIVE}call-trials-sent`;
const soundKey = (of: string) => `${LIVE}call-trial-sound:${of}`;
/** A WAV's head, and its one channel of 16 bits at 16,000 a second: how many bytes a ms is. */
const HEAD = 44;
const PER_MS = 32;
export const TRIAL_LIMITS = {
  trials: 20,
  letters: 40_000,
  keptMs: 7 * DAY,
  /** The longest sound a phone keeps, three minutes. */
  soundBytes: HEAD + 180_000 * PER_MS,
  /** What is given of it at once. */
  partMs: 20_000,
} as const;
/** A phone's clock may be ahead of this one. */
const SKEW_MS = DAY;
const ID = /^[A-Za-z0-9-]{1,80}$/;

type Trial = { id: string; began: number } & Record<string, unknown>;
type Kept = Record<string, Trial[]>;

const inTime = (t: Trial, now: number) => now - t.began < TRIAL_LIMITS.keptMs;

function keptOf(store: Pick<UserStore, "setting">): Kept {
  try {
    return JSON.parse(store.setting(KEY) ?? "{}") as Kept;
  } catch {
    return {};
  }
}
const sentOf = (store: Pick<UserStore, "setting">): string[] =>
  JSON.parse(store.setting(SENT) ?? "[]") as string[];
const setSent = (store: UserStore, all: string[]) =>
  store.setSetting(SENT, all.length ? JSON.stringify(all) : null);

/** What is kept from now on; a sound whose log is not there any more goes with it. */
function keep(store: UserStore, kept: Kept): void {
  const some = Object.entries(kept).filter(([, all]) => all.length);
  const has = new Set(some.flatMap(([device, all]) => all.map((t) => `${device}/${t.id}`)));
  const sent = sentOf(store);
  for (const of of sent) if (!has.has(of)) store.setSetting(soundKey(of), null);
  if (sent.some((of) => !has.has(of)))
    setSent(
      store,
      sent.filter((of) => has.has(of)),
    );
  store.setSetting(KEY, some.length ? JSON.stringify(Object.fromEntries(some)) : null);
}

/** All that this phone keeps now, in the place of what it had given. */
export function setTrials(
  store: UserStore,
  device: string,
  body: unknown,
  now: number,
): "ok" | "bad" {
  const all = (body as { trials?: unknown } | null)?.trials;
  if (!Array.isArray(all) || all.length > TRIAL_LIMITS.trials) return "bad";
  const fine = (t: unknown): t is Trial => {
    if (!t || typeof t !== "object" || Array.isArray(t)) return false;
    const { id, began } = t as Record<string, unknown>;
    return (
      typeof id === "string" &&
      ID.test(id) &&
      Number.isSafeInteger(began) &&
      (began as number) <= now + SKEW_MS &&
      JSON.stringify(t).length <= TRIAL_LIMITS.letters
    );
  };
  if (!all.every(fine)) return "bad";
  keep(store, { ...keptOf(store), [device]: all.filter((t) => inTime(t, now)) });
  return "ok";
}

/** The sound of one whose log is here, as he sends it from his phone: a WAV, in base64. */
export function setTrialSound(
  store: UserStore,
  device: string,
  id: string,
  body: unknown,
  now: number,
): "ok" | "bad" | "gone" {
  const text = (body as { sound?: unknown } | null)?.sound;
  if (typeof text !== "string" || text.length > Math.ceil(TRIAL_LIMITS.soundBytes / 3) * 4)
    return "bad";
  const wav = Buffer.from(text, "base64");
  if (wav.length < HEAD || wav.toString("latin1", 0, 4) !== "RIFF") return "bad";
  if (wav.toString("base64") !== text) return "bad";
  if (!keptOf(store)[device]?.some((t) => t.id === id && inTime(t, now))) return "gone";
  const of = `${device}/${id}`;
  store.setSetting(soundKey(of), text);
  setSent(store, [...new Set([...sentOf(store), of])]);
  return "ok";
}

/** Part of a sound he sent, with no head: its samples of 16 bits. Null: it is not here. */
export function trialSound(
  store: Pick<UserStore, "setting">,
  id: string,
  from: number,
  length: number,
  now: number,
): { ms: number; from: number; rate: number; pcm_base64: string } | null {
  if (!trialsOf(store, now).some((t) => t.id === id)) return null;
  const of = sentOf(store).find((o) => o.endsWith(`/${id}`));
  const text = of && store.setting(soundKey(of));
  if (!text) return null;
  const pcm = Buffer.from(text, "base64").subarray(HEAD);
  const part = pcm.subarray(from * PER_MS, (from + length) * PER_MS);
  return {
    ms: Math.floor(pcm.length / PER_MS),
    from,
    rate: 16_000,
    pcm_base64: part.toString("base64"),
  };
}

/** What is a week old goes, also of a phone that is heard of no more. */
export function sweepTrials(store: UserStore, now: number): void {
  const kept = keptOf(store);
  const old = Object.values(kept).some((all) => all.some((t) => !inTime(t, now)));
  if (!old) return;
  for (const d of Object.keys(kept)) kept[d] = (kept[d] ?? []).filter((t) => inTime(t, now));
  keep(store, kept);
}

/** Those there are, of any phone of his, the newest first. */
export const trialsOf = (store: Pick<UserStore, "setting">, now: number): Trial[] =>
  Object.values(keptOf(store))
    .flat()
    .filter((t) => inTime(t, now))
    .sort((a, b) => b.began - a.began);
