// Every window of the app, and every route that saves or deletes, is in one of the tests by family (D-150): the test of
// its family has a step for it, a browser spec breaks its answer on purpose, or the register says where it is looked at.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { ELSEWHERE, WINDOWS } from "../../../e2e-boni-desktop/families.ts";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const specs = ["e2e-boni", "e2e-boni-desktop"].flatMap((dir) =>
  readdirSync(join(ROOT, dir))
    .filter((f) => f.endsWith(".spec.ts"))
    .map((name) => ({ name, text: read(`${dir}/${name}`) })),
);
const steps = specs.find((s) => s.name === "families.spec.ts")?.text ?? "";

/** Whether `where`, «file › words of a test's title», is there. */
const isThere = (where: string) => {
  const [name, words] = where.split(" › ");
  return !!words && specs.some((s) => s.name === name && s.text.includes(words));
};

const routes = [
  ...read("apps/server/src/routes.ts").matchAll(/"((?:PUT|DELETE) \/api\/[^"]+)"/g),
].map((m) => m[1] as string);
/** What the specs break on purpose, as `fault` and the stand-in's answers name it: «PUT api/data/rows/r_1». */
const broken = specs.flatMap((s) =>
  [
    ...s.text.matchAll(/\bon: ["`]((?:PUT|DELETE) api\/[^"`]*)["`]/g),
    ...s.text.matchAll(/["`]((?:PUT|DELETE) api\/[^"`]*)["`]: \[?\s*\{ __status: [45]/g),
  ].map((m) => (m[1] as string).replace(/\$\{[^}]*\}/g, "x").replace(/\?.*|\/$/g, "")),
);
const isBroken = (route: string) => {
  const asked = route.replace(" /", " ");
  const whole = new RegExp(`^${asked.replace(/:\w+/g, "[^/]+")}$`);
  // One that names all before the ids it ends in breaks every one of them; never a route that goes on after them.
  const start = asked.replace(/(\/:\w+)+$/, "");
  const all = new RegExp(`^${start.replace(/:\w+/g, "[^/]+")}$`);
  return broken.some((b) => whole.test(b) || (asked !== start && all.test(b)));
};
const inStep = (route: string) => steps.includes(`"${route}"`);

it("D-150 · every route that saves or deletes is broken on purpose, or done and undone, by some test", () => {
  expect(routes.length).toBeGreaterThan(50);
  expect(routes.filter((r) => !inStep(r) && !isBroken(r) && !(r in ELSEWHERE))).toEqual([]);
  // The register says nothing that is not so any more.
  expect(
    Object.keys(ELSEWHERE).filter((r) => !routes.includes(r) || inStep(r) || isBroken(r)),
  ).toEqual([]);
  expect(
    Object.values(ELSEWHERE).flatMap((x) => ("test" in x && !isThere(x.test) ? [x.test] : [])),
  ).toEqual([]);
  // One that no app asks for is not asked for: neither by its method, on a screen, nor by its path, anywhere.
  const web = readdirSync(join(ROOT, "apps/boni-web/src"), { recursive: true, encoding: "utf8" });
  for (const [r, x] of Object.entries(ELSEWHERE)) {
    if (!("nobody" in x)) continue;
    const where = x.nobody.includes("/") ? /(?<!\.test)\.tsx?$/ : /(?<!\.test)\.tsx$/;
    const asks = web.filter(
      (f) => where.test(f) && read(`apps/boni-web/src/${f}`).includes(x.nobody),
    );
    expect(asks, r).toEqual([]);
  }
});

it("D-150 · every window the app draws by itself is in the family of windows", () => {
  const drawn: Record<string, number> = {};
  const files = readdirSync(join(ROOT, "apps/boni-web/src"), { recursive: true, encoding: "utf8" });
  for (const f of files.filter((x) => x.endsWith(".tsx") && !x.endsWith(".test.tsx"))) {
    const n = [...read(`apps/boni-web/src/${f}`).matchAll(/[ \n]role="dialog"/g)].length;
    if (n) drawn[f.replaceAll("\\", "/")] = n;
  }
  expect(Object.fromEntries(Object.entries(WINDOWS).map(([f, x]) => [f, x.n]))).toEqual(drawn);
  for (const [f, x] of Object.entries(WINDOWS)) {
    expect((x.steps ?? []).length > 0 || !!x.test, f).toBe(true);
    for (const step of x.steps ?? []) expect(steps, f).toMatch(new RegExp(`"?${step}"?: \\{`));
    if (x.test) expect(isThere(x.test), x.test).toBe(true);
  }
});
