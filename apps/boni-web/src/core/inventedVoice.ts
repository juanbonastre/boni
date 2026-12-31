// The microphone of the dictation's specs (D-124), in Boni's browser and desktop suites: a sound shaped as a voice.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** «Words» of an invented voice for 1.2 s, and a rest (in seconds): the browser plays it again and again. */
export function inventedVoice(rest = 1.3): string {
  const rate = 48_000;
  const n = rate * (1.2 + rest);
  const wav = Buffer.alloc(44 + n * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + n * 2, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < rate * 1.2; i++) {
    const t = i / rate;
    // A voice's shape: a pitch that moves, its harmonics, and syllables.
    const phase = 2 * Math.PI * (140 * t + 6 * Math.sin(5 * t));
    let v = 0;
    for (let h = 1; h < 12; h++) v += Math.sin(h * phase) / h;
    v *= Math.max(0, Math.sin(2 * Math.PI * 4 * t)) ** 0.5;
    wav.writeInt16LE(Math.round(v * 9000), 44 + i * 2);
  }
  const file = join(mkdtempSync(join(tmpdir(), "boni-voice-")), "invented.wav");
  writeFileSync(file, wav);
  return file;
}
