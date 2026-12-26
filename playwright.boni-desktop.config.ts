import { availableParallelism } from "node:os";
import { defineConfig } from "@playwright/test";
// A part of the app that fails as it is drawn fails the test, unless it put the fault (I-50).
import "./packages/faults/src/index.ts";

/**
 * Boni's desktop app (apps/boni-desktop) driven for real: Electron with a temporary profile, the real server
 * started locally with an invented account and an invented vault imported as its collections. Run with
 * `make e2e-boni-desktop`: on a virtual screen, here and in CI (I-06, T-08).
 *
 * Outside CI up to three spec files run at once (task 197: on the laptop, in power-saver, 11.5 minutes with one worker
 * and 3.9 with three, the same 101 tests green): each file starts its own server on a port the system gives, with its
 * own temporary folder and profile. Three is what was measured: each worker runs Electron, a server and its box. CI
 * keeps one: its time bounds fail there and were set on one (T-11). `ARGS="--workers=1"` runs it the old way.
 */
const WORKERS = process.env.CI
  ? 1
  : Math.max(1, Math.min(3, Math.floor(availableParallelism() / 2)));

export default defineConfig({
  testDir: "e2e-boni-desktop",
  timeout: 120_000,
  workers: WORKERS,
  // In CI each failure is also an annotation, which the job `e2e` gathers from every shard (T-21).
  reporter: process.env.CI ? [["list"], ["github"]] : [["list"]],
});
