import { describe, expect, it } from "vitest";
import { Cutter, clockOf, pcm16, RATE, withSaid } from "./voice.ts";

/** Invented sound: a tone as loud as `level` (0: the room's faint noise), `ms` long. */
const sound = (level: number, ms: number) =>
  Float32Array.from({ length: (RATE * ms) / 1000 }, (_, i) =>
    level ? level * Math.sin(i / 5) : 0.0005 * Math.sin(i * 7.3),
  );
/** Given as the microphone gives it: a tenth of a second at once. */
function cut(c: Cutter, x: Float32Array): number[] {
  const out: number[] = [];
  for (let i = 0; i < x.length; i += 1600)
    for (const p of c.push(x.slice(i, i + 1600))) out.push(p.length / RATE);
  return out;
}

describe("D-124 · what is heard, cut where the voice rests", () => {
  it("ends a piece at a rest, with a little of what came before the first voice", () => {
    const c = new Cutter();
    expect(cut(c, sound(0, 2000))).toEqual([]);
    expect(cut(c, sound(0.2, 1500))).toEqual([]);
    const [piece, ...more] = cut(c, sound(0, 1000));
    expect(more).toEqual([]);
    expect(piece).toBeGreaterThan(2.4);
    expect(piece).toBeLessThan(2.6);
    expect(c.end()).toBeNull();
  });

  it("does not cut at the short rests between words", () => {
    const c = new Cutter();
    for (let i = 0; i < 5; i++)
      expect([...cut(c, sound(0.2, 400)), ...cut(c, sound(0, 400))]).toEqual([]);
    expect((c.end()?.length ?? 0) / RATE).toBeCloseTo(4, 0);
  });

  it("takes a knock for no voice, and says how long nothing has been said", () => {
    const c = new Cutter();
    expect([...cut(c, sound(0.5, 100)), ...cut(c, sound(0, 3000))]).toEqual([]);
    expect(c.heard).toBe(false);
    expect(c.silentMs).toBe(3000);
    cut(c, sound(0.2, 300));
    expect(c.heard).toBe(true);
    expect(c.silentMs).toBe(0);
  });

  it("cuts who never rests at a quiet moment, and loses nothing of it", () => {
    const c = new Cutter();
    // Words run together: half a second each, and a breath between them.
    const talk = (words: number) =>
      Array.from({ length: words }, () => [...cut(c, sound(0.2, 420)), ...cut(c, sound(0.01, 80))]);
    const all = [...talk(44), cut(c, sound(0, 200)), ...talk(20)].flat();
    expect(all).toHaveLength(1);
    expect(all[0]).toBeGreaterThan(21.9);
    expect(all[0]).toBeLessThan(22.3);
    expect((all[0] ?? 0) + (c.end()?.length ?? 0) / RATE).toBeCloseTo(32.2, 1);
  });

  it("hears a voice over a noisy room, once it knows the room", () => {
    const c = new Cutter();
    const room = (ms: number) => sound(0.02, ms);
    cut(c, room(12_000));
    cut(c, sound(0.3, 1000));
    expect(cut(c, room(1000))).toHaveLength(1);
  });
});

describe("D-124 · the words join what was written", () => {
  it("puts one space between, and none after a line's end", () => {
    expect(withSaid("", " Compra pan. ")).toBe("Compra pan.");
    expect(withSaid("Hola", "compra pan")).toBe("Hola compra pan");
    expect(withSaid("Hola\n", "compra pan")).toBe("Hola\ncompra pan");
  });
  it("leaves out what is no word", () => {
    expect(withSaid("Hola", " . ")).toBe("Hola");
    expect(withSaid("Hola", "<unk>")).toBe("Hola");
    expect(withSaid("Hola", "son <unk>12")).toBe("Hola son 12");
  });
});

it("gives the sound in 16 bits, and the time as a clock", () => {
  expect([...pcm16(Float32Array.of(0, 1, -1, 2))]).toEqual([0, 32767, -32767, 32767]);
  expect([clockOf(7_900), clockOf(61_000), clockOf(600_000)]).toEqual(["0:07", "1:01", "10:00"]);
});
