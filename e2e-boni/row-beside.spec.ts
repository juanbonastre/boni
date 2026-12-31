import { expect, type Page, test } from "@playwright/test";
import {
  elsewhere,
  emit,
  entered,
  type FakePage,
  fault,
  inBrowser,
  inFull,
  type Options,
  openApp,
  openInTree,
  recorded,
  setLayout,
} from "./fixtures.ts";

/**
 * A row opened from a table is read and written in a panel beside it (task 231, problem 390 of the test campaign), and
 * the table keeps its place: rows one after another, what is written in both, the row in full, narrow windows and the
 * phone, and each thing that can go wrong.
 */
const panel = (page: Page) => page.locator(".row-side");
const title = (page: Page) => panel(page).locator(".doc-title");
const whole = (page: Page) => page.locator(".main .row-doc .doc-title");
const line = (page: Page, id: string) => page.locator(`.main .db [data-row="${id}"]`);
const press = (page: Page, id: string) => line(page, id).locator(".db-title-open").click();
const text = (page: Page) => panel(page).locator(".doc-blocks .blk-input");
const inPanel = (page: Page, name: string) => panel(page).getByRole("button", { name });
const inPlace = (page: Page, name: string) =>
  page.locator(".main .db").getByRole("button", { name });
const kept = async (page: Page, id: string) =>
  (await elsewhere(page, "GET", `api/data/rows/${id}`)).body.row as {
    values: Record<string, unknown>;
    body: string;
  };
const scrolled = (page: Page) =>
  page.evaluate(() =>
    Math.max(
      ...[...document.querySelectorAll(".main .content, .main .content *")].map((e) => e.scrollTop),
    ),
  );
/** Where a row is on the screen. */
const top = async (page: Page, id: string) => Math.round((await line(page, id).boundingBox())!.y);
/** At the end of the panel's first paragraph. */
async function write(page: Page, more: string) {
  await text(page).first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(more);
}
async function books(page: Page, opts: Options = {}, size = { width: 1440, height: 900 }) {
  await page.setViewportSize({ width: 1440, height: size.height });
  await openApp(page, "/?still", { rayuelaBody: "Acta\n", ...opts });
  await openInTree(page, "Libros");
  await expect(line(page, "r1")).toBeVisible();
  await page.setViewportSize(size);
}
const TABLE = { id: "d1", type: "database", source: "t_libro", view: { layout: "table" } };
const NOTES = (...blocks: Record<string, unknown>[]): Options => ({
  pages: [{ id: "p1", title: "Notas", spec: { version: 1, blocks } }] as FakePage[],
});

test("I-45 · rows opened one after another take each other's place beside the table, which keeps its own; Esc closes the panel and gives the focus back to the row", async ({
  page,
}) => {
  await books(page, { books: 60 });
  await line(page, "b40").scrollIntoViewIfNeeded();
  await entered(page);
  const [at, y] = [await scrolled(page), await top(page, "b40")];
  expect(at).toBeGreaterThan(300);
  await press(page, "b40");
  await expect(title(page)).toHaveValue("Libro de ejemplo 40");
  await expect(line(page, "b40")).toHaveClass(/beside/);
  for (const id of ["b39", "b38", "b41"]) {
    await press(page, id);
    await expect(title(page)).toHaveValue(`Libro de ejemplo ${id.slice(1)}`);
    await expect(page.locator(".main .db .beside")).toHaveCount(1);
    await expect(line(page, id)).toHaveClass(/beside/);
  }
  await expect(page.locator(".side-panel")).toHaveCount(1);
  expect(await scrolled(page)).toBe(at);
  expect(await top(page, "b40")).toBe(y);
  // The top bar is still the table's, and what is typed in the panel's name stays there.
  await title(page).click();
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(page.locator(".main .db .beside")).toHaveCount(0);
  await expect(line(page, "b41").locator(".db-title-open")).toBeFocused();
  expect(await scrolled(page)).toBe(at);
  expect(await top(page, "b40")).toBe(y);
});

