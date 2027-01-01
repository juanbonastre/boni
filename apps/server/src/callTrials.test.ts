// The logs of the test calls that his phone keeps (D-186): what the server takes, for how long, and who has them.
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LIVE, openUserStore, restoreBackup, type UserStore } from "@boni/store";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  setTrialSound,
  setTrials,
  sweepTrials,
  TRIAL_LIMITS,
  trialSound,
  trialsOf,
} from "./callTrials.ts";

const NOW = Date.UTC(2027, 0, 1, 12);
let dir: string;
let store: UserStore;
let sounds: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "boni-trials-"));
  store = openUserStore(join(dir, "store.db"));
  sounds = join(dir, "store", "call-trials");
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});
const one = (id: string, began = NOW, more: object = {}) => ({ id, began, ...more });
const ids = (now = NOW) => trialsOf(store, now).map((t) => t.id);

describe("the logs of his test calls (D-186)", () => {
  it("D-186 · the server has what the phone has now: what is deleted there goes here, and another phone's stays", () => {
    expect(setTrials(store, sounds, "d1", { trials: [one("a"), one("b", NOW + 1)] }, NOW)).toBe(
      "ok",
    );
    expect(setTrials(store, sounds, "d2", { trials: [one("c", NOW + 2)] }, NOW)).toBe("ok");
    expect(ids()).toEqual(["c", "b", "a"]);
    setTrials(store, sounds, "d1", { trials: [one("b", NOW + 1, { mark: "bad" })] }, NOW);
    expect(ids()).toEqual(["c", "b"]);
    expect(trialsOf(store, NOW)[1]).toMatchObject({ mark: "bad" });
    setTrials(store, sounds, "d1", { trials: [] }, NOW);
    setTrials(store, sounds, "d2", { trials: [] }, NOW);
    expect(store.setting(`${LIVE}call-trials`)).toBeNull();
  });

  it("D-186 · a week after it, a log is gone from the store, also of a phone heard of no more", () => {
    setTrials(store, sounds, "d1", { trials: [one("a"), one("b", NOW + 1000)] }, NOW);
    const week = NOW + TRIAL_LIMITS.keptMs;
    sweepTrials(store, sounds, week - 1);
    expect(ids()).toEqual(["b", "a"]);
    expect(ids(week)).toEqual(["b"]);
    sweepTrials(store, sounds, week);
    expect(store.setting(`${LIVE}call-trials`)).not.toContain('"a"');
    sweepTrials(store, sounds, week + 1000);
    expect(store.setting(`${LIVE}call-trials`)).toBeNull();
    // One that comes late already is not kept at all.
    setTrials(store, sounds, "d1", { trials: [one("a")] }, week);
    expect(store.setting(`${LIVE}call-trials`)).toBeNull();
  });

  it("D-186 · what is no log of a call is refused, and what there was stays", () => {
    setTrials(store, sounds, "d1", { trials: [one("a")] }, NOW);
    const many = Array.from({ length: TRIAL_LIMITS.trials + 1 }, (_, i) => one(`t${i}`));
    for (const bad of [
      null,
      {},
      { trials: "a" },
      { trials: many },
      { trials: [one("../a")] },
      { trials: [[]] },
      { trials: [{ id: "b" }] },
      { trials: [one("b", NOW + 3 * TRIAL_LIMITS.keptMs)] },
      { trials: [one("b", NOW, { events: "a".repeat(TRIAL_LIMITS.letters) })] },
    ])
      expect(setTrials(store, sounds, "d1", bad, NOW), JSON.stringify(bad)?.slice(0, 80)).toBe(
        "bad",
      );
    expect(ids()).toEqual(["a"]);
  });

  /** A WAV of so many samples, each its own number. */
  const wav = (samples: number) => {
    const b = Buffer.alloc(44 + samples * 2);
    b.write("RIFF");
    for (let i = 0; i < samples; i++) b.writeInt16LE(i % 30_000, 44 + i * 2);
    return b;
  };
  const files = () => (existsSync(sounds) ? readdirSync(sounds) : []);

  it("D-186 · the sound of one comes only when he sends it, is given in parts, and goes with its log", () => {
    setTrials(store, sounds, "d1", { trials: [one("a"), one("b")] }, NOW);
    expect(trialSound(store, sounds, "a", 0, 1000, NOW)).toBeNull();
    const sound = wav(32_000).toString("base64");
    expect(setTrialSound(store, sounds, "d1", "a", { sound }, NOW)).toBe("ok");
    expect(setTrialSound(store, sounds, "d1", "b", { sound }, NOW)).toBe("ok");
    const part = trialSound(store, sounds, "a", 1500, 1000, NOW);
    expect(part).toMatchObject({ ms: 2000, from: 1500, rate: 16_000 });
    const pcm = Buffer.from(part?.pcm_base64 ?? "", "base64");
    expect([pcm.length, pcm.readInt16LE(0)]).toEqual([500 * 32, 24_000]);
    // Told again the same, it stays; deleted on the phone, its sound goes; and a week after, with nobody there.
    setTrials(store, sounds, "d1", { trials: [one("b", NOW, { mark: "bad" })] }, NOW);
    expect(files()).toEqual(["d1_b.wav"]);
    expect(trialSound(store, sounds, "a", 0, 1000, NOW)).toBeNull();
    expect(trialSound(store, sounds, "b", 0, 1000, NOW)).not.toBeNull();
    const week = NOW + TRIAL_LIMITS.keptMs;
    expect(trialSound(store, sounds, "b", 0, 1000, week)).toBeNull();
    sweepTrials(store, sounds, week);
    expect(files()).toEqual([]);
  });

  it("D-186 · a phone with no session any more leaves none, nor does a sound that was left halfway", () => {
    for (const d of ["d1", "d2"]) setTrials(store, sounds, d, { trials: [one("a")] }, NOW);
    for (const d of ["d1", "d2"])
      setTrialSound(store, sounds, d, "a", { sound: wav(16).toString("base64") }, NOW);
    writeFileSync(join(sounds, "d2_a.wav.part"), "a");
    sweepTrials(store, sounds, NOW, () => true);
    expect(files().sort()).toEqual(["d1_a.wav", "d2_a.wav"]);
    sweepTrials(store, sounds, NOW, (d) => d === "d2");
    expect([files(), ids()]).toEqual([["d2_a.wav"], ["a"]]);
  });

  it("D-186 · neither a log nor a sound is in the daily copy", () => {
    setTrials(store, sounds, "d1", { trials: [one("a", NOW, { text: "amapola" })] }, NOW);
    const sound = wav(16).toString("base64");
    setTrialSound(store, sounds, "d1", "a", { sound }, NOW);
    const key = randomBytes(32);
    mkdirSync(join(dir, "copies"));
    store.backupTo(join(dir, "copies", "one"), key, join(dir, "copies", "files"));
    const back = join(dir, "back", "store.db");
    mkdirSync(join(dir, "back"));
    restoreBackup(join(dir, "copies", "one"), key, back);
    expect(readFileSync(back).includes("amapola")).toBe(false);
    expect(readdirSync(join(dir, "copies"), { recursive: true }).join()).not.toContain(
      "call-trials",
    );
  });

  it("D-186 · a sound of no kept call, of another phone's or of too much is not taken", () => {
    setTrials(store, sounds, "d1", { trials: [one("a")] }, NOW);
    const sound = wav(16).toString("base64");
    expect(setTrialSound(store, sounds, "d1", "z", { sound }, NOW)).toBe("gone");
    expect(setTrialSound(store, sounds, "d2", "a", { sound }, NOW)).toBe("gone");
    const long = wav((TRIAL_LIMITS.soundBytes - 44) / 2 + 2).toString("base64");
    for (const bad of [
      null,
      {},
      { sound: 1 },
      { sound: "hola" },
      { sound: `${sound}!` },
      { sound: long },
    ])
      expect(setTrialSound(store, sounds, "d1", "a", bad, NOW)).toBe("bad");
    expect(trialSound(store, sounds, "a", 0, 1000, NOW)).toBeNull();
    const most = wav((TRIAL_LIMITS.soundBytes - 44) / 2).toString("base64");
    expect(setTrialSound(store, sounds, "d1", "a", { sound: most }, NOW)).toBe("ok");
  });
});
