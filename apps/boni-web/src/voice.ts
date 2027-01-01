import { create } from "zustand";
import { Cutter, pcm16, RATE } from "./core/voice.ts";
import { type Downloaded, host, type VoiceGot } from "./host.ts";

/**
 * Talking to Boni instead of typing (docs/conversacion.md §3.7, D-124): the microphone, open only while the person
 * dictates, and the words, which the device itself recognises (`host.voice`) and are written in the box he sends from.
 * The sound is never kept nor sent anywhere.
 */

/** With no voice for this long the microphone closes by itself; and so does it after this long in all. */
const SILENT_MS = 30_000;
const LONGEST_MS = 10 * 60_000;
/** A conversation goes on for as long as they talk, but not for ever: the microphone is open all of it. */
/** One that «Oye Boni» opened is as short as dictating: a television may have said it. */
const LONGEST_TALK_MS = 60 * 60_000;

export type VoicePhase =
  | "off"
  /** What it needs is not on this device yet: how big it is, and «Descargar». */
  | "offer"
  | "getting"
  /** Waiting for the microphone (or for the person to allow it). */
  | "opening"
  | "listening";
export type VoiceProblem =
  | Exclude<VoiceGot, "ready" | "cancelled">
  | "denied"
  | "no-microphone"
  | "silence";

interface VoiceState {
  phase: VoicePhase;
  /** The box it writes in: its conversation (null: the one not made yet). */
  place: string | null;
  problem: VoiceProblem | null;
  /** He talks with Boni (src/talk.ts), or wants to: if not, he dictates. */
  talk: boolean;
  /** The download's size, and how much of it is here. */
  bytes: number;
  percent: number;
  since: number;
  level: number;
  /** The boxes with something said and no words yet, the microphone open or not; and whether the recogniser failed. */
  owed: (string | null)[];
  failed: boolean;
}

const OFF = {
  phase: "off" as VoicePhase,
  place: null,
  problem: null,
  talk: false,
  bytes: 0,
  percent: 0,
  since: 0,
  level: 0,
};
export const useVoice = create<VoiceState>(() => ({ ...OFF, owed: [], failed: false }));
const set = useVoice.setState;
const get = useVoice.getState;

/** What the bar of this conversation is at: its microphone open, or closed with its last words still to come. */
export const dictationOf = (
  s: Pick<VoiceState, "phase" | "place" | "owed" | "failed">,
  place: string | null,
): "off" | "opening" | "listening" | "ending" => {
  if ((s.phase === "opening" || s.phase === "listening") && s.place === place) return s.phase;
  return s.owed.includes(place) && !s.failed ? "ending" : "off";
};
/** Something was said to this conversation and the recogniser failed: «Reintentar». */
export const wordsMissing = (s: Pick<VoiceState, "owed" | "failed">, place: string | null) =>
  s.failed && s.owed.includes(place);

/** Where the words go: `place` is the box's conversation when they come, which may have been made meanwhile. */
type Write = (place: string | null, said: string) => void;

/** Talking with Boni, over the same microphone (src/talk.ts). */
export interface Talk {
  /** Each moment heard; false: what is heard now is not for him to say (Boni is speaking), and is not kept. */
  heard(cutter: Cutter): boolean;
  /** What is being heard now is Boni's, or a noise under its voice: it is not kept when the microphone closes. */
  ignores(): boolean;
  /** Boni is thinking or speaking: his silence is no reason to close. */
  busy(): boolean;
  /** The microphone is closed, whoever closed it. */
  closed(): void;
}

/** The app's language, which is his (src/theme.ts). */
const langOf = () => (document.documentElement.lang === "en" ? "en" : "es");

/** What was said until it is asked for; it is given once. */
export type Before = () => Promise<Int16Array | null | undefined>;

/** The microphone's; another starts with its own, and what comes late to an earlier one finds it gone. */
interface Session {
  place: string | null;
  write: Write;
  cutter: Cutter;
  talk?: Talk;
  close?: () => void;
  /** «Oye Boni»: what the phone went on hearing until this microphone was open, which is heard first. */
  before?: Before;
  /** What this one hears while that is handed over. */
  meanwhile?: Float32Array[];
}
let session: Session | null = null;

/**
 * What was said and has no words yet, of any box, in the order it was said. It outlives the microphone and the screen:
 * only its words, «×» or the account leaving take it out, so a failure loses nothing.
 */
let said: { place: string | null; write: Write; pcm: Int16Array<ArrayBuffer> }[] = [];
let working = false;

