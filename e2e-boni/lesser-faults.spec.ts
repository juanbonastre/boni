import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import { EXAMPLES, elsewhere, fault, type Options, openApp } from "./fixtures.ts";
import { textMark } from "./server-rules.ts";

/** The lesser faults a search left written down (task 245): each as it is met, on a computer and on a phone. */
const phone = async (browser: Browser, options: Options = {}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 800 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await openApp(page, "/?still", options);
  return page;
};

/** A year of refunds, or of months that go both ways. */
const year = (kind: string, values: number[], split?: number[]): Record<string, string> => {
  const data = JSON.parse(EXAMPLES["chart-monthly-spending.json"]!);
  const points = (of: number[]) =>
    data.series[0].points.map((p: object, i: number) => ({ ...p, value: of[i]!, no_data: false }));
  const series = [{ ...data.series[0], points: points(values) }];
  if (split) series.push({ ...data.series[0], key: "b", name: "Otra", points: points(split) });
  const total = values.reduce((sum, v) => sum + v, 0);
  return {
    "chart-monthly-spending.json": JSON.stringify({
      ...data,
      kind,
      series,
      total,
      average: split ? null : total / values.length,
    }),
  };
};
const BACK = [-316, -497, -813, -719, -120, -390, -205, -870, -363, -10, -302, -100];
const MIXED = [316, -497, 813, -719, 120, 390, -205, 870, -363, 10, -302, 100];

/** Each bar of a chart and its baseline, as painted. */
const painted = (chart: Locator) =>
  chart.evaluate((el) => {
    const line = el.querySelector("svg .baseline")!.getBoundingClientRect();
    return {
      line: { x: line.x, y: line.y },
      bars: [...el.querySelectorAll("svg path[fill], svg rect[fill]")]
        .map((p) => p.getBoundingClientRect())
        .map((r) => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom })),
    };
  });

for (const size of ["computer", "phone"] as const)
  test(`task 245 · a chart of negative values draws its bars from zero, down or to the left, on a ${size}`, async ({
    page: wide,
    browser,
  }) => {
    const open = async (examples: Record<string, string>) => {
      if (size === "computer") {
        await wide.setViewportSize({ width: 1280, height: 900 });
        await openApp(wide, "/?still", { examples });
        return { page: wide, chart: ".doc-charts .chart-card .chart" };
      }
      const page = await phone(browser, { examples });
      await page.locator(".m-chart-row", { hasText: "Gasto por mes" }).tap();
      return { page, chart: ".m-chart-body .chart" };
    };
    for (const [name, kind, values, split] of [
      ["back-bar", "bar", BACK],
      ["mixed-bar", "bar", MIXED],
      ["back-hbar", "hbar", BACK],
      ["mixed-hbar", "hbar", MIXED],
      ["stack", "stacked_bar", MIXED, BACK],
      ["back-line", "line", BACK],
      ["mixed-area", "area", MIXED],
    ] as [string, string, number[], number[]?][]) {
      const { page, chart } = await open(year(kind, values, split));
      const where = page.locator(chart).nth(size === "computer" ? 1 : 0);
      await expect(where.locator("svg .data-label, svg .t-value").first()).toBeVisible();
      const { line, bars } = await painted(where);
      if (kind === "line" || kind === "area") {
        // The line goes under zero, to its lowest value.
        const low = Math.max(...bars.map((b) => b.bottom));
        expect(low, name).toBeGreaterThan(line.y + 60);
        continue;
      }
      const down = bars.filter((b) =>
        kind === "hbar" ? b.right <= line.x + 1 : b.top >= line.y - 1,
      );
      const up = bars.filter((b) =>
        kind === "hbar" ? b.left >= line.x - 1 : b.bottom <= line.y + 1,
      );
      // Nothing crosses the baseline, and both ways have theirs (the last of a ranking are folded into one).
      expect(down.length + up.length, name).toBe(bars.length);
      expect(down.length, name).toBeGreaterThan(3);
      if (values === BACK) expect(up, name).toEqual([]);
      else expect(up.length, name).toBeGreaterThan(3);
    }
  });

