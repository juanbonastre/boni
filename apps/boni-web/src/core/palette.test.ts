// The colours of the styles against what is under them, read from styles.css: a chart's tones (problem 280), the text on
// the accent (285) and what is chosen (286), in both themes.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PALETTE, toneOf } from "./palette.ts";

const css = readFileSync(join(import.meta.dirname, "..", "styles.css"), "utf8");
const tokensOf = (selector: string) => {
  const at = css.indexOf(`${selector} {`);
  return Object.fromEntries(
    [...css.slice(at, css.indexOf("\n}", at)).matchAll(/(--[\w-]+): (.+?);/g)].map((m) => [
      m[1] as string,
      m[2] as string,
    ]),
  );
};
const dark = tokensOf(":root");
const light = { ...dark, ...tokensOf(':root[data-theme="light"]') };
type Rgb = number[];
const rgb = (c = ""): Rgb => [1, 3, 5].map((i) => Number.parseInt(c.slice(i, i + 2), 16));
const over = (top: Rgb, alpha: number, under: Rgb) =>
  top.map((v, i) => v * alpha + (under[i] ?? 0) * (1 - alpha));
const luminance = (c: Rgb) => {
  const [r = 0, g = 0, b = 0] = c.map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: Rgb, b: Rgb) => {
  const [hi = 0, lo = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe.each([
  ["dark", dark],
  ["light", light],
])("the colours in the %s theme", (_name, tokens) => {
  const surface = rgb(tokens["--surface"]);

  it.each(PALETTE)("a chart in «$name» stands out, and its last bar, fainter, from both", (c) => {
    const tone = rgb(tokens[`--tone-${c.name}`]);
    for (const under of ["--surface", "--surface-2"])
      expect(ratio(tone, rgb(tokens[under]))).toBeGreaterThanOrEqual(3);
    // The period in progress is drawn at 55 % (Chart.tsx).
    const faint = over(tone, 0.55, surface);
    expect(ratio(faint, surface)).toBeGreaterThanOrEqual(2);
    expect(ratio(faint, tone)).toBeGreaterThanOrEqual(1.7);
  });

  it("text on the accent reads, at rest, under the pointer and pressed", () => {
    const [accent, ink] = [rgb(tokens["--accent"]), rgb(tokens["--on-accent"])];
    const hover = over(accent, 0.88, rgb(tokens["--text"]));
    for (const back of [accent, hover, over(accent, 0.9, [0, 0, 0])])
      expect(ratio(back, ink)).toBeGreaterThanOrEqual(4.5);
  });
});

it("nothing paints its own white on the accent", () => {
  const rules = css.match(/\{[^{}]*background: var\(--accent\);[^{}]*\}/g) ?? [];
  expect(rules.length).toBeGreaterThan(10);
  expect(rules.filter((r) => /(^|[^-])color: (#|white)/.test(r))).toEqual([]);
});

it("a kept chart keeps its colour, in the theme's tone; one outside the palette stays as it is", () => {
  expect(PALETTE.map((c) => toneOf(c.hex))).toEqual(PALETTE.map((c) => `var(--tone-${c.name})`));
  expect(PALETTE.map((c) => dark[`--tone-${c.name}`])).toEqual(PALETTE.map((c) => c.hex));
  expect([toneOf("#123456"), toneOf(null), toneOf(undefined)]).toEqual(["#123456", null, null]);
});
