/**
 * Talking with Boni (docs/conversacion.md §3.7): when what he says goes and where, and what is read aloud, over a
 * conversation and a microphone that each test moves by hand.
 */
import { beforeEach, expect, it, vi } from "vitest";
import type { StoreApi, UseBoundStore } from "zustand";
import type { Talk } from "./voice.ts";

type Bag = UseBoundStore<StoreApi<Record<string, unknown>>>;
const world = vi.hoisted(() => ({
  store: null as never as Bag,
  voice: null as never as Bag,
  write: (_place: string | null, _said: string) => {},
  talk: null as never as Talk,
  sent: [] as unknown[],
  aloud: [] as string[],
  after: null as Int16Array | null,
  used: [] as string[],
  started: [] as unknown[],
}));
vi.mock("./host.ts", () => ({
  host: {
    voice: {},
    wake: { waits: async () => world.after !== null, take: async () => world.after },
    speech: {
      speak: async (text: string) => {
        world.aloud.push(text);
        return { pcm: new Int16Array(8), rate: 8000 };
      },
    },
  },
}));
vi.mock("./store.ts", async () => {
  const { create } = await import("zustand");
  world.store = create<Record<string, unknown>>(() => ({}));
  const sent =
    (kind: string) =>
    async (...a: unknown[]) =>
      void world.sent.push([kind, ...a]);
  return {
    useStore: world.store,
    used: (part: string) => world.used.push(part),
    draftOf: (s: { bar: string }) => ({ text: s.bar }),
    newConversation: () => world.store.setState({ conversationId: null }),
    setDraftText: (bar: string) => world.store.setState({ bar }),
    uploadsOf: (s: { uploads: unknown[] }) => s.uploads,
    sendTurn: sent("message"),
    answerAsk: sent("answer"),
    answerInWords: sent("words"),
    sayInDraft: sent("elsewhere"),
  };
});
vi.mock("./voice.ts", async () => {
  const { create } = await import("zustand");
  world.voice = create<Record<string, unknown>>(() => ({}));
  return {
    useVoice: world.voice,
    cutVoice: () => undefined,
    startVoice(
      place: unknown,
      write: typeof world.write,
      talk: Talk,
      before?: () => Promise<unknown>,
    ) {
      world.started.push([place, before?.() ?? null]);
      Object.assign(world, { write, talk });
    },
  };
});
/** The sounds that play, each until the test ends it. */
let playing: { onended?: () => void }[] = [];
vi.stubGlobal(
  "AudioContext",
  class {
    createBuffer = () => ({ getChannelData: () => ({ set: () => undefined }) });
    createBufferSource = () => {
      const s = { connect: () => undefined, start: () => playing.push(s), onended: undefined };
      return s;
    };
    suspend = async () => undefined;
    resume = async () => undefined;
    close = async () => undefined;
  },
);
const { hush, sayAnswer, startTalk, useTalk, woken } = await import("./talk.ts");

const settle = () => new Promise((ok) => setTimeout(ok, 0));
const bar = () => (world.store.getState() as { bar: string }).bar;
/** A moment heard: so much voice in it, and so long since the last. */
const hear = (voicedMs: number, silentMs: number) =>
  world.talk.heard({ voicedMs, silentMs, forget: () => undefined } as never);
const say = (words: string) => world.write("k_1", words);
const text = (t: string) => ({ component: "text", data: { template: t } });
const turn = (id: string, replies: string[], more: Record<string, unknown> = {}) => ({
  id,
  request: "…",
  error: null,
  result: { run: `run_${id}`, status: "done", replies: replies.map(text), pending: null, ...more },
});
const ask = (control: string, options: string[] = [], more = {}) => ({
  status: "waiting",
  pending: {
    kind: "ask",
    id: "p_1",
    control,
    options: options.map((value) => ({ t: "v", value, integrity: "user", sensitivity: "" })),
    ...more,
  },
});
const chat = (...entries: unknown[]) => world.store.setState({ chat: entries });
/** The answer to `id` comes: its message was seen on its way. */
const answered = (entry: ReturnType<typeof turn>) => {
  chat({ ...entry, result: null });
  chat(entry);
};

