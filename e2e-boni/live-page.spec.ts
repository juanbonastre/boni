/**
 * An open page shows what changes elsewhere (task 279) without disturbing who is in it, and asks only for what changed:
 * its figures and bars, and the list of what one counts, over the books of the stand-in server. With the real server, its charts and what an
 * automation feeds too: e2e-boni-desktop/live-page.spec.ts.
 */

import { expect, type Locator, type Page, test } from "@playwright/test";
import { arrow, step } from "./automation-data.ts";
import { BEFORE } from "./automations-kit.ts";
import { elsewhere, type FakePage, fault, hurry, openApp, recorded } from "./fixtures.ts";

const data = { collection: "t_libro", measure: "count", period: "all" };
const lines = (n: number, id: string) =>
  Array.from({ length: n }, (_, i) => ({ id: `${id}${i}`, type: "text", text: `Línea ${i}` }));
const FIGURES: FakePage = {
  id: "p_vivo",
  title: "Lecturas",
  spec: {
    version: 1,
    blocks: [
      { id: "b_n", type: "number", title: "Cuántos", ...data },
      { id: "b_b", type: "bars", title: "Por título", groupBy: "f_titulo", ...data },
      ...lines(30, "b_t"),
    ],
  },
};
const open = async (page: Page, over: Record<string, unknown> = {}) => {
  await openApp(page, "/?still", { changes: true, pages: [FIGURES], ...over } as never);
  await page
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name: "Lecturas", exact: true })
    .click();
  await expect(number(page)).toHaveText("3");
};
const number = (page: Page) => page.locator('[data-block="b_n"] .kpi-value');
const bars = (page: Page) => page.locator('[data-block="b_b"]');
const add = (page: Page, title: string) =>
  elsewhere(page, "POST", "api/data/types/t_libro/rows", { values: { f_titulo: title } });
/** How many of the app's requests start with `what`. */
const asked = async (page: Page, what: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(what)).length;
const CHANGES = "GET api/data/changes";
const BLOCKS = "POST api/data/blocks";
/** The app has asked what changed `n` times more. */
const looks = async (page: Page, n = 1) => {
  const was = await asked(page, CHANGES);
  await expect
    .poll(() => asked(page, CHANGES), { timeout: 15_000 })
    .toBeGreaterThanOrEqual(was + n);
};
const seen = (page: Page, state: "visible" | "hidden") =>
  page.evaluate((s) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => s });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);

test.use({ viewport: { width: 1440, height: 900 } });

test("A-63 · a figure and its bars move by themselves, with one request for them, and none for what is not theirs or with the page out of sight", async ({
  page,
}) => {
  await open(page);
  await looks(page);
  const before = await asked(page, BLOCKS);
  // Another page changed: none of the figures' business.
  await elsewhere(page, "POST", "api/pages", { title: "Otra" });
  await looks(page);
  expect(await asked(page, BLOCKS)).toBe(before);
  await add(page, "Bestiario");
  await expect(number(page)).toHaveText("4");
  await expect(bars(page)).toContainText("Bestiario");
  await looks(page);
  expect(await asked(page, BLOCKS)).toBe(before + 1);
  // Out of sight nothing is asked; back, what changed meanwhile comes at once.
  await seen(page, "hidden");
  const quiet = await asked(page, "GET api/data/");
  await add(page, "Final del juego");
  await page.waitForTimeout(4500);
  expect(await asked(page, "GET api/data/")).toBe(quiet);
  await seen(page, "visible");
  await expect(number(page)).toHaveText("5", { timeout: 3000 });
});

test("A-63 · his own change in a table of the page moves them once, and is not asked for again as another's", async ({
  page,
}) => {
  await hurry(page);
  const blocks = [
    {
      id: "b_n",
      type: "number",
      title: "Páginas",
      collection: "t_libro",
      measure: "sum",
      field: "f_paginas",
      period: "all",
    },
    { id: "b_db", type: "database", source: "t_libro", view: { layout: "table" } },
  ];
  await openApp(page, "/?still", {
    changes: true,
    pages: [{ id: "p_vivo", title: "Lecturas", spec: { version: 1, blocks } }],
  });
  const row = page.locator('[data-block="b_db"] .db-table tbody tr').first();
  await page
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name: "Lecturas", exact: true })
    .click();
  // A table's rows go by a longer path, which starts the same.
  const figures = async () =>
    (await recorded(page)).requests.filter((r) => r.split(" ").slice(0, 2).join(" ") === BLOCKS)
      .length;
  await expect(row).toBeVisible();
  // Its figure first: «—» while it comes is not one, and any figure would do as another (task 438).
  await expect(number(page)).toHaveText(/\d/);
  const had = await number(page).textContent();
  await looks(page);
  await row.locator("td").nth(3).locator(".db-cell").click();
  await page.locator("input.db-input").fill("9712");
  await page.locator("input.db-input").press("Enter");
  await expect(number(page)).not.toHaveText(had as string);
  await looks(page, 2);
  const once = await figures();
  await looks(page, 2);
  expect(await figures()).toBe(once);
});

