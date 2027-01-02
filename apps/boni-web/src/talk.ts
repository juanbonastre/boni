import { create } from "zustand";
import { overMessage } from "./components/OverLimit.tsx";
import { type AskPending, textOf } from "./core/agent.ts";
import { isEcho, isHush, optionSaid, sentencesOf, turnRest, yesOrNo } from "./core/aloud.ts";
import { withSaid } from "./core/voice.ts";
import { host, type Sound } from "./host.ts";
import {
  answerAsk,
  answerInWords,
  type ChatEntry,
  draftOf,
  newConversation,
  sayInDraft,
  sendTurn,
  setDraftText,
  uploadsOf,
  used,
  useStore,
} from "./store.ts";
import { type Before, cutVoice, startVoice, type Talk, useVoice } from "./voice.ts";

/**
 * Talking with Boni (docs/conversacion.md §3.7, D-124): the microphone stays open, what he says is sent when he rests,
 * and the answer is said aloud by the device's own voice. It is the same conversation: what is heard goes through the
 * bar as his message, and what is said is what the screen shows. A confirmation is never said yes to: it is touched.
 */
interface TalkState {
  /** He is talking with Boni; and it speaks now. */
  on: boolean;
  speaking: boolean;
  /** Its voice failed: what it says is on the screen. */
  mute: boolean;
}
export const useTalk = create<TalkState>(() => ({ on: false, speaking: false, mute: false }));
const set = useTalk.setState;
const get = useTalk.getState;

/** So much voice over Boni's is him, and not a noise: it is quiet at once. */
const OVER_MS = 300;

/** What it is saying: its sentences, the sound's way out, and how to end it. */
interface Saying {
  sentences: string[];
  /** The last one that began. */
  at: number;
  out: AudioContext;
  end: () => void;
  /** Something was heard over it, and it waits to know what. */
  held: boolean;
}
let saying: Saying | null = null;
/** What it was saying when something was heard over it, until the words of that come: they may be its own. */
let over: string | null = null;
/** How often it heard itself: the microphone does on this device, and over its voice only a touch stops it. */
let echoes = 0;
const hearsItself = () => echoes >= 2;

/** The answers read already, or there before they began to talk. */
let read = new Set<string>();
/** Of each run, the texts read: a turn that goes on after a question comes with all of it again. */
let texts = new Map<string, readonly string[]>();
/** The messages it has seen on their way in this talk: only their answers are read, never those of an older turn. */
let followed = new Set<string>();

/** The last moment heard: Boni had the turn; what the microphone took is not his; he is speaking. */
let its = false;
let deaf = false;
let voiced = false;
/** What the bar has when he has only spoken: once he writes in it, or it was sent, it waits for him to send it. */
let spoken = "";
/** He has sent it, with words of it still to come. */
let hurry = false;
/** Words the question on the screen does not take: they are there to be seen until he says others. */
let refused = "";
const busy = () => saying !== null || useStore.getState().chatBusy;
const barText = () => draftOf(useStore.getState()).text;
/** Words of his that are not in the bar yet. */
const toCome = () => {
  const { owed, place } = useVoice.getState();
  return owed.includes(place);
};

const keyOf = (e: ChatEntry): string | null => {
  const r = e.result;
  if (e.error) return `${e.id}:${e.error}`;
  if (!r) return null;
  return [r.run, r.status, r.replies.length, r.pending?.id, r.error].join(":");
};
/** The question the conversation waits on, which what he says answers. */
function asking(): { entry: string; ask: AskPending } | null {
  const e = useStore.getState().chat.at(-1);
  const p = e?.result?.status === "waiting" ? e.result.pending : null;
  return e && p?.kind === "ask" ? { entry: e.id, ask: p } : null;
}