beforeEach(() => {
  hush();
  world.sent.length = world.aloud.length = 0;
  playing = [];
  world.voice.setState({ phase: "off", place: "k_1", owed: [], failed: false });
  world.store.setState({
    chat: [],
    bar: "",
    uploads: [],
    chatBusy: false,
    conversationId: "k_1",
    conversations: [],
    settings: { user: "ejemplo", language: "es" },
    t: (k: string) => k,
  });
  startTalk("k_1");
});

it("what he said goes when he rests, and later when the phrase hangs", () => {
  say("Compra pan y");
  hear(0, 1500);
  expect(world.sent).toEqual([]);
  say("leche.");
  hear(0, 1200);
  expect(world.sent).toEqual([]);
  hear(0, 1400);
  expect(world.sent).toEqual([["message", "Compra pan y leche."]]);
  expect(bar()).toBe("");
});

it("what he writes or corrects by hand waits for him, however long he is silent", () => {
  world.store.setState({ bar: "H" });
  hear(0, 9000);
  say("Hola");
  world.store.setState({ bar: "Hola, Boni" });
  hear(0, 9000);
  expect(world.sent).toEqual([]);
});

it("with a file going up it waits, and nothing is lost", () => {
  world.store.setState({ uploads: [{ state: "uploading" }] });
  say("Mira esto");
  hear(0, 5000);
  expect(bar()).toBe("Mira esto");
  world.store.setState({ uploads: [] });
  hear(0, 5000);
  expect(world.sent).toEqual([["message", "Mira esto"]]);
});

it("a question takes an option, a yes or his words; what it does not take stays, and he says what it needs", async () => {
  const says = async (control: string, words: string, options: string[] = [], more = {}) => {
    world.sent.length = 0;
    chat(turn("e_1", [], ask(control, options, more)));
    say(words);
    hear(0, 5000);
    await settle();
    return world.sent[0];
  };
  expect(await says("choice", "La segunda", ["Casa", "Trabajo"])).toEqual([
    "answer",
    "e_1",
    { choice: 1 },
  ]);
  expect(await says("choice", "En el monte", ["Casa"])).toEqual(["words", "e_1", "En el monte"]);
  expect(await says("yesno", "Sí.")).toEqual(["answer", "e_1", { yes: true }]);
  expect(await says("yesno", "Sí, pero mañana")).toBeUndefined();
  expect(bar()).toBe("Sí, pero mañana");
  expect(world.aloud).toEqual(["talk.yesOrNo"]);
  hush();
  // The next words take the place of those.
  say("No");
  hear(0, 5000);
  expect(world.sent).toEqual([["answer", "e_1", { yes: false }]]);
});

it("D-124 · a rehearsal and a confirmation are never answered by voice", async () => {
  chat(turn("e_1", [], ask("rehearsal")));
  say("Guardar");
  hear(0, 5000);
  expect(world.sent).toEqual([]);
  hush();
  chat(turn("e_1", [], { status: "waiting", pending: { kind: "confirm", id: "p_2" } }));
  world.store.setState({ bar: "" });
  say("Sí");
  hear(0, 5000);
  // A message of its own, which confirms nothing.
  expect(world.sent).toEqual([["message", "Sí"]]);
});

it("an answer that did not arrive leaves his words in the bar, and does not send them again by itself", async () => {
  chat(turn("e_1", [], ask("choice", ["Casa"])));
  say("Casa");
  hear(0, 5000);
  chat({ ...turn("e_1", [], ask("choice", ["Casa"])), error: "Sin conexión" });
  await settle();
  expect(bar()).toBe("Casa");
  hear(0, 5000);
  expect(world.sent).toHaveLength(1);
});

