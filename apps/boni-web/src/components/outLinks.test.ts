// A page outside Boni opens by the host (D-35): the desktop app's windows open nothing by themselves, so a plain link to
// one does nothing there, as those of «Tu plan de ChatGPT» did in Boni desktop 0.4.127.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const SRC = join(import.meta.dirname, "..");
const FILES = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter(
  (f) => /\.tsx?$/.test(f) && !f.includes(".test"),
);
const withText = (what: RegExp) =>
  FILES.filter((f) => what.test(readFileSync(join(SRC, f), "utf8"))).sort();

it("D-35 · a screen draws a link outside with `OutLink`, and only the host opens a window", () => {
  // «Hoy» has Boni Calendar's page, in this same tab, and only in a browser.
  expect(withText(/<a[\s>]/).filter((f) => f.endsWith(".tsx"))).toEqual([
    "components/OutLink.tsx",
    "components/TodayView.tsx",
  ]);
  expect(withText(/_blank|window\.open\(/)).toEqual(["host.ts"]);
});
