import { expect, type Page, test } from "@playwright/test";
import { EXAMPLES, elsewhere, entered, fault, inBrowser, openApp, recorded } from "./fixtures.ts";

/**
 * «Hoy» on the computer and the way to Boni Calendar (task 236; the numbers are the test campaign's problems). The
 * phone's Inicio, with the same list, is in mobile.spec.ts.
 */
const LONG =
  "Reunión de seguimiento del huerto comunitario con todas las personas que riegan los martes y los jueves";
const item = (
  id: string,
  title: string,
  start: string | null,
  doneField: string | null = null,
) => ({
  id,
  type: "t_libro",
  collection: "Libros",
  title,
  start,
  task: doneField !== null,
  done: false,
  doneField,
});
const TODAY = [item("r2", "Ficciones", null), item("r1", "Rayuela", "10:00", "f_fav")];
const goToday = (page: Page) =>
  page.locator(".sidebar-places").getByRole("button", { name: "Hoy", exact: true }).click();
const list = (page: Page) => page.getByRole("list", { name: "Hoy" });

test("problem 303 · «Hoy», one click from anywhere: what the calendars hold today, a task ticked with «Deshacer»", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { today: TODAY });
  // It opens where it was left, on the last page.
  await expect(page.locator(".doc-title")).toHaveValue("Gastos");
  await goToday(page);
  await expect(page.locator(".nav-row.active")).toHaveText("Hoy");
  await expect(page.locator(".cols-title")).toHaveText("Hoy");
  await expect(page.locator(".today-day")).not.toBeEmpty();
  const rows = list(page).getByRole("listitem");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("Todo el día");
  await expect(rows.nth(0).getByRole("checkbox")).toHaveCount(0);
  await expect(rows.nth(1)).toContainText("10:00");
  await page.screenshot({ path: "e2e-boni/screenshots/today.png" });
  const box = rows.nth(1).getByRole("checkbox", { name: "Hecha: Rayuela" });
  await box.check();
  await expect
    .poll(
      async () =>
        (await recorded(page)).requests.filter((r) => r.startsWith("PUT api/data/rows/r1")).length,
    )
    .toBe(1);
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(box).not.toBeChecked();
  // A record opens as its page, and Esc comes back here.
  await rows
    .nth(1)
    .getByRole("button", { name: /Rayuela/ })
    .click();
  await expect(page.locator(".doc-title")).toHaveValue("Rayuela");
  await expect(page.locator(".crumbs .crumb").first()).toHaveText("Hoy");
  await page.locator(".topbar").click();
  await page.keyboard.press("Escape");
  await expect(rows).toHaveCount(2);
});

test("problem 303 · «Buscar» finds «Hoy», and on a narrow window it is Inicio, there and back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openApp(page, "/?still", { today: TODAY });
  await expect(page.locator(".doc-title")).toHaveValue("Gastos");
  await page.keyboard.press("Control+k");
  await expect(page.locator(".find-box")).toBeVisible();
  await page.keyboard.type("hoy");
  await page.locator(".find-row").filter({ hasText: /^Hoy/ }).first().click();
  await expect(list(page).getByRole("listitem")).toHaveCount(2);
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(page.locator(".m-large h1")).toHaveText("Inicio");
  await expect(page.locator(".m-item", { hasText: "Rayuela" })).toBeVisible();
  await page.setViewportSize({ width: 1200, height: 800 });
  await expect(list(page).getByRole("listitem")).toHaveCount(2);
});

test("problem 303 · «Hoy» with nothing says so; one that cannot be read says why and is asked for again", async ({
  page,
}) => {
  await openApp(page, "/?still", { today: [] });
  await fault(page, { on: "GET api/data/today", status: 500 });
  await goToday(page);
  await expect(page.locator(".today-page .load-failed")).toBeVisible();
  await fault(page, null);
  await page.locator(".today-page").getByRole("button", { name: "Reintentar" }).click();
  await expect(page.locator(".today-page")).toContainText("Nada para hoy.");
});

