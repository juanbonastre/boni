const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createVoice, MODEL, SPEECH } = require("./voice.cjs");

const PACK = Buffer.from("an invented recogniser, packed");
const MODEL_FILES = { "encoder.int8.onnx": 4, "tokens.txt": 3 };
const model = {
  name: "invented",
  url: "https://example.com/invented.tar.bz2",
  bytes: PACK.length,
  sha256: crypto.createHash("sha256").update(PACK).digest("hex"),
  files: MODEL_FILES,
};

/** A computer with nothing downloaded: `asked`, what was fetched and from where; `workers`, the processes started. */
function world(t, o = {}) {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "boni-voice-")), "voice");
  const asked = [];
  const workers = [];
  const voice = createVoice({
    dir,
    model,
    limits: { stallMs: 50, idleMs: 40, pieceMs: 60, ...o.limits },
    free: async () => o.free ?? 1e12,
    fetch: async (_url, { headers, signal }) => {
      asked.push(headers.Range ?? "all");
      if (o.offline) throw new Error("net");
      const from = Number(/\d+/.exec(headers.Range ?? "")?.[0] ?? 0);
      const rest = (o.body ?? PACK).subarray(o.whole ? 0 : from);
      const status = headers.Range && !o.whole ? 206 : 200;
      if (!o.stalls) return new Response(rest, { status });
      const body = new ReadableStream({
        start(c) {
          c.enqueue(rest.subarray(0, 5));
          signal.addEventListener("abort", () => c.error(signal.reason));
        },
      });
      return new Response(body, { status });
    },
    unpack: async (file, into) => {
      assert.deepEqual(fs.readFileSync(file), PACK);
      fs.mkdirSync(path.join(into, model.name));
      for (const [name, bytes] of Object.entries(MODEL_FILES))
        fs.writeFileSync(path.join(into, model.name, name), "x".repeat(o.short ? 1 : bytes));
    },
    start: () => {
      const w = new EventEmitter();
      w.killed = false;
      w.kill = () => {
        w.killed = true;
        w.emit("exit", 0);
      };
      w.postMessage = ({ id, pcm }) => {
        if (o.silent) return;
        setImmediate(() => {
          if (o.dies) return w.emit("exit", 139);
          w.emit("message", { id, answer: `${pcm.byteLength} bytes` });
        });
      };
      workers.push(w);
      return w;
    },
  });
  t.after(() => {
    voice.close();
    fs.rmSync(path.dirname(dir), { recursive: true, force: true });
  });
  return { voice, asked, workers, dir, o };
}

test("D-124 · the recogniser is downloaded once, checked, and only then is it here", async (t) => {
  const { voice, asked, dir } = world(t);
  assert.deepEqual(voice.state(), { ready: false, bytes: PACK.length, have: 0 });
  const seen = [];
  const both = [voice.get((have, bytes) => seen.push([have, bytes])), voice.get(() => {})];
  assert.deepEqual(await Promise.all(both), ["ready", "ready"]);
  assert.deepEqual(seen.at(-1), [PACK.length, PACK.length]);
  assert.equal(voice.state().ready, true);
  assert.equal(await voice.get(() => {}), "ready");
  assert.deepEqual(asked, ["all"]);
  assert.deepEqual(
    fs.readdirSync(dir),
    [model.name],
    "the packed file and the half-made folder are gone",
  );
});

test("a download that is cut goes on from where it was, also after stopping it", async (t) => {
  const w = world(t, { stalls: true });
  assert.equal(await w.voice.get(() => {}), "offline");
  assert.equal(w.voice.state().have, 5);
  const going = w.voice.get(() => w.voice.cancel());
  assert.equal(await going, "cancelled");
  assert.equal(w.voice.state().have, 10);
  w.o.stalls = false;
  assert.equal(await w.voice.get(() => {}), "ready");
  assert.deepEqual(w.asked, ["all", "bytes=5-", "bytes=10-"]);
});

test("a server that gives the whole file instead of the rest is taken from the start", async (t) => {
  const w = world(t, { stalls: true });
  await w.voice.get(() => {});
  Object.assign(w.o, { stalls: false, whole: true });
  assert.equal(await w.voice.get(() => {}), "ready");
});

test("what is not the recogniser is thrown away, and nothing half made is taken for it", async (t) => {
  const other = world(t, { body: Buffer.from("x".repeat(PACK.length)) });
  assert.equal(await other.voice.get(() => {}), "error");
  assert.deepEqual(other.voice.state(), { ready: false, bytes: PACK.length, have: 0 });
  const longer = world(t, { body: Buffer.concat([PACK, PACK]) });
  assert.equal(await longer.voice.get(() => {}), "error");
  const short = world(t, { short: true });
  assert.equal(await short.voice.get(() => {}), "error");
  assert.equal(short.voice.state().ready, false);
  await assert.rejects(short.voice.ask({ pcm: new ArrayBuffer(2) }));
});

test("no room and no network say so, and nothing is downloaded without room", async (t) => {
  const full = world(t, { free: 1000 });
  assert.equal(await full.voice.get(() => {}), "space");
  assert.deepEqual(full.asked, []);
  assert.equal(await world(t, { offline: true }).voice.get(() => {}), "offline");
});

test("each piece gets its words, and the process goes when nothing is asked of it", async (t) => {
  const { voice, workers } = world(t);
  await voice.get(() => {});
  voice.warm();
  const said = [voice.ask({ pcm: new ArrayBuffer(2) }), voice.ask({ pcm: new ArrayBuffer(4) })];
  assert.deepEqual(await Promise.all(said), ["2 bytes", "4 bytes"]);
  assert.equal(workers.length, 1);
  await new Promise((ok) => setTimeout(ok, 90));
  assert.equal(workers[0].killed, true);
  assert.equal(await voice.ask({ pcm: new ArrayBuffer(6) }), "6 bytes");
  assert.equal(workers.length, 2);
});

test("a process that dies or never answers fails its piece, and the next one gets a new process", async (t) => {
  const dies = world(t, { dies: true });
  await dies.voice.get(() => {});
  await assert.rejects(dies.voice.ask({ pcm: new ArrayBuffer(2) }));
  dies.o.dies = false;
  assert.equal(await dies.voice.ask({ pcm: new ArrayBuffer(2) }), "2 bytes");
  const silent = world(t, { silent: true });
  await silent.voice.get(() => {});
  await assert.rejects(silent.voice.ask({ pcm: new ArrayBuffer(2) }), /too long/);
  assert.equal(silent.workers[0].killed, true);
});

test("the phone's app downloads the same recogniser and the same voice", () => {
  const kotlin = path.join(
    __dirname,
    "../boni-android/app/src/main/java/io/github/juanbonastre/boni/Voice.kt",
  );
  const plain = (v) => String(v).replaceAll("_", "");
  const text = plain(fs.readFileSync(kotlin, "utf8"));
  for (const m of [MODEL, SPEECH])
    for (const v of [m.url, m.sha256, m.bytes, ...Object.entries(m.files).flat()])
      assert.ok(text.includes(plain(v)), `Voice.kt has not ${v}`);
});