test("I-45 · a value, the name and the text written in the panel are kept as the next row is pressed, and the table says them at once", async ({
  page,
}) => {
  await books(page);
  await press(page, "r1");
  const props = panel(page).locator(".row-props-toggle").first();
  if ((await props.getAttribute("aria-expanded")) === "false") await props.click();
  await inPanel(page, "Páginas: 600").click();
  await panel(page).locator(".db-input").fill("612");
  await page.keyboard.press("Enter");
  await expect(line(page, "r1").getByRole("button", { name: "Páginas: 612" })).toBeVisible();
  await title(page).fill("Rayuela anotada");
  await write(page, " de hoy");
  // With no pause: the text is still waiting to be sent.
  await press(page, "r2");
  await expect(title(page)).toHaveValue("Ficciones");
  await expect(line(page, "r1").locator(".db-title-open")).toHaveText("Rayuela anotada");
  await expect.poll(async () => (await kept(page, "r1")).body.trim()).toBe("Acta de hoy");
  const { values } = await kept(page, "r1");
  expect([values.f_titulo, values.f_paginas]).toEqual(["Rayuela anotada", 612]);
  expect((await kept(page, "r2")).values.f_titulo).toBe("Ficciones");
  await press(page, "r1");
  await expect(text(page).first()).toHaveText("Acta de hoy");
  // And what is written in the table is in the panel.
  await line(page, "r1").getByRole("button", { name: "Páginas: 612" }).click();
  await page.locator(".main .db-input").fill("613");
  await page.keyboard.press("Enter");
  await expect(inPanel(page, "Páginas: 613")).toBeVisible();
});

test("I-45 · «Agrandar» shows the row in full with what is being written; Back returns to the table", async ({
  page,
}) => {
  await inBrowser(page);
  await books(page);
  await press(page, "r1");
  await write(page, " a medias");
  await inPanel(page, "Agrandar").click();
  await expect(panel(page)).toHaveCount(0);
  await expect(whole(page)).toHaveValue("Rayuela");
  const paragraph = page.locator(".main .doc-blocks .blk-input").first();
  await expect(paragraph).toHaveText("Acta a medias");
  await expect.poll(async () => (await kept(page, "r1")).body.trim()).toBe("Acta a medias");
  // What was typed beside the table is undone here too.
  await paragraph.click();
  await page.keyboard.press("Control+z");
  await expect(paragraph).toHaveText("Acta");
  await page.goBack();
  await expect(line(page, "r1")).toBeVisible();
  await expect(page.locator(".row-doc")).toHaveCount(0);
  // With a row beside the table, Back closes it first.
  await press(page, "r2");
  await expect(title(page)).toHaveValue("Ficciones");
  await page.goBack();
  await expect(panel(page)).toHaveCount(0);
  await expect(line(page, "r2")).toBeVisible();
});

test("task 231 · beside a page, each text has its own caret and its own Ctrl+Z", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    rayuelaBody: "Acta\n",
    ...NOTES({ id: "md1", type: "text", text: "Uno" }, TABLE),
  });
  await openInTree(page, "Notas");
  const own = page.locator(".main .doc-blocks .blk-input").first();
  await own.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" y medio");
  await press(page, "r1");
  await write(page, " de hoy");
  await expect(own).toHaveText("Uno y medio");
  await page.keyboard.press("Control+z");
  await expect(text(page).first()).toHaveText("Acta");
  await expect(own).toHaveText("Uno y medio");
  await own.click();
  await page.keyboard.press("Control+z");
  await expect(own).toHaveText("Uno");
  await expect(text(page).first()).toHaveText("Acta");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Dos");
  await expect(page.locator(".main .doc-blocks .blk-input").nth(1)).toHaveText("Dos");
  await expect(text(page)).toHaveCount(1);
  await expect.poll(() => page1(page)).toContain("Dos");
  expect(await page1(page)).not.toContain("Acta");
  expect((await kept(page, "r1")).body).not.toContain("Dos");
});