const listener: Talk = {
  heard(cutter) {
    const s = saying;
    const now = busy();
    // His turn begins, and his silence with it; not over words he had begun already.
    if (its && !now && (deaf || cutter.voicedMs === 0)) cutter.forget();
    its = now;
    deaf = !!s && !s.held && (hearsItself() || cutter.voicedMs < OVER_MS);
    voiced = !deaf && cutter.voicedMs >= OVER_MS;
    if (deaf) return false;
    if (s) {
      // Quiet while it is known whose voice it is (`heardWords`).
      if (!s.held) {
        s.held = true;
        over = s.sentences.slice(0, s.at + 1).join(" ");
        void s.out.suspend().catch(() => undefined);
      }
      return true;
    }
    if (toCome() || useVoice.getState().failed) return true;
    if (hurry) sendSaid();
    else if (cutter.voicedMs === 0 && spoken && barText() === spoken)
      if (cutter.silentMs >= turnRest(spoken)) sendSaid();
    return true;
  },
  ignores: () => deaf,
  busy,
  closed() {
    hush();
    set({ on: false });
  },
};

/** The words of what he said (""; it was none), into the bar; or what they were said over goes on. */
function heardWords(words: string) {
  const told = over;
  over = null;
  if (told !== null) {
    const quiet = isHush(words);
    const echo = !quiet && isEcho(words, told);
    // A word or two may have been his, the same ones: he says them again when it ends.
    if (echo) echoes += words.trim().split(/\s+/).length > 3 ? 2 : 1;
    if (echo || !words.trim()) {
      const s = saying;
      if (s) s.held = false;
      return void s?.out.resume().catch(() => undefined);
    }
    hush();
    if (quiet) return;
  }
  if (!withSaid("", words)) return;
  const before = barText();
  const text = withSaid(before === refused ? "" : before, words);
  refused = "";
  // What he had written there himself, he sends himself.
  if (!before || before === spoken || before !== text.slice(0, before.length)) spoken = text;
  setDraftText(text);
}

/** «Hablar»: the microphone opens, or what they need is offered. */
export function startTalk(place: string | null, before?: Before) {
  const { phase } = useVoice.getState();
  if (!host.voice || !host.speech || (phase !== "off" && phase !== "offer")) return;
  const { chat, settings } = useStore.getState();
  read = new Set(chat.flatMap((e) => keyOf(e) ?? []));
  followed = new Set(chat.map((e) => e.id));
  texts = new Map();
  its = deaf = voiced = hurry = false;
  spoken = refused = "";
  over = null;
  echoes = 0;
  set({ on: true, mute: false });
  void startVoice(
    place,
    (to, words) => {
      const now = useStore.getState();
      // Signed out while the last words came: they are nobody else's.
      if (now.settings.user !== settings.user) return;
      if (now.conversationId === to) heardWords(words);
      else if (words) sayInDraft(to, words);
    },
    listener,
    before,
  );
}

/**
 * «Oye Boni» was heard just now: they talk, from what he said right after it, once the conversation is there. It is a new
 * one: whoever said it, it answers nothing that another waits for.
 */
export async function woken() {
  if (!host.wake) return;
  const here = () => useStore.getState().conversations !== null;
  for (let i = 0; i < 30 && !here(); i++) await new Promise((ok) => setTimeout(ok, 100));
  const { wake } = host;
  if (get().on || !(await wake.waits())) return;
  used("voice.wake");
  newConversation();
  startTalk(useStore.getState().conversationId, () => wake.take());
}

// What goes while they talk, by voice or by hand, is what is answered aloud.
useStore.subscribe((s, prev) => {
  if (!get().on || s.chat === prev.chat) return;
  for (const e of s.chat.slice(-8))
    if (!e.result && !e.error) for (const id of [e.id, e.sent]) if (id) followed.add(id);
});

/** `Enter`, or the send button: what he has said goes now, with what he is saying. */
export function sendNow() {
  if (!deaf) cutVoice();
  hurry = true;
  if (!toCome()) sendSaid();
}

/** What the bar has goes: to the question Boni asked, when it answers it, or as a message. */
function sendSaid() {
  hurry = false;
  const s = useStore.getState();
  const text = barText().trim();
  // Kept there, and he sees why: it is too long, or a file is still going up.
  if (!text || overMessage(text) || uploadsOf(s).some((u) => u.state === "uploading")) return;
  spoken = "";
  setDraftText("");
  const q = asking();
  if (q && !s.chatBusy) return void answer(q.entry, q.ask, text);
  void sendTurn(text);
}

