// Boni's ears and its voice on this computer (docs/conversacion.md §3.7, D-124): the files of each, downloaded once
// from their public release and checked against the SHA-256 written here, and the process that does the work. The page
// hands over the sound and gets its words (voice-worker.cjs), or a sentence and gets its sound (speech-worker.cjs):
// neither is written down nor sent.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");

// All these, and why these, are in docs/conversacion.md §3.7 (D-187); the same in boni-android's Voice.kt. `nemo`: a
// recogniser made as NVIDIA's are: of many languages, it hears a phrase in his first (voice-lead.cjs).
/** Parakeet Ultra (Moondream, CC-BY-4.0): Parakeet v3, trained further. */
const ULTRA = {
  name: "sherpa-onnx-nemo-parakeet-tdt-0.6b-ultra-int8",
  url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-ultra-int8.tar.bz2",
  bytes: 487805035,
  sha256: "daf0c8a415d98707b4d0815387d9fce02449725710f7447062578a5dd823d50b",
  /** What it is used for, and how long each is: with one missing or cut short it is not here. */
  files: {
    "encoder.int8.onnx": 42455741,
    "encoder.int8.weights": 610897920,
    "decoder.int8.onnx": 11845274,
    "joiner.int8.onnx": 6355277,
    "tokens.txt": 93939,
  },
  nemo: true,
};
/** Parakeet TDT 0.6b v3 (NVIDIA, CC-BY-4.0), as sherpa-onnx packs it: the only one until D-187. */
const PARAKEET = {
  name: "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8",
  url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8.tar.bz2",
  bytes: 488140948,
  sha256: "45894326b0394a80b928be7f80dad937e94275acd0ebbd8de356c95f4d539f9d",
  files: {
    "encoder.int8.onnx": 42455691,
    "encoder.int8.weights": 610897920,
    "decoder.int8.onnx": 11845274,
    "joiner.int8.onnx": 6355277,
    "tokens.txt": 93939,
  },
  nemo: true,
};
/** TinyASR (Telegram, GPL-3.0), only for Spanish: small and quick. */
const TINY = {
  name: "sherpa-onnx-tiny-asr-zipformer-es-int8",
  url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-tiny-asr-zipformer-es-int8.tar.bz2",
  bytes: 55129623,
  sha256: "1060e3b8b7e87c93ef4a12eae51d80bee2857f14d7dfa60d42d09abb04d7fbb9",
  files: {
    "encoder.int8.onnx": 63834398,
    "decoder.int8.onnx": 2132870,
    "joiner.int8.onnx": 2693519,
    "tokens.txt": 43879,
  },
};
/** What he can choose from, in its order: the first, for who has none. */
const EARS = [ULTRA, PARAKEET, TINY];
/** Supertonic 3 (Supertone; code MIT, weights OpenRAIL-M), as sherpa-onnx packs it. */
const SPEECH = {
  name: "sherpa-onnx-supertonic-3-tts-int8-2026-05-11",
  url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2",
  bytes: 128774318,
  sha256: "82fa96f91c4ef8abaae3a14a3f4153facf88bed821d1f7331cec2700f432c427",
  files: {
    "duration_predictor.int8.onnx": 3700147,
    "text_encoder.int8.onnx": 36416150,
    "vector_estimator.int8.onnx": 78400833,
    "vocoder.int8.onnx": 25991073,
    "tts.json": 8253,
    "unicode_indexer.bin": 262144,
    "voice.bin": 517168,
  },
};
/**
 * How long a download may stand still; how long the recogniser, about 1 GB of memory, stays with nothing to do; and
 * the longest a piece may take (they are of 25 s at most).
 */
const LIMITS = { stallMs: 60_000, idleMs: 3 * 60_000, pieceMs: 90_000 };
/** What has to stay free on the disk besides. */
const SPARE = 200 * 1024 * 1024;

const run = (command, args, signal) =>
  new Promise((ok, no) => {
    execFile(command, args, { signal }, (e) => (e ? no(e) : ok()));
  });

/**
 * `dir`: a folder of this app's for the files. `fetch`: the app's own. `models`: those he can choose from, which live in
 * it side by side (D-187); `chosen()` and `choose(name)`: what he chose, where the app keeps it. `start(dir, model)`: the
 * process that recognises, as Electron's `utilityProcess`. `unpack(file, into, signal)` and `free(dir)`: the system's, or
 * a test's.
 */