test("task 231 · a new chart asked for in the panel's text goes in the row, which takes the page while it is made", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    rayuelaBody: "Acta\n",
    ...NOTES({ id: "b1", type: "text", text: "Uno" }, TABLE),
  });
  await openInTree(page, "Notas");
  await press(page, "r1");
  await write(page, "");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/Gráfica para Inicio");
  await page.keyboard.press("Enter");
  await expect(whole(page)).toHaveValue("Rayuela");
  const editor = page.locator(".side-panel");
  await editor.getByLabel("Colección").selectOption({ label: "Libros" });
  await editor.getByRole("button", { name: "Crear gráfica" }).click();
  await expect.poll(async () => (await kept(page, "r1")).body).toContain("chart");
  const { body } = await kept(page, "r1");
  expect(body).toContain("Acta");
  expect(body).not.toContain("Uno");
});

test("task 231 · from a list, a gallery and a board too; a mention in the panel opens its row there", async ({
  page,
}) => {
  await books(page, { rayuelaBody: "Con [[Ficciones]]\n" });
  for (const layout of ["Lista", "Galería", "Tablero"]) {
    await setLayout(page, page.locator(".db").first(), layout);
    await line(page, "r1").getByRole("button", { name: "Título: Rayuela" }).hover();
    await inPlace(page, "Abrir: Rayuela").click();
    await expect(title(page)).toHaveValue("Rayuela");
    await expect(line(page, "r1")).toHaveClass(/beside/);
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
  }
  await line(page, "r1").getByRole("button", { name: "Título: Rayuela" }).hover();
  await inPlace(page, "Abrir: Rayuela").click();
  await text(page)
    .first()
    .getByText("Ficciones")
    .click({ modifiers: ["Control"] });
  await expect(title(page)).toHaveValue("Ficciones");
  await expect(line(page, "r2")).toHaveClass(/beside/);
});

test("task 231 · what «Relacionado» lists opens in the panel too, with the table still there", async ({
  page,
}) => {
  const group = { type: "t_libro", collection: "Libros", field: "f_relacionado" };
  await books(page, {
    relatedGroups: [
      { ...group, fieldName: "Relacionado", count: 1, rows: [{ id: "r3", title: "Pedro Páramo" }] },
    ],
  });
  await press(page, "r1");
  const list = panel(page).locator(".row-related-toggle");
  await list.click();
  await panel(page).locator(".row-related").getByRole("button", { name: "Pedro Páramo" }).click();
  await expect(title(page)).toHaveValue("Pedro Páramo");
  await expect(line(page, "r3")).toHaveClass(/beside/);
});

test("task 231 · the server refuses what is written in the panel: it is said, the name of before is back and the text stays, to go with the next letter", async ({
  page,
}) => {
  await books(page);
  await press(page, "r1");
  await fault(page, { on: "PUT api/data/rows/r1", status: 400, error: "bad-value" });
  await title(page).fill("Rayuela rara");
  await page.keyboard.press("Enter");
  await expect(page.locator(".toast")).toBeVisible();
  await expect(line(page, "r1").locator(".db-title-open")).toHaveText("Rayuela");
  await expect(title(page)).toHaveValue("Rayuela");
  // Its text stays on the screen, and goes with the next letter.
  const refused = (await recorded(page)).requests.length;
  await write(page, " de hoy");
  await expect
    .poll(async () => (await recorded(page)).requests.slice(refused).join())
    .toContain("PUT api/data/rows/r1");
  await expect(page.locator(".toast")).toBeVisible();
  await expect(text(page).first()).toHaveText("Acta de hoy");
  expect((await kept(page, "r1")).body.trim()).toBe("Acta");
  await fault(page, null);
  await write(page, ".");
  await expect.poll(async () => (await kept(page, "r1")).body.trim()).toBe("Acta de hoy.");
  await title(page).fill("Rayuela buena");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await kept(page, "r1")).values.f_titulo).toBe("Rayuela buena");
});

test("task 231 · a row whose note is over the limit says so in the panel, and is still there when it is opened again", async ({
  page,
}) => {
  const long = `${"Palabra tras palabra. ".repeat(40)}\n\n`.repeat(1133);
  await books(page, { rayuelaBody: `Acta\n\n${long}` });
  await press(page, "r1");
  await write(page, " de hoy");
  await page.keyboard.insertText("x".repeat(800));
  const notice = panel(page).locator(".row-unsaved");
  await expect(notice).toContainText(/Sin guardar: 1\.0\d\d\.\d\d\d de 1\.000\.000 caracteres/);
  await press(page, "r2");
  await expect(title(page)).toHaveValue("Ficciones");
  await expect(notice).toHaveCount(0);
  await press(page, "r1");
  await expect(text(page).first()).toContainText("Acta de hoyxxx");
  await expect(notice).toBeVisible();
});