/** What he says to a question; what it does not take stays in the bar, and Boni says what it needs. */
async function answer(entry: string, ask: AskPending, text: string) {
  const { t, settings } = useStore.getState();
  const which =
    ask.control === "choice"
      ? optionSaid(
          text,
          ask.options.map((o) => textOf(o)),
        )
      : -1;
  const yes = ask.control === "yesno" ? yesOrNo(text) : null;
  if (which >= 0) await answerAsk(entry, { choice: which });
  else if (yes !== null) await answerAsk(entry, { yes });
  else if (ask.control === "text") await answerAsk(entry, { text });
  else if (ask.control === "yesno" || ask.control === "rehearsal" || ask.closed) {
    refused = text;
    setDraftText(text);
    const what = ask.control === "yesno" ? "talk.yesOrNo" : "talk.onScreen";
    if (!get().mute) void say([t(what)], settings.language);
    return;
  } else await answerInWords(entry, text);
  // It did not arrive, and the question is still there: so are his words.
  const e = useStore.getState().chat.find((x) => x.id === entry);
  if (e?.error && e.result?.pending?.id === ask.id && !barText()) setDraftText(text);
}

/** An answer has come and is on the screen: `shown`, what it shows, is said, unless he is talking. */
export function sayAnswer(entry: ChatEntry, shown: () => string[]) {
  const key = keyOf(entry);
  if (!get().on || !key) return;
  const run = entry.result?.run ?? entry.id;
  if (read.has(key)) {
    // A question from before: what it shows is not read again with what follows it.
    if (entry.result?.pending && !texts.has(run)) texts.set(run, shown());
    return;
  }
  read.add(key);
  if (!followed.has(entry.id) && !(entry.sent && followed.has(entry.sent))) return;
  const now = shown();
  const before = texts.get(run) ?? [];
  texts.set(run, now);
  let same = 0;
  while (same < before.length && before[same] === now[same]) same++;
  const { settings, t } = useStore.getState();
  const talking = voiced || toCome() || (spoken !== "" && barText() === spoken);
  const sentences = talking ? [] : sentencesOf(now.slice(same), settings.language, t("talk.more"));
  if (sentences.length && !get().mute) void say(sentences, settings.language);
}

/** Quiet, now. */
export function hush() {
  saying?.end();
}

async function say(sentences: string[], lang: "es" | "en") {
  hush();
  const speech = host.speech;
  if (!speech) return;
  const out = new AudioContext();
  let stop: () => void = () => undefined;
  const stopped = new Promise<null>((ok) => {
    stop = () => ok(null);
  });
  const s: Saying = {
    sentences,
    at: 0,
    out,
    held: false,
    end() {
      if (saying !== s) return;
      saying = null;
      stop();
      void out.close().catch(() => undefined);
      set({ speaking: false });
    },
  };
  saying = s;
  set({ speaking: true });
  // Each is made ready while the one before is said; one that fails is told when its turn comes.
  const make = (i: number) => {
    const text = sentences[i];
    const made = text ? speech.speak(text, lang) : null;
    made?.catch(() => undefined);
    return made;
  };
  try {
    let next = make(0);
    for (let i = 0; next; i++) {
      const sound: Sound | null = await Promise.race([next, stopped]);
      if (!sound) return;
      s.at = i;
      next = make(i + 1);
      if (!(await Promise.race([play(out, sound), stopped]))) return;
    }
  } catch {
    if (saying === s) set({ mute: true });
  } finally {
    s.end();
  }
}

function play(out: AudioContext, { pcm, rate }: Sound): Promise<true> {
  const buffer = out.createBuffer(1, Math.max(1, pcm.length), rate);
  buffer.getChannelData(0).set(Float32Array.from(pcm, (v) => v / 32768));
  const from = out.createBufferSource();
  from.buffer = buffer;
  from.connect(out.destination);
  return new Promise((ok) => {
    from.onended = () => ok(true);
    from.start();
  });
}
