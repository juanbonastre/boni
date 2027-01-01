/**
 * The logs of the test calls that his phone keeps (docs/llamadas.md §13, D-186), for an assistant that looks at why one
 * went wrong: what Boni said, what was understood of each piece, with what, how long it took and how he says it went. The
 * phone gives all those it has each time, so what is deleted there goes here. The sound of one comes only when he sends
 * that one, and goes with its log. A week at most, and out of the daily copies (`LIVE`).
 */
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MS_DAY as DAY } from "@boni/calendar";
import { LIVE, type UserStore } from "@boni/store";

const KEY = `${LIVE}call-trials`;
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

/**
 * Where an account's sent sounds are, each a file of its own beside its store: in the store they would weigh in every
 * daily copy, which has only the files that a record names. Null: a server that keeps nothing on disk.
 */
export type SoundsDir = string | null;
const fileOf = (device: string, id: string) => `${device}_${id}.wav`;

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
/** What is kept from now on; a sound whose log is not there any more goes with it, however it was left. */
function keep(store: UserStore, sounds: SoundsDir, kept: Kept): void {
  const some = Object.entries(kept).filter(([, all]) => all.length);
  store.setSetting(KEY, some.length ? JSON.stringify(Object.fromEntries(some)) : null);
  dropLoose(sounds, kept);
}
function dropLoose(sounds: SoundsDir, kept: Kept): void {
  if (!sounds) return;
  const has = new Set(
    Object.entries(kept).flatMap(([device, all]) => all.map((t) => fileOf(device, t.id))),
  );
  for (const f of filesIn(sounds)) if (!has.has(f)) rmSync(join(sounds, f), { force: true });
}
/** None, where nothing was ever sent. */
function filesIn(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

/** All that this phone keeps now, in the place of what it had given. */
export function setTrials(
  store: UserStore,
  sounds: SoundsDir,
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
  keep(store, sounds, { ...keptOf(store), [device]: all.filter((t) => inTime(t, now)) });
  return "ok";
}

/** The sound of one whose log is here, as he sends it from his phone: a WAV, in base64. */
export function setTrialSound(
  store: UserStore,
  sounds: SoundsDir,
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
  if (!sounds || !keptOf(store)[device]?.some((t) => t.id === id && inTime(t, now))) return "gone";
  mkdirSync(sounds, { recursive: true, mode: 0o700 });
  // Whole or not at all; one left halfway goes with the next sweep.
  const at = join(sounds, fileOf(device, id));
  writeFileSync(`${at}.part`, wav, { mode: 0o600 });
  renameSync(`${at}.part`, at);
  return "ok";
}

/** Part of a sound he sent, with no head: its samples of 16 bits. Null: it is not here. */
export function trialSound(
  store: Pick<UserStore, "setting">,
  sounds: SoundsDir,
  id: string,
  from: number,
  length: number,
  now: number,
): { ms: number; from: number; rate: number; pcm_base64: string } | null {
  const of = Object.entries(keptOf(store)).find(([, all]) =>
    all.some((t) => t.id === id && inTime(t, now)),
  );
  if (!sounds || !of) return null;
  let pcm: Buffer;
  try {
    pcm = readFileSync(join(sounds, fileOf(of[0], id))).subarray(HEAD);
  } catch {
    return null;
  }
  const part = pcm.subarray(from * PER_MS, (from + length) * PER_MS);
  return {
    ms: Math.floor(pcm.length / PER_MS),
    from,
    rate: 16_000,
    pcm_base64: part.toString("base64"),
  };
}

/**
 * What is a week old goes, also of a phone that is heard of no more; and all of one with no session any more, which
 * may have left before it could say what was deleted on it. What is loose, too.
 */
export function sweepTrials(
  store: UserStore,
  sounds: SoundsDir,
  now: number,
  signedIn: (device: string) => boolean = () => true,
): void {
  const kept = keptOf(store);
  const left = Object.entries(kept).map(
    ([device, all]) => [device, signedIn(device) ? all.filter((t) => inTime(t, now)) : []] as const,
  );
  if (left.some(([device, all]) => all.length !== kept[device]?.length))
    keep(store, sounds, Object.fromEntries(left));
  else dropLoose(sounds, kept);
}

/** Those there are, of any phone of his, the newest first. */
export const trialsOf = (store: Pick<UserStore, "setting">, now: number): Trial[] =>
  Object.values(keptOf(store))
    .flat()
    .filter((t) => inTime(t, now))
    .sort((a, b) => b.began - a.began);