test("task 231 · with no network a row says it could not be opened, beside its table, and what is typed in one waits and goes later", async ({
  page,
}) => {
  await books(page);
  await press(page, "r1");
  await expect(text(page).first()).toHaveText("Acta");
  await fault(page, { on: "" });
  await write(page, " sin red");
  await press(page, "r2");
  await expect(panel(page).getByRole("button", { name: "Reintentar" })).toBeVisible();
  await expect(line(page, "r1")).toBeVisible();
  await press(page, "r1");
  await fault(page, null);
  await press(page, "r2");
  await expect(title(page)).toHaveValue("Ficciones");
  await emit(page, { type: "refresh" });
  await expect.poll(async () => (await kept(page, "r1")).body.trim()).toBe("Acta sin red");
});

test("task 231 · another tab changes the row beside the table, or deletes it", async ({ page }) => {
  await books(page, { changes: true });
  await press(page, "r1");
  await expect(title(page)).toHaveValue("Rayuela");
  await elsewhere(page, "PUT", "api/data/rows/r1", { values: { f_titulo: "Rayuela de otra" } });
  await expect(title(page)).toHaveValue("Rayuela de otra", { timeout: 15_000 });
  await expect(line(page, "r1").locator(".db-title-open")).toHaveText("Rayuela de otra");
  await elsewhere(page, "DELETE", "api/data/rows/r1");
  await expect(line(page, "r1")).toHaveCount(0, { timeout: 15_000 });
  // As a row open in full does: it stays to be read, and the notice says where it is.
  await expect(page.getByTestId("stale-notice")).toContainText("Fila borrada");
  await inPanel(page, "Cerrar").click();
  await expect(page.getByTestId("stale-notice")).toHaveCount(0);
  await expect(line(page, "r2")).toBeVisible();
});

test("task 231 · reloaded halfway through a sentence in the panel, nothing of it is lost", async ({
  page,
}) => {
  await inBrowser(page);
  await books(page, { sharedPages: true });
  await press(page, "r1");
  await title(page).fill("Rayuela recargada");
  await page.keyboard.press("Enter");
  await write(page, " a medias");
  // At once: what was typed has not been sent yet.
  await page.reload();
  await openInTree(page, "Libros");
  await expect(line(page, "r1").locator(".db-title-open")).toHaveText("Rayuela recargada");
  await press(page, "r1");
  await expect(text(page).first()).toHaveText("Acta a medias");
  await expect.poll(async () => (await kept(page, "r1")).body.trim()).toBe("Acta a medias");
});

test("task 231 · deleted from its panel, the row goes from the table and the panel closes; «Deshacer» brings it back", async ({
  page,
}) => {
  await books(page);
  await press(page, "r1");
  await panel(page).getByRole("button", { name: "Más", exact: false }).first().click();
  await page.getByRole("menuitem", { name: "Borrar" }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(line(page, "r1")).toHaveCount(0);
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(line(page, "r1")).toBeVisible();
});

test("task 231 · its History opens with the row in full", async ({ page }) => {
  await books(page);
  await press(page, "r1");
  await panel(page).getByRole("button", { name: "Más", exact: false }).first().click();
  await page.getByRole("menuitem", { name: "Historial" }).click();
  await expect(whole(page)).toHaveValue("Rayuela");
  await expect(panel(page)).toHaveCount(0);
  await expect(page.locator(".history-panel")).toBeVisible();
});

test("task 231 · the panel leaves the table more than it takes, the sidebar gives way with less room, and its head starts where the row's name does", async ({
  page,
}) => {
  await books(page);
  await press(page, "r1");
  const widths = async () => {
    await expect(panel(page)).toBeVisible();
    return page.evaluate(() => {
      const w = (q: string) =>
        Math.round(document.querySelector(q)?.getBoundingClientRect().width ?? 0);
      return [w(".row-side"), w(".sidebar"), w(".main")];
    });
  };
  await expect.poll(widths).toEqual([490, 252, 698]);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(widths).toEqual([435, 0, 845]);
  await page.setViewportSize({ width: 900, height: 800 });
  await expect.poll(widths).toEqual([400, 0, 500]);
  const starts = await panel(page).evaluate((el) => {
    const name = el.querySelector(".doc-title") as HTMLElement;
    const icon = el.querySelector(".panel-head h2") as HTMLElement;
    return [
      name.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(name).paddingLeft),
      icon.getBoundingClientRect().left,
    ].map(Math.round);
  });
  expect(starts[0]).toBe(starts[1]);
  await expect(title(page)).toHaveCSS("font-size", "28px");
});

