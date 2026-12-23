import { expect, type Locator, type Page, test } from "@playwright/test";
import { DRAFT_MAX } from "../packages/automations/src/format.ts";
import { BEFORE, CHAIN, nameBox, openCanvas, saved } from "./automations-kit.ts";
import {
  elsewhere,
  emit,
  type FakePage,
  fault,
  type Options,
  openApp,
  openInTree,
  setLayout,
} from "./fixtures.ts";

/**
 * Dates in tables (a filter by a range, the order of the empty ones, groups by week or month, the calendar's days, the
 * phone's «Hoy» at midnight) and what is said when a save is refused by a limit (task 220; the numbers are the test
 * campaign's problems). The browser is in Madrid, on Tuesday the 22nd of December of 2026 where the day matters.
 */
const NOON = new Date("2026-12-22T11:00:00Z");
const toast = (page: Page) => page.locator(".toast");
const titles = (page: Page) => page.locator(".db-table tbody td.is-title");
const chip = (page: Page) => page.locator(".db-bar .db-chip.on");
const value = (page: Page) => page.getByRole("combobox", { name: /^(Valor|Value)$/ });
const chosen = (page: Page) => value(page).locator("option:checked");
/** The days the three books ended, for the filters and the groups: the Sunday before, today and the Sunday after. */
const ENDED = { r1: "2026-12-20", r2: "2026-12-22", r3: "2026-12-27" };

/** «Libros» on its page, with the days of `ends` in «Terminado». */
async function books(page: Page, ends: Record<string, string | null> = {}, opts: Options = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.setFixedTime(NOON);
  await openApp(page, "/?still", opts);
  for (const [id, f_fin] of Object.entries(ends))
    await elsewhere(page, "PUT", `api/data/rows/${id}`, { values: { f_fin } });
  await openInTree(page, "Libros");
  await expect(page.locator(".db-table tbody tr")).toHaveCount(3);
  return page.locator(".db");
}
/** The «Filtro» button's list, and a date of the books' in it. */
async function filterBy(page: Page, field: string, words = ["Filtro", "Añadir filtro"]) {
  await page
    .locator(".db-head")
    .first()
    .getByRole("button", { name: words[0], exact: true })
    .click();
  await page
    .getByRole("dialog", { name: words[1] })
    .getByRole("menuitem", { name: field, exact: true })
    .click();
}
/** A column's menu, open on one of its items. */
async function columnMenu(page: Page, column: string, item: string) {
  await page.locator(".db-table thead").getByRole("button", { name: column, exact: true }).click();
  await page.getByRole("dialog").locator(".menu-item", { hasText: item }).click();
}
const TABLE = (view: Record<string, unknown> = {}): FakePage => ({
  id: "p1",
  title: "Lecturas",
  spec: {
    version: 1,
    blocks: [
      { id: "db1", type: "database", source: "t_libro", view: { layout: "table", ...view } },
    ],
  },
});
const kept = async (page: Page) =>
  JSON.stringify((await elsewhere(page, "GET", "api/pages/p1")).body);

// ---------- filters by a date ----------
test("problem 313 · a new filter by a date asks for nothing until its value is chosen: no row goes, Esc leaves it to finish later", async ({
  page,
}) => {
  await books(page, ENDED);
  await filterBy(page, "Terminado");
  await expect(chosen(page)).toHaveText("—");
  await expect(titles(page)).toHaveCount(3);
  await page.keyboard.press("Escape");
  await expect(value(page)).toHaveCount(0);
  await expect(chip(page)).toHaveText("Terminado es");
  await expect(titles(page)).toHaveCount(3);
  await chip(page).click();
  await value(page).selectOption({ label: "Hoy" });
  await expect(titles(page)).toHaveText(["Ficciones"]);
  // Taken back to nothing, every row is there again.
  await value(page).selectOption({ label: "—" });
  await expect(titles(page)).toHaveCount(3);
});

