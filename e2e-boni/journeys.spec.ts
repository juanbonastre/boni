import { expect, type Page, test } from "@playwright/test";
import {
  elsewhere,
  type FakePage,
  type Options,
  openApp,
  openInTree,
  recorded,
} from "./fixtures.ts";

/**
 * What goes on between Boni's tables and pages and Boni Calendar (task 222; the numbers are the test campaign's
 * problems): an entry's start and end in a table, a day in words, a small table in a page, a filter by a record, and a
 * table of hundreds of rows.
 */
const requests = async (page: Page, start: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(start));
const EVENT = { f_et: "Reunión de ejemplo", f_efecha: "2026-10-29" };

/** «Eventos» with one entry, and its cell of a column, by the column's name. */
async function events(page: Page, values: Record<string, unknown>) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { agenda: true });
  const made = await elsewhere(page, "POST", "api/data/types/t_eventos/rows", {
    values: { ...EVENT, ...values },
  });
  const id = made.body.row.id as string;
  await openInTree(page, "Eventos");
  const row = page.locator(`.db-table tr[data-row="${id}"]`);
  await expect(row).toBeVisible();
  const cell = async (name: string) => {
    const at = await page
      .locator(".db-table thead th")
      .evaluateAll(
        (ths, n) => ths.findIndex((th) => th.querySelector(".th-name")?.textContent === n),
        name,
      );
    return row.locator("td").nth(at);
  };
  const type = async (name: string, value: string) => {
    const td = await cell(name);
    await td.locator(".db-cell").click();
    await td.locator("input").fill(value);
    await td.locator("input").press("Enter");
  };
  const kept = async () =>
    (await elsewhere(page, "GET", `api/data/rows/${id}`)).body.row.values as Record<
      string,
      unknown
    >;
  return { cell, type, kept };
}

test("problems 116 and 302 · a start moved in the table takes its end, so the entry lasts the same as moved in the calendar", async ({
  page,
}) => {
  const { cell, type, kept } = await events(page, { f_ehora: "10:00", f_ehfin: "11:30" });
  await type("Hora de inicio", "12:00");
  await expect(await cell("Hora de inicio")).toContainText("12:00");
  await expect(await cell("Hora de fin")).toContainText("13:30");
  await expect.poll(kept).toMatchObject({ f_ehora: "12:00", f_ehfin: "13:30" });
  // An end longer than before is his, and only that is written.
  await type("Hora de fin", "15:00");
  await expect.poll(kept).toMatchObject({ f_ehora: "12:00", f_ehfin: "15:00" });
});

test("problem 302 · Ctrl+Z after moving a start, or taking it out, puts back its end with it", async ({
  page,
}) => {
  const { type, kept } = await events(page, { f_ehora: "10:00", f_ehfin: "11:30" });
  await type("Hora de inicio", "12:00");
  await expect.poll(kept).toMatchObject({ f_ehora: "12:00", f_ehfin: "13:30" });
  await page.keyboard.press("Control+z");
  await expect.poll(kept).toMatchObject({ f_ehora: "10:00", f_ehfin: "11:30" });
  await type("Hora de inicio", "");
  await expect.poll(async () => (await kept()).f_ehora ?? null).toBe(null);
  await page.keyboard.press("Control+z");
  await expect.poll(kept).toMatchObject({ f_ehora: "10:00", f_ehfin: "11:30" });
});

test("problems 132 and 137 · an end before its start is not saved, and why is said", async ({
  page,
}) => {
  const { cell, type, kept } = await events(page, { f_ehora: "10:00", f_ehfin: "11:00" });
  await type("Hora de fin", "09:00");
  await expect(page.locator(".toast")).toContainText("Fin anterior al inicio");
  await expect(await cell("Hora de fin")).toContainText("11:00");
  expect(await kept()).toMatchObject({ f_ehora: "10:00", f_ehfin: "11:00" });
  expect(await requests(page, "PUT api/data/rows/")).toEqual([]);
});

test("problem 132 · the entry's own page keeps the same rule in its properties", async ({
  page,
}) => {
  const { kept } = await events(page, { f_ehora: "10:00", f_ehfin: "11:00" });
  await page.locator(".db-table td.is-title").getByText("Reunión de ejemplo").click();
  const doc = page.locator(".row-doc");
  await expect(doc.locator(".doc-title")).toHaveValue("Reunión de ejemplo");
  const props = doc.getByRole("button", { name: /propiedades$/i });
  if (await props.count()) await props.first().click();
  const change = async (from: string, to: string) => {
    await doc.getByRole("button", { name: from, exact: true }).click();
    const box = doc.locator(".db-input");
    await box.fill(to);
    await box.press("Enter");
  };
  await change("Hora de fin: 11:00", "09:30");
  await expect(page.locator(".toast")).toContainText("Fin anterior al inicio");
  expect(await kept()).toMatchObject({ f_ehfin: "11:00" });
  await change("Hora de inicio: 10:00", "16:00");
  await expect.poll(kept).toMatchObject({ f_ehora: "16:00", f_ehfin: "17:00" });
});