test("task 231 · a day of the calendar opens its row beside it, and Esc gives it the focus back", async ({
  page,
}) => {
  await books(page);
  await setLayout(page, page.locator(".db").first(), "Calendario");
  const day = page.locator(".db-cal-item", { hasText: "Ficciones" }).first();
  await day.click();
  await expect(title(page)).toHaveValue("Ficciones");
  await expect(day).toHaveClass(/beside/);
  await title(page).click();
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(day).toBeFocused();
});

test("task 231 · a card pressed at a board's far side stays in view beside its row", async ({
  page,
}) => {
  await books(page);
  await setLayout(page, page.locator(".db").first(), "Tablero");
  const card = line(page, "r2");
  await card.getByRole("button", { name: "Título: Ficciones" }).hover();
  await inPlace(page, "Abrir: Ficciones").click();
  await expect(title(page)).toHaveValue("Ficciones");
  const inside = async () => {
    const [c, m] = [await card.boundingBox(), await page.locator(".main").boundingBox()];
    return !!c && !!m && c.x >= m.x && c.x + c.width <= m.x + m.width + 1;
  };
  await expect.poll(inside).toBe(true);
});

/** A picture dropped from the desktop on an element, with nothing pressed before. */
const dropOn = (page: Page, on: string, name: string) =>
  page.evaluate(
    ({ on, name }) => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(10)], name, { type: "image/png" }));
      const at = document.querySelector(on) as HTMLElement;
      const r = at.getBoundingClientRect();
      const init = { dataTransfer: data, bubbles: true, cancelable: true };
      at.dispatchEvent(new DragEvent("drop", { ...init, clientX: r.x + 20, clientY: r.y + 5 }));
    },
    { on, name },
  );
const page1 = async (page: Page) =>
  JSON.stringify((await elsewhere(page, "GET", "api/pages/p1")).body.page.spec.blocks);

test("task 231 · a file dropped on one of the two texts goes in that one, whichever was being written", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    rayuelaBody: "Acta\n",
    images: { count: 1 },
    uploadMs: 60,
    ...NOTES({ id: "b1", type: "text", text: "Uno" }, TABLE),
  });
  await openInTree(page, "Notas");
  await press(page, "r1");
  await expect(text(page).first()).toHaveText("Acta");
  await dropOn(page, ".row-side .doc-blocks .blk", "en-la-fila.png");
  await expect.poll(async () => (await kept(page, "r1")).body).toContain("en-la-fila.png");
  await write(page, " de hoy");
  await dropOn(page, ".main .doc-blocks .blk", "en-la-pagina.png");
  await expect.poll(() => page1(page)).toContain("en-la-pagina.png");
  expect(await page1(page)).not.toContain("en-la-fila.png");
  await expect.poll(async () => (await kept(page, "r1")).body).toContain("Acta de hoy");
  expect((await kept(page, "r1")).body).not.toContain("en-la-pagina.png");
});