test("problem 314 · this week goes from Monday to Sunday; this month, the next 7 days and the last 7 count from today; «desde» and «hasta» take their day in", async ({
  page,
}) => {
  await books(page, ENDED);
  await filterBy(page, "Terminado");
  const op = page.getByRole("combobox", { name: "Condición" });
  for (const [range, names] of [
    ["Esta semana", ["Ficciones", "Pedro Páramo"]],
    ["Este mes", ["Rayuela", "Ficciones", "Pedro Páramo"]],
    ["Próximos 7 días", ["Ficciones", "Pedro Páramo"]],
    ["Últimos 7 días", ["Rayuela", "Ficciones"]],
  ] as const) {
    await value(page).selectOption({ label: range });
    await expect(titles(page)).toHaveText([...names]);
  }
  await value(page).selectOption({ label: "Hoy" });
  for (const [name, names] of [
    ["antes de", ["Rayuela"]],
    ["hasta", ["Rayuela", "Ficciones"]],
    ["después de", ["Pedro Páramo"]],
    ["desde", ["Ficciones", "Pedro Páramo"]],
  ] as const) {
    await op.selectOption({ label: name });
    await expect(titles(page)).toHaveText([...names]);
  }
  await page.keyboard.press("Escape");
  await expect(chip(page)).toHaveText("Terminado desde Hoy");
  // Another tab gives one of the books an earlier day: opened again, it is out of the filter, which was kept.
  await elsewhere(page, "PUT", "api/data/rows/r3", { values: { f_fin: "2026-12-01" } });
  await openInTree(page, "Documentos");
  await openInTree(page, "Libros");
  await expect(chip(page)).toHaveText("Terminado desde Hoy");
  await expect(titles(page)).toHaveText(["Ficciones"]);
});

test("problem 314 · between two dates, typed with the keyboard; it is kept with the page's view and is there after a reload", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.setFixedTime(NOON);
  await openApp(page, "/?still", { sharedPages: true, pages: [TABLE()] });
  await openInTree(page, "Lecturas");
  await expect(titles(page)).toHaveCount(3);
  await filterBy(page, "Terminado");
  await value(page).focus();
  await page.keyboard.type("Entre");
  await expect(chosen(page)).toHaveText("Entre dos fechas");
  // From today to six days later, ready to change; Tab goes to each.
  const from = page.getByLabel("desde", { exact: true });
  const to = page.getByLabel("hasta", { exact: true });
  await expect(from).toHaveValue("2026-12-22");
  await expect(to).toHaveValue("2026-12-28");
  await expect(titles(page)).toHaveText(["Ficciones"]);
  await page.keyboard.press("Tab");
  await expect(from).toBeFocused();
  await page.keyboard.type("12232026");
  await expect(titles(page)).toHaveCount(0);
  await expect(to).toHaveValue("2026-12-28");
  // The last day before the first: once left, in their order.
  await to.fill("2026-12-20");
  await to.press("Enter");
  await expect(from).toHaveValue("2026-12-20");
  await expect(to).toHaveValue("2026-12-23");
  await expect(titles(page)).toHaveText(["Ficciones"]);
  await page.keyboard.press("Escape");
  await expect(chip(page)).toHaveText("Terminado es 20 dic 2026 – 23 dic 2026");
  await expect.poll(() => kept(page)).toContain('"value":"2026-12-20/2026-12-23"');
  await page.reload();
  await expect(chip(page)).toHaveText("Terminado es 20 dic 2026 – 23 dic 2026");
  await expect(titles(page)).toHaveText(["Ficciones"]);
});

