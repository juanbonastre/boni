import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { PHONE_QUERY } from "../host.ts";

it("every rule of styles.css for the phone's width is for a phone held sideways too, as the layout is (328)", () => {
  const css = readFileSync(join(import.meta.dirname, "../styles.css"), "utf8");
  const queries = [...css.matchAll(/@media ([^{]*max-width: 6[34]\d(?:\.\d+)?px[^{]*)\{/g)].map(
    (m) => (m[1] ?? "").replace(/\s+/g, " ").trim(),
  );
  expect(queries.length).toBeGreaterThan(0);
  expect([...new Set(queries)]).toEqual([PHONE_QUERY]);
});