test("task 231 · a new table asked for in the page stays in it, though the panel's text is pressed meanwhile; one asked for in the panel goes in the row", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    rayuelaBody: "Acta\n",
    slow: { path: "api/data/types", ms: 700, method: "POST" },
    ...NOTES({ id: "b1", type: "text", text: "Uno" }, TABLE),
  });
  await openInTree(page, "Notas");
  await press(page, "r1");
  await expect(text(page).first()).toHaveText("Acta");
  await page.locator(".main .doc-blocks .blk-input").first().click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/Tabla nueva");
  await page.keyboard.press("Enter");
  await text(page).first().click();
  await expect.poll(async () => (await page1(page)).split('"type":"database"').length - 1).toBe(2);
  await expect(text(page).first()).toHaveText("Acta");
  await write(page, "");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/Tabla nueva");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await kept(page, "r1")).body).toContain("database");
  const { body } = await kept(page, "r1");
  expect(body).toContain("Acta");
  expect(body).not.toContain("Uno");
  expect((await page1(page)).split('"type":"database"')).toHaveLength(3);
});

test("task 231 · a chart made narrower in the panel changes the row's text, never into the page's", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    rayuelaBody: "Acta\n",
    ...NOTES({ id: "b1", type: "text", text: "Uno" }, TABLE),
  });
  await openInTree(page, "Notas");
  await press(page, "r1");
  await write(page, "");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/Cifra");
  await page.locator(".slash-menu").getByRole("menuitem", { name: "Cifra", exact: true }).click();
  // Its settings need the panel's place: the row takes the page.
  await expect(whole(page)).toHaveValue("Rayuela");
  await expect(page.locator(".side-panel")).toHaveAttribute("aria-label", "Cifra");
  await openInTree(page, "Notas");
  await press(page, "r1");
  const number = panel(page).locator(".blk-number");
  await number.hover();
  const grip = (await panel(page).locator(".blk-resize").first().boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x - 150, grip.y + 5, { steps: 6 });
  await page.mouse.up();
  await expect(text(page).first()).toHaveText("Acta");
  await expect(number).toBeVisible();
  await expect.poll(async () => (await kept(page, "r1")).body).toMatch(/"w":\s*[4-8]\b/);
  const { body } = await kept(page, "r1");
  expect(body).toContain("Acta");
  expect(body).toContain("number");
  expect(body).not.toContain("Uno");
});

test("task 231 · pressed again and again, a row says what was last written in it, though an old answer comes late", async ({
  page,
}) => {
  await books(page, { slow: { path: "api/data/rows/r1", ms: 500, method: "PUT" } });
  await press(page, "r1");
  await write(page, " de hoy");
  // Its text is still on its way when it is opened again.
  await press(page, "r2");
  await press(page, "r1");
  await expect(text(page).first()).toHaveText("Acta de hoy");
  await write(page, " mismo");
  await expect.poll(async () => (await kept(page, "r1")).body.trim()).toBe("Acta de hoy mismo");
});

test("I-45 · in a window with no room for both, the row lies over the table, which is where it was once it closes", async ({
  page,
}) => {
  await books(page, { books: 60 }, { width: 800, height: 700 });
  await line(page, "b40").scrollIntoViewIfNeeded();
  await entered(page);
  const y = await top(page, "b40");
  await press(page, "b40");
  await expect(title(page)).toHaveValue("Libro de ejemplo 40");
  await expect
    .poll(async () => Object.values((await panel(page).boundingBox())!).map(Math.round))
    .toEqual([0, 0, 800, 700]);
  // What is under it takes no focus.
  await expect(line(page, "b40")).toBeHidden();
  await title(page).focus();
  for (let i = 0; i < 25; i++) await page.keyboard.press("Tab");
  expect(await page.evaluate(() => !!document.activeElement?.closest(".main"))).toBe(false);
  // The way back in its place, as on the phone: nothing to enlarge.
  await expect(inPanel(page, "Agrandar")).toBeHidden();
  await inPanel(page, "Atrás").click();
  await expect(line(page, "b40").locator(".db-title-open")).toBeFocused();
  // Esc right after opening it too.
  await page.keyboard.press("Enter");
  await expect(title(page)).toHaveValue("Libro de ejemplo 40");
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(line(page, "b40").locator(".db-title-open")).toBeFocused();
  expect(await top(page, "b40")).toBe(y);
});