for (const size of ["computer", "phone"] as const)
  test(`task 277 · a ring of negative values only is drawn, each by its size and with its sum in the middle, on a ${size}`, async ({
    page: wide,
    browser,
  }) => {
    const examples = year("donut", BACK);
    let page = wide;
    if (size === "computer") {
      await wide.setViewportSize({ width: 1280, height: 900 });
      await openApp(wide, "/?still", { examples });
    } else {
      page = await phone(browser, { examples });
      await page.locator(".m-chart-row", { hasText: "Gasto por mes" }).tap();
    }
    const chart = page
      .locator(size === "computer" ? ".doc-charts .chart-card .chart" : ".m-chart-body .chart")
      .filter({ has: page.locator(".donut-total") })
      .first();
    await expect(chart.locator(".donut-total")).toHaveText(/^[-−]4[.,]?705|^[-−]4,7/);
    // A slice for each month: the largest of them longer than the smallest.
    const long = await chart
      .locator('svg path[fill="none"][stroke-width]')
      .evaluateAll((all) => all.map((p) => (p as SVGPathElement).getTotalLength()));
    expect(long.length).toBe(BACK.length);
    expect(long[7]!).toBeGreaterThan(long[9]! * 5);
  });

/** «Rayuela», open whole, with three paragraphs in its note. */
const THREE = "Primero.\n\nSegundo.\n\nTercero.\n";
async function openNote(size: "computer" | "phone", wide: Page, browser: Browser) {
  const page = size === "computer" ? wide : await phone(browser);
  if (size === "computer") {
    await page.setViewportSize({ width: 1280, height: 900 });
    await openApp(page, "/?still");
  }
  await writeElsewhere(page, THREE);
  if (size === "computer") {
    await page
      .locator(".sidebar")
      .getByRole("list", { name: "Páginas" })
      .getByRole("button", { name: "Libros", exact: true })
      .click();
    const line = page.locator(".db-table tbody tr", { hasText: "Rayuela" });
    await line.locator(".db-title-open").click();
  } else {
    await openOnPhone(page);
  }
  await expect(paragraphs(page).filter({ hasText: "Tercero." })).toBeVisible();
  return page;
}
/** «Rayuela», on the phone. */
async function openOnPhone(page: Page) {
  await page
    .locator(".m-tabs")
    .getByRole("button", { name: /^(Páginas|Pages)/ })
    .tap();
  await page.locator(".m-item-main", { hasText: "Libros" }).tap();
  await page.locator(".m-swipe-row", { hasText: "Rayuela" }).locator(".m-item-main").tap();
}
const paragraphs = (page: Page) => page.locator(".doc-blocks .blk-input");
const noteText = async (page: Page) =>
  ((await elsewhere(page, "GET", "api/data/rows/r1")).body.row.body as string).trimEnd();
const writeElsewhere = (page: Page, body: string) =>
  elsewhere(page, "PUT", "api/data/rows/r1", { body });
const typeIn = async (page: Page, paragraph: string, more: string) => {
  await paragraphs(page).filter({ hasText: paragraph }).click();
  await page.keyboard.press("End");
  await page.keyboard.type(more);
};
const connected = (page: Page, on: boolean) =>
  page.evaluate((off) => {
    (window as unknown as { __offline: boolean }).__offline = off;
  }, !on);

for (const size of ["computer", "phone"] as const) {
  test(`task 245 · a note written here and in another window keeps both texts and says so, and goes on being written where it was, on a ${size}`, async ({
    page: wide,
    browser,
  }) => {
    const page = await openNote(size, wide, browser);
    await typeIn(page, "Primero.", " Aquí");
    await writeElsewhere(page, THREE.replace("Tercero.", "Tercero, allí."));
    await expect(page.locator(".toast")).toHaveText(/Texto combinado con otros cambios/);
    await expect(paragraphs(page).filter({ hasText: "Tercero, allí." })).toBeVisible();
    // The caret is where it was: what is typed next goes on there.
    await page.keyboard.type(" y sigo");
    const both = "Primero. Aquí y sigo\n\nSegundo.\n\nTercero, allí.";
    await expect.poll(() => noteText(page)).toBe(both);
    // Written on what the server has now: no notice, nothing twice.
    await typeIn(page, "Segundo.", " Más");
    await expect.poll(() => noteText(page)).toBe(both.replace("Segundo.", "Segundo. Más"));
    if (size === "phone") await page.context().close();
  });

  test(`task 245 · what was written in a note with no connection joins what another window wrote meanwhile, on a ${size}`, async ({
    page: wide,
    browser,
  }) => {
    const page = await openNote(size, wide, browser);
    await connected(page, false);
    await typeIn(page, "Segundo.", " Sin red");
    await expect(page.locator(".toast")).toBeVisible();
    await page.keyboard.type(" todavía");
    await connected(page, true);
    await writeElsewhere(page, `${THREE}\nCuarto, allí.\n`);
    await expect
      .poll(() => noteText(page), { timeout: 30_000 })
      .toBe("Primero.\n\nSegundo. Sin red todavía\n\nTercero.\n\nCuarto, allí.");
    await expect(paragraphs(page).filter({ hasText: "Cuarto, allí." })).toBeVisible();
    if (size === "phone") await page.context().close();
  });
}

