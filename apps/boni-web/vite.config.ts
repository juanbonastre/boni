import { timeouts } from "@boni/pace";
import { suite } from "@boni/pace/suite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// `pnpm dev` talks to a real server through the dev proxy (BONI_SERVER=https://...), since the API
// has no CORS: in the desktop app requests go through the main process instead.
const server = process.env.BONI_SERVER;

export default defineConfig({
  plugins: [react()],
  base: "./",
  server: {
    port: 5174,
    strictPort: true,
    ...(server ? { proxy: { "/api": { target: server, changeOrigin: true, secure: true } } } : {}),
  },
  build: { target: "es2022", sourcemap: true },
  // vitest's limits by how loaded the machine is (T-11): the first test of a file that loads the whole app took more than
  // the fixed 5 s on a machine just started. The files that bound time run alone, after the rest (T-12, task 155).
  test: {
    environment: "happy-dom",
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["src/endTimers.test-util.ts"],
    ...timeouts(),
    ...suite(import.meta.dirname),
  },
});