test("I-45 · on the phone a row takes the screen, with «Atrás»; a window made that narrow goes on with the row, and its text", async ({
  page,
}) => {
  await books(page);
  await press(page, "r1");
  await write(page, " de hoy");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".row-side")).toHaveCount(0);
  await expect(page.locator(".m-row .doc-title")).toHaveValue("Rayuela");
  await expect(page.locator(".m-row .doc-blocks .blk-input").first()).toHaveText("Acta de hoy");
  await page.keyboard.type(" mismo");
  await expect(page.locator(".m-row .doc-blocks .blk-input").first()).toHaveText(
    "Acta de hoy mismo",
  );
  await expect.poll(async () => (await kept(page, "r1")).body.trim()).toBe("Acta de hoy mismo");
  await page.getByRole("button", { name: "Atrás" }).click();
  await page.getByText("Ficciones", { exact: true }).first().click();
  await expect(page.locator(".m-row .doc-title")).toHaveValue("Ficciones");
  await expect(page.locator(".row-side")).toHaveCount(0);
});

test("task 231 · in English", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { language: "en" });
  await page
    .locator(".sidebar")
    .getByRole("button", { name: "Libros", exact: true })
    .first()
    .click();
  await press(page, "r1");
  await expect(panel(page)).toHaveAttribute("aria-label", "Libros");
  await inPanel(page, "Close").click();
  await press(page, "r1");
  await inPanel(page, "Enlarge").click();
  await expect(whole(page)).toHaveValue("Rayuela");
  expect((await recorded(page)).requests.filter((r) => r.includes("rows/r1"))).not.toHaveLength(0);
});

const slash = (page: Page) => page.locator(".slash-menu").getByRole("menuitem");
/** A line of its own at the end of the note open beside, with what is typed in it. */
async function lineInNote(page: Page, typed: string) {
  await write(page, "");
  await page.keyboard.press("Enter");
  await page.keyboard.type(typed);
}
const made = async (page: Page, how: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(how));
/** «Notas» with a line and a table; the stand-in names the pages it makes «p1», «p2»… */
const NOTAS: Options = {
  pages: [
    {
      id: "p_notas",
      title: "Notas",
      spec: { version: 1, blocks: [{ id: "b1", type: "text", text: "Uno" }, TABLE] },
    },
  ] as FakePage[],
};
const notas = async (page: Page) =>
  JSON.stringify((await elsewhere(page, "GET", "api/pages/p_notas")).body.page);

test("task 234 · «/Página» in a row's note makes a page and leaves its link in that note, never in the page opened before", async ({
  page,
}) => {
  await books(page, NOTAS);
  // The page is on the screen beside the row, and the text being written is the row's.
  await openInTree(page, "Notas");
  await press(page, "r1");
  const before = await notas(page);
  await lineInNote(page, "/Página");
  await slash(page)
    .filter({ hasText: /^Página$/ })
    .click();
  const name = page.locator(".main .doc-title");
  await expect(name).toHaveValue("");
  await expect(name).toBeFocused();
  await page.keyboard.type("Citas");
  const asked = await made(page, "POST api/pages ");
  expect(asked).toHaveLength(1);
  expect(asked[0]).toContain('"parent":null');
  await expect.poll(async () => (await kept(page, "r1")).body).toContain('"type":"page"');
  expect((await kept(page, "r1")).body).toContain("Acta");
  expect(await notas(page)).toBe(before);
  // Back in the row, its link says the page's name and opens it.
  await openInTree(page, "Notas");
  await press(page, "r1");
  await panel(page).locator(".doc-page-link", { hasText: "Citas" }).click();
  await expect(name).toHaveValue("Citas");
});

test("task 234 · a row in full from its collection, with no page opened before: «/Página» works the same", async ({
  page,
}) => {
  await books(page);
  await press(page, "r1");
  await inFull(page);
  await page.locator(".main .doc-blocks .blk-input").first().click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/Página");
  await slash(page)
    .filter({ hasText: /^Página$/ })
    .click();
  await expect(page.locator(".main .doc-title")).toHaveValue("");
  await expect.poll(async () => (await kept(page, "r1")).body).toContain('"type":"page"');
});

