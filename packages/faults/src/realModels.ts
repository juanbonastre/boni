/**
 * A test never asks a real model, which is paid for by whoever holds the key: whatever key of one the shell has is
 * taken out before any test or its server starts, and a test that needs one gives an invented key (T-29). Every
 * Playwright configuration, the unit tests of who reads those keys and the server the suites start load this file.
 * Only a run its owner approved keeps them, and says so: `BONI_REAL_MODELS=approved`. The evaluations of
 * `packages/agent/eval` and `apps/server/eval` are no tests and don't load it.
 */
const KEYS = ["ANTHROPIC_API_KEY", "OPENROUTER_API_KEY", "TYPESAFE_API_KEY"];

if (process.env.BONI_REAL_MODELS !== "approved") for (const key of KEYS) delete process.env[key];
