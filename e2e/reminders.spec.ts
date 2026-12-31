import { expect, type Locator, type Page, test } from "@playwright/test";

/**
 * Reminders (phase 5): for all the calendars in Settings, a calendar's own in its properties, an event's in its detail,
 * and handed to the host as notifications (a test double of the desktop shell's `boniNotify`).
 */
const NOW = "2025-09-17T14:29";

type Notice = { id: string; eventId: string; at: number; title: string; body: string };

async function open(page: Page) {
  await page.addInitScript(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test double of the desktop shell
    const w = window as any;
    w.__notices = null;
    w.boniNotify = {
      schedule: (list: unknown) => {
        w.__notices = list;
      },
      onOpen: (cb: (id: string) => void) => {
        w.__openNotice = cb;
      },
    };
  });
  await page.goto(`/?sample&now=${NOW}&tz=Europe/Madrid`);
  await page.waitForSelector(".ev");
}

const notices = (page: Page) =>
  // biome-ignore lint/suspicious/noExplicitAny: test hooks
  page.evaluate(() => (window as any).__notices as Notice[] | null);

/** One of the two lists of a calendar, or of all, inside `box`. */
const list = (box: Locator, name: "Eventos con hora" | "Eventos de todo el día") =>
  box.locator(".setting", { hasText: name }).locator(".choice-btn");
async function choose(page: Page, button: Locator, option: string) {
  await button.click();
  await page.locator(".choice-menu .menu-item", { hasText: new RegExp(`^${option}`) }).click();
  // Closes the menu, not what holds it.
  if (await page.locator(".choice-menu").isVisible()) await page.keyboard.press("Escape");
}
const ALL = ".reminder-all";
const different = (page: Page) =>
  page.locator(".reminder-cal .reminder-cal-name > span:not(.swatch)");

test("a calendar's reminders are chosen in its properties and its events become notifications", async ({
  page,
}) => {
  await open(page);
  await expect.poll(() => notices(page)).toEqual([]); // no calendar reminds by default

  // From the calendar's menu: its properties, at its reminders.
  await page.locator(".cal-row", { hasText: "Docencia" }).click({ button: "right" });
  await page.locator(".ctx").getByRole("menuitem", { name: "Avisos…" }).click();
  const box = page.getByRole("dialog", { name: "Propiedades de Docencia" });
  const timed = list(box, "Eventos con hora");
  await expect(timed).toBeInViewport();
  await expect(timed).toBeFocused();
  await expect(timed).toContainText("Como todos");
  await choose(page, timed, "10 min antes");
  await expect(timed).toHaveText("10 min antes");
  // Back to the rest and chosen again: what the rest have is never added to its own.
  await choose(page, timed, "Como todos");
  await expect(timed).toContainText("Como todos");
  await choose(page, timed, "10 min antes");
  await expect(timed).toHaveText("10 min antes");
  await page.keyboard.press("Escape");

  // The next 48 hours of Docencia, worded, ten minutes before each.
  await expect.poll(async () => (await notices(page))?.length ?? 0).toBeGreaterThan(0);
  const due = (await notices(page)) as Notice[];
  const fup = due.find((n) => n.title === "Clase FUP");
  expect(fup?.body.replace(/\s/g, " ")).toBe("Vie 19 sept, 11:00–13:00 · Aula A-201");
  expect(fup?.at).toBe(Date.UTC(2025, 8, 19, 8, 50)); // 10:50 in Madrid

  // Clicking the notification shows that event.
  await page.evaluate((id) => {
    // biome-ignore lint/suspicious/noExplicitAny: test hooks
    (window as any).__openNotice(id);
  }, fup?.eventId);
  await expect(page.locator(".popover .title-input")).toHaveValue("Clase FUP");
});

test("D-134 · one reminder for all the calendars, and in Settings only the ones that are different", async ({
  page,
}) => {
  await open(page);
  await page.keyboard.press("Control+,");
  await expect(different(page)).toHaveCount(0);
  await choose(page, list(page.locator(ALL), "Eventos con hora"), "10 min antes");
  // All follow: none is listed, and all remind.
  await expect(different(page)).toHaveCount(0);
  const titles = async () => new Set(((await notices(page)) ?? []).map((n) => n.title));
  await expect.poll(async () => (await titles()).has("Clase FUP")).toBe(true);

  // One made different: added as the rest are, changed there, and the only one listed.
  const more = page.getByRole("button", { name: "Otro calendario" });
  await more.click();
  await page.locator(".reminder-add").getByRole("menuitem", { name: "Docencia" }).click();
  await expect(different(page)).toHaveText(["Docencia"]);
  const block = page.locator(".reminder-cal");
  await expect(list(block, "Eventos con hora")).toContainText("Como todos");
  await choose(page, list(block, "Eventos con hora"), "Sin avisos");
  await expect.poll(async () => (await titles()).has("Clase FUP")).toBe(false);
  // The list left as the rest goes on following them; the other does not.
  await choose(page, list(page.locator(ALL), "Eventos de todo el día"), "El día antes a las 18:00");
  await expect(list(block, "Eventos de todo el día")).toContainText("El día antes a las 18:00");
  await expect(list(block, "Eventos con hora")).toHaveText("Sin avisos");
  await page.screenshot({ path: "e2e/screenshots/reminders-settings.png" });
  await page.keyboard.press("Escape");

  // In its properties, the one the rest have is chosen for itself, not taken away.
  await page.locator(".cal-row", { hasText: "Reuniones" }).click({ button: "right" });
  await page.locator(".ctx").getByRole("menuitem", { name: "Avisos…" }).click();
  const box = page.getByRole("dialog", { name: "Propiedades de Reuniones" });
  await expect(list(box, "Eventos con hora")).toContainText("Como todos");
  await choose(page, list(box, "Eventos con hora"), "10 min antes");
  await expect(list(box, "Eventos con hora")).toHaveText("10 min antes");
  await page.keyboard.press("Escape");

  // Opened again, it is still the only one; back to the rest, there is none.
  await page.keyboard.press("Control+,");
  await expect(different(page)).toHaveText(["Docencia"]);
  await block.getByTitle("Docencia: como todos").click();
  await expect(different(page)).toHaveCount(0);
  await expect.poll(async () => (await titles()).has("Clase FUP")).toBe(true);
});

test("an event can have its own reminders, or none, instead of its calendar's", async ({
  page,
}) => {
  await open(page);
  await page.locator(".ev", { hasText: "Dentista" }).first().click();
  const row = page.locator(".popover .prop-row", { hasText: "Avisos" });
  await expect(row).toContainText("Como el calendario");
  await expect(row).toContainText("Sin avisos");
  await row.locator(".choice-btn").click();
  await page.locator(".choice-menu .menu-item", { hasText: "1 h antes" }).click();
  await page.keyboard.press("Escape");
  await expect(row).toContainText("1 h antes");
  const own = () =>
    page.evaluate(
      () =>
        // biome-ignore lint/suspicious/noExplicitAny: test hooks
        (window as any).__app
          .getState()
          .data.events.find((e: { title: string }) => e.title === "Dentista").reminders,
    );
  expect(await own()).toEqual([{ kind: "before", minutes: 60 }]);
  await page.screenshot({ path: "e2e/screenshots/reminders-event.png" });

  await row.locator(".choice-btn").click();
  await page.locator(".choice-menu .menu-item", { hasText: "Como el calendario" }).click();
  await expect(row).toContainText("Como el calendario");
  expect(await own()).toBeUndefined();
});
