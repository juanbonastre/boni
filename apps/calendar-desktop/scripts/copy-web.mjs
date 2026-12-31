// Copies the built web UI next to the shell so electron-builder can package it.
import { cpSync, existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "..", "..", "calendar-web", "dist");
const dst = join(here, "..", "web");
if (!existsSync(join(src, "index.html"))) throw new Error("Build the web UI first: pnpm build");
// A build for the tests or the bench has the invented calendar in it (A-64): only the bench asks for that one.
if (existsSync(join(src, "embed.html")) && !process.env.BONI_TEST_PAGES)
  throw new Error("That web UI was built for the tests: build it again with pnpm build");
rmSync(dst, { recursive: true, force: true });
cpSync(src, dst, { recursive: true });