test("A-63 · writing in the page, the line and the caret stay where they were though the bars over it grow", async ({
  page,
}) => {
  await hurry(page);
  await open(page);
  const line = page.locator('[data-block="b_t12"] .blk-input');
  await line.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" y sig", { delay: 30 });
  const top = (await line.boundingBox())?.y as number;
  const tall = (await bars(page).boundingBox())?.height as number;
  for (const t of ["Uno", "Dos", "Tres", "Cuatro"]) await add(page, t);
  // He goes on writing as they come.
  for (let i = 0; i < 40 && (await number(page).textContent()) !== "7"; i++)
    await page.keyboard.type("a", { delay: 250 });
  await expect(number(page)).toHaveText("7");
  await page.keyboard.type("ue");
  await expect(line).toHaveText(/^Línea 12 y siga*ue$/);
  expect((await bars(page).boundingBox())?.height).toBeGreaterThan(tall + 20);
  expect(Math.abs(((await line.boundingBox())?.y as number) - top)).toBeLessThan(2);
});

test("A-63 · with words of a figure selected nothing changes under them; let go, it comes", async ({
  page,
}) => {
  await hurry(page);
  await open(page);
  const select = (on: boolean) =>
    page.evaluate((on) => {
      const s = document.getSelection() as Selection;
      s.removeAllRanges();
      const el = document.querySelector('[data-block="b_b"] h2');
      if (on && el) s.selectAllChildren(el);
    }, on);
  await select(true);
  await add(page, "Bestiario");
  await looks(page, 2);
  await expect(number(page)).toHaveText("3");
  expect(await page.evaluate(() => String(document.getSelection()))).toContain("Por título");
  await select(false);
  await expect(number(page)).toHaveText("4", { timeout: 10_000 });
});

test("A-63 · when what changed cannot be read, or never answers, they keep what they had with no word of it, and come later", async ({
  page,
}) => {
  await hurry(page);
  await open(page);
  for (const [title, broken, now] of [
    ["Uno", { on: BLOCKS, status: 500 }, "4"],
    ["Dos", { on: BLOCKS, cutAfter: 300 }, "5"],
    ["Tres", { on: "GET api/data/changes" }, "6"],
  ] as const) {
    const had = (await number(page).textContent()) as string;
    await fault(page, broken);
    const before = await asked(page, broken.on);
    await add(page, title);
    await expect.poll(() => asked(page, broken.on), { timeout: 15_000 }).toBeGreaterThan(before);
    await page.waitForTimeout(500);
    await expect(number(page)).toHaveText(had);
    await expect(page.locator('[data-block="b_n"] .kpi-note')).toHaveText("Desde siempre");
    await expect(page.locator(".toast")).toHaveCount(0);
    await fault(page, null);
    await expect(number(page)).toHaveText(now, { timeout: 20_000 });
  }
});

test("A-63 · the list of what a figure counts goes on adding up to it", async ({ page }) => {
  await hurry(page);
  await open(page);
  await page.locator('[data-block="b_n"] button.kpi').click();
  const count = page.locator(".rows-panel-count");
  await expect(count).toContainText("3 filas");
  await add(page, "Bestiario");
  await expect(count).toContainText("4 filas", { timeout: 10_000 });
  await expect(number(page)).toHaveText("4");
  // Refused, or never answered, it stays as it was with no word of it, and comes later.
  for (const [title, how, was, now] of [
    ["Uno", { status: 500 }, "4 filas", "5 filas"],
    ["Dos", { cutAfter: 300 }, "5 filas", "6 filas"],
  ] as const) {
    const on = "POST api/data/blocks/rows";
    await fault(page, { on, ...how });
    const before = await asked(page, on);
    await add(page, title);
    await expect.poll(() => asked(page, on), { timeout: 15_000 }).toBeGreaterThan(before);
    await page.waitForTimeout(500);
    await expect(count).toContainText(was);
    await expect(page.locator(".rows-panel .form-error")).toHaveCount(0);
    await fault(page, null);
    await expect(count).toContainText(now, { timeout: 20_000 });
  }
});