test("problem 314 · in English, the same ranges in its words", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { language: "en" });
  await openInTree(page, "Libros");
  await expect(titles(page)).toHaveCount(3);
  await filterBy(page, "Terminado", ["Filter", "Add filter"]);
  await expect(value(page).locator("option")).toHaveText([
    "—",
    "Today",
    "This week",
    "This month",
    "Next 7 days",
    "Last 7 days",
    "A date",
    "Between two dates",
  ]);
  await value(page).selectOption({ label: "This month" });
  await page.keyboard.press("Escape");
  await expect(chip(page)).toHaveText("Terminado is This month");
  await expect(titles(page)).toHaveText(["Ficciones"]);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });

  test("problem 314 · the two dates of a filter are whole within a phone's 412 px", async ({
    page,
  }) => {
    const filter = [{ field: "f_fin", op: "is", value: "2026-12-20/2026-12-23" }];
    await openApp(page, "/?still", { pages: [TABLE({ filter })] });
    await page.locator(".m-tabs").getByRole("button", { name: "Páginas" }).tap();
    await page.locator(".m-item-main", { hasText: "Lecturas" }).tap();
    await chip(page).tap();
    for (const name of ["desde", "hasta"]) {
      const b = await page.getByLabel(name, { exact: true }).boundingBox();
      expect(b && b.x >= 0 && b.x + b.width <= 412).toBe(true);
      expect(b?.width).toBeGreaterThanOrEqual(120);
    }
  });

  test("problem 331 · Inicio left open past midnight changes its date and its «Hoy» at once; with no network, yesterday's list never shows under the new date", async ({
    page,
  }) => {
    const item = (id: string, title: string) => ({
      ...{ id, title, type: "t_libro", collection: "Libros", start: null },
      ...{ task: false, done: false, doneField: null },
    });
    const day = page.locator(".m-large-sub");
    const items = page.locator(".m-item-title");
    const inicio = async () => {
      await page.clock.install({ time: new Date("2026-12-22T23:59:30+01:00") });
      await openApp(page, "/?still", {
        today: [item("r1", "Rayuela")],
        nextDay: [item("r2", "Ficciones")],
      });
      await expect(items).toHaveText(["Rayuela"]);
      await expect(day).toHaveText("martes, 22 de diciembre");
    };
    await inicio();
    await page.clock.fastForward(40_000);
    await expect(day).toHaveText("miércoles, 23 de diciembre");
    await expect(items).toHaveText(["Ficciones"]);

    await page.reload();
    await inicio();
    await fault(page, { on: "GET api/data/today" });
    await page.clock.fastForward(40_000);
    await expect(day).toHaveText("miércoles, 23 de diciembre");
    await expect(items).toHaveCount(0);
  });
});

// ---------- the order, the groups and the calendar ----------
test("problem 315 · the rows with no date go last whether the oldest or the newest go first", async ({
  page,
}) => {
  await books(page, { r3: "2026-01-05" });
  await columnMenu(page, "Terminado", "Ordenar");
  await page.getByRole("menuitemradio", { name: "Ascendente" }).click();
  await expect(titles(page)).toHaveText(["Pedro Páramo", "Ficciones", "Rayuela"]);
  await columnMenu(page, "Terminado", "Ordenar");
  await page.getByRole("menuitemradio", { name: "Descendente" }).click();
  await expect(titles(page)).toHaveText(["Ficciones", "Pedro Páramo", "Rayuela"]);
});

