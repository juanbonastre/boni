// The phrase that the recogniser hears before a short piece (docs/conversacion.md §3.7, D-124): it cannot be told the
// language, and takes a lone «sí» for an English «see». Boni's own voice says it once, and its words are left out of the
// answer. What lasts longer is heard alone, as it tells its language by itself. The same as `VoiceLead` in boni-android's
// Voice.kt.

/** What the recogniser takes, a second. */
const RATE = 16_000;
/** Between the phrase and what he says: the recogniser says that a word begins up to 0.4 s before it does. */
const REST = RATE * 0.6;
/** With a voice in it for this long, a piece is heard alone: after the phrase, whole sentences were lost. */
const LONG = RATE;
/** A moment of sound; and what part of the loudest one is a voice. */
const MOMENT = RATE / 50;
const VOICE = 0.1;
/**
 * How loud a piece is made, and the faint noise under it. Where a microphone takes the noise away, the silence around a
 * voice is a nothing that the recogniser never heard as it learnt, and it gives no words for what is clearly said.
 */
const PEAK = 0.5;
const FAINT = 0.02;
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

/** As loud as the others, with a faint noise under it: always the same, so that a piece is always read the same. */
function even(samples) {
  const most = samples.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const k = most > 0 ? PEAK / most : 0;
  let seed = 1;
  return samples.map((v) => {
    seed = (seed * 16_807) % 2_147_483_647;
    return v * k + (seed / 2_147_483_647 - 0.5) * FAINT;
  });
}

/** From the first moment of a voice in it to the last. */
function voiced(samples) {
  const loud = Array.from({ length: Math.floor(samples.length / MOMENT) }, (_, i) =>
    Math.sqrt(samples.subarray(i * MOMENT, (i + 1) * MOMENT).reduce((s, v) => s + v * v, 0)),
  );
  const over = loud.reduce((m, v) => Math.max(m, v), 0) * VOICE;
  const first = loud.findIndex((v) => v > over);
  return first < 0 ? 0 : (loud.findLastIndex((v) => v > over) - first + 1) * MOMENT;
}

/** What a breath, a knock or a hum comes out as when it is heard alone. */
const NOISES = new Set(
  "yeah yes yep okay ok right all mm mmm mhm hmm hm uh um oh ah huh thank thanks you very much th no one".split(
    " ",
  ),
);

/** The commonest words of Spanish, without those that English has more than it. */
const SPANISH = new Set(
  "de la que el en y los se del las un por una su para es al lo como más pero le ha si sí sé sin sobre este esta esto está ya entre cuando todo ser dos también fue era muy hasta desde mi porque estoy nos te hay eso bien vale gracias hoy mañana ahora luego tengo".split(
    " ",
  ),
);

const wordsOf = (text) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
const spanish = (words) => [...words].some((w) => SPANISH.has(w));

/** Whether words heard alone are somebody's, and no noise: three, or two of Spanish, or one that is long. */
function said(text) {
  const words = wordsOf(text);
  if (words.size > 1 && spanish(words)) return true;
  const own = [...words].filter((w) => !NOISES.has(w));
  return (words.size > 2 && own.length > 1) || own.some((w) => w.length > 4);
}

/**
 * Whether words heard alone can be taken as they are: they are surely Spanish, or so many that they are surely not.
 * «Sí, me viene bien», said low, came out as «Say it mean every year».
 */
function sure(text) {
  const words = wordsOf(text);
  return words.size > 6 || spanish(words);
}

/**
 * The words of a piece. One of a second or more is heard alone; a short one, after the phrase, as alone it may be taken
 * for English; and each the other way when that gives none, or a few words that may not be Spanish. Alone, a breath or
 * a knock comes out as «Yeah» or «Okay», so what is heard so counts only when it is surely somebody's (`said`). `hear`
 * gives the recogniser's answer.
 */
function read(hear, samples, lead) {
  const alone = () => hear(even(samples)).text;
  const kept = (text) => (said(text) ? text : "");
  // As it came, or a breath would be made into a word more often; and evened only if that gives nothing.
  const bare = () => hear(samples).text.trim() || kept(alone());
  if (!lead) return bare();
  const long = voiced(samples) >= LONG ? alone() : null;
  if (long !== null && said(long) && sure(long)) return long;
  let short;
  try {
    short = after(hear(withLead(samples, lead)), lead);
  } catch {
    return kept(long ?? "") || bare();
  }
  if (short) return short;
  return kept(long ?? alone());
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
