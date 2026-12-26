import { expect, type Page, test } from "@playwright/test";
import { elsewhere, entered, fault, openApp, recorded } from "./fixtures.ts";

/** «Sin hacer de días anteriores» under «Hoy» (task 323), on the computer and on the phone's Inicio. Invented tasks. */
const NAME = "Sin hacer de días anteriores";
const year = new Date().getFullYear();
const task = (id: string, title: string, day: string, start: string | null = null, more = {}) => ({
  ...{ id, type: "t_libro", collection: "Tareas", title, day, start },
  ...{ time: null, moves: true, ...more },
});
const LEFT = [
  task("r1", "Llamar al taller", `${year - 1}-12-21`, "09:00"),
  task("r2", "Regar las plantas de la terraza y las del patio de atrás", `${year - 1}-12-20`),
  task("s1", "Pastilla", `${year - 1}-12-19`, "08:00", { time: `${year - 1}-12-19` }),
  task("e1", "Clase con enlace", `${year - 1}-12-18`, null, { moves: false }),
];
const MANY = Array.from({ length: 12 }, (_, i) =>
  task(`n${i}`, `Cosa ${i + 1}`, `${year - 1}-11-${String(28 - i)}`),
);
const TODAY = [
  {
    ...{ id: "r2", type: "t_libro", collection: "Agenda", title: "Reunión de ejemplo" },
    ...{ start: "10:00", task: false, done: false, doneField: null },
  },
];
const goToday = (page: Page, name = "Hoy") =>
  page.locator(".sidebar-places").getByRole("button", { name, exact: true }).click();
const rowsOf = (page: Page, name = NAME) => page.getByRole("list", { name }).getByRole("listitem");
const sent = async (page: Page) =>
  (await recorded(page)).requests.filter((r) => r.startsWith("POST api/data/today"));

test("task 323 · under «Hoy», the tasks whose day passed: one ticked, one put on today, each with «Deshacer», one opened", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await openApp(page, "/?still", { today: TODAY, left: LEFT });
  await goToday(page);
  const rows = rowsOf(page);
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(0)).toContainText(/21 dic.*Llamar al taller.*09:00 · Tareas/);
  // At the time of an outside event: that calendar says when it is.
  await expect(rows.nth(3).getByRole("button", { name: /^Pasar a hoy/ })).toHaveCount(0);
  await entered(page);
  await page.screenshot({ path: "e2e-boni/screenshots/left-undone.png" });
  await rows.nth(0).getByRole("checkbox", { name: "Hecha: Llamar al taller" }).click();
  await expect(rows).toHaveCount(3);
  await expect(page.locator(".toast")).toContainText("Hecha: Llamar al taller");
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(rows).toHaveCount(4);
  await rows.nth(0).getByRole("button", { name: "Pasar a hoy: Llamar al taller" }).click();
  await expect(rows).toHaveCount(3);
  await expect(page.locator(".toast")).toContainText("Pasada a hoy: Llamar al taller");
  const today = rowsOf(page, "Hoy");
  await expect(today.filter({ hasText: "Llamar al taller" })).toContainText("09:00");
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(rows).toHaveCount(4);
  await expect(today).toHaveCount(1);
  // The time of a series kept in one record says which one it is.
  await rows.nth(2).getByRole("checkbox").click();
  await expect(rows).toHaveCount(3);
  expect(await sent(page)).toHaveLength(3);
  await rows
    .nth(0)
    .getByRole("button", { name: /^Llamar al taller/ })
    .click();
  await expect(page.locator(".crumbs .crumb").first()).toHaveText("Hoy");
});

test("task 323 · a few are shown and the rest asked for; how many the server leaves out is said; none, nothing is said", async ({
  page,
}) => {
  await openApp(page, "/?still", { today: [], left: MANY, leftTotal: 40 });
  await goToday(page);
  await expect(page.locator(".today-page")).toContainText("Nada en tus calendarios para hoy.");
  const rows = rowsOf(page);
  await expect(rows).toHaveCount(5);
  await page.getByRole("button", { name: "Ver 35 más" }).click();
  await expect(rows).toHaveCount(12);
  await expect(page.locator(".today-left")).toContainText("Se muestran 12 de 40");
  await page.getByRole("button", { name: "Ver menos" }).click();
  await expect(rows).toHaveCount(5);
  // A server of before says nothing of them.
  const old = await page.context().newPage();
  await openApp(old, "/?still", { today: TODAY });
  await goToday(old);
  await expect(rowsOf(old, "Hoy")).toHaveCount(1);
  await expect(old.getByText(NAME)).toHaveCount(0);
});