test("problem 316 · a table groups by a date's day, week or month, chosen in the column's menu or the view's settings and kept with the view", async ({
  page,
}) => {
  await books(page, { r1: "2026-12-21", r2: "2026-12-22", r3: "2026-11-30" });
  const groups = page.locator(".db-table .db-group-head");
  const view = async () =>
    JSON.stringify((await elsewhere(page, "PUT", "api/data/types/t_libro/row-ui", {})).body);
  await columnMenu(page, "Terminado", "Agrupar");
  await page.getByRole("menuitemradio", { name: "Por semana" }).click();
  await expect(groups).toHaveText(["30 nov – 6 dic 20261", "21–27 dic 20262"]);
  await expect.poll(view).toContain('"group":"f_fin","groupSpan":"week"');
  // The month, from the settings; Esc goes back and closes with it kept.
  await page.getByRole("button", { name: "Ajustes de la vista" }).click();
  const box = page.getByRole("dialog", { name: "Ajustes de la vista" });
  await box.getByRole("menuitem", { name: /^Agrupar/ }).click();
  await expect(box.getByRole("menuitemradio", { name: "Por semana" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await box.getByRole("menuitemradio", { name: "Por mes" }).click();
  await expect(groups).toHaveText(["Noviembre de 20261", "Diciembre de 20262"]);
  await expect.poll(view).toContain('"groupSpan":"month"');
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
  // By day is what a view with no choice does.
  await columnMenu(page, "Terminado", "Agrupar");
  await page.getByRole("menuitemradio", { name: "Por día" }).click();
  await expect(groups).toHaveText(["30 nov 20261", "21 dic 20261", "22 dic 20261"]);
  await expect.poll(view).not.toContain("groupSpan");
  await columnMenu(page, "Terminado", "Agrupar");
  await page.getByRole("menuitem", { name: "Sin agrupar" }).click();
  await expect(groups).toHaveCount(0);
});

test("problem 320 · the calendar shows what lasts several days on each of them, and what ends at midnight not on the day it ends", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.setFixedTime(NOON);
  await openApp(page, "/?still");
  for (const [name, type] of [
    ["Acaba", "date"],
    ["Hora", "time"],
    ["Hora fin", "time"],
  ])
    await elsewhere(page, "POST", "api/data/types/t_libro/fields", { name, type });
  await elsewhere(page, "PUT", "api/data/types/t_libro/roles", {
    roles: { date: "f_fin", endDate: "f_acaba", time: "f_hora", endTime: "f_hora_fin" },
  });
  const put = (id: string, f_fin: string, f_acaba: string, f_hora?: string, f_hora_fin?: string) =>
    elsewhere(page, "PUT", `api/data/rows/${id}`, {
      values: { f_fin, f_acaba, f_hora: f_hora ?? null, f_hora_fin: f_hora_fin ?? null },
    });
  // Three days, over the end of a week; one night until two; one until midnight.
  await put("r1", "2026-12-19", "2026-12-21");
  await put("r2", "2026-12-23", "2026-12-24", "22:30", "02:00");
  await put("r3", "2026-12-23", "2026-12-24", "20:00", "00:00");
  await emit(page, { type: "refresh" });
  await openInTree(page, "Libros");
  await expect(page.locator(".db-table th", { hasText: "Acaba" })).toBeVisible();
  const db = page.locator(".db");
  await setLayout(page, db, "Calendario");
  const day = (n: string): Locator =>
    db
      .locator(".db-cal-day:not(.other)")
      .filter({ has: page.locator(".db-cal-num > span", { hasText: new RegExp(`^${n}$`) }) })
      .locator(".db-cal-item");
  for (const n of ["19", "20", "21"]) await expect(day(n)).toHaveText(["Rayuela"]);
  await expect(day("18")).toHaveCount(0);
  await expect(day("22")).toHaveCount(0);
  await expect(day("23")).toHaveText([/^20:00\s*Pedro Páramo$/, /^22:30\s*Ficciones$/]);
  await expect(day("24")).toHaveText(["Ficciones"]);
  // Any of its days opens it, with the keyboard too.
  await day("24").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".row-side .doc-title")).toHaveValue("Ficciones");
});

// ---------- what a refused save says ----------
test("problem 322 · a value the server does not take says which limit it passed, or only that it was not saved, without «Inténtalo de nuevo»", async ({
  page,
}) => {
  await books(page);
  const put = "PUT api/data/rows/r1";
  const write = async (n: string) => {
    const cell = page.locator(".db-table tbody tr", { hasText: "Rayuela" }).locator("td").nth(3);
    await cell.locator(".db-cell").click();
    const box = cell.getByRole("textbox").or(cell.getByRole("spinbutton"));
    await box.fill(n);
    await box.press("Enter");
  };
  for (const [n, how, words] of [
    ["601", { status: 400, error: "bad-values" }, "No se pudo guardar el cambio"],
    ["602", { status: 400, error: "too-long", max: 10_000 }, "Máximo 10.000 caracteres"],
  ] as const) {
    await fault(page, { on: put, ...how });
    await write(n);
    await expect(toast(page)).toHaveText(words);
    await toast(page).waitFor({ state: "hidden" });
  }
});

test("problem 322 · a page the server does not take says so without «Inténtalo de nuevo»", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    pages: [
      {
        id: "p1",
        title: "Notas",
        spec: { version: 1, blocks: [{ id: "b1", type: "text", text: "Acta" }] },
      },
    ],
  });
  await openInTree(page, "Notas");
  await fault(page, { on: "PUT api/pages/p1", status: 400, error: "bad-spec" });
  await page.locator(".doc-blocks .blk-input").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" de hoy");
  await expect(toast(page)).toContainText("No se pudo guardar la página");
  await expect(toast(page)).not.toContainText("Inténtalo de nuevo");
});

