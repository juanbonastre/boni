// The phrase that the recogniser hears before a short piece (docs/conversacion.md §3.7, D-124): it cannot be told the
// language, and takes a lone «sí» for an English «see». Boni's own voice says it once, and its words are left out of the
// answer. The same as `VoiceLead` in boni-android's Voice.kt.

/** What the recogniser takes, a second. */
const RATE = 16_000;
/**
 * Between the phrase and what he says: the recogniser says that a word begins up to 0.4 s before it does. And how long a
 * piece needs no phrase, as it tells its language by itself.
 */
const REST = RATE * 0.6;
const UNTIL = RATE * 4;
/** In English there is none: it is what a short word is taken for with nothing before it, and a phrase made it no better. */
const TEXT = { es: "Hola." };

/** The phrase's sound, `{ pcm, rate }` as the voice gives it, with no silence around it and as the recogniser takes it. */
function leadOf({ pcm, rate }) {
  const all = new Int16Array(pcm);
  const loud = (v) => Math.abs(v) > 300;
  const first = all.findIndex(loud);
  if (first < 0) return null;
  const x = all.subarray(Math.max(0, first - rate * 0.04), all.findLastIndex(loud) + rate * 0.22);
  const step = rate / RATE;
  // Each one is the mean of those it stands for: what is too high for so few a second would come back as noise.
  return Float32Array.from({ length: Math.floor(x.length / step) }, (_, i) => {
    const part = x.subarray(Math.floor(i * step), Math.floor((i + 1) * step));
    return part.reduce((a, b) => a + b, 0) / part.length / 32768;
  });
}

function withLead(samples, lead) {
  const all = new Float32Array(lead.length + REST + samples.length);
  all.set(lead);
  all.set(samples, lead.length + REST);
  return all;
}

/** How long after the phrase its own word and its stop may be dated; nothing he says begins, or is over, by then. */
const LATE_WORD = 0.15;
const LATE = 0.45;

/** What was heard after the phrase, of the recogniser's answer. */
function after({ tokens, timestamps }, lead) {
  const end = lead.length / RATE;
  // Its stop, and the end of its word, may be dated late too: they are the phrase's all the same.
  const first = tokens.findIndex((_, i) => timestamps[i] >= end);
  const stop = tokens.findIndex(
    (x, i) => i >= first && /[?.!]/.test(x) && timestamps[i] < end + LATE,
  );
  const before =
    first < 0 ? "" : tokens.slice(first, stop).join("").replaceAll("▁", "").trim().toLowerCase();
  const mark = Object.values(TEXT).some((t) => t.slice(0, -1).toLowerCase().endsWith(before))
    ? stop
    : -1;
  const words = tokens.filter((_, i) => i > mark && timestamps[i] >= end + LATE_WORD).join("");
  // What the recogniser could not write goes.
  return words
    .replaceAll("▁", " ")
    .replaceAll("<unk>", " ")
    .replace(/^[\s?.!,…]+/, "")
    .trim();
}

/**
 * The words of a piece: a short one's, after the phrase, and alone only if that fails. One that has no words after it has
 * none: heard alone, a breath or a knock comes out as «Yeah» or «Okay». `hear` gives the recogniser's answer.
 */
function read(hear, samples, lead) {
  if (!lead) return hear(samples).text;
  if (samples.length >= UNTIL) {
    const { text } = hear(samples);
    // So much sound with hardly a word in it is a noise: it is read as what is short.
    if (text.trim().split(/\s+/).length > 2) return text;
  }
  try {
    return after(hear(withLead(samples, lead)), lead);
  } catch {
    return hear(samples).text;
  }
}

/**
 * Gives the phrase of a language, or null: it needs none, or it is not made yet, and then it is for the next time. `ready`:
 * Boni's voice is on this computer; `speak({ text, lang })`: a sentence's sound.
 */
function createLead({ ready, speak, log = () => {} }) {
  /** Asked for once: a voice that fails is not started again with each piece. */
  const made = new Map();
  return (lang) => {
    if (!Object.hasOwn(TEXT, String(lang))) return null;
    if (!made.has(lang) && ready()) {
      made.set(lang, null);
      speak({ text: TEXT[lang], lang })
        .then((said) => made.set(lang, leadOf(said)))
        .catch((e) => log(`voice: no phrase before it: ${e.message}`));
    }
    return made.get(lang) ?? null;
  };
}

module.exports = { createLead, RATE, read, TEXT };