test("task 245 · the same paragraph written in two windows stays twice, and Undo does not take the other one's away", async ({
  page: wide,
  browser,
}) => {
  const page = await openNote("computer", wide, browser);
  await typeIn(page, "Segundo.", " Aquí");
  await writeElsewhere(page, THREE.replace("Segundo.", "Segundo. Allí"));
  await expect
    .poll(() => noteText(page))
    .toBe("Primero.\n\nSegundo. Aquí\n\nSegundo. Allí\n\nTercero.");
  await page.keyboard.press("Control+z");
  await expect(paragraphs(page).filter({ hasText: "Segundo. Allí" })).toBeVisible();
});

test("task 245 · a save whose answer was lost is no change of another window's: nothing is joined nor said", async ({
  page: wide,
  browser,
}) => {
  const page = await openNote("computer", wide, browser);
  await fault(page, { on: "PUT api/data/rows/r1", cutAfter: 50 });
  await typeIn(page, "Primero.", " Una vez");
  await expect(page.locator(".toast")).toBeVisible();
  // The server had taken it.
  await writeElsewhere(page, THREE.replace("Primero.", "Primero. Una vez"));
  await fault(page, null);
  await page.keyboard.type(" y otra");
  await expect
    .poll(() => noteText(page), { timeout: 30_000 })
    .toBe("Primero. Una vez y otra\n\nSegundo.\n\nTercero.");
  await expect(page.locator(".toast", { hasText: "combinado" })).toHaveCount(0);
});

for (const size of ["computer", "phone"] as const) {
  test(`task 248 · a paragraph whose save lost its answer, gone on with after another window wrote, is there once, on a ${size}`, async ({
    page: wide,
    browser,
  }) => {
    const page = await openNote(size, wide, browser);
    await fault(page, { on: "PUT api/data/rows/r1", cutAfter: 50 });
    await typeIn(page, "Tercero.", "");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Comprar pan");
    await expect(page.locator(".toast")).toBeVisible();
    // The server had taken it, and another window wrote after it.
    await writeElsewhere(page, `${THREE}\nComprar pan\n\nCuarto, allí.\n`);
    await fault(page, null);
    await page.keyboard.type(" y leche");
    const both = "Primero.\n\nSegundo.\n\nTercero.\n\nComprar pan y leche\n\nCuarto, allí.";
    await expect.poll(() => noteText(page), { timeout: 30_000 }).toBe(both);
    await expect(paragraphs(page).filter({ hasText: "Comprar pan" })).toHaveCount(1);
    if (size === "phone") await page.context().close();
  });

  test(`task 248 · Enter in the middle of a toggle keeps the words after the caret, inside it, on a ${size}`, async ({
    page: wide,
    browser,
  }) => {
    const page = await openNote(size, wide, browser);
    await typeIn(page, "Tercero.", "");
    await page.keyboard.press("Enter");
    await page.keyboard.type("> Ideas para el viaje");
    for (let i = 0; i < "para el viaje".length; i++) await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Enter");
    await expect.poll(() => noteText(page)).toMatch(/▾ Ideas ?\n\n {2}para el viaje$/);
    await expect(paragraphs(page).filter({ hasText: "para el viaje" })).toBeVisible();
    if (size === "phone") await page.context().close();
  });
}