test("task 234 · «/Página» refused, or with no connection, leaves the row's line empty and says so; nothing of the page changes", async ({
  page,
}) => {
  await books(page, NOTAS);
  await openInTree(page, "Notas");
  await press(page, "r1");
  const before = await notas(page);
  for (const how of [{ status: 500 }, { cutAfter: 0 }]) {
    await fault(page, { on: "POST api/pages", ...how });
    await lineInNote(page, "/Página");
    await slash(page)
      .filter({ hasText: /^Página$/ })
      .click();
    await expect(page.locator(".toast")).toBeVisible();
    await expect(title(page)).toHaveValue("Rayuela");
    await expect(text(page).last()).toHaveText("");
  }
  expect((await kept(page, "r1")).body).not.toContain('"type":"page"');
  expect(await notas(page)).toBe(before);
});

test("task 234 · a row left and opened again before «/Página» is answered keeps all its text, and the link is in it", async ({
  page,
}) => {
  await books(page, {
    rayuelaBody: "Acta\n\nDos\n\nTres\n",
    slow: { path: "api/pages", ms: 1500, method: "POST" },
  });
  await press(page, "r1");
  // Its line is emptied by the menu: read again, the note has one line fewer, and «Tres» has its number.
  await text(page).nth(1).click();
  await page.keyboard.press("End");
  for (let i = 0; i < 3; i++) await page.keyboard.press("Backspace");
  await page.keyboard.type("/Página");
  await slash(page)
    .filter({ hasText: /^Página$/ })
    .click();
  await press(page, "r2");
  await expect(title(page)).toHaveValue("Ficciones");
  await press(page, "r1");
  await expect(text(page)).toHaveText(["Acta", "Tres"]);
  await expect(page.locator(".main .doc-title")).toHaveValue("");
  await expect.poll(async () => (await kept(page, "r1")).body).toContain('"type":"page"');
  const { body } = await kept(page, "r1");
  expect(body).toContain("Acta");
  expect(body).toContain("Tres");
});

test("task 234 · a row left for another before «/Página» is answered: no empty page stays in the list, and neither note changes", async ({
  page,
}) => {
  await books(page, { slow: { path: "api/pages", ms: 1000, method: "POST" } });
  await press(page, "r1");
  await lineInNote(page, "/Página");
  await slash(page)
    .filter({ hasText: /^Página$/ })
    .click();
  await press(page, "r2");
  await expect.poll(async () => (await made(page, "DELETE api/pages/")).length).toBe(1);
  await expect(title(page)).toHaveValue("Ficciones");
  for (const id of ["r1", "r2"])
    expect((await kept(page, id)).body ?? "").not.toContain('"type":"page"');
});

test("task 234 · a page's chat is offered in a page, with a row beside it too, and never in a row's note", async ({
  page,
}) => {
  await books(page, NOTAS);
  await openInTree(page, "Notas");
  await press(page, "r1");
  await lineInNote(page, "/Cha");
  await expect(slash(page).filter({ hasText: "Chat de la página" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.locator(".main .doc-blocks .blk-input").first().click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/Cha");
  await expect(slash(page).filter({ hasText: "Chat de la página" })).toHaveCount(1);
  expect(await made(page, "POST api/agent/chats")).toEqual([]);
});

test.describe("on the phone, in English", () => {
  test.use({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });
  test("task 234 · «/Page» in a row's note leaves its link there, and the chat is not offered", async ({
    page,
  }) => {
    await openApp(page, "/?still", { language: "en", rayuelaBody: "Acta\n" });
    await page.locator(".m-tabs").getByRole("button", { name: "Pages" }).tap();
    await page.locator(".m-item-main", { hasText: "Libros" }).tap();
    await page.locator(".m-swipe-row", { hasText: "Rayuela" }).locator(".m-item-main").tap();
    await page.locator(".row-doc .blk-input").first().tap();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("/Page");
    await expect(slash(page).filter({ hasText: "Page chat" })).toHaveCount(0);
    await slash(page)
      .filter({ hasText: /^Page$/ })
      .tap();
    await expect(page.locator(".row-doc")).toHaveCount(0);
    await expect.poll(async () => (await kept(page, "r1")).body).toContain('"type":"page"');
  });
});