test("problem 303, task 325 · «Hoy»: a tick the server refuses goes back and says so; one that does not get there stays, and waits; what another device changes shows by itself", async ({
  page,
}) => {
  await openApp(page, "/?still", { today: TODAY, changes: true });
  await goToday(page);
  const box = list(page).getByRole("checkbox", { name: "Hecha: Rayuela" });
  const ticked = async () =>
    (await recorded(page)).requests.filter((r) => r.startsWith("PUT api/data/rows/r1")).length;
  const toast = page.locator(".toast");
  const undo = toast.getByRole("button", { name: "Deshacer" });
  await fault(page, { on: "PUT api/data/rows/r1", status: 400, error: "bad-values" });
  await box.click();
  await expect.poll(ticked).toBe(1);
  await expect(toast).toBeVisible();
  await expect(box).not.toBeChecked();
  await expect(undo).toHaveCount(0);
  for (const f of [
    { on: "PUT api/data/rows/r1", status: 500 },
    { on: "PUT api/data/rows/r1" },
    { on: "PUT api/data/rows/r1", cutAfter: 200 },
  ]) {
    await fault(page, f);
    const before = await ticked();
    await box.click();
    await expect.poll(ticked).toBe(before + 1);
    await expect(toast).toContainText("Hecha, y se guardará al volver la red: Rayuela");
    await expect(box).toBeChecked();
    // Its write fails at once: one still on its way would say its notice over the next one's.
    await fault(page, { on: "PUT api/data/rows/r1" });
    await undo.click();
    await expect(box).not.toBeChecked();
    await expect.poll(ticked).toBe(before + 2);
  }
  await fault(page, null);
  // Reached again, what waited goes with the next one: until then it is over what others say.
  for (const says of ["Hecha: Rayuela", "Sin hacer: Rayuela"]) {
    await box.click();
    await expect(toast).toContainText(says);
  }
  // Another device ticks one and adds another, with this one on the screen all the while.
  await page.evaluate(
    (l) => {
      (window as unknown as { __today: unknown }).__today = l;
    },
    [...TODAY.map((x) => ({ ...x, done: x.id === "r1" })), item("r3", "El Aleph", "18:00")],
  );
  await elsewhere(page, "PUT", "api/data/rows/r1", { values: { f_fav: true } });
  await expect(list(page).getByRole("listitem")).toHaveCount(3);
  await expect(box).toBeChecked();
  // Without connection the list of the day stays as it was.
  await fault(page, { on: "GET api/data/today" });
  await elsewhere(page, "PUT", "api/data/rows/r1", { values: { f_fav: false } });
  await expect
    .poll(
      async () =>
        (await recorded(page)).requests.filter((r) => r.startsWith("GET api/data/today")).length,
    )
    .toBeGreaterThan(2);
  await expect(list(page).getByRole("listitem")).toHaveCount(3);
});

test("problem 303 · on a phone, in English, with nothing today", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page, "/?still", { today: [], language: "en" });
  await expect(page.getByText("Nothing today.", { exact: true })).toBeVisible();
});

test("problem 303 · writing to Boni with «Hoy» open says it as Inicio, which a server from before knows", async ({
  page,
}) => {
  await openApp(page, "/?still", { today: TODAY });
  await goToday(page);
  await expect(list(page)).toBeVisible();
  await page.keyboard.press("Control+e");
  const write = page
    .getByRole("dialog", { name: "Boni" })
    .getByRole("textbox", { name: "Escribe a Boni…" });
  await write.fill("qué tengo hoy");
  await write.press("Enter");
  await expect
    .poll(
      async () =>
        (await recorded(page)).requests.find((r) => r.startsWith("POST api/agent/turn")) ?? "",
    )
    .toContain('"open":{"kind":"home","id":null,"screen":"today"}');
  // And its rows, so «esa» is one of them (task 351).
  const sent = (await recorded(page)).requests.find((r) => r.startsWith("POST api/agent/turn"));
  expect(sent).toContain('"visible":[{"kind":"row","id":"r2"},{"kind":"row","id":"r1"}]');
});