test("task 248 · a list item with a second line keeps it when the note is opened again, and the list goes on counting", async ({
  page: wide,
  browser,
}) => {
  const page = await openNote("computer", wide, browser);
  await typeIn(page, "Tercero.", "");
  await page.keyboard.press("Enter");
  await page.keyboard.type("1. Llamar al taller");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("por la mañana");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Pagar");
  await expect
    .poll(() => noteText(page))
    .toContain("1. Llamar al taller\n   por la mañana\n2. Pagar");
  await page.locator(".side-panel").getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(paragraphs(page)).toHaveCount(0);
  await page
    .locator(".db-table tbody tr", { hasText: "Rayuela" })
    .locator(".db-title-open")
    .click();
  const item = paragraphs(page).filter({ hasText: "Llamar al taller" });
  await expect(item).toContainText("por la mañana");
  await expect(paragraphs(page).filter({ hasText: "por la mañana" })).toHaveCount(1);
});

test("task 245 · another window changes a cell too: it stays, with both texts", async ({
  page: wide,
  browser,
}) => {
  const page = await openNote("computer", wide, browser);
  await typeIn(page, "Tercero.", " Aquí");
  await elsewhere(page, "PUT", "api/data/rows/r1", {
    values: { f_paginas: 700 },
    body: THREE.replace("Primero.", "Primero, allí."),
  });
  await expect.poll(() => noteText(page)).toBe("Primero, allí.\n\nSegundo.\n\nTercero. Aquí");
  const row = (await elsewhere(page, "GET", "api/data/rows/r1")).body.row;
  expect(row.values.f_paginas).toBe(700);
});

test("task 245 · what was written in a note before a reload, with no connection, joins what another window wrote", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openApp(page, "/?still", { sharedPages: true, rayuelaBody: THREE });
  await collection(page, "Libros").click();
  await page
    .locator(".db-table tbody tr", { hasText: "Rayuela" })
    .locator(".db-title-open")
    .click();
  await expect(paragraphs(page).filter({ hasText: "Tercero." })).toBeVisible();
  // Its writes do not arrive (the other window's do).
  await fault(page, { on: "PUT api/data/rows/r1" });
  await typeIn(page, "Segundo.", " Sin red");
  await expect(page.locator(".toast")).toBeVisible();
  await writeElsewhere(page, THREE.replace("Tercero.", "Tercero, allí."));
  await page.reload();
  await expect
    .poll(() => noteText(page), { timeout: 30_000 })
    .toBe("Primero.\n\nSegundo. Sin red\n\nTercero, allí.");
  await expect(page.locator(".toast")).toHaveText(/Texto combinado con otros cambios/);
});

/** The window is come back to: it asks what changed elsewhere. */
const front = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));

for (const size of ["computer", "phone"] as const)
  test(`task 245 · what is typed after another window's text has shown here is made on it: the paragraph stays once, on a ${size}`, async ({
    page: wide,
    browser,
  }) => {
    const page = await openNote(size, wide, browser);
    await writeElsewhere(page, THREE.replace("Segundo.", "Segundo. Allí"));
    await front(page);
    await expect(paragraphs(page).filter({ hasText: "Segundo. Allí" })).toBeVisible();
    await typeIn(page, "Segundo. Allí", " y aquí");
    await expect.poll(() => noteText(page)).toBe("Primero.\n\nSegundo. Allí y aquí\n\nTercero.");
    await expect(paragraphs(page).filter({ hasText: "Segundo." })).toHaveCount(1);
    await expect(page.locator(".toast", { hasText: "combinado" })).toHaveCount(0);
  });

test("task 245 · a note opened again with something of it still waiting to be saved does not go over what another window wrote", async ({
  page: wide,
  browser,
}) => {
  const page = await openNote("computer", wide, browser);
  await fault(page, { on: "PUT api/data/rows/r1", status: 500, error: "disk" });
  await typeIn(page, "Primero.", " Aquí");
  await expect(page.locator(".toast")).toBeVisible();
  await page.locator(".side-panel").getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(page.locator(".side-panel")).toHaveCount(0);
  await writeElsewhere(page, THREE.replace("Tercero.", "Tercero, allí."));
  await page
    .locator(".db-table tbody tr", { hasText: "Rayuela" })
    .locator(".db-title-open")
    .click();
  await expect(paragraphs(page).filter({ hasText: "Primero. Aquí" })).toBeVisible();
  await fault(page, null);
  await typeIn(page, "Primero. Aquí", " y más");
  await expect
    .poll(() => noteText(page), { timeout: 30_000 })
    .toBe("Primero. Aquí y más\n\nSegundo.\n\nTercero, allí.");
});