function createVoice({
  dir,
  fetch,
  start,
  models,
  chosen = () => "",
  choose = () => {},
  limits = LIMITS,
  log = () => {},
  unpack = (file, into, signal) => run("tar", ["-xjf", file, "-C", into], signal),
  free = async (at) => {
    const s = await fs.promises.statfs(at);
    return s.bavail * s.bsize;
  },
}) {
  const homeOf = (model) => path.join(dir, model.name);
  const partOf = (model) => path.join(dir, `${model.name}.part`);
  const fresh = path.join(dir, "new");
  const sizeOf = (f) => fs.statSync(f, { throwIfNoEntry: false })?.size ?? 0;
  const whole = (model, at) =>
    Object.entries(model.files).every(([name, bytes]) => sizeOf(path.join(at, name)) === bytes);

  const stateOf = (model) => {
    const ready = whole(model, homeOf(model));
    const have = ready ? model.bytes : sizeOf(partOf(model));
    return { ready, bytes: model.bytes, have, coming: getting?.model === model };
  };
  const named = (name) => models.find((m) => m.name === name);
  /** What he chose; until he does, the one that this computer has. With none here, the one that comes, or the first. */
  const used = () =>
    [named(chosen()), ...models].find((m) => m && stateOf(m).ready) ?? getting?.model ?? models[0];
  const state = () => stateOf(used());
  /** All that he can choose from, and which is in use. */
  const all = () => {
    const one = used();
    return models.map((m) => ({ id: m.name, used: m === one, ...stateOf(m) }));
  };
  /** From the next time it is asked something; false when that one is not here. */
  function use(name) {
    const model = named(name);
    if (!model || !stateOf(model).ready) return false;
    choose(name);
    // What it is reading, it ends.
    if (of !== model && !waiting.size) close("another");
    return true;
  }
  /** Takes the files of one off the computer, half of it too; not of the one that hears him, nor of one that comes. */
  async function remove(name) {
    const model = named(name);
    const kept = () => model === getting?.model || (model === used() && stateOf(model).ready);
    // What it is reading, it ends before its files go from under it.
    while (model && worker && of === model && waiting.size && !kept()) await read();
    if (!model || kept()) return false;
    if (of === model) close("removed");
    fs.rmSync(homeOf(model), { recursive: true, force: true });
    fs.rmSync(partOf(model), { force: true });
    return true;
  }

  // ---------- the download ----------
  /** The one there is, for every window that asks for it meanwhile. */
  let getting = null;
  let stop = null;
  /** Those asked for that wait for it: each can be given up. */
  const turns = new Set();

  /** From where it was left: what is on the disk is asked for no more. */
  async function download(model, signal, progress) {
    const part = partOf(model);
    let have = sizeOf(part);
    if (have > model.bytes) have = 0;
    if (have === model.bytes) return;
    const stall = new AbortController();
    let timer = setTimeout(() => stall.abort(), limits.stallMs);
    let f;
    try {
      const res = await fetch(model.url, {
        headers: have ? { Range: `bytes=${have}-` } : {},
        signal: AbortSignal.any([signal, stall.signal]),
      });
      if (!res.ok || !res.body) throw new Error(`download ${res.status}`);
      // It may give the whole file instead of the rest.
      if (res.status !== 206) have = 0;
      f = await fs.promises.open(part, have ? "a" : "w", 0o600);
      for await (const piece of res.body) {
        clearTimeout(timer);
        timer = setTimeout(() => stall.abort(), limits.stallMs);
        have += piece.length;
        await f.writeFile(piece);
        // More than it is: whatever it is, it is thrown away whole.
        if (have > model.bytes) break;
        progress(have);
      }
    } finally {
      clearTimeout(timer);
      await f?.close();
    }
  }

  async function sha(file) {
    const hash = crypto.createHash("sha256");
    for await (const piece of fs.createReadStream(file)) hash.update(piece);
    return hash.digest("hex");
  }

  async function bring(model, signal, progress) {
    const part = partOf(model);
    const home = homeOf(model);
    try {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      fs.rmSync(fresh, { recursive: true, force: true });
      const open = Object.values(model.files).reduce((a, b) => a + b, 0);
      if ((await free(dir)) < model.bytes - sizeOf(part) + open + SPARE) return "space";
      await download(model, signal, progress);
      if (sizeOf(part) < model.bytes) throw new Error("download cut short");
      if (sizeOf(part) !== model.bytes || (await sha(part)) !== model.sha256) {
        fs.rmSync(part, { force: true });
        log("voice: what came is not what was asked for");
        return "error";
      }
      fs.mkdirSync(fresh, { mode: 0o700 });
      await unpack(part, fresh, signal);
      const came = path.join(fresh, model.name);
      if (!whole(model, came)) throw new Error("not whole once unpacked");
      signal.throwIfAborted();
      fs.rmSync(home, { recursive: true, force: true });
      fs.renameSync(came, home);
      fs.rmSync(part, { force: true });
      return "ready";
    } catch (e) {
      if (signal.aborted) return "cancelled";
      log(`voice: ${e.message}`);
      if (e.code === "ENOSPC") return "space";
      return sizeOf(part) < model.bytes ? "offline" : "error";
    } finally {
      fs.rmSync(fresh, { recursive: true, force: true });
    }
  }

  /** The one in use, or the one of `name`, which is the one in use once it is here. */
  async function get(progress, name) {
    const model = name ? named(name) : used();
    if (!model) return "error";
    // One at a time.
    const turn = { model, left: false, leave: () => {} };
    const gone = new Promise((ok) => {
      turn.leave = () => {
        turn.left = true;
        ok();
      };
    });
    turns.add(turn);
    while (!stateOf(model).ready && getting && getting.model !== model && !turn.left)
      await Promise.race([getting.done, gone]);
    turns.delete(turn);
    if (turn.left) return "cancelled";
    const got = await come(model, progress);
    return got === "ready" && name && !use(name) ? "error" : got;
  }

  /** Stops the one that comes; or that of `name`, which may be waiting for another, and no other. */
  function cancel(name) {
    for (const turn of turns) if (turn.model.name === name) turn.leave();
    if (!name || getting?.model.name === name) stop?.();
  }

  function come(model, progress) {
    if (stateOf(model).ready) return "ready";
    if (!getting) {
      const abort = new AbortController();
      const heard = new Set();
      stop = () => abort.abort();
      const tell = (have) => {
        for (const h of heard) h(have, model.bytes);
      };
      getting = { model, heard, done: null };
      getting.done = bring(model, abort.signal, tell).finally(() => {
        getting = null;
        stop = null;
      });
    }
    getting.heard.add(progress);
    return getting.done;
  }

  // ---------- the words ----------
  /** The process, what it was asked and has not answered (one at a time inside), and when it goes. */
  let worker = null;
  /** What it was started with. */
  let of = null;
  let asked = 0;
  const waiting = new Map();
  let idle = null;

  function close(why) {
    const w = worker;
    worker = null;
    clearTimeout(idle);
    for (const { no, timer } of waiting.values()) {
      clearTimeout(timer);
      no(new Error(why));
    }
    waiting.clear();
    w?.kill();
  }

  function rest() {
    clearTimeout(idle);
    if (worker && !waiting.size) idle = setTimeout(() => close("idle"), limits.idleMs);
  }

  /** All that it was asked has its answer. */
  const read = () => Promise.allSettled([...waiting.values()].map((a) => a.answer));

  function open() {
    const now = used();
    if (worker && of === now) return worker;
    if (worker) close("another");
    of = now;
    const w = start(homeOf(of), of);
    worker = w;
    w.on("message", ({ id, answer, error }) => {
      const a = waiting.get(id);
      if (!a) return;
      waiting.delete(id);
      clearTimeout(a.timer);
      if (error) a.no(new Error(error));
      else a.ok(answer);
      rest();
    });
    w.on("exit", (code) => {
      if (worker !== w) return;
      log(`voice: the recogniser ended (${code})`);
      close("ended");
    });
    return w;
  }

  /** Ready for the first words, which come sooner so. */
  function warm() {
    if (!state().ready || (waiting.size && of !== used())) return;
    open();
    rest();
  }

  /**
   * What its process is asked: `{ pcm }`, 16-bit samples, one channel, 16,000 a second; or `{ text, lang }`; or what gives
   * it, of the one that will read it.
   */
  async function ask(what) {
    // The one before ends what it has; what comes after his choice is for the new one.
    while (worker && waiting.size && of !== used()) await read();
    if (!state().ready) throw new Error("not here");
    const w = open();
    clearTimeout(idle);
    const id = ++asked;
    // The time of the ones before it counts too: they go one at a time.
    const timer = setTimeout(() => close("too long"), limits.pieceMs * (waiting.size + 1));
    const answer = new Promise((ok, no) => {
      waiting.set(id, { ok, no, timer });
    });
    waiting.get(id).answer = answer;
    w.postMessage({ ...(typeof what === "function" ? what(of) : what), id });
    return answer;
  }

  return {
    state,
    used,
    all,
    use,
    remove,
    get,
    cancel,
    warm,
    ask,
    close: () => close("closed"),
  };
}

module.exports = { createVoice, EARS, SPEECH };
