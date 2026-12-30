/**
 * What is heard for a dictation (docs/conversacion.md §3.7), with nothing of the browser in it: the sound cut into
 * pieces where the voice rests, so that the words of one come while the next is said, and how those words join what
 * was already written.
 */

/** What the recogniser takes: one channel, this many samples a second. */
export const RATE = 16_000;
/** What is looked at at once: 20 ms. */
const FRAME = RATE / 50;
const frames = (ms: number) => Math.round(ms / 20);
/** A rest this long ends a piece. */
const REST = frames(700);
/** With less voice than this it was a knock or a click, not a word. */
const LEAST = frames(160);
/** What goes before the first voice heard: a word begins softer than it is noticed. */
const BEFORE = frames(300);
/** A piece ends here with no rest, at its quietest moment of the last `LOOK`: the recogniser's time grows with it. */
const LONGEST = frames(25_000);
const LOOK = frames(5_000);
/** Louder than the room's own noise by this much, and than this at the least, is a voice. */
const OVER_NOISE = 3;
const FAINT = 0.004;
/** How fast a room that got noisier is taken for what it is (it doubles in about 3 s); a quieter one, at once. */
const RISE = 1.005;

const loud = (x: Float32Array) => {
  let sum = 0;
  for (const v of x) sum += v * v;
  return Math.sqrt(sum / x.length);
};

/** Cuts what the microphone gives, as it comes. Nothing with a voice in it is left out. */
export class Cutter {
  private rest = new Float32Array(0);
  private kept: { x: Float32Array; level: number; voice: boolean }[] = [];
  private voiced = 0;
  private quiet = 0;
  private noise = FAINT / OVER_NOISE;
  /** How loud the last moment was, from 0 to 1, for whoever draws it. */
  level = 0;
  /** Whether any voice has been heard since the start, and how long ago the last was, by what has been listened to. */
  heard = false;
  silentMs = 0;

  push(more: Float32Array): Float32Array[] {
    const all = new Float32Array(this.rest.length + more.length);
    all.set(this.rest);
    all.set(more, this.rest.length);
    const out: Float32Array[] = [];
    let at = 0;
    for (; at + FRAME <= all.length; at += FRAME) {
      const piece = this.frame(all.slice(at, at + FRAME));
      if (piece) out.push(piece);
    }
    this.rest = all.slice(at);
    return out;
  }

  /** How much voice there is in what is being said now. */
  get voicedMs(): number {
    return this.voiced * 20;
  }

  /** What is being heard is not him: it goes, and his silence counts from here. */
  forget(): void {
    this.rest = new Float32Array(0);
    this.kept = [];
    this.voiced = 0;
    this.quiet = 0;
    this.silentMs = 0;
  }

  /** What was being said when it was stopped, if anything was. */
  end(): Float32Array | null {
    this.kept.push({ x: this.rest, level: 0, voice: false });
    this.rest = new Float32Array(0);
    return this.take(this.kept.length);
  }

  private frame(x: Float32Array): Float32Array | null {
    const level = loud(x);
    this.noise = level < this.noise ? level : Math.max(this.noise, FAINT / 100) * RISE;
    const voice = level > Math.max(this.noise * OVER_NOISE, FAINT);
    this.level = Math.min(1, level * 8);
    this.kept.push({ x, level, voice });
    this.silentMs = voice ? 0 : this.silentMs + 20;
    if (voice) {
      this.voiced++;
      this.quiet = 0;
      if (this.voiced >= LEAST) this.heard = true;
    } else this.quiet++;
    if (this.voiced === 0) {
      if (this.kept.length > BEFORE) this.kept.shift();
      return null;
    }
    if (this.quiet >= REST) return this.take(this.kept.length);
    if (this.kept.length < LONGEST) return null;
    let cut = this.kept.length - LOOK;
    for (let i = cut; i < this.kept.length; i++)
      if ((this.kept[i]?.level ?? 0) < (this.kept[cut]?.level ?? 0)) cut = i;
    return this.take(cut);
  }

  private take(n: number): Float32Array | null {
    const piece = this.kept.slice(0, n);
    this.kept = this.kept.slice(n);
    const said = piece.filter((f) => f.voice).length;
    this.voiced = this.kept.filter((f) => f.voice).length;
    this.quiet = 0;
    if (said < LEAST) return null;
    const out = new Float32Array(piece.reduce((sum, f) => sum + f.x.length, 0));
    let at = 0;
    for (const f of piece) {
      out.set(f.x, at);
      at += f.x.length;
    }
    return out;
  }
}

/** As the hosts take it: 16 bits for each sample. */
export function pcm16(x: Float32Array): Int16Array<ArrayBuffer> {
  const out = new Int16Array(x.length);
  for (let i = 0; i < x.length; i++)
    out[i] = Math.round(Math.max(-1, Math.min(1, x[i] ?? 0)) * 32767);
  return out;
}

/** The words of a piece after what was written: one space between, and the marks the recogniser leaves, off. */
export function withSaid(text: string, said: string): string {
  const words = said.replace(/<unk>/g, " ").replace(/\s+/g, " ").trim();
  // A breath or a noise comes back as a mark alone.
  if (!/[\p{L}\p{N}]/u.test(words)) return text;
  return text && !/\s$/.test(text) ? `${text} ${words}` : text + words;
}

/** The time a dictation has been going, as a clock says it: «0:07». */
export const clockOf = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
