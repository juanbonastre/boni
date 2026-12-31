// Boni's voice (voice.cjs), in a process of its own as the recogniser: it gets the folder of its files, then one
// sentence at a time, and answers each with its sound. It writes nothing and has no network of its own to use.
const path = require("node:path");
const os = require("node:os");
const { GenerationConfig, OfflineTts } = require("sherpa-onnx-node");

const at = (name) => path.join(process.argv[2], name);
const voice = new OfflineTts({
  model: {
    supertonic: {
      durationPredictor: at("duration_predictor.int8.onnx"),
      textEncoder: at("text_encoder.int8.onnx"),
      vectorEstimator: at("vector_estimator.int8.onnx"),
      vocoder: at("vocoder.int8.onnx"),
      ttsJson: at("tts.json"),
      unicodeIndexer: at("unicode_indexer.bin"),
      voiceStyle: at("voice.bin"),
    },
    numThreads: Math.max(1, Math.min(4, os.availableParallelism() >> 1)),
    provider: "cpu",
  },
  maxNumSentences: 1,
});
/** Which of its ten voices, how fast, and how many steps it takes over each sentence. The same in Voice.kt. */
const HOW = { sid: 0, speed: 1.1, numSteps: 8 };

process.parentPort.on("message", ({ data: { id, text, lang } }) => {
  try {
    const { samples, sampleRate } = voice.generate({
      text,
      generationConfig: new GenerationConfig({ ...HOW, extra: { lang } }),
      // Electron takes no memory that is not its own.
      enableExternalBuffer: false,
    });
    const pcm = Int16Array.from(samples, (v) => Math.max(-1, Math.min(1, v)) * 32767);
    process.parentPort.postMessage({ id, answer: { pcm: pcm.buffer, rate: sampleRate } });
  } catch (e) {
    process.parentPort.postMessage({ id, error: String(e?.message ?? e) });
  }
});