test("problem 303 · «Hoy» in English, by the keyboard", async ({ page }) => {
  await openApp(page, "/?still", { today: TODAY, language: "en" });
  const today = page.locator(".sidebar-places").getByRole("button", { name: "Today", exact: true });
  await today.focus();
  await page.keyboard.press("Enter");
  const rows = page.getByRole("list", { name: "Today" }).getByRole("listitem");
  await expect(rows.nth(0)).toContainText("All day");
  await expect(page.locator(".today-day")).toHaveText(/day/);
  const box = rows.nth(1).getByRole("checkbox", { name: "Done: Rayuela" });
  await box.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.locator(".doc-title")).toHaveValue("Rayuela");
});

/** The form as the server gives it to who gave his movements a relation «Proyecto» (links.test.ts holds the server to it). */
function withProject() {
  const s = JSON.parse(EXAMPLES["screen-capture-expense.json"]!);
  const fields = s.components[0].fields;
  fields.splice(-1, 0, {
    ...{ id: "f_proyecto", label: "Proyecto", required: false, help: null, visible_when: null },
    ...{ type: "choice", options: null, source: "link-f_proyecto", searchable: true },
    ...{ style: "dropdown", default: null },
  });
  return JSON.stringify(s);
}
const project = JSON.parse(EXAMPLES["options-people.json"]!).options[0];

test("problem 307 · «Apuntar gasto» asks for the project, and sends it; one the server refuses is said on it with the rest kept", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    examples: {
      "screen-capture-expense.json": withProject(),
      "action-result-invalid.json": JSON.stringify({
        ...{ status: "invalid", message: null, navigate: null },
        field_errors: { f_proyecto: "Eso ya no está en la lista" },
      }),
    },
    action: "invalid",
  });
  await page.locator(".doc-actions").getByRole("button", { name: "Apuntar gasto" }).click();
  const panel = page.locator(".side-panel");
  await panel.getByLabel("Importe").fill("12,50");
  const pick = async (label: string) => {
    const input = panel.locator(".field", { hasText: label }).locator("input");
    await input.fill(project.label.slice(0, 3));
    await input.press("Enter");
  };
  await pick("Categor");
  await pick("Proyecto");
  await page.screenshot({ path: "e2e-boni/screenshots/capture-project.png" });
  await panel.getByRole("button", { name: "Guardar" }).click();
  await expect(panel.locator(".field", { hasText: "Proyecto" }).locator(".field-error")).toHaveText(
    "Eso ya no está en la lista",
  );
  await expect(panel.getByLabel("Importe")).toHaveValue("12,50");
  const sent = (await recorded(page)).requests.filter((r) => r.startsWith("POST api/v1/actions"));
  expect(sent[0]).toContain(`"f_proyecto":"${project.value}"`);
});

test.describe("on a phone, in English", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("problem 307 · the capture's sheet has the project's list, in reach", async ({ page }) => {
    await openApp(page, "/?still", {
      language: "en",
      examples: { "screen-capture-expense.json": withProject() },
    });
    await page.locator(".m-fab").tap();
    await page.locator(".m-capture").tap();
    // The optional ones are folded on the phone.
    await page.getByRole("button", { name: /^More details/ }).tap();
    const field = page.locator(".field", { hasText: "Proyecto" });
    await field.locator("input").scrollIntoViewIfNeeded();
    await field.locator("input").tap();
    const option = page.getByText(project.label, { exact: true }).first();
    await option.tap();
    await expect(field).toContainText(project.label);
    await page.screenshot({ path: "e2e-boni/screenshots/capture-project-phone.png" });
  });
});

