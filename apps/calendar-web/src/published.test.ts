// @vitest-environment node
/** What a published build has in it (A-64): the app as `pnpm build` makes it, in memory. */
import { fileURLToPath } from "node:url";
import { generateCollectionSample } from "@boni/calendar";
import { build, type Rolldown } from "vite";
import { afterEach, expect, it, vi } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
/** The titles of the invented events, those long enough to be nothing else in the app. */
const { rows } = generateCollectionSample({ anchorDay: 20_440, tz: "Europe/Madrid" });
const titles = [...new Set(rows.map((r) => String(r.values.title ?? "")))];
const invented = titles.filter((x) => x.length > 10);

async function built(): Promise<string> {
  const out = (await build({
    root,
    configFile: `${root}/vite.config.ts`,
    mode: "production",
    logLevel: "silent",
    build: { write: false, sourcemap: false, minify: false },
  })) as Rolldown.RolldownOutput;
  return out.output.map((f) => (f.type === "chunk" ? f.code : "")).join("\n");
}

afterEach(() => vi.unstubAllEnvs());

it("A-64 · a published build has nothing of the invented calendar; one for the tests has it", async () => {
  expect(invented.length).toBeGreaterThan(5);
  vi.stubEnv("BONI_TEST_PAGES", undefined);
  const published = await built();
  expect(published).toContain("Boni Calendar");
  expect(invented.filter((x) => published.includes(x))).toEqual([]);
  vi.stubEnv("BONI_TEST_PAGES", "1");
  const forTests = await built();
  expect(invented.filter((x) => !forTests.includes(x))).toEqual([]);
});
