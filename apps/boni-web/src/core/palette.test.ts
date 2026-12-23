// The colours of the styles against what is under them, read from styles.css: a chart's tones (problem 280), the text on
// the accent (285), what is chosen (286), small text on every surface (510), a field's edge and an empty switch (511), a hint (512) and a dialog's lines (470).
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

describe.each([
  ["dark", dark],
  ["light", light],
])("small text in the %s theme (problem 510)", (_name, tokens) => {
  it.each(["--muted", "--bad", "--good", "--now"])(
    "%s reaches 4.5 to 1 on every surface",
    (text) => {
      for (const under of ["--bg", "--surface", "--surface-2", "--sidebar"])
        expect(ratio(rgb(tokens[text]), rgb(tokens[under])), under).toBeGreaterThanOrEqual(4.5);
    },
  );

  it("the count of the sidebar's chosen row does too", () => {
    const [r = 0, g = 0, b = 0, alpha = 0] = (tokens["--accent-soft"]?.match(/[\d.]+/g) ?? []).map(
      Number,
    );
    const row = over([r, g, b], alpha, rgb(tokens["--sidebar"]));
    expect(ratio(rgb(tokens["--muted"]), row)).toBeGreaterThanOrEqual(4.5);
  });
});

it("in the light theme a field's edge and an empty switch reach 3 to 1 on every surface (problem 511)", () => {
  for (const edge of ["--control", "--control-soft"])
    for (const under of ["--bg", "--surface", "--surface-2", "--sidebar"])
      expect(ratio(rgb(light[edge]), rgb(light[under])), under).toBeGreaterThanOrEqual(3);
  // A field has that edge, not a line's (a list or a button under it has a line's).
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const field =
    /(\.input|\.switch|-input|-search|-searchbar|-composer|-panel-find|-schema-find|input|select|textarea)$/;
  const edges = [...bare.matchAll(/([^{}]*)\{([^}]*)\}/g)].filter(
    ([, who = "", what = ""]) =>
      who.split(",").some((one) => field.test(one.trim())) && /var\(--(line|control)/.test(what),
  );
  expect(edges.length).toBeGreaterThan(10);
  for (const [, who = "", what] of edges)
    if (who.trim() !== ".find-input") expect(what, who).not.toContain("var(--line");
});

it("a hint is written in --muted and never fainter (problem 512)", () => {
  expect(css).toMatch(/\n::placeholder \{\n {2}color: var\(--muted\);\n {2}opacity: 1;\n\}/);
  const hints = [...css.matchAll(/([^{}]*)\{([^}]*)\}/g)].filter(
    ([, who = "", what = ""]) =>
      /::placeholder|\.doc-hint/.test(who) || what.includes("content: attr(data-placeholder"),
  );
  expect(hints.length).toBeGreaterThan(2);
  for (const [, who, what] of hints) expect(what, who).not.toContain("opacity: 0");
});

it("in the dark theme a dialog's lines stand out from it as they do in the light one (problem 470)", () => {
  const dialog = { ...dark, ...tokensOf(':root:not([data-theme="light"]) .modal') };
  for (const line of ["--line-soft", "--line"])
    expect(ratio(rgb(dialog[line]), rgb(dialog["--surface"]))).toBeGreaterThanOrEqual(
      ratio(rgb(light[line]), rgb(light["--surface"])),
    );
});
