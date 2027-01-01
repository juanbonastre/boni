// The phrase that the recogniser hears before a short piece (docs/conversacion.md §3.7, D-124): it cannot be told the
// language, and takes a lone «sí» for an English «see». Boni's own voice says it once, and its words are left out of the
// answer. The same as `VoiceLead` in boni-android's Voice.kt.

/** What the recogniser takes, a second. */
const RATE = 16_000;
/**
 * Between the phrase and what he says: the recogniser says that a word begins up to 0.4 s before it does. And how long a
 * piece needs no phrase, as it tells its language by itself.
 */
const REST = RATE / 2;
const UNTIL = RATE * 4;
/** In English there is none: it is what a short word is taken for with nothing before it, and a phrase made it no better. */
const TEXT = { es: "Hola, buenos días. ¿Qué tal?" };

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

/** Whether this piece is heard after it. */
const leads = (samples, lead) => !!lead && samples.length < UNTIL;

function withLead(samples, lead) {
  const all = new Float32Array(lead.length + REST + samples.length);
  all.set(lead);
  all.set(samples, lead.length + REST);
  return all;
}

/** What was heard after the phrase, of the recogniser's answer. */
function after({ tokens, timestamps }, lead) {
  const from = lead.length / RATE;
  const words = tokens.filter((_, i) => timestamps[i] >= from).join("");
  // What the recogniser could not write goes, and so does the phrase's own question mark, which may come late.
  return words
    .replaceAll("▁", " ")
    .replaceAll("<unk>", " ")
    .replace(/^[\s?.!,…]+/, "")
    .trim();
}

/**
 * The words of a piece: a short one's, after the phrase. Lost after it, or if that fails, it is heard alone. `hear` gives
 * the recogniser's answer.
 */
function read(hear, samples, lead) {
  if (leads(samples, lead))
    try {
      const said = after(hear(withLead(samples, lead)), lead);
      if (said) return said;
    } catch {}
  return hear(samples).text;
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