test("task 323 · refused or with no connection it stays and says why; done elsewhere it is read again, and shows by itself", async ({
  page,
}) => {
  await openApp(page, "/?still", { today: [], left: LEFT, changes: true });
  await goToday(page);
  const rows = rowsOf(page);
  const box = rows.nth(0).getByRole("checkbox");
  for (const f of [
    { on: "POST api/data/today", status: 500 },
    { on: "POST api/data/today" },
    { on: "POST api/data/today", status: 403 },
  ]) {
    await fault(page, f);
    const before = (await sent(page)).length;
    await box.click();
    await expect.poll(async () => (await sent(page)).length).toBe(before + 1);
    await expect(page.locator(".toast")).toBeVisible();
    await expect(page.locator(".toast").getByRole("button", { name: "Deshacer" })).toHaveCount(0);
    await expect(rows).toHaveCount(4);
    await expect(box).not.toBeChecked();
  }
  // The server had it and its answer was lost: asked again, it is not there any more, and the list says so.
  await fault(page, { on: "POST api/data/today", lost: true });
  await box.click();
  await expect.poll(async () => (await sent(page)).length).toBe(4);
  await fault(page, null);
  await box.click();
  await expect(rows).toHaveCount(3);
  // Another device ticks one: it goes by itself.
  const { id, day, time } = LEFT[1] as (typeof LEFT)[number];
  await elsewhere(page, "POST", "api/data/today", { id, day, time, to: "done" });
  await expect(rows).toHaveCount(2);
});

test("task 323 · one changed on another device just before is not touched: it says so and the list is read again", async ({
  page,
}) => {
  await openApp(page, "/?still", { today: [], left: LEFT });
  await goToday(page);
  const rows = rowsOf(page);
  await expect(rows).toHaveCount(4);
  const { id, day, time } = LEFT[0] as (typeof LEFT)[number];
  await elsewhere(page, "POST", "api/data/today", { id, day, time, to: "done" });
  await rows
    .nth(0)
    .getByRole("button", { name: /^Pasar a hoy/ })
    .click();
  await expect(page.locator(".toast")).toContainText("Ha cambiado en otro sitio");
  await expect(rows).toHaveCount(3);
});

test("task 325 · ticked with no connection it goes, says that it will be saved, and is once the network is back; «Deshacer» brings it back", async ({
  page,
}) => {
  const [first, ...rest] = LEFT;
  await openApp(page, "/?still", {
    today: [],
    left: [{ ...first, doneField: "f_fav" }, ...rest] as typeof LEFT,
  });
  await goToday(page);
  const rows = rowsOf(page);
  const puts = async () =>
    (await recorded(page)).requests.filter((r) => r.startsWith("PUT api/data/rows/r1")).length;
  const network = (on: boolean) =>
    page.evaluate((off) => {
      (window as unknown as { __offline: boolean }).__offline = off;
      window.dispatchEvent(new Event(off ? "offline" : "online"));
    }, !on);
  await network(false);
  await rows.nth(0).getByRole("checkbox").click();
  await expect(rows).toHaveCount(3);
  const toast = page.locator(".toast");
  await expect(toast).toContainText("se guardará al volver la red: Llamar al taller");
  await toast.getByRole("button", { name: "Deshacer" }).click();
  await expect(rows).toHaveCount(4);
  await rows.nth(0).getByRole("checkbox").click();
  await expect(rows).toHaveCount(3);
  const before = await puts();
  await network(true);
  await expect.poll(puts).toBe(before + 1);
  await expect(rows).toHaveCount(3);
});

test("task 323 · in English, by the keyboard: the focus goes on to the next one, and Ctrl+Z brings it back", async ({
  page,
}) => {
  await openApp(page, "/?still", { today: [], left: LEFT.slice(0, 2), language: "en" });
  await goToday(page, "Today");
  const rows = rowsOf(page, "Left undone from earlier days");
  const box = (title: string) => page.getByRole("checkbox", { name: `Done: ${title}` });
  await box("Llamar al taller").focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Move to today: Llamar al taller" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(rows).toHaveCount(1);
  await expect(page.getByRole("button", { name: /^Move to today: Regar/ })).toBeFocused();
  await page.keyboard.press("Control+z");
  await expect(rows).toHaveCount(2);
  await box("Llamar al taller").focus();
  await page.keyboard.press("Space");
  await expect(rows).toHaveCount(1);
  await expect(box(LEFT[1]?.title ?? "")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(rows).toHaveCount(0);
  await expect(page.locator(".today-page")).toBeFocused();
});

test("task 323 · at midnight the list of the day before goes, and the new day's comes", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(`${year}-12-22T23:59:30+01:00`) });
  await openApp(page, "/?still", { today: TODAY, left: LEFT, nextDay: TODAY });
  await goToday(page);
  await expect(rowsOf(page)).toHaveCount(4);
  await expect(page.locator(".today-page")).toContainText(/22 de diciembre/i);
  await fault(page, { on: "GET api/data/today" });
  await page.clock.fastForward(40_000);
  await expect(page.locator(".today-page")).toContainText(/23 de diciembre/i);
  await expect(rowsOf(page)).toHaveCount(0);
  await fault(page, null);
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(rowsOf(page)).toHaveCount(4);
});