it("what he said before the question came is no answer to it, and the question is read", async () => {
  // It waited its turn, and the queue left it in the bar.
  say("Vale");
  hear(0, 5000);
  world.sent.length = 0;
  world.store.setState({ bar: "Vale" });
  const entry = turn("e_1", [], ask("yesno"));
  answered(entry);
  sayAnswer(entry as never, () => ["¿La borro?"]);
  await settle();
  expect(world.aloud).toEqual(["¿La borro?"]);
  hush();
  hear(0, 9000);
  expect(world.sent).toEqual([]);
});

it("only what is answered now is read: never an old turn, nor twice what a turn already said", async () => {
  // Loaded after they began to talk.
  const old = turn("e_0", ["Viejo."]);
  chat(old);
  sayAnswer(old as never, () => ["Viejo."]);
  expect(world.aloud).toEqual([]);
  const asked = turn("e_1", ["Hay dos."], ask("choice", ["Casa"]));
  answered(asked);
  sayAnswer(asked as never, () => ["Hay dos.", "¿Cuál?", "Casa"]);
  await settle();
  hush();
  world.aloud.length = 0;
  const done = turn("e_1", ["Hay dos.", "Hecho."]);
  chat(done);
  sayAnswer(done as never, () => ["Hay dos.", "Hecho."]);
  await settle();
  expect(world.aloud).toEqual(["Hecho."]);
});

it("over its voice: itself is let go on, and from the second time only a touch stops it", async () => {
  const entry = turn("e_1", ["Tienes tres tareas para mañana."]);
  answered(entry);
  sayAnswer(entry as never, () => ["Tienes tres tareas para mañana."]);
  await settle();
  expect(useTalk.getState().speaking).toBe(true);
  expect(hear(200, 0)).toBe(false);
  expect(world.talk.ignores()).toBe(true);
  expect(hear(320, 0)).toBe(true);
  expect(world.talk.ignores()).toBe(false);
  say("tienes tres tareas para");
  expect(useTalk.getState().speaking).toBe(true);
  expect(bar()).toBe("");
  expect(hear(5000, 0)).toBe(false);
  hush();
  expect(useTalk.getState().speaking).toBe(false);
});

it("over its voice: his words make it quiet, and «Para» sends nothing", async () => {
  for (const [words, left] of [
    ["Espera, el martes no", "Espera, el martes no"],
    ["¡Para!", ""],
  ] as const) {
    const entry = turn(`e_${words}`, ["Tienes tres tareas."]);
    answered(entry);
    sayAnswer(entry as never, () => ["Tienes tres tareas."]);
    await settle();
    hear(320, 0);
    say(words);
    expect(useTalk.getState().speaking).toBe(false);
    expect(bar()).toBe(left);
    world.store.setState({ bar: "" });
    hear(0, 100);
  }
});

it("an answer that comes while he is talking is not read over him", async () => {
  hear(500, 0);
  const entry = turn("e_1", ["Hecho."]);
  answered(entry);
  sayAnswer(entry as never, () => ["Hecho."]);
  await settle();
  expect(world.aloud).toEqual([]);
});

it("D-124 · woken by «Oye Boni» they talk from what he said after it; opened any other way, nothing starts", async () => {
  useTalk.setState({ on: false });
  world.started.length = 0;
  await woken();
  expect(world.started).toEqual([]);
  world.after = Int16Array.of(1, 2);
  await woken();
  // In a new conversation: whoever said it, it answers no question that another waits for.
  expect(world.started).toEqual([[null, expect.any(Promise)]]);
  expect(await (world.started[0] as [null, unknown])[1]).toEqual(Int16Array.of(1, 2));
  // D-199: counted the time it was called, not the one it was only opened.
  expect(world.used).toEqual(["voice.wake"]);
  world.after = null;
});