test("problem 182 · «Hora» in «Ninguno» says what it does before the click, and leaves no end without a start", async ({
  page,
}) => {
  await openApp(page, "/?still", { agenda: true });
  await openInTree(page, "Eventos");
  await page.locator(".col-roles .role-pill", { hasText: "Calendario" }).click();
  const menu = page.getByRole("menu");
  await menu.locator(".menu-next", { hasText: /^Hora\s*Hora de inicio/ }).click();
  await expect(menu.locator(".role-effect")).toHaveText(
    "Con «Ninguno», todos sus registros pasan a «Todo el día» en Boni Calendar, y la hora de fin se quita también.",
  );
  await menu.getByRole("menuitemradio", { name: "Ninguno" }).click();
  await expect
    .poll(() => requests(page, "PUT api/data/types/t_eventos/roles"))
    .toEqual(['PUT api/data/types/t_eventos/roles {"roles":{"time":null,"endTime":null}}']);
});

test("problem 304 · a day's cell takes it in words, by the keyboard, and what is no day is said", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-12-22T10:00:00+01:00"));
  const { cell, kept } = await events(page, {});
  const day = await cell("Fecha");
  const write = async (text: string) => {
    await day.locator(".db-cell").click();
    await expect(day.locator("input")).toBeFocused();
    await page.keyboard.type(text, { delay: 20 });
    await page.keyboard.press("Enter");
  };
  await write("mañana");
  await expect(day).toContainText("23 dic 2026");
  await expect.poll(kept).toMatchObject({ f_efecha: "2026-12-23" });
  await write("pronto");
  await expect(page.locator(".toast")).toContainText("Fecha no válida");
  await expect(day).toContainText("23 dic 2026");
  // Esc leaves it as it was, and the day's own field is there the next time.
  await day.locator(".db-cell").click();
  await page.keyboard.type("lunes", { delay: 20 });
  await page.keyboard.press("Escape");
  await expect(day).toContainText("23 dic 2026");
  await day.locator(".db-cell").click();
  await expect(day.locator("input")).toHaveAttribute("type", "date");
  await page.keyboard.press("Escape");
  // Over the value too, with its cell alone in focus.
  await expect(day.locator(".db-cell")).toBeFocused();
  await page.keyboard.type("hoy", { delay: 20 });
  await page.keyboard.press("Enter");
  await expect(day).toContainText("22 dic 2026");
});

const NOTE = (blocks: Record<string, unknown>[]): FakePage[] => [
  { id: "p_nota", title: "Huerto", spec: { version: 1, blocks } },
];

test("D-145 · «/colección», begun or whole, finds the tables, which keep their names", async ({
  page,
}) => {
  await openApp(page, "/?still", { pages: NOTE([{ id: "b1", type: "text", text: "" }]) });
  await openInTree(page, "Huerto");
  await page.locator(".doc-blocks .blk-input").first().click();
  await page.keyboard.type("/colec", { delay: 30 });
  const items = page.locator(".slash-menu").getByRole("menuitem");
  await expect(items.first()).toHaveText("Tabla nueva");
  await expect(items.filter({ hasText: "Libros" })).toHaveCount(1);
  await page.keyboard.type("ción", { delay: 30 });
  await expect(items.first()).toHaveText("Tabla nueva");
});

test("problem 305 · «/tabla» makes a small table in the page, its name open to be written over", async ({
  page,
}) => {
  await openApp(page, "/?still", { pages: NOTE([{ id: "b1", type: "text", text: "" }]) });
  await openInTree(page, "Huerto");
  await page.locator(".doc-blocks .blk-input").first().click();
  await page.keyboard.type("/tabla", { delay: 30 });
  await expect(page.locator(".slash-menu").getByRole("menuitem").first()).toHaveText("Tabla nueva");
  await page.keyboard.press("Enter");
  const name = page.getByRole("textbox", { name: "Nombre de la tabla" });
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("Tabla");
  await page.keyboard.type("Semillas", { delay: 20 });
  await page.keyboard.press("Enter");
  await expect(page.locator(".db .db-name")).toContainText("Semillas");
  await expect(page.locator(".doc-blocks")).not.toContainText("/tabla");
  // It is a collection like any other, with the page keeping its table.
  await expect(page.locator(".sidebar")).toContainText("Semillas");
  await expect
    .poll(async () => JSON.stringify((await elsewhere(page, "GET", "api/pages/p_nota")).body))
    .toContain('"type":"database"');
  await page.locator(".db").getByRole("button", { name: "Nuevo" }).first().click();
  await expect(
    page.locator(".db-table td.is-title input, .db-table td.is-title textarea"),
  ).toBeFocused();
});