for (const older of [false, true])
  test(`task 245 · what a closed window left of the note open here is joined with what both have, not dropped${older ? "; what it had saved before and is not shown here yet stays" : ""}`, async ({
    page: wide,
    browser,
  }) => {
    const page = await openNote("computer", wide, browser);
    // It wrote on a text older than this window's, or on one newer, and closed with its save on the way.
    let base = THREE;
    if (older) {
      base = `Primero. Aquí\n\n${THREE.slice(10)}\nCuarto.\n`;
      await writeElsewhere(page, base);
    } else {
      await typeIn(page, "Primero.", " Aquí");
      await expect.poll(() => noteText(page)).toBe("Primero. Aquí\n\nSegundo.\n\nTercero.");
    }
    const body = base.replace("Tercero.", "Tercero, de la otra.");
    const bodyMade = { base, was: [textMark(THREE), textMark(base)] };
    const left = { path: "api/data/rows/r1", id: "r1", kind: "row", values: {}, body, bodyMade };
    await page.evaluate(
      (w) =>
        (
          window as unknown as { boniDesktop: { storeWrite(name: string, text: string): unknown } }
        ).boniDesktop.storeWrite("unsent.json", JSON.stringify([{ ...w, at: Date.now() }])),
      left,
    );
    // It goes as the connection is back.
    await connected(page, false);
    await front(page);
    const offline = page.getByText("Sin conexión").first();
    await expect(offline).toBeVisible();
    await connected(page, true);
    await front(page);
    await expect
      .poll(() => noteText(page), { timeout: 30_000 })
      .toBe(`Primero. Aquí\n\nSegundo.\n\nTercero, de la otra.${older ? "\n\nCuarto." : ""}`);
    await expect(paragraphs(page).filter({ hasText: "Tercero, de la otra." })).toBeVisible();
    // It goes on being written.
    await typeIn(page, "Segundo.", " Y sigue");
    await expect.poll(() => noteText(page)).toContain("Segundo. Y sigue\n\nTercero, de la otra.");
  });

test("task 245 · two texts too long together stay in the note, which says it is not saved; one the server fails to take is kept too", async ({
  page: wide,
  browser,
}) => {
  const page = await openNote("computer", wide, browser);
  const long = `${"Palabra tras palabra. ".repeat(40)}\n\n`.repeat(1140);
  await fault(page, { on: "PUT api/data/rows/r1", status: 500, error: "disk" });
  await typeIn(page, "Primero.", ` ${"Aquí ".repeat(8)}`);
  await expect(page.locator(".toast")).toBeVisible();
  const theirs = `${THREE}\n${long}`.slice(0, 999_990);
  await writeElsewhere(page, theirs);
  await fault(page, null);
  await page.keyboard.type("y sigo");
  await expect(page.locator(".row-unsaved")).toContainText(
    /Sin guardar: 1\.000\.0\d\d de 1\.000\.000 caracteres/,
    { timeout: 20_000 },
  );
  // Nothing of either goes: the server has theirs, the note shows both.
  expect(await noteText(page)).toBe(theirs.trimEnd());
  await expect(paragraphs(page).first()).toContainText("Aquí Aquí");
  await expect(paragraphs(page).filter({ hasText: "Palabra tras" }).first()).toBeAttached();
  // What was typed is still on the device, for when the window goes before it fits.
  const device = () =>
    page.evaluate(() =>
      (
        window as unknown as { boniDesktop: { storeRead(name: string): Promise<string> } }
      ).boniDesktop.storeRead("unsent.json"),
    );
  expect(await device()).toContain("Aquí Aquí");
  // Left and opened again, it is still made on what it was: what is written elsewhere meanwhile stays once it fits.
  const panel = page.locator(".side-panel");
  await panel.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(panel).toHaveCount(0);
  const open = (title: string) =>
    page.locator(".db-table tbody tr", { hasText: title }).locator(".db-title-open").click();
  await open("Pedro Páramo");
  await expect(panel).toBeVisible();
  await writeElsewhere(page, theirs.replace("Tercero.", "Tercero, allí."));
  await panel.getByRole("button", { name: "Cerrar", exact: true }).click();
  await open("Rayuela");
  await expect(page.locator(".row-unsaved")).toBeVisible();
  await paragraphs(page).first().click();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Control+a");
  await page.keyboard.type("Corto.");
  await expect(page.locator(".row-unsaved")).toHaveCount(0);
  await expect.poll(() => noteText(page), { timeout: 20_000 }).toContain("Corto.");
  expect((await noteText(page)).length).toBeLessThan(2000);
  expect(await noteText(page)).toContain("Tercero, allí.");
});

