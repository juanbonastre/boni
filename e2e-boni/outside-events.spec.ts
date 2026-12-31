import { expect, type Page, test } from "@playwright/test";
import { entered, fault, inBrowser, openApp, openInTree, recorded, touch } from "./fixtures.ts";

/**
 * The events of his external calendars in «Hoy» and in «Buscar» (task 386), and which rows of a collection that keeps
 * events too are its tasks (D-140).
 */
const EVENT = "ext:ext-ocio:concierto@example.com";
const LONG = "Festivos y actividades extraescolares del barrio de ejemplo";
const mine = (id: string, title: string, start: string | null, done: string | null = null) => ({
  ...{ id, type: "t_libro", collection: "Libros", title, start, task: done !== null },
  ...{ done: false, doneField: done, time: null, day: null },
});
const outside = (id: string, title: string, start: string | null, collection = "Conciertos") => ({
  ...{ id, type: "", external: true, collection, title, start, task: false },
  ...{ done: false, doneField: null, time: null, day: null },
});
const TODAY = [
  mine("r1", "Rayuela", "10:00", "f_fav"),
  outside(EVENT, "Concierto de Ánimas", "20:00"),
  mine("r2", "Ficciones", "21:00"),
];
const FOUND = [
  {
    ...{ id: EVENT, title: "Concierto de Ánimas", calendar: "Conciertos" },
    ...{ day: "2026-12-30", start: "20:00" },
  },
];
const list = (page: Page) => page.getByRole("list", { name: "Hoy" });
const goToday = (page: Page) =>
  page.locator(".sidebar-places").getByRole("button", { name: "Hoy", exact: true }).click();
const opened = async (page: Page) =>
  (await recorded(page)).calls.filter((c) => c.startsWith("openCalendar "));

test("386 · «Hoy» has the events of his external calendars in their hour, with nothing to tick; pressed, one opens in Boni Calendar, and when it cannot it says why", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { today: TODAY, outside: {} });
  await goToday(page);
  const rows = list(page).getByRole("listitem");
  await expect(rows).toHaveCount(3);
  const concert = rows.nth(1);
  await expect(concert).toContainText("20:00");
  await expect(concert).toContainText("Conciertos");
  await expect(concert.getByRole("checkbox")).toHaveCount(0);
  await expect(rows.nth(0).getByRole("checkbox")).toHaveCount(1);
  await entered(page);
  await page.screenshot({ path: "e2e-boni/screenshots/outside-today.png" });
  // With the keyboard too, and he stays where he was.
  await concert.getByRole("button", { name: /Concierto de Ánimas.*Boni Calendar/ }).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => opened(page)).toEqual([`openCalendar ${EVENT}`]);
  await expect(page.locator(".cols-title")).toHaveText("Hoy");
  for (const [says, words] of [
    ["none", "que no está en este equipo"],
    ["error", "No se ha podido abrir Boni Calendar"],
  ] as const) {
    await page.evaluate((x) => {
      (window as unknown as { __calendarSays: string }).__calendarSays = x;
    }, says);
    await concert.getByRole("button").click();
    await expect(page.locator(".toast")).toContainText(words);
  }
});

test("386 · the desktop's «Hoy» widget has them too, with no box, and opens one in Boni Calendar", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 420 });
  const some = { today: TODAY, outside: { missing: ["Festivos"] } };
  await openApp(page, "/?widget=w-dia&chart=%40today&still", some);
  const line = page.locator(".day-line", { hasText: "Concierto de Ánimas" });
  await expect(line).toContainText("Conciertos");
  await expect(line).toContainText("20:00");
  await expect(line.getByRole("checkbox")).toHaveCount(0);
  await expect(page.locator(".day-line").getByRole("checkbox")).toHaveCount(1);
  await expect(page.locator("body")).toContainText("no han llegado los eventos de Festivos");
  await page.screenshot({ path: "e2e-boni/screenshots/outside-widget.png" });
  await line.getByRole("button").click();
  await expect.poll(() => opened(page)).toEqual([`openCalendar ${EVENT}`]);
});

