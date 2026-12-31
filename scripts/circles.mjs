/**
 * The circles of the source files (T-30): files that import one another, straight or through others, so none of them can
 * be read, tried or loaded without the rest. `import type` is erased and an `import()` waits: neither ties anything.
 * `node scripts/circles.mjs` prints each circle there is now and the imports that make it.
 */
import { readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { ROOT, trackedFiles } from "./map.mjs";

/** An import that loads a file; its braces are read whole, so a comment in them may say anything but a brace. */
const IMPORT =
  /^(?:import|export)\s+(?!type\b)(?:(?:[\w$]+\s*,?\s*)?(?:\{[^}]*\}|\*(?:\s+as\s+[\w$]+)?)?\s*from\s+)?["'](\.[^"']+)["']/gm;

/** The source files of the apps and packages: not their tests, which nothing imports, nor what is generated. */
export const isSource = (f) =>
  /^(apps|packages)\/[^/]+\/src\/.*\.tsx?$/.test(f) && !/\.(test|test-util|gen|d)\.tsx?$/.test(f);

/** By file, the files it loads: `read(file)` gives its text. */
export function importsOf(files, read) {
  const all = new Set(files);
  return new Map(
    files.map((f) => {
      const to = new Set();
      for (const [, name] of read(f).matchAll(IMPORT)) {
        const at = normalize(join(dirname(f), name));
        const file = [at, `${at}.ts`, `${at}.tsx`, `${at}/index.ts`].find((x) => all.has(x));
        if (file) to.add(file);
      }
      return [f, to];
    }),
  );
}

/** The groups of files that reach one another (Tarjan's strongly connected components), each sorted, the largest first. */
export function circlesOf(imports) {
  const index = new Map();
  const low = new Map();
  const stack = [];
  const out = [];
  const visit = (f) => {
    index.set(f, index.size);
    low.set(f, index.get(f));
    stack.push(f);
    for (const to of imports.get(f)) {
      if (!index.has(to)) visit(to);
      if (stack.includes(to)) low.set(f, Math.min(low.get(f), low.get(to)));
    }
    if (low.get(f) !== index.get(f)) return;
    const group = stack.splice(stack.indexOf(f));
    if (group.length > 1 || imports.get(f).has(f)) out.push(group.sort());
  };
  for (const f of imports.keys()) if (!index.has(f)) visit(f);
  return out.sort((a, b) => b.length - a.length || (a[0] < b[0] ? -1 : 1));
}

export const circlesNow = () => {
  const imports = importsOf(trackedFiles(".").filter(isSource), (f) =>
    readFileSync(join(ROOT, f), "utf8"),
  );
  return { imports, circles: circlesOf(imports) };
};

if (process.argv[1] === import.meta.filename) {
  const { imports, circles } = circlesNow();
  for (const c of circles) {
    console.log(`${c.length} files:`);
    for (const f of c)
      console.log(`  ${f} → ${[...imports.get(f)].filter((x) => c.includes(x)).join(", ")}`);
  }
}