const tellOwed = () => set({ owed: [...new Set(said.map((x) => x.place))] });
function keep(s: Session, piece: Float32Array | null) {
  if (!piece) return;
  said.push({ place: s.place, write: s.write, pcm: pcm16(piece) });
  tellOwed();
}

async function open(s: Session) {
  // After «Oye Boni» the phone listens until this one does (`handedOver`).
  if (!s.before) await host.voice?.microphone?.(true);
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });
  // It can be closed from here on, whatever the rest takes.
  let audio: AudioContext | null = null;
  s.close = () => {
    for (const t of stream.getTracks()) t.stop();
    void host.voice?.microphone?.(false);
    void audio?.close().catch(() => undefined);
  };
  // Stopped, or another conversation, while the microphone was being asked for.
  if (session !== s) return s.close();
  audio = new AudioContext({ sampleRate: RATE });
  await audio.audioWorklet.addModule(new URL("voice-tap.js", document.baseURI).href);
  const tap = new AudioWorkletNode(audio, "voice-tap");
  tap.port.onmessage = (e: MessageEvent<Float32Array>) => {
    if (session !== s) return;
    if (s.meanwhile) s.meanwhile.push(e.data);
    else if (get().phase === "listening") hear(s, e.data);
  };
  audio.createMediaStreamSource(stream).connect(tap);
  await audio.resume();
  // Unplugged, or taken away by the system: what was said until then stays.
  const track = stream.getAudioTracks()[0];
  if (track) track.onended = () => session === s && stopVoice();
}

/** The phone gives what it heard and lets its microphone go; this one goes on from there. */
async function handedOver(s: Session, before: Before) {
  s.meanwhile = [];
  const said = await before().catch(() => null);
  await host.voice?.microphone?.(true);
  // Closed meanwhile: the phone's is its own again.
  if (session !== s) return void host.voice?.microphone?.(false);
  set({ phase: "listening", since: Date.now() });
  const then = s.meanwhile;
  delete s.meanwhile;
  for (const x of [Float32Array.from(said ?? [], (v) => v / 32768), ...then])
    if (x.length && session === s) hear(s, x);
}

function hear(s: Session, x: Float32Array) {
  const pieces = s.cutter.push(x);
  if (s.talk?.heard(s.cutter) !== false) for (const piece of pieces) keep(s, piece);
  // Its end was heard in it (`stopVoice`).
  if (session !== s) return;
  set({ level: s.cutter.level });
  void work();
  const been = Date.now() - get().since;
  if (s.cutter.silentMs > SILENT_MS && !s.talk?.busy()) {
    const nothing = !s.cutter.heard;
    stopVoice();
    if (nothing) set({ problem: "silence" });
    // Nobody sees that it listens: put away, or behind something, since before it opened.
  } else if (
    been > (s.talk && !s.before ? LONGEST_TALK_MS : LONGEST_MS) ||
    (document.hidden && been > 2000)
  )
    stopVoice();
}

/** The words of what was said, in order. */
async function work() {
  if (working || get().failed) return;
  working = true;
  try {
    for (let first = said[0]; first; first = said[0]) {
      const words = await host.voice?.recognise(first.pcm, langOf());
      // Given up meanwhile.
      if (said[0] !== first) continue;
      said.shift();
      tellOwed();
      first.write(first.place, words ?? "");
    }
  } catch {
    if (!said.length) return;
    // The microphone goes too: more would only wait behind what failed.
    set({ failed: true });
    stopVoice();
  } finally {
    working = false;
  }
}

/** What was offered to be downloaded, in the order it comes. */
let wanted: Downloaded[] = [];

/**
 * The microphone's button: `write` gets the words of each piece ("", none), in order, for the box of `place`. With
 * `talk`, he talks with Boni, which needs its voice too.
 */