test("386 · a calendar whose events have not come is said, and they show by themselves when they do; with no network the day's list stays", async ({
  page,
}) => {
  const some = { today: TODAY.slice(0, 1), outside: { missing: ["Conciertos"] } };
  await openApp(page, "/?still", some);
  await goToday(page);
  const said = page.locator(".today-page", { hasText: "no han llegado los eventos de Conciertos" });
  await expect(said).toBeVisible();
  await page.evaluate((all) => {
    const w = window as unknown as { __today: unknown; __outside: unknown };
    w.__today = all;
    w.__outside = {};
  }, TODAY);
  await expect(list(page).getByRole("listitem")).toHaveCount(3);
  await expect(said).toHaveCount(0);
  await fault(page, { on: "GET api/data/today" });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect
    .poll(
      async () =>
        (await recorded(page)).requests.filter((r) => r.startsWith("GET api/data/today")).length,
    )
    .toBeGreaterThan(2);
  await expect(list(page).getByRole("listitem")).toHaveCount(3);
});

test("386 · «Buscar» finds them with their calendar, day and hour, after his own records; Enter opens one in Boni Calendar and Esc closes it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    titled: [
      { id: "e1", type: "t_libro", collection: "Libros", title: "Concierto barroco", updated: 1 },
    ],
    outside: { found: FOUND, missing: ["Festivos"] },
  });
  await expect(page.locator(".doc-title")).toHaveValue("Gastos");
  const find = async () => {
    await page.keyboard.press("Control+k");
    await expect(page.locator(".find-box")).toBeVisible();
    await page.keyboard.type("concierto");
  };
  await find();
  const rows = page.locator(".find-row");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("Concierto barroco");
  await expect(rows.nth(1)).toContainText("Concierto de Ánimas");
  await expect(rows.nth(1)).toContainText(/30 dic.* · 20:00 · Conciertos/);
  await expect(page.locator(".find-kept")).toContainText("los eventos de Festivos");
  await page.screenshot({ path: "e2e-boni/screenshots/outside-find.png" });
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect.poll(() => opened(page)).toEqual([`openCalendar ${EVENT}`]);
  await expect(page.locator(".find-box")).toHaveCount(0);
  await find();
  await expect(rows).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(page.locator(".find-box")).toHaveCount(0);
});

test("386 · in a browser it goes to Boni Calendar's page, on that event", async ({ page }) => {
  await inBrowser(page);
  await openApp(page, "/?still", { today: TODAY, outside: {} });
  await goToday(page);
  const asked = page.waitForRequest((r) => r.url().includes("/calendar/"));
  await list(page)
    .getByRole("button", { name: /Ánimas/ })
    .click();
  expect(new URL((await asked).url()).searchParams.get("event")).toBe(EVENT);
});

const field = (id: string, name: string, type: string) => ({ id, key: id, name, type });
const MEETINGS = {
  type: {
    id: "t_01m7reunion",
    key: "reunion",
    name: "Reuniones",
    titleField: "f_t",
    done: "f_h",
    events: true,
    roles: { date: "f_d", endTime: "f_e", done: "f_h" },
    fields: [
      field("f_t", "Título", "text"),
      field("f_d", "Día", "date"),
      field("f_e", "Fin", "time"),
      field("f_h", "Hecha", "checkbox"),
    ],
    rowUi: { open: false, hidden: [], views: [] },
  },
  rows: [
    { id: "m1", values: { f_t: "Reunión pasada", f_d: "2026-12-01", f_e: "11:00" } },
    { id: "m2", values: { f_t: "Enviar el acta", f_d: "2026-12-02", f_h: false } },
    { id: "m3", values: { f_t: "Reservar sala", f_d: "2026-12-03", f_h: true } },
  ],
};

test("D-140 · in a table, a meeting ticked by mistake and unticked is a meeting again; a task unticked is still to do", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { collections: [{ ...MEETINGS, inTree: true }] });
  await openInTree(page, "Reuniones");
  const box = (title: string) =>
    page.locator("tr", { hasText: title }).getByRole("checkbox", { name: "Hecha" });
  const puts = async () =>
    (await recorded(page)).requests.filter((r) => r.startsWith("PUT") && r.includes("f_h"));
  await box("Reunión pasada").click();
  // Also once he has been elsewhere.
  await openInTree(page, "Libros");
  await expect(box("Reunión pasada")).toHaveCount(0);
  await openInTree(page, "Reuniones");
  await box("Reunión pasada").click();
  await box("Reservar sala").click();
  await box("Reservar sala").click();
  await expect.poll(async () => (await puts()).length).toBe(4);
  const wrote = (await puts()).map((r) => /"f_h":(\w+)/.exec(r)?.[1]);
  expect(wrote).toEqual(["true", "null", "false", "true"]);
});

