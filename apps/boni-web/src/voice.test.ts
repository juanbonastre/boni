/** The microphone of a dictation (D-124): when it closes, where the words go, and a download that is left. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SpeechHost, VoiceGot, VoiceHost } from "./host.ts";

const host: { voice: VoiceHost; speech?: SpeechHost } = vi.hoisted(() => ({ voice: {} as never }));
vi.mock("./host.ts", () => ({ host }));

const settle = () => vi.advanceTimersByTimeAsync(1);
let stopped: number;
let hear: (x: Float32Array) => void;
let module: () => Promise<void>;
let recognise: (pcm: ArrayBufferView, lang?: string) => Promise<string>;
let voice: typeof import("./voice.ts");
const written: [string | null, string][] = [];
const write = (place: string | null, said: string) => void written.push([place, said]);
/** So many seconds of a sound, half a second at a time, the clock with it. */
function sound(seconds: number, loud: number) {
  for (let s = 0; s < seconds && voice.useVoice.getState().phase === "listening"; s += 0.5) {
    vi.setSystemTime(Date.now() + 500);
    hear(Float32Array.from({ length: 8000 }, (_, i) => loud * Math.sin(i / 8)));
  }
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  written.length = 0;
  host.speech = undefined;
  stopped = 0;
  module = async () => undefined;
  recognise = async () => "Compra pan.";
  host.voice = {
    state: async () => ({ ready: true, bytes: 10, have: 10 }),
    get: async () => "ready",
    cancel: () => undefined,
    warm: () => undefined,
    recognise: (pcm: ArrayBufferView, lang?: string) => recognise(pcm, lang),
  } as unknown as VoiceHost;
  const track = { stop: () => stopped++, onended: null };
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: async () => ({ getTracks: () => [track], getAudioTracks: () => [track] }),
    },
  });
  vi.stubGlobal("document", {
    baseURI: "file:///",
    hidden: false,
    addEventListener: () => {},
    documentElement: { lang: "en" },
  });
  vi.stubGlobal(
    "AudioContext",
    class {
      audioWorklet = { addModule: () => module() };
      createMediaStreamSource = () => ({ connect: () => undefined });
      resume = async () => undefined;
      close = async () => undefined;
    },
  );
  vi.stubGlobal(
    "AudioWorkletNode",
    class {
      port = {
        set onmessage(f: (e: { data: Float32Array }) => void) {
          hear = (data) => f({ data });
        },
      };
    },
  );
  voice = await import("./voice.ts");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const listen = async (place: string | null) => {
  void voice.startVoice(place, write);
  await settle();
  expect(voice.useVoice.getState().phase).toBe("listening");
};

it("D-124 · with no voice for 30 seconds the microphone closes, and says that nothing was heard", async () => {
  await listen("k_1");
  sound(29, 0);
  expect(stopped).toBe(0);
  sound(2, 0);
  expect(stopped).toBe(1);
  expect(voice.useVoice.getState()).toMatchObject({ phase: "off", problem: "silence" });
});

it("D-124 · it closes after ten minutes, however much is said, and what was said last is written", async () => {
  await listen("k_1");
  for (let s = 0; s < 597; s += 3) {
    sound(2, 0.3);
    sound(1, 0);
  }
  expect(stopped).toBe(0);
  sound(6, 0.3);
  expect(stopped).toBe(1);
  await settle();
  // One for each time he rested, and the one it closed on.
  expect(written).toHaveLength(200);
  expect(voice.dictationOf(voice.useVoice.getState(), "k_1")).toBe("off");
});

it("D-124 · stopped while it still opens, it closes: the button never says «off» over an open microphone", async () => {
  module = () => new Promise(() => undefined);
  void voice.startVoice("k_1", write);
  await settle();
  expect(voice.useVoice.getState().phase).toBe("opening");
  voice.stopVoice();
  expect(stopped).toBe(1);
});

it("what is said while the conversation is being made goes to it, and the microphone goes on", async () => {
  const answers: ((said: string) => void)[] = [];
  recognise = () => new Promise((ok) => answers.push(ok));
  await listen(null);
  sound(1, 0.3);
  sound(1, 0);
  expect(answers).toHaveLength(1);
  voice.madeVoice("k_9");
  expect(voice.useVoice.getState()).toMatchObject({ phase: "listening", place: "k_9" });
  answers[0]?.("Compra pan.");
  await settle();
  expect(written).toEqual([["k_9", "Compra pan."]]);
  expect(stopped).toBe(0);
});

it("the last words of one conversation don't keep another from dictating; each has its own", async () => {
  const answers: ((said: string) => void)[] = [];
  recognise = () => new Promise((ok) => answers.push(ok));
  await listen("k_1");
  sound(1, 0.3);
  voice.awayVoice();
  expect(voice.dictationOf(voice.useVoice.getState(), "k_1")).toBe("ending");
  await listen("k_2");
  sound(1, 0.3);
  voice.stopVoice();
  answers[0]?.("Uno");
  await settle();
  answers[1]?.("Dos");
  await settle();
  expect(written).toEqual([
    ["k_1", "Uno"],
    ["k_2", "Dos"],
  ]);
});

it("D-124 · the app is told the person's language as the microphone opens, and with each piece", async () => {
  const told: unknown[] = [];
  if (host.voice) host.voice.warm = (lang) => void told.push(lang);
  recognise = async (_pcm, lang) => {
    told.push(lang);
    return "Yes.";
  };
  await listen("k_1");
  sound(1, 0.3);
  voice.stopVoice();
  await settle();
  expect(told).toEqual(["en", "en"]);
});

