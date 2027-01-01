// The logs of the test calls that his phone keeps (D-186): what the server takes, for how long, and who has them.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LIVE, openUserStore, type UserStore } from "@boni/store";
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
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "boni-trials-"));
  store = openUserStore(join(dir, "store.db"));
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});
const one = (id: string, began = NOW, more: object = {}) => ({ id, began, ...more });
const ids = (now = NOW) => trialsOf(store, now).map((t) => t.id);

describe("the logs of his test calls (D-186)", () => {
  it("D-186 · the server has what the phone has now: what is deleted there goes here, and another phone's stays", () => {
    expect(setTrials(store, "d1", { trials: [one("a"), one("b", NOW + 1)] }, NOW)).toBe("ok");
    expect(setTrials(store, "d2", { trials: [one("c", NOW + 2)] }, NOW)).toBe("ok");
    expect(ids()).toEqual(["c", "b", "a"]);
    setTrials(store, "d1", { trials: [one("b", NOW + 1, { mark: "bad" })] }, NOW);
    expect(ids()).toEqual(["c", "b"]);
    expect(trialsOf(store, NOW)[1]).toMatchObject({ mark: "bad" });
    setTrials(store, "d1", { trials: [] }, NOW);
    setTrials(store, "d2", { trials: [] }, NOW);
    expect(store.setting(`${LIVE}call-trials`)).toBeNull();
  });

  it("D-186 · a week after it, a log is gone from the store, also of a phone heard of no more", () => {
    setTrials(store, "d1", { trials: [one("a"), one("b", NOW + 1000)] }, NOW);
    const week = NOW + TRIAL_LIMITS.keptMs;
    sweepTrials(store, week - 1);
    expect(ids()).toEqual(["b", "a"]);
    expect(ids(week)).toEqual(["b"]);
    sweepTrials(store, week);
    expect(store.setting(`${LIVE}call-trials`)).not.toContain('"a"');
    sweepTrials(store, week + 1000);
    expect(store.setting(`${LIVE}call-trials`)).toBeNull();
    // One that comes late already is not kept at all.
    setTrials(store, "d1", { trials: [one("a")] }, week);
    expect(store.setting(`${LIVE}call-trials`)).toBeNull();
  });

  it("D-186 · what is no log of a call is refused, and what there was stays", () => {
    setTrials(store, "d1", { trials: [one("a")] }, NOW);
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
      expect(setTrials(store, "d1", bad, NOW), JSON.stringify(bad)?.slice(0, 80)).toBe("bad");
    expect(ids()).toEqual(["a"]);
  });

  /** A WAV of so many samples, each its own number. */
  const wav = (samples: number) => {
    const b = Buffer.alloc(44 + samples * 2);
    b.write("RIFF");
    for (let i = 0; i < samples; i++) b.writeInt16LE(i % 30_000, 44 + i * 2);
    return b;
  };
  const sounds = (of: string) => store.setting(`${LIVE}call-trial-sound:${of}`);

  it("D-186 · the sound of one comes only when he sends it, is given in parts, and goes with its log", () => {
    setTrials(store, "d1", { trials: [one("a"), one("b")] }, NOW);
    expect(trialSound(store, "a", 0, 1000, NOW)).toBeNull();
    const sound = wav(32_000).toString("base64");
    expect(setTrialSound(store, "d1", "a", { sound }, NOW)).toBe("ok");
    expect(setTrialSound(store, "d1", "b", { sound }, NOW)).toBe("ok");
    const part = trialSound(store, "a", 1500, 1000, NOW);
    expect(part).toMatchObject({ ms: 2000, from: 1500, rate: 16_000 });
    const pcm = Buffer.from(part?.pcm_base64 ?? "", "base64");
    expect([pcm.length, pcm.readInt16LE(0)]).toEqual([500 * 32, 24_000]);
    // Told again the same, it stays; deleted on the phone, its sound goes; and a week after, with nobody there.
    setTrials(store, "d1", { trials: [one("b", NOW, { mark: "bad" })] }, NOW);
    expect([sounds("d1/a"), trialSound(store, "a", 0, 1000, NOW)]).toEqual([null, null]);
    expect(trialSound(store, "b", 0, 1000, NOW)).not.toBeNull();
    const week = NOW + TRIAL_LIMITS.keptMs;
    expect(trialSound(store, "b", 0, 1000, week)).toBeNull();
    sweepTrials(store, week);
    expect([sounds("d1/b"), store.setting(`${LIVE}call-trials-sent`)]).toEqual([null, null]);
  });

  it("D-186 · a sound of no kept call, of another phone's or of too much is not taken", () => {
    setTrials(store, "d1", { trials: [one("a")] }, NOW);
    const sound = wav(16).toString("base64");
    expect(setTrialSound(store, "d1", "z", { sound }, NOW)).toBe("gone");
    expect(setTrialSound(store, "d2", "a", { sound }, NOW)).toBe("gone");
    const long = wav((TRIAL_LIMITS.soundBytes - 44) / 2 + 2).toString("base64");
    for (const bad of [
      null,
      {},
      { sound: 1 },
      { sound: "hola" },
      { sound: `${sound}!` },
      { sound: long },
    ])
      expect(setTrialSound(store, "d1", "a", bad, NOW)).toBe("bad");
    expect(trialSound(store, "a", 0, 1000, NOW)).toBeNull();
    const most = wav((TRIAL_LIMITS.soundBytes - 44) / 2).toString("base64");
    expect(setTrialSound(store, "d1", "a", { sound: most }, NOW)).toBe("ok");
  });
});