test("task 323 · «Deshacer» with no connection is still there to press again; refused, it says it cannot", async ({
  page,
}) => {
  await openApp(page, "/?still", { today: [], left: LEFT });
  await goToday(page);
  const rows = rowsOf(page);
  const undo = page.locator(".toast").getByRole("button", { name: "Deshacer" });
  await rows.nth(0).getByRole("checkbox").click();
  await expect(rows).toHaveCount(3);
  await fault(page, { on: "POST api/data/audit/undo" });
  await undo.click();
  await expect(page.locator(".toast")).toContainText(/conexión|conectar/i);
  await expect(rows).toHaveCount(3);
  await fault(page, null);
  await undo.click();
  await expect(rows).toHaveCount(4);
  await rows.nth(0).getByRole("checkbox").click();
  await expect(rows).toHaveCount(3);
  await fault(page, { on: "POST api/data/audit/undo", status: 409, error: "changed" });
  await undo.click();
  await expect(undo).toHaveCount(0);
  await expect(page.locator(".toast")).toBeVisible();
  await expect(rows).toHaveCount(3);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true });
  test("task 325 · in English, with no connection: ticked it goes and says it will be saved", async ({
    page,
  }) => {
    const [first, ...rest] = LEFT;
    const left = [{ ...first, doneField: "f_fav" }, ...rest] as typeof LEFT;
    await openApp(page, "/?still", { today: TODAY, left, language: "en" });
    const rows = page.locator(".m-left").getByRole("listitem");
    await expect(rows).toHaveCount(4);
    await page.evaluate(() => {
      (window as unknown as { __offline: boolean }).__offline = true;
      window.dispatchEvent(new Event("offline"));
    });
    await rows.nth(0).locator(".m-tick").tap();
    await expect(rows).toHaveCount(3);
    await expect(page.locator(".toast")).toContainText(
      "to be saved when the network is back: Llamar",
    );
  });
  test("task 323 · Inicio has them after «Hoy»: in reach of a finger, ticked, put on today and taken back", async ({
    page,
  }) => {
    await openApp(page, "/?still", { today: TODAY, left: [...LEFT, ...MANY] });
    const part = page.locator(".m-left");
    const rows = part.getByRole("listitem");
    await expect(rows).toHaveCount(5);
    await expect(rows.nth(0)).toContainText("21 dic");
    await part.scrollIntoViewIfNeeded();
    await page.screenshot({ path: "e2e-boni/screenshots/left-undone-phone.png" });
    const move = rows.nth(1).getByRole("button", { name: /^Pasar a hoy/ });
    // Refused, or with no connection, it stays and says why; what is on its way is seen so.
    for (const f of [
      { on: "POST api/data/today", status: 500 },
      { on: "POST api/data/today", cutAfter: 400 },
    ]) {
      const before = (await sent(page)).length;
      await fault(page, f);
      await rows.nth(0).locator(".m-tick").tap();
      if ("cutAfter" in f)
        await expect(rows.nth(0).locator(".m-tick")).toHaveAttribute("aria-pressed", "true");
      await expect.poll(async () => (await sent(page)).length).toBe(before + 1);
      await expect(rows.nth(0).locator(".m-tick")).toHaveAttribute("aria-pressed", "false");
      await expect(page.locator(".toast")).toBeVisible();
      await expect(rows).toHaveCount(5);
    }
    await fault(page, null);
    for (const el of [move, rows.nth(1).locator(".m-tick")])
      expect((await el.boundingBox())?.height).toBeGreaterThanOrEqual(48);
    const wide = await page.locator(".m-scroll").evaluate((e) => e.scrollWidth - e.clientWidth);
    expect(wide).toBeLessThanOrEqual(0);
    await rows.nth(0).getByRole("button", { name: "Hecha: Llamar al taller" }).tap();
    await expect(part).not.toContainText("Llamar al taller");
    await page.locator(".toast").getByRole("button", { name: "Deshacer" }).tap();
    await expect(rows.nth(0)).toContainText("Llamar al taller");
    await rows
      .nth(1)
      .getByRole("button", { name: /^Pasar a hoy/ })
      .tap();
    await expect(part).not.toContainText("Regar las plantas");
    await expect(page.locator(".m-group").first()).toContainText("Regar las plantas");
    await part.getByRole("button", { name: "Ver 10 más" }).tap();
    await expect(rows).toHaveCount(15);
    // One another device did just before: it says so, and it goes.
    const { id, day, time } = LEFT[2] as (typeof LEFT)[number];
    await elsewhere(page, "POST", "api/data/today", { id, day, time, to: "done" });
    await rows.filter({ hasText: "Pastilla" }).locator(".m-tick").tap();
    await expect(page.locator(".toast")).toContainText("Ha cambiado en otro sitio");
    await expect(rows).toHaveCount(14);
    await part.getByRole("button", { name: /^Clase con enlace/ }).tap();
    await expect(part).toHaveCount(0);
  });
});
