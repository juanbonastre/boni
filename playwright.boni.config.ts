import { availableParallelism } from "node:os";
import { defineConfig } from "@playwright/test";
// A part of the app that fails as it is drawn fails the test, unless it put the fault (I-50).
import "./packages/faults/src/index.ts";

const PORT = 4174;

/**
 * Outside CI the suite runs on half the machine's cores, one spec file per worker at a time (task 197: on the laptop,
 * in power-saver, 26 minutes with one worker and 5.8 with four, the same 493 tests green and no time bound over its
 * limit). Every test opens its own page against the one preview server and fakes the server inside it, so no two
 * share state. CI keeps one worker: its time bounds fail there and were set on one (T-11). `ARGS="--workers=1"`
 * runs it the old way.
 */
const WORKERS = process.env.CI ? 1 : Math.max(1, Math.floor(availableParallelism() / 2));

export default defineConfig({
  testDir: "e2e-boni",
  timeout: 60_000,
  fullyParallel: false,
  workers: WORKERS,
  // In CI each failure is also an annotation, which the job `e2e` gathers from every shard (T-21).
  reporter: process.env.CI ? [["list"], ["github"]] : [["list"]],
  // Reference captures (e2e-boni/screens.spec.ts) are made on CI's machine, whose fonts are not this computer's: only
  // CI compares them; a new one comes from the «screens» workflow (docs/principios.md, I-07).
  ignoreSnapshots: !process.env.CI,
  snapshotPathTemplate: "{testDir}/__screens__/{arg}{ext}",
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1280, height: 900 },
    // The system's Google Chrome, here and in CI (GitHub's Ubuntu runners have it): installing Playwright's own
    // browser with its system packages took from 12 s to over 10 min per job (apt), most of the CI's time.
    channel: "chrome",
    colorScheme: "dark",
    locale: "es-ES",
    timezoneId: "Europe/Madrid",
  },
  webServer: {
    command: `pnpm --filter @boni/boni-web build && pnpm --filter @boni/boni-web exec vite preview --port ${PORT} --strictPort`,
    port: PORT,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