test.describe("on the phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("386 · Inicio has them too, in English as well, and a long name leaves room for the hour", async ({
    page,
  }) => {
    const today = [...TODAY, outside("ext:ext-b:f@example.com", LONG, null, LONG)];
    await openApp(page, "/?still", { today, outside: {}, language: "en" });
    const item = page.locator(".m-item", { hasText: "Concierto de Ánimas" });
    await expect(item).toContainText("20:00 · Conciertos");
    await expect(item.locator(".m-tick")).toHaveCount(0);
    await expect(item.getByRole("img", { name: "Opens in Boni Calendar" })).toBeVisible();
    expect((await item.boundingBox())?.height).toBeGreaterThanOrEqual(48);
    const wide = await page.locator("main").evaluate((e) => e.scrollWidth - e.clientWidth);
    expect(wide).toBeLessThanOrEqual(0);
    await page.screenshot({ path: "e2e-boni/screenshots/outside-phone.png" });
    await item.getByRole("button").tap();
    await expect.poll(() => opened(page)).toEqual([`openCalendar ${EVENT}`]);
  });

  test("386 · Inicio opened with no network and nothing of the day kept says so, and asks again", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      (window as unknown as { __fault: unknown }).__fault = { on: "GET api/data/today" };
    });
    await openApp(page, "/?still", { today: TODAY, outside: {} });
    const said = page.locator(".m-scroll .load-failed").first();
    await expect(said).toBeVisible();
    await fault(page, null);
    await said.getByRole("button", { name: "Reintentar" }).tap();
    await expect(page.locator(".m-item", { hasText: "Concierto de Ánimas" })).toBeVisible();
    await expect(said).toHaveCount(0);
  });

  test("386 · «Buscar» on the phone has them in English, whole on its line, and a tap opens one", async ({
    page,
  }) => {
    const found = [{ ...FOUND[0], title: LONG, calendar: LONG }];
    await openApp(page, "/?still", { outside: { found, missing: [LONG] }, language: "en" });
    await page.locator(".m-tabs").getByRole("button", { name: "Pages" }).tap();
    await page.locator(".m-searchbar").tap();
    await page.locator(".find-box input").fill("festivos");
    const row = page.locator(".find-row");
    await expect(row).toHaveCount(1);
    // When it is comes first: it is the long name that is cut.
    await expect(row).toContainText(/Dec.* · 20:00 · Festivos/);
    await expect(page.locator(".find-kept")).toContainText("events of Festivos");
    const wide = await page.evaluate(() => document.body.scrollWidth - innerWidth);
    expect(wide).toBeLessThanOrEqual(0);
    await page.screenshot({ path: "e2e-boni/screenshots/outside-find-phone.png" });
    await row.tap();
    await expect.poll(() => opened(page)).toEqual([`openCalendar ${EVENT}`]);
  });

  test("D-140 · in a collection that keeps events too, a meeting has no box, by swipe or menu either, and is neither in «Pendientes» nor in «Hechas»; «+» there makes a task", async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date("2026-12-21T10:00:00+01:00"));
    await openApp(page, "/?still", { collections: [MEETINGS] });
    await page.locator(".m-tabs").getByRole("button", { name: "Páginas" }).tap();
    await page.locator(".m-item-main", { hasText: "Reuniones" }).tap();
    const row = (title: string) => page.locator(".m-swipe-row", { hasText: title });
    const titles = page.locator(".m-swipe-row .m-item-title");
    // It opens on all of it: his meetings are not hidden.
    await expect(titles).toHaveCount(3);
    await expect(row("Reunión pasada").locator(".m-tick")).toHaveCount(0);
    await expect(row("Enviar el acta").locator(".m-tick")).toHaveCount(1);
    await page.screenshot({ path: "e2e-boni/screenshots/outside-phone-list.png" });
    await page.getByRole("tab", { name: "Pendientes" }).tap();
    await expect(titles).toHaveText(["Enviar el acta"]);
    await page.getByRole("tab", { name: "Hechas" }).tap();
    await expect(titles).toHaveText(["Reservar sala"]);
    await page.getByRole("tab", { name: "Todas" }).tap();
    await touch(page, row("Reunión pasada"), { holdMs: 700 });
    const sheet = page.locator(".m-bottom-sheet");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("button", { name: /^(Hecha|Sin hacer)$/ })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await page.getByRole("tab", { name: "Pendientes" }).tap();
    await page.locator(".m-fab").tap();
    // Its page opens to be written; back in the list, it is one of those to do.
    await expect(page.locator(".doc-title")).toBeVisible();
    await page.getByRole("button", { name: "Atrás" }).tap();
    await expect(titles).toHaveCount(2);
  });
});
