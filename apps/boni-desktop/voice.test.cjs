const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createVoice, EARS, SPEECH } = require("./voice.cjs");
const { createLead, RATE, read, TEXT } = require("./voice-lead.cjs");
const { cleanSpeaker } = require("./settings.cjs");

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
  let coming = "";
  const chosen = { name: "" };
  const voice = createVoice({
    dir,
    models: o.models ?? [model],
    chosen: () => chosen.name,
    choose: (name) => {
      chosen.name = name;
    },
    limits: { stallMs: 50, idleMs: 40, pieceMs: 60, ...o.limits },
    free: async () => o.free ?? 1e12,
    fetch: async (url, { headers, signal }) => {
      asked.push(headers.Range ?? "all");
      coming = url;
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
      const { name: its } = (o.models ?? [model]).find((m) => m.url === coming) ?? model;
      fs.mkdirSync(path.join(into, its));
      for (const [name, bytes] of Object.entries(MODEL_FILES))
        fs.writeFileSync(path.join(into, its, name), "x".repeat(o.short ? 1 : bytes));
    },
    start: (files) => {
      const w = new EventEmitter();
      w.files = path.basename(files);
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
  assert.deepEqual(voice.state(), {
    ready: false,
    bytes: PACK.length,
    have: 0,
    coming: false,
  });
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
  assert.deepEqual(other.voice.state(), {
    ready: false,
    bytes: PACK.length,
    have: 0,
    coming: false,
  });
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

test("D-187 · one he asks for hears him once it is here, and the other stays until he takes it away", async (t) => {
  const second = { ...model, name: "second", url: "https://example.com/second.tar.bz2" };
  const { voice, workers, dir, o } = world(t, { models: [model, second] });
  const ready = () =>
    voice
      .all()
      .filter((m) => m.ready)
      .map((m) => m.id);
  const pcm = new ArrayBuffer(2);
  assert.equal(voice.used().name, "invented", "the first, for who has none");
  assert.equal(await voice.get(() => {}, "second"), "ready");
  assert.equal(voice.used().name, "second");
  await voice.ask({ pcm });
  assert.equal(voice.use("invented"), false, "it is not here");
  // While it comes, or when it does not, he is heard by the one he had.
  o.body = Buffer.alloc(PACK.length);
  assert.equal(await voice.get(() => {}, "invented"), "error");
  assert.equal(voice.used().name, "second");
  delete o.body;
  assert.equal(await voice.get(() => {}, "invented"), "ready");
  assert.deepEqual([voice.used().name, ready()], ["invented", ["invented", "second"]]);
  assert.equal(workers[0].killed, true, "the other lets its memory go");
  await voice.ask({ pcm });
  assert.deepEqual(
    workers.map((w) => w.files),
    ["second", "invented"],
  );
  assert.equal(await voice.remove("invented"), false, "the one in use");
  assert.equal(await voice.remove("second"), true);
  assert.deepEqual([ready(), fs.readdirSync(dir)], [["invented"], ["invented"]]);
  assert.equal(await voice.get(() => {}, "another"), "error");
  assert.equal(await voice.remove("another"), false);
});

test("D-187 · who had one from before he could choose goes on with it", async (t) => {
  const second = { ...model, name: "second", url: "https://example.com/second.tar.bz2" };
  const { voice, dir } = world(t, { models: [model, second] });
  fs.mkdirSync(path.join(dir, "second"), { recursive: true });
  for (const [name, bytes] of Object.entries(MODEL_FILES))
    fs.writeFileSync(path.join(dir, "second", name), "x".repeat(bytes));
  // Half of another changes nothing.
  fs.writeFileSync(path.join(dir, "invented.part"), "abc");
  assert.equal(voice.used().name, "second");
  assert.equal(voice.state().ready, true);
});

test("D-187 · a piece being read is ended before another hears him", async (t) => {
  const second = { ...model, name: "second", url: "https://example.com/second.tar.bz2" };
  const { voice, workers } = world(t, { models: [model, second] });
  await voice.get(() => {}, "invented");
  await voice.get(() => {}, "second");
  const words = voice.ask({ pcm: new ArrayBuffer(4) });
  assert.equal(voice.use("invented"), true);
  assert.equal(await words, "4 bytes");
  await voice.ask({ pcm: new ArrayBuffer(2) });
  assert.deepEqual(
    workers.map((w) => w.files),
    ["second", "invented"],
  );
});

test("D-187 · half of one is nobody's choice, and it can go; the bar still offers the first", async (t) => {
  const second = { ...model, name: "second", url: "https://example.com/second.tar.bz2" };
  const { voice, o } = world(t, { models: [model, second], stalls: true });
  const going = voice.get(() => {}, "second");
  // Its first bytes are on the disk: on a busy machine they take longer than any fixed wait.
  await t.waitFor(() => assert.equal(voice.all()[1].have, 5));
  // While it comes, it is the one that the bar shows too, and it cannot be taken away.
  assert.deepEqual([voice.used().name, voice.state().coming], ["second", true]);
  assert.equal(await voice.remove("second"), false);
  voice.cancel("second");
  assert.equal(await going, "cancelled");
  assert.equal(voice.used().name, "invented", "the first, for who has none whole");
  assert.equal(voice.all()[1].have, 5);
  assert.equal(await voice.remove("second"), true);
  assert.equal(voice.all()[1].have, 0);
  o.stalls = false;
  assert.equal(await voice.get(() => {}), "ready");
  assert.equal(voice.used().name, "invented");
});

test("D-187 · one is stopped by its name: the one that waits for another, and the other goes on", async (t) => {
  const second = { ...model, name: "second", url: "https://example.com/second.tar.bz2" };
  const { voice, o, asked } = world(t, {
    models: [model, second],
    stalls: true,
    limits: { stallMs: 200 },
  });
  const first = voice.get(() => {}, "invented");
  const then = voice.get(() => {}, "second");
  voice.cancel("second");
  assert.equal(await then, "cancelled");
  assert.equal(voice.all()[0].coming, true);
  const again = voice.get(() => {}, "second");
  await new Promise((ok) => setTimeout(ok, 10));
  o.stalls = false;
  voice.cancel("invented");
  assert.deepEqual(await Promise.all([first, again]), ["cancelled", "ready"]);
  assert.equal(voice.used().name, "second");
  assert.equal(asked.length, 2, "what was given up as it waited was never asked for");
});

test("D-187 · what is asked after he chose another is for the new one, and a file goes only once it is read", async (t) => {
  const second = { ...model, name: "second", url: "https://example.com/second.tar.bz2" };
  const { voice, workers } = world(t, { models: [model, second] });
  await voice.get(() => {}, "invented");
  await voice.get(() => {}, "second");
  const who = [];
  const piece = (bytes) =>
    voice.ask((its) => {
      who.push(its.name);
      return { pcm: new ArrayBuffer(bytes) };
    });
  const before = piece(2);
  voice.use("invented");
  const after = [piece(4), piece(6)];
  const gone = voice.remove("second");
  assert.equal(voice.all()[1].ready, true, "it is still being read");
  assert.equal(await before, "2 bytes");
  assert.deepEqual(await Promise.all(after), ["4 bytes", "6 bytes"]);
  assert.equal(await gone, true);
  assert.deepEqual(who, ["second", "invented", "invented"]);
  assert.deepEqual(
    workers.map((w) => [w.files, w.killed]),
    [
      ["second", true],
      ["invented", false],
    ],
  );
});

test("D-124 · a short piece is heard after a phrase of Boni's, none of whose words reach the answer", async () => {
  let here = false;
  const asked = [];
  // Half a second of silence, one of voice, and half more, as the voice gives it: 24,000 a second.
  const pcm = Int16Array.from({ length: 48_000 }, (_, i) =>
    i >= 12_000 && i < 36_000 ? 8_000 : 0,
  ).buffer;
  const phrase = createLead({
    ready: () => here,
    speak: async (what) => {
      asked.push(what);
      return { pcm, rate: 24_000 };
    },
  });
  // Without the voice there is none, it is made aside, and English needs none.
  assert.equal(phrase("es"), null);
  here = true;
  assert.equal(phrase("es"), null);
  await new Promise((ok) => setImmediate(ok));
  for (const other of [undefined, "en", "constructor"]) assert.equal(phrase(other), null);
  const lead = phrase("es");
  assert.deepEqual(asked, [{ text: TEXT.es, lang: "es" }]);
  // Its silence is off, but for a little of it.
  assert.ok(Math.abs(lead.length - RATE * 1.26) < 3, `${lead.length}`);
  assert.ok(Math.abs(lead[RATE / 2] - 8_000 / 32_768) < 1e-6);

  // Half a second of voice in one of sound; and a second and a half of voice.
  const his = new Float32Array(RATE).fill(0.5, RATE / 4, (RATE * 3) / 4);
  const long = new Float32Array(RATE * 2).fill(0.5, RATE / 4, (RATE * 7) / 4);
  const lengths = [];
  let dated = 1.3;
  let alone = "Yeah.";
  /** What the recogniser says after the phrase, which ends at 1.26 s: `tokens`, from there on. */
  const hears = (...tokens) => {
    lengths.length = 0;
    return read(
      (x) => {
        lengths.push(x.length);
        if (x.length === his.length) return { text: alone };
        if (tokens[0] === null) throw new Error("ended");
        const all = ["▁Hola", ".", ...tokens];
        const at = [0.1, dated, ...tokens.map((_, i) => dated + 0.15 + i / 10)];
        return { text: "no", tokens: all, timestamps: at };
      },
      his,
      lead,
    );
  };
  assert.equal(hears("▁S", "í", "."), "Sí.");
  assert.deepEqual(lengths, [lead.length + RATE * 1.6]);
  assert.equal(hears("?", "▁¿", "Qué", "?"), "¿Qué?");
  assert.equal(hears("▁-3", "▁grados"), "-3 grados");
  assert.equal(hears("?", "▁<unk>", "▁Pan"), "Pan");
  // With no words after the phrase it has none: alone, a breath comes out as «Yeah», which would be a yes.
  for (const lost of [[], ["?"], ["<unk>"]]) {
    assert.equal(hears(...lost), "");
    assert.equal(lengths.length, 2);
  }
  // But a sentence of his that was lost after it is not.
  alone = "Con predominancia.";
  assert.equal(hears(), "Con predominancia.");
  alone = "No sé.";
  assert.equal(hears(), "No sé.");
  alone = "Alone.";
  // When that fails it is heard alone, whatever it gives.
  assert.equal(hears(null), "Alone.");
  assert.equal(lengths.length, 2);
  alone = "Yeah.";
  // The phrase's own stop may be dated after its end.
  dated = 1.6;
  assert.equal(hears(), "");
  const late = { text: "Yeah.", tokens: ["▁Hola", ","], timestamps: [1.3, 1.5] };
  assert.equal(
    read(() => late, his, lead),
    "",
  );
  assert.equal(hears("▁S", "í", "."), "Sí.");
  // What is long tells its language by itself, and so is heard as it is; and all of it, with no phrase.
  const plain = (x, l, text) => read(() => ({ text, tokens: [], timestamps: [] }), x, l);
  assert.equal(plain(long, lead, "Suena muy bien."), "Suena muy bien.");
  assert.equal(plain(his, null, "Yes."), "Yes.");
  // So long and with a word at most, it is a noise that came out as one.
  for (const noise of ["Yeah.", "Mm-hmm.", "All right.", "Thank you very much."])
    assert.equal(plain(long, lead, noise), "");
  // Few words that may not be Spanish are not his, while something comes out after the phrase.
  const both = (after) =>
    read(
      (x) =>
        x.length === long.length
          ? { text: "Say it mean every year." }
          : { tokens: ["▁Hola", ".", ...after], timestamps: [0.1, 1.3, 1.5] },
      long,
      lead,
    );
  assert.equal(both(["▁Sí."]), "Sí.");
  assert.equal(both([]), "Say it mean every year.");
  // A whole sentence of another language is that one's.
  const english = "Please remind me tomorrow morning about those keys.";
  assert.equal(plain(long, lead, english), english);
  // Alone, its silence is no nothing: it has a faint noise, and its voice is as loud as the others'.
  read(
    (x) => {
      assert.ok(x.subarray(0, 100).some(Boolean));
      assert.ok(x.subarray(0, 100).every((v) => Math.abs(v) < 0.02));
      assert.ok(Math.abs(Math.max(...x) - 0.5) < 0.02);
      return { text: "Suena muy bien." };
    },
    long,
    lead,
  );
  // With no phrase it is heard as it came, and so only when that gives nothing.
  const loud = [];
  const none = (x) => {
    loud.push(Math.max(...x));
    return { text: loud.length === 1 ? "" : "Con predominancia." };
  };
  assert.equal(
    read(
      none,
      his.map((v) => v / 5),
      null,
    ),
    "Con predominancia.",
  );
  assert.ok(Math.abs(loud[0] - 0.1) < 0.001 && loud[1] > 0.45, `${loud}`);
});

test("a voice that cannot say the phrase is asked for it once", async () => {
  let asked = 0;
  const phrase = createLead({
    ready: () => true,
    speak: async () => {
      asked++;
      throw new Error("ended");
    },
  });
  for (let i = 0; i < 3; i++) {
    assert.equal(phrase("es"), null);
    await new Promise((ok) => setImmediate(ok));
  }
  assert.equal(asked, 1);
});

test("the phone's app downloads the same recognisers and the same voice, and has the same phrase", () => {
  const kotlin = path.join(
    __dirname,
    "../boni-android/app/src/main/java/io/github/juanbonastre/boni/Voice.kt",
  );
  const plain = (v) => String(v).replaceAll("_", "");
  const text = plain(fs.readFileSync(kotlin, "utf8"));
  for (const m of [...EARS, SPEECH])
    for (const v of [m.url, m.sha256, m.bytes, ...Object.entries(m.files).flat()])
      assert.ok(text.includes(plain(v)), `Voice.kt has not ${v}`);
  for (const v of Object.values(TEXT)) assert.ok(text.includes(v), `Voice.kt has not ${v}`);
  // D-187: Boni speaks with the same one on both until he chooses.
  assert.ok(text.includes(`const val FIRST = ${cleanSpeaker(undefined)}\n`));
});