test("A-63 · a chart and a block fed by an automation are asked again alone, and when that fails they keep what they had with no word of it", async ({
  page,
}) => {
  await hurry(page);
  const flow = "a_01jx8tota5m7n9q2r4t6v8w0y1";
  const fed = { id: "b_f", type: "number", title: "Total", ...data, feed: { flow, inputs: {} } };
  const blocks = [fed, { id: "b_c", type: "chart", chart: "monthly-spending" }];
  const euros = {
    as: "number",
    value: 25.5,
    of: { key: "a", name: "Importe", type: "money", measure: "sum", unit: "EUR" },
  };
  await openApp(page, "/?still", {
    changes: true,
    pages: [{ id: "p_vivo", title: "Lecturas", spec: { version: 1, blocks } }],
    automations: [
      {
        id: flow,
        name: "Total del mes",
        updated: 1761900000000,
        steps: [
          step("s_inicio", "Inicio", "manual", { fields: [], startFrom: ["page"] }),
          step("s_buscar", "Buscar", "collection", { action: "find", collection: "libro" }),
        ],
        arrows: [arrow("s_inicio", "s_buscar")],
        published: { versions: 1 },
        feeds: { "": euros },
      },
    ],
    agent: BEFORE(),
  } as never);
  await page
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name: "Lecturas", exact: true })
    .click();
  const kpi = page.locator('[data-block="b_f"]');
  const chart = page.locator('[data-block="b_c"]');
  await expect(kpi.locator(".kpi-value")).toHaveText(/25,50/);
  await expect(chart.locator(".card-total-value")).toBeVisible();
  await looks(page);
  // Without the time under them, which is another when a new answer comes in the next minute.
  const says = async (l: Locator) => (await l.innerText()).replace(/\d+:\d\d/g, "");
  const [saidFed, saidChart] = [await says(kpi), await says(chart)];
  const FEED = "POST api/pages/p_vivo/feed";
  const CHART = "GET api/v1/charts/monthly-spending/data";
  for (const on of [FEED, CHART]) {
    const other = on === FEED ? CHART : FEED;
    const had = [await asked(page, on), await asked(page, other)];
    await fault(page, { on, status: 500 });
    await add(page, `Libro ${on.length}`);
    await expect.poll(() => asked(page, on), { timeout: 15_000 }).toBeGreaterThan(had[0] as number);
    await expect
      .poll(() => asked(page, other), { timeout: 15_000 })
      .toBeGreaterThan(had[1] as number);
    await page.waitForTimeout(500);
    expect(await says(kpi)).toBe(saidFed);
    expect(await says(chart)).toBe(saidChart);
    await fault(page, null);
    const tried = await asked(page, on);
    await expect.poll(() => asked(page, on), { timeout: 25_000 }).toBeGreaterThan(tried);
  }
  // Only the block that changed is asked for, and once it came nothing more is.
  const last = (await recorded(page)).requests.filter((r) => r.startsWith(FEED)).at(-1);
  expect(last).toContain('"blocks":["b_f"]');
  const done = [await asked(page, FEED), await asked(page, CHART)];
  await looks(page, 2);
  expect([await asked(page, FEED), await asked(page, CHART)]).toEqual(done);
});

test("A-63 · over a server from before nothing new is asked, and its figures wait for the window as they did", async ({
  page,
}) => {
  await hurry(page);
  await open(page, { beforeMade: true });
  const before = await asked(page, CHANGES);
  await page.waitForTimeout(4500);
  expect(await asked(page, CHANGES)).toBe(before);
});

test.describe("on the phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("A-63 · a page open on the phone moves too, in English", async ({ page }) => {
    await hurry(page);
    await openApp(page, "/?still", {
      changes: true,
      pages: [FIGURES],
      language: "en",
    } as never);
    await page.getByRole("button", { name: "Pages", exact: true }).tap();
    await page.getByRole("button", { name: "Lecturas" }).first().tap();
    await expect(number(page)).toHaveText("3");
    await add(page, "Bestiario");
    await expect(number(page)).toHaveText("4", { timeout: 10_000 });
    await expect(page.locator('[data-block="b_n"] .kpi-note')).toHaveText("All time");
    // The list of what it counts, over the page.
    await page.locator('[data-block="b_n"] button.kpi').tap();
    await expect(page.locator(".rows-panel-count")).toContainText("4 rows");
    await add(page, "Final del juego");
    await expect(page.locator(".rows-panel-count")).toContainText("5 rows", { timeout: 10_000 });
  });
});