test("problem 303 · a long title is cut in its line in a narrow window, with its hour and its collection whole", async ({
  page,
}) => {
  await page.setViewportSize({ width: 760, height: 700 });
  await openApp(page, "/?still", { today: [item("r1", LONG, "09:30", "f_fav")] });
  const side = page.locator(".sidebar");
  if (!(await side.isVisible())) await page.locator(".topbar .icon-btn").first().click();
  await goToday(page);
  const row = list(page).getByRole("listitem");
  await expect(row).toBeVisible();
  const box = await row.boundingBox();
  expect(box?.height).toBeLessThan(48);
  await expect(row.locator(".today-of")).toHaveText("Libros");
  const wide = await page.locator(".today-page").evaluate((e) => e.scrollWidth - e.clientWidth);
  expect(wide).toBeLessThanOrEqual(0);
});

test("problem 425 · in a browser «Hoy» has the way to Boni Calendar, on the phone Inicio too; the desktop app has its own icon", async ({
  page,
}) => {
  await openApp(page, "/?still", { today: TODAY });
  await goToday(page);
  await expect(list(page)).toBeVisible();
  await expect(page.getByRole("link", { name: "Boni Calendar" })).toHaveCount(0);
  const tab = await page.context().newPage();
  await inBrowser(tab);
  await openApp(tab, "/?still", { today: TODAY });
  await goToday(tab);
  const link = tab.getByRole("link", { name: "Boni Calendar" });
  await expect(link).toHaveAttribute("href", "/calendar/");
  await entered(tab);
  await tab.screenshot({ path: "e2e-boni/screenshots/today-browser.png" });
  await tab.setViewportSize({ width: 390, height: 800 });
  await expect(tab.locator(".m-large h1")).toHaveText("Inicio");
  await expect(link).toHaveAttribute("href", "/calendar/");
  expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(48);
  await tab.screenshot({ path: "e2e-boni/screenshots/today-phone.png" });
});

test("D-143 · the widget of «Hoy» opens an event that repeats in one record on its day (task 406)", async ({
  page,
}) => {
  const today = [
    { ...item("r1", "Rayuela", "10:00"), time: "2026-11-16", day: "2026-11-16" },
    TODAY[0],
  ];
  await page.setViewportSize({ width: 380, height: 260 });
  await openApp(page, "/?widget=w-dia&chart=%40today&still", { today });
  const calls = async () => (await recorded(page)).calls;
  await page.locator(".day-title", { hasText: "Rayuela" }).click();
  await expect.poll(calls).toContain("openMain note:r1@2026-11-16");
  await page.locator(".day-title", { hasText: "Ficciones" }).click();
  await expect.poll(calls).toContain("openMain note:r2");
});

test("D-173 · in «Hoy», what is done looks as its collection says: struck through, faded alone or as any other, on the computer and on a phone", async ({
  page,
}) => {
  const done = (id: string, title: string, look?: string) => ({
    ...item(id, title, null, "f_fav"),
    done: true,
    ...(look ? { look } : {}),
  });
  await openApp(page, "/?still", {
    today: [done("r1", "Rayuela"), done("r2", "Ficciones", "dim"), done("r3", "El Aleph", "plain")],
  });
  const looks = (titles: string) =>
    page.locator(titles).evaluateAll((els) => {
      const colour = (e: Element | undefined) => (e ? getComputedStyle(e).color : "");
      const plain = colour(els.find((e) => e.textContent === "El Aleph"));
      return Object.fromEntries(
        els.map((e) => [
          e.textContent,
          [getComputedStyle(e).textDecorationLine.includes("line-through"), colour(e) !== plain],
        ]),
      );
    });
  const wanted = { Rayuela: [true, true], Ficciones: [false, true], "El Aleph": [false, false] };
  await goToday(page);
  await expect(list(page).getByRole("listitem")).toHaveCount(3);
  await expect.poll(() => looks(".today-title")).toEqual(wanted);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect.poll(() => looks(".m-item-title.done")).toEqual(wanted);
});