for (const size of ["computer", "phone"] as const)
  test(`task 245 · in English on a ${size}: the joined text, a row deleted for good and what «Today» leaves out are said`, async ({
    page: wide,
    browser,
  }) => {
    const today = Array.from({ length: 30 }, (_, i) => ({
      id: `x${i}`,
      type: "t_libro",
      collection: "Libros",
      title: `Thing ${i + 1}`,
      start: null,
      task: false,
      done: false,
      doneField: null,
    }));
    const options: Options = { language: "en", today, todayTotal: 42, rayuelaBody: THREE };
    const page = size === "computer" ? wide : await phone(browser, options);
    if (size === "computer") {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openApp(page, "/?still", options);
      await page
        .locator(".sidebar-places")
        .getByRole("button", { name: "Today", exact: true })
        .click();
    }
    await expect(page.getByText("Showing 30 of 42")).toBeVisible();
    await elsewhere(page, "PUT", "api/data/rows/r1", { values: { f_relacionado: ["r2"] } });
    await elsewhere(page, "DELETE", "api/data/rows/r2");
    await elsewhere(page, "DELETE", "api/pages-trash/r2");
    if (size === "computer") {
      await page
        .locator(".sidebar")
        .getByRole("list", { name: "Pages" })
        .getByRole("button", { name: "Libros", exact: true })
        .click();
      const line = page.locator(".db-table tbody tr", { hasText: "Rayuela" });
      await expect(line).toContainText("Deleted forever");
      await line.locator(".db-title-open").click();
    } else await openOnPhone(page);
    await typeIn(page, "Primero.", " Here");
    await writeElsewhere(page, THREE.replace("Tercero.", "Tercero, there."));
    await expect(page.locator(".toast")).toHaveText(/Text merged with other changes/);
    await expect(paragraphs(page).filter({ hasText: "Tercero, there." })).toBeVisible();
    if (size === "phone") await page.context().close();
  });

const collection = (page: Page, name: string) =>
  page
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name, exact: true });

/** A second collection, of one row. */
const PLANTS = {
  type: {
    id: "t_plantas",
    name: "Plantas",
    icon: "",
    titleField: "f_nombre",
    count: 1,
    level: "device",
    fields: [{ id: "f_nombre", key: "nombre", name: "Nombre", type: "text" }],
    rowUi: { open: true, hidden: [] },
  },
  rows: [{ id: "pl1", values: { f_nombre: "Albahaca" } }],
  inTree: true,
};

test("task 245 · on a phone, what was written in the search of one collection is not in the next one's", async ({
  browser,
}) => {
  const page = await phone(browser, { collections: [PLANTS] });
  const lines = page.locator(".m-swipe-row");
  const search = page.getByRole("searchbox");
  const pages = page.locator(".m-tabs").getByRole("button", { name: /^Páginas/ });
  await pages.tap();
  await page.locator(".m-item-main", { hasText: "Libros" }).tap();
  await search.fill("Rayuela");
  await expect(lines).toHaveCount(1);
  await page.getByRole("button", { name: "Atrás" }).tap();
  await page.locator(".m-item-main", { hasText: "Plantas" }).tap();
  await expect(lines).toHaveText([/Albahaca/]);
  await expect(search).toHaveValue("");
});

