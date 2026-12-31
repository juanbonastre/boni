/**
 * No new circle of files (docs/principios.md, T-30): the ones there are, file by file, are in `circles-known.json`, a list
 * that may only shrink. A helper that closes a circle goes to a file of its own that imports neither side.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { circlesNow, circlesOf, importsOf } from "./circles.mjs";
import { ROOT } from "./map.mjs";

const known = JSON.parse(readFileSync(join(ROOT, "scripts/circles-known.json"), "utf8"));

test("T-30 · no file joins a circle of imports, and the known circles only shrink", () => {
  const { imports, circles } = circlesNow();
  const grown = circles
    .filter((c) => !known.some((k) => c.every((f) => k.includes(f))))
    .map((c) => {
      const old = known.find((k) => k.some((f) => c.includes(f))) ?? [];
      const joined = c.filter((f) => !old.includes(f));
      return joined.map((f) => `${f} → ${[...imports.get(f)].filter((x) => c.includes(x))}`);
    });
  assert.deepEqual(
    grown,
    [],
    "these files import one another now: move what they share to a file that imports neither (`node scripts/circles.mjs`)",
  );
  assert.deepEqual(
    known,
    circles,
    "a circle is smaller or gone: write scripts/circles-known.json as it is now",
  );
});

test("T-30 · a circle is found through any import that loads the file, and through no type", () => {
  const files = {
    "apps/x/src/a.ts": 'import { b } from "./b.ts";\nimport type { C } from "./c.ts";',
    "apps/x/src/b.ts": 'export {\n  c,\n  type D,\n} from "./c.ts";\nimport "./d.tsx";',
    "apps/x/src/c.ts":
      'import {\n  // It\'s "a"; no more.\n  a,\n} from "./a.ts";\nimport { z } from "@boni/views";',
    "apps/x/src/d.tsx": 'const a = () => import("./a.ts");\nexport type { A } from "./a.ts";',
    "apps/x/src/e.ts": 'export * from "./f/index.ts";\nimport A, { type B } from "./a.ts";',
    "apps/x/src/f/index.ts": 'import { e } from "../e.ts";',
  };
  const names = Object.keys(files);
  assert.deepEqual(circlesOf(importsOf(names, (f) => files[f])), [
    ["apps/x/src/a.ts", "apps/x/src/b.ts", "apps/x/src/c.ts"],
    ["apps/x/src/e.ts", "apps/x/src/f/index.ts"],
  ]);
});