test("problem 323 · with 51 numbers on a page only the last has none, and says how many a page computes; one the server refuses is not «Sin conexión»", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const blocks = Array.from({ length: 51 }, (_, i) => ({
    id: `b${i}`,
    type: "number",
    title: `Cuántos ${i + 1}`,
    collection: "t_libro",
    measure: "count",
    period: "all",
  }));
  await openApp(page, "/?still", {
    pages: [{ id: "p1", title: "Cifras", spec: { version: 1, blocks } }],
  });
  await openInTree(page, "Cifras");
  await expect(page.locator('[data-block="b0"] .kpi-value')).toHaveText("3");
  await expect(page.locator('[data-block="b49"] .kpi-value')).toHaveText("3");
  await expect(page.locator('[data-block="b50"]')).toContainText(
    "Máximo 50 bloques de datos por página.",
  );
  await expect(page.locator('[data-block="b49"]')).not.toContainText("Máximo");
  await expect(page.getByText("Sin conexión", { exact: false })).toHaveCount(0);

  await fault(page, { on: "POST api/data/blocks", status: 400, error: "bad-blocks" });
  await openInTree(page, "Libros");
  await openInTree(page, "Cifras");
  await expect(page.locator('[data-block="b0"]')).toContainText(
    "No se han podido calcular sus cifras.",
  );
  await expect(page.locator('[data-block="b0"]')).not.toContainText("Sin conexión");
});

test("problem 324 · a list's value renamed and not taken says why and its box goes back to the name it has", async ({
  page,
}) => {
  await books(page);
  await columnMenu(page, "Estado", "Editar propiedad");
  await page.getByRole("menuitem", { name: /^Valores/ }).click();
  const box = page.getByRole("textbox", { name: "Valor «Leyendo»" });
  for (const [how, words] of [
    [{ status: 400, error: "option-taken" }, "Ya hay un valor con ese nombre"],
    [{ status: 400, error: "too-many" }, "Máximo 200 valores en una lista"],
    [{}, "No se pudo cambiar la columna"],
  ] as const) {
    await fault(page, { on: "PUT api/data/types/t_libro/fields/f_estado", ...how });
    await box.fill("Leído");
    await box.press("Enter");
    await expect(toast(page)).toContainText(words);
    await expect(box).toHaveValue("Leyendo");
    await toast(page).waitFor({ state: "hidden" });
  }
  // Emptied, it goes back too; and with the server back a name that fits is taken.
  await fault(page, null);
  await box.fill("");
  await box.press("Tab");
  await expect(box).toHaveValue("Leyendo");
  await box.fill("A medias");
  await box.press("Enter");
  await expect(page.locator(".db-table tbody tr", { hasText: "Rayuela" })).toContainText(
    "A medias",
  );
});

test("problem 325 · an automation too large to be kept says by how much, with no «Reintentar»; once it fits it is saved", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // A note as long as the whole automation may be, in its last step.
  const steps = CHAIN.steps.map((x, i) =>
    i === 3 ? { ...x, settings: { note: "n".repeat(DRAFT_MAX) } } : x,
  );
  await openApp(page, "/?still", { automations: [{ ...CHAIN, steps }], agent: BEFORE() });
  await openCanvas(page, CHAIN.name, 4);
  const draft = { on: `PUT api/agent/automations/${CHAIN.id}/draft` };
  await fault(page, { ...draft, status: 413, error: "too-large" });
  await nameBox(page).press("End");
  await nameBox(page).pressSequentially(" ya");
  await expect(saved(page)).toHaveText(
    /^Sin guardar: [\d.]+ caracteres de más \(máximo 200\.000\)$/,
  );
  await expect(saved(page).getByRole("button")).toHaveCount(0);
  // The step taken out, it fits: saved by itself.
  await fault(page, null);
  await page.locator('.auto-card[data-step="s_01jordenar"]').click();
  await page.keyboard.press("Delete");
  await expect(saved(page)).toHaveText("Guardado");
});