test("task 245 · what was written in «Buscar» of one collection is not searched in the next, nor comes back to the first", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { collections: [PLANTS] });
  const lines = page.locator(".db-table tbody tr");
  const head = page.locator(".db-head");
  await collection(page, "Libros").click();
  await head.getByRole("button", { name: "Buscar" }).click();
  await head.getByRole("textbox", { name: "Buscar" }).fill("Rayuela");
  await expect(lines).toHaveCount(1);
  await collection(page, "Plantas").click();
  await expect(lines).toHaveText([/Albahaca/]);
  await expect(head.getByRole("textbox", { name: "Buscar" })).toHaveCount(0);
  await collection(page, "Libros").click();
  await expect(lines).toHaveCount(3);
});

for (const size of ["computer", "phone"] as const) {
  test(`task 245 · a relation to a row deleted for good says so, not «Sin título», on a ${size}`, async ({
    page: wide,
    browser,
  }) => {
    const page = size === "computer" ? wide : await phone(browser);
    if (size === "computer") {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openApp(page, "/?still");
    }
    await elsewhere(page, "PUT", "api/data/rows/r1", { values: { f_relacionado: ["r2"] } });
    await elsewhere(page, "DELETE", "api/data/rows/r2");
    await elsewhere(page, "DELETE", "api/pages-trash/r2");
    if (size === "computer") {
      await collection(page, "Libros").click();
      const line = page.locator(".db-table tbody tr", { hasText: "Rayuela" });
      await expect(line).toContainText("Borrado para siempre");
      await line.locator(".db-title-open").click();
      await expect(page.locator(".row-doc")).toContainText("Borrado para siempre");
      return;
    }
    await openOnPhone(page);
    await page.locator(".m-row-chips").getByRole("button", { name: "Propiedades" }).tap();
    await expect(page.locator(".m-bottom-sheet")).toContainText("Borrado para siempre");
    await page.context().close();
  });

  test(`task 245 · a note with a very long title is listed by it, not «Sin título», on a ${size}`, async ({
    page: wide,
    browser,
  }) => {
    const title = `Contrato de ejemplo ${"con todas sus cláusulas ".repeat(20)}`.trim();
    const options: Options = { treeNotes: [{ id: "d9", type: "t_private_documentos", title }] };
    const page = size === "computer" ? wide : await phone(browser, options);
    const said = page.getByText(/^Contrato de ejemplo con todas/).first();
    if (size === "computer") {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openApp(page, "/?still", options);
      await page
        .locator(".sidebar")
        .getByRole("button", { name: "Mostrar subpáginas: Documentos" })
        .click();
    } else {
      // The phone has no notes under their collections: they are in its list.
      await elsewhere(page, "PUT", "api/data/rows/r1", { values: { f_titulo: title } });
      await page
        .locator(".m-tabs")
        .getByRole("button", { name: /^Páginas/ })
        .tap();
      await page.locator(".m-item-main", { hasText: "Libros" }).tap();
    }
    await expect(said).toBeVisible();
    // On one line, inside the window.
    const box = (await said.boundingBox())!;
    expect(box.height).toBeLessThan(60);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await expect(page.getByText("Sin título")).toHaveCount(0);
    if (size === "phone") await page.context().close();
  });

  test(`task 245 · «Hoy» says how many there are when it leaves some out, on a ${size}`, async ({
    page: wide,
    browser,
  }) => {
    const today = Array.from({ length: 30 }, (_, i) => ({
      id: `x${i}`,
      type: "t_libro",
      collection: "Libros",
      title: `Cosa ${i + 1}`,
      start: null,
      task: false,
      done: false,
      doneField: null,
    }));
    const open = async (todayTotal: number) => {
      if (size === "phone") return phone(browser, { today, todayTotal });
      await wide.setViewportSize({ width: 1440, height: 900 });
      await openApp(wide, "/?still", { today, todayTotal });
      await wide
        .locator(".sidebar-places")
        .getByRole("button", { name: "Hoy", exact: true })
        .click();
      return wide;
    };
    const page = await open(42);
    const left = page.getByText("Se muestran 30 de 42");
    await expect(left).toBeVisible();
    await left.scrollIntoViewIfNeeded();
    if (size === "phone") {
      await page.context().close();
      // With them all there, or a server that does not say it, nothing is said.
      const all = await open(30);
      await expect(all.getByText("Cosa 30")).toBeVisible();
      await expect(all.getByText(/Se muestran/)).toHaveCount(0);
      await all.context().close();
    }
  });
}
