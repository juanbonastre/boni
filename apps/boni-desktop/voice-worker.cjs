// The recogniser of the dictation (voice.cjs), in a process of its own: it holds about 1 GB of memory, which goes with
// it, and a fault of its native code does not take Boni along. It gets the folder of its files and how they are made, then
// pieces of sound, and answers each with its words: a short one is heard after a phrase in the person's language, if it
// is given one (voice-lead.cjs). It writes nothing and has no network of its own to use.
const path = require("node:path");
const os = require("node:os");
const { OfflineRecognizer } = require("sherpa-onnx-node");
const { RATE, read } = require("./voice-lead.cjs");

const at = (name) => path.join(process.argv[2], name);
const recogniser = new OfflineRecognizer({
  featConfig: { sampleRate: 16_000, featureDim: 80 },
  modelConfig: {
    transducer: {
      encoder: at("encoder.int8.onnx"),
      decoder: at("decoder.int8.onnx"),
      joiner: at("joiner.int8.onnx"),
    },
    tokens: at("tokens.txt"),
    // Said outright: this sherpa-onnx does not know the name that TinyASR gives itself.
    modelType: process.argv[3] === "nemo" ? "nemo_transducer" : "transducer",
    numThreads: Math.max(1, Math.min(4, os.availableParallelism() >> 1)),
  },
});

function hear(samples) {
  const stream = recogniser.createStream();
  stream.acceptWaveform({ samples, sampleRate: RATE });
  recogniser.decode(stream);
  return recogniser.getResult(stream);
}

process.parentPort.on("message", ({ data: { id, pcm, lead } }) => {
  try {
    const samples = Float32Array.from(new Int16Array(pcm), (v) => v / 32768);
    process.parentPort.postMessage({ id, answer: read(hear, samples, lead) });
  } catch (e) {
    process.parentPort.postMessage({ id, error: String(e?.message ?? e) });
  }
});