export async function startVoice(place: string | null, write: Write, talk?: Talk, before?: Before) {
  const voice = host.voice;
  if (!voice || (get().phase !== "off" && get().phase !== "offer")) return;
  const s: Session = {
    place,
    write,
    cutter: new Cutter(),
    ...(talk ? { talk } : {}),
    ...(before ? { before } : {}),
  };
  session = s;
  set({ ...OFF, place, phase: "opening", talk: !!talk });
  const needs = [voice, ...(talk && host.speech ? [host.speech] : [])];
  const at = await Promise.all(needs.map((n) => n.state())).catch(() => null);
  if (session !== s) return;
  if (!at?.every((x) => x.ready)) {
    session = null;
    talk?.closed();
    if (!at) return set({ phase: "off", problem: "error" });
    wanted = needs.filter((_, i) => !at[i]?.ready);
    const missing = at.filter((x) => !x.ready);
    const bytes = missing.reduce((sum, x) => sum + x.bytes, 0);
    const have = missing.reduce((sum, x) => sum + x.have, 0);
    return set({ phase: "offer", bytes, percent: percentOf(have, bytes) });
  }
  // Its words come sooner if it is ready when the first ones are said.
  voice.warm(langOf());
  if (talk) host.speech?.warm();
  // What failed before goes first.
  againVoice();
  try {
    await open(s);
    if (session !== s) return;
    if (s.before) await handedOver(s, s.before);
    else set({ phase: "listening", since: Date.now() });
  } catch (e) {
    // It may have failed before there was anything to close.
    if (s.close) s.close();
    else void host.voice?.microphone?.(false);
    if (session !== s) return;
    session = null;
    talk?.closed();
    const name = (e as Error)?.name;
    set({
      phase: "off",
      problem:
        name === "NotAllowedError"
          ? "denied"
          : name === "NotFoundError"
            ? "no-microphone"
            : "error",
    });
  }
}

/** Closes the microphone; the words of what was said last still come. */
export function stopVoice() {
  const s = session;
  if (!s) return;
  session = null;
  s.close?.();
  if (get().phase === "listening" && !s.talk?.ignores()) keep(s, s.cutter.end());
  set({ phase: "off", level: 0 });
  s.talk?.closed();
  void work();
}

/** What is being said ends here, without waiting for a rest; the microphone goes on. */
export function cutVoice() {
  const s = session;
  if (!s || get().phase !== "listening") return;
  keep(s, s.cutter.end());
  void work();
}

/** The box it writes in is no longer on the screen: the microphone closes, and the last words still reach the box. */
export function awayVoice() {
  stopVoice();
  // A download goes on; what the line said to the other box goes with it.
  if (get().phase !== "getting") set(OFF);
}
if (typeof document !== "undefined")
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && get().phase === "listening") stopVoice();
  });

/** The new conversation he was dictating to has been made: the microphone goes on, and the words go to it. */
export function madeVoice(place: string) {
  if (session && session.place === null) session.place = place;
  for (const x of said) x.place ??= place;
  if (get().phase !== "off" && get().place === null) set({ place });
  tellOwed();
}

/** What was said and could not be recognised, again. */
export function againVoice() {
  set({ failed: false });
  void work();
}

/** The account leaves: what was being said was its own, and nobody else's. */
export function forgetVoice() {
  said = [];
  stopVoice();
  said = [];
  if (get().phase === "off") set({ ...OFF, failed: false });
  tellOwed();
}

const percentOf = (have: number, bytes: number) =>
  bytes > 0 ? Math.min(100, Math.floor((have / bytes) * 100)) : 0;

/** The download that was asked for last, and which press it was for: one left with «×» may take a while to end. */
let bringing: Promise<unknown> = Promise.resolve();
let press = 0;

let coming: Downloaded | null = null;
/** One after another, and how much of all of it has come. */
async function bring(parts: Downloaded[], going: () => boolean, all: number): Promise<VoiceGot> {
  let before = 0;
  for (const part of parts) {
    if (!going()) return "cancelled";
    coming = part;
    let its = 0;
    const got = await part.get((have, bytes) => {
      its = bytes;
      if (going()) set({ percent: percentOf(before + have, all) });
    });
    if (got !== "ready") return got;
    before += its;
  }
  return "ready";
}

/** «Descargar»: what is missing comes to this device, once. The words of nothing are asked for: he presses it again. */
export async function getVoice() {
  if (!wanted.length || get().phase === "getting") return;
  const [parts, bytes] = [wanted, get().bytes];
  const mine = ++press;
  set({ phase: "getting", problem: null });
  await bringing;
  if (mine !== press) return;
  const download = bring(parts, () => mine === press, bytes).catch((): VoiceGot => "error");
  bringing = download;
  const got = await download;
  if (mine !== press) return;
  if (got === "ready" || got === "cancelled") return set(OFF);
  set({ phase: "offer", problem: got });
}

/**
 * The line's «×»: a download stops where it is, and goes on from there another day; what was said here and could not be
 * recognised is given up.
 */
export function leaveVoice(place: string | null) {
  if (wordsMissing(get(), place)) {
    said = said.filter((x) => x.place !== place);
    set({ problem: null });
    tellOwed();
    return againVoice();
  }
  if (get().phase === "getting") coming?.cancel();
  press++;
  set(OFF);
}
