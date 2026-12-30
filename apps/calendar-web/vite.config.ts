import { fileURLToPath } from "node:url";
import { timeouts } from "@boni/pace";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { scopeCss } from "./scopeCss.ts";

export default defineConfig(({ command }) => ({
  // The invented calendar (`?sample`) is for development, the tests and the bench: a published build goes without it,
  // and nothing in the page can bring it (A-64).
  define: {
    "import.meta.env.BONI_SAMPLE": JSON.stringify(
      command === "serve" || !!process.env.BONI_TEST_PAGES,
    ),
  },
  plugins: [react()],
  base: "./",
  css: { postcss: { plugins: [scopeCss()] } },
  server: { port: 5173, strictPort: true },
  build: {
    target: "es2022",
    sourcemap: true,
    // The e2e tests also need the page that mounts the app inside another app (embed.html).
    ...(process.env.BONI_TEST_PAGES
      ? {
          rolldownOptions: {
            input: {
              main: fileURLToPath(new URL("index.html", import.meta.url)),
              embed: fileURLToPath(new URL("embed.html", import.meta.url)),
            },
          },
        }
      : {}),
  },
  // vitest's limits by the machine's load (T-11), read only when the tests start, never for a build.
  test: {
    environment: "happy-dom",
    include: ["src/**/*.test.{ts,tsx}"],
    ...(process.env.VITEST ? timeouts() : {}),
  },
}));
