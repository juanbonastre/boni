import { defineConfig } from "@playwright/test";
// T-29: no key of a model reaches the walk.
import "./packages/faults/src/index.ts";
import boni from "./playwright.boni.config.ts";

/**
 * The walk (walk/walk.spec.ts): no test of a claim, so it is not in `make e2e-boni` nor in the check a pull request
 * must pass. Several at once: it bounds no time.
 */
export default defineConfig({
  ...boni,
  testDir: "walk",
  timeout: 240_000,
  fullyParallel: true,
  workers: 4,
});