test("problem 309 · a block's filter by a record names it after a reload, though its collection is not on the screen", async ({
  page,
}) => {
  const BY = { field: "f_relacionado", op: "contains", value: "r2" };
  const table = {
    id: "b1",
    type: "database",
    source: "t_libro",
    view: { layout: "table", filter: [BY] },
  };
  await openApp(page, "/?still", { pages: NOTE([table]) });
  await openInTree(page, "Huerto");
  const chip = page.locator(".db-bar-filters .db-chip.on");
  const title = (await elsewhere(page, "GET", "api/data/rows/r2")).body.row.values.f_titulo;
  await expect(chip).toContainText(title as string);
  await expect(chip).not.toContainText("un registro");
});

const loaded = (page: Page) => page.locator(".db-table tbody tr[data-row]");
async function many(page: Page, opts: Options = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { books: 897, ...opts });
  await openInTree(page, "Libros");
  await expect(loaded(page)).toHaveCount(50);
  for (let left = 850; left > 0; left -= 100)
    await page.getByRole("button", { name: `Cargar más (${left} más)` }).click();
  await expect(page.getByRole("button", { name: /^Cargar más/ })).toHaveCount(0);
}

test("problem 96 · with 900 rows loaded only those near the screen are in the page, every one is there on the way down, and the table is as tall as all of them", async ({
  page,
}) => {
  await many(page);
  const content = page.locator(".content.is-collection");
  await content.evaluate((el) => el.scrollTo(0, 0));
  await expect.poll(() => loaded(page).count()).toBeLessThan(200);
  const table = page.locator(".db-table[data-boni-action]");
  const tall = await table.evaluate((el) => el.getBoundingClientRect().height);
  expect(tall).toBeGreaterThan(900 * 25);
  // Down a screen at a time: no gap is ever seen, and the last row is the last.
  const seen = new Set<string>();
  for (let i = 0; i < 80; i++) {
    await expect
      .poll(() =>
        page.evaluate(() => {
          const el = document.elementFromPoint(720, 600);
          return !!el?.closest(".db-lines-away");
        }),
      )
      .toBe(false);
    for (const id of await loaded(page).evaluateAll((trs) =>
      trs.map((tr) => (tr as HTMLElement).dataset.row as string),
    ))
      seen.add(id);
    const end = await content.evaluate((el) => {
      el.scrollBy(0, 800);
      return el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
    });
    if (end) break;
  }
  expect(seen.size).toBe(900);
  // What acts on every row still does, seen or not.
  await page.getByRole("checkbox", { name: "Seleccionar todas" }).click();
  await expect(page.locator(".db-selinfo")).toContainText("900");
});

test("problem 96 · a cell being written stays in the page though the table is scrolled far from it", async ({
  page,
}) => {
  await many(page);
  const content = page.locator(".content.is-collection");
  await content.evaluate((el) => el.scrollTo(0, 0));
  const first = page.locator('.db-table tr[data-row="r1"]');
  await first.getByRole("button", { name: /: 600$/ }).click();
  await page.keyboard.type("12");
  await content.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(page.locator(".db-lines-away").first()).toBeAttached();
  await expect(first.locator("input.db-input")).toBeAttached();
  await content.evaluate((el) => el.scrollTo(0, 0));
  await expect(first.locator("input.db-input")).toBeFocused();
});

test("problem 96 · the arrows go down a long table row by row, also after the screen was scrolled away from the cell", async ({
  page,
}) => {
  await many(page);
  const content = page.locator(".content.is-collection");
  await content.evaluate((el) => el.scrollTo(0, 0));
  const at = () =>
    page.evaluate(() => {
      const row = document.activeElement?.closest("tr");
      const all = [...document.querySelectorAll<HTMLElement>("tr[data-row]")].map(
        (tr) => tr.dataset.row,
      );
      return {
        row: row?.dataset.row ?? null,
        next: all[all.indexOf(row?.dataset.row) + 1] ?? null,
      };
    });
  // Its first lines are there again once the screen is back at them.
  await page.locator('.db-table tr[data-row="r1"] .db-title-open').focus();
  const seen = new Set<string | null>();
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press("ArrowDown");
    seen.add((await at()).row);
  }
  expect(seen.size).toBe(60);
  expect(seen.has(null)).toBe(false);
  // To the last row of its block, then the screen far away: the next key never jumps to a row that is not the next.
  const last = page.locator("tbody:has(:focus) tr[data-row]").last();
  const id = await last.getAttribute("data-row");
  const next = await page
    .locator(`tbody:has(tr[data-row="${id}"]) + tbody tr[data-row]`)
    .first()
    .getAttribute("data-row");
  while ((await at()).row !== id) await page.keyboard.press("ArrowDown");
  await content.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(page.locator(`tr[data-row="${next}"]`)).toHaveCount(0);
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(`tr[data-row="${next}"]`)).toHaveCount(1);
  if ((await at()).row === id) await page.keyboard.press("ArrowDown");
  expect((await at()).row).toBe(next);
});