it("D-124 · once the account leaves, nothing it said is kept or written", async () => {
  recognise = async () => {
    throw new Error("ended");
  };
  await listen("k_1");
  sound(1, 0.3);
  voice.stopVoice();
  await settle();
  expect(voice.wordsMissing(voice.useVoice.getState(), "k_1")).toBe(true);
  voice.forgetVoice();
  recognise = async () => "Compra pan.";
  voice.againVoice();
  await settle();
  expect(written).toEqual([]);
});

it("D-124 · talking with Boni, its turn is no silence of his, and an hour is the most", async () => {
  let busy = true;
  let closed = 0;
  const talk = {
    heard: () => true,
    ignores: () => false,
    busy: () => busy,
    closed: () => closed++,
  };
  void voice.startVoice("k_1", write, talk);
  await settle();
  sound(50, 0);
  expect(stopped).toBe(0);
  busy = false;
  sound(1, 0);
  expect([stopped, closed]).toEqual([1, 1]);
  busy = true;
  void voice.startVoice("k_1", write, talk);
  await settle();
  sound(3599, 0);
  expect(stopped).toBe(1);
  sound(2, 0);
  expect([stopped, closed]).toEqual([2, 2]);
});

it("the recogniser and the voice come as one download, and only what is missing", async () => {
  const seen: number[] = [];
  const part = (bytes: number, ready = false) => ({
    ...host.voice,
    state: async () => ({ ready, bytes, have: 0 }),
    get: async (progress: (have: number, bytes: number) => void) => {
      progress(bytes / 2, bytes);
      seen.push(voice.useVoice.getState().percent);
      progress(bytes, bytes);
      return "ready" as const;
    },
  });
  const talk = {
    heard: () => true,
    ignores: () => false,
    busy: () => false,
    closed: () => undefined,
  };
  host.voice = part(300);
  host.speech = { ...part(100), speak: async () => ({ pcm: new Int16Array(0), rate: 1 }) };
  await voice.startVoice("k_1", write, talk);
  expect(voice.useVoice.getState()).toMatchObject({ phase: "offer", bytes: 400, talk: true });
  await voice.getVoice();
  expect(seen).toEqual([37, 87]);
  expect(voice.useVoice.getState().phase).toBe("off");
  host.voice = part(300, true);
  await voice.startVoice("k_1", write, talk);
  expect(voice.useVoice.getState().bytes).toBe(100);
});

it("a download left and asked for again waits for the first to stop; left while it waits, it never starts", async () => {
  const ends: ((got: VoiceGot) => void)[] = [];
  host.voice.get = () => new Promise((ok) => ends.push(ok));
  host.voice.state = async () => ({ ready: false, bytes: 10, have: 0 });
  await voice.startVoice(null, write);
  void voice.getVoice();
  await settle();
  voice.leaveVoice(null);
  void voice.getVoice();
  await settle();
  expect(ends).toHaveLength(1);
  ends[0]?.("cancelled");
  await settle();
  expect(ends).toHaveLength(2);
  expect(voice.useVoice.getState().phase).toBe("getting");
  voice.leaveVoice(null);
  void voice.getVoice();
  await settle();
  voice.leaveVoice(null);
  ends[1]?.("cancelled");
  await settle();
  expect(ends).toHaveLength(2);
});

it("D-124 · after «Oye Boni» the phone hears until this microphone does: nothing is lost between them, and it is short", async () => {
  const told: string[] = [];
  host.voice.microphone = async (open) => told.push(String(open));
  const heard: number[] = [];
  recognise = async (pcm) => {
    heard.push(pcm.byteLength / 2);
    return "Compra pan.";
  };
  let give: (said: Int16Array) => void = () => undefined;
  const loud = (length: number) => Float32Array.from({ length }, (_, i) => 0.3 * Math.sin(i / 8));
  void voice.startVoice("k_1", write, undefined, () => {
    told.push("take");
    return new Promise((ok) => {
      give = ok;
    });
  });
  await settle();
  // The phone's is still on its way: what is said meanwhile goes after it.
  expect(told).toEqual(["take"]);
  hear(loud(8000));
  give(Int16Array.from(loud(16_000), (v) => v * 32767));
  await settle();
  expect(told).toEqual(["take", "true"]);
  sound(2, 0);
  await settle();
  expect(written).toEqual([["k_1", "Compra pan."]]);
  expect(heard[0]).toBeGreaterThanOrEqual(24_000);
  for (let s = 0; s < 610; s += 3) {
    sound(2, 0.3);
    sound(1, 0);
  }
  expect(voice.useVoice.getState().phase).toBe("off");
  expect(told).toEqual(["take", "true", "false"]);
});

it("D-124 · closed while the phone hands over what it heard, the phone has its microphone again", async () => {
  const told: boolean[] = [];
  host.voice.microphone = async (open) => told.push(open);
  let give: (said: null) => void = () => undefined;
  void voice.startVoice("k_1", write, undefined, () => new Promise((ok) => (give = ok)));
  await settle();
  voice.stopVoice();
  give(null);
  await settle();
  expect(voice.useVoice.getState().phase).toBe("off");
  expect(told.at(-1)).toBe(false);
});

it("D-124 · refused the microphone, the phone gets it back", async () => {
  const told: boolean[] = [];
  host.voice.microphone = async (open) => told.push(open);
  navigator.mediaDevices.getUserMedia = async () => {
    throw new DOMException("no", "NotAllowedError");
  };
  await voice.startVoice("k_1", write);
  expect(voice.useVoice.getState().problem).toBe("denied");
  expect(told).toEqual([true, false]);
});
