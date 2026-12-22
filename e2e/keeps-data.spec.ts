/**
 * What one key, one click or the clock change used to take from an event without a word (task 216): a delete key after
 * typing, a «Deshacer» left on screen, «Todo el día» ticked by mistake, undo and redo over a copy, the hour March
 * skips; and the sample, which says that it keeps nothing.
 */
import { expect, type Locator, type Page, test } from "@playwright/test";

const NOW = "2025-09-17T14:29";
const NAME = "Dentista";

async function open(page: Page, o: { now?: string; locale?: "es" | "en" } = {}) {
  await page.addInitScript(
    (locale) => localStorage.setItem("boni-calendar:settings", JSON.stringify({ locale })),
    o.locale ?? "es",
  );
  await page.goto(`/?now=${o.now ?? NOW}&tz=Europe/Madrid`);
  // The events are drawn after the shortcuts are listened to.
  await expect(page.locator(".ev").first()).toBeVisible();
}
const ev = (page: Page, title: string) => page.locator(".ev", { hasText: title });
const detail = (page: Page) => page.locator(".detail");
const title = (page: Page) => detail(page).locator(".title-input");
const toast = (page: Page) => page.locator(".toast");
const times = (page: Page) =>
  detail(page)
    .locator(".time-input")
    .evaluateAll((all) => all.map((i) => (i as HTMLInputElement).value));
const allDay = (page: Page) => detail(page).getByLabel("Todo el día");

/** Makes an event with the palette, as «N» does, and leaves its detail open. */
async function create(page: Page, line: string) {
  await page.keyboard.press("n");
  await page.locator(".palette-input").fill(line);
  await page.keyboard.press("Enter");
  await expect(detail(page)).toBeVisible();
}
/** The events with a title that starts so: [title, start, end], the days and times in Madrid. */
const events = (page: Page, start: string) =>
  page.evaluate((start) => {
    // biome-ignore lint/suspicious/noExplicitAny: the app's store, exposed for tests
    const { events } = (window as any).__app.getState().data;
    const at = (ms: number) =>
      new Date(ms).toLocaleString("sv", {
        timeZone: "Europe/Madrid",
        dateStyle: "short",
        timeStyle: "short",
      });
    return events
      .filter((e: { title: string }) => e.title.startsWith(start))
      .map((e: { title: string; when: { start: number; end: number } }) => [
        e.title,
        at(e.when.start),
        at(e.when.end),
      ]);
  }, start);

for (const mode of ["popover", "panel"] as const) {
  test(`a delete key after typing in the detail leaves the event; chosen again, it deletes it (${mode})`, async ({
    page,
  }) => {
    await open(page);
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    await page.evaluate((m) => (window as any).__app.getState().setDetailMode(m), mode);
    await create(page, "Cita 16:00-17:00");
    // Just made, with nothing typed in its detail yet.
    for (const key of ["Backspace", "Delete"]) await page.keyboard.press(key);
    await expect(ev(page, "Cita")).toHaveCount(1);
    await title(page).fill("Cita nueva");
    await page.keyboard.press("Enter");
    // Saved, and still the field: a key one too many is for its text.
    await expect(title(page)).toBeFocused();
    for (const key of ["Delete", "Enter", "End", "Delete"]) await page.keyboard.press(key);
    // A press on the detail's own background takes the focus off the field too.
    await title(page).click();
    await detail(page).locator(".detail-kind").click();
    await page.keyboard.press("Backspace");
    // The Esc that closes only a menu of the detail.
    await detail(page).getByTitle("Más acciones").click();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Delete");
    await expect(ev(page, "Cita nueva")).toHaveCount(1);
    await expect(toast(page)).toHaveCount(0);

    await ev(page, "Cita nueva").click();
    await page.keyboard.press("Delete");
    await expect(ev(page, "Cita nueva")).toHaveCount(0);
    await expect(toast(page)).toContainText("Evento eliminado");
  });
}

test("the keyboard alone still deletes: Tab, or a shortcut, after typing", async ({ page }) => {
  await open(page);
  await create(page, "Cita 16:00-17:00");
  await title(page).fill("Cita nueva");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press("Delete");
  await expect(ev(page, "Cita nueva")).toHaveCount(0);
  // Esc in the palette goes no further than the palette, and the event chosen before is still the one to delete.
  await ev(page, NAME).first().click();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("algo");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Delete");
  await expect(ev(page, NAME)).toHaveCount(0);
});

test("«Deshacer» goes from the screen with Ctrl+Z, and the event brought back stays", async ({
  page,
}) => {
  await open(page);
  await create(page, "Cita 16:00-17:00");
  await ev(page, "Cita").click();
  await page.keyboard.press("Delete");
  await expect(toast(page).getByRole("button", { name: "Deshacer" })).toBeVisible();
  await page.keyboard.press("Control+z");
  await expect(ev(page, "Cita")).toHaveCount(1);
  await expect(toast(page)).toHaveCount(0);
  // An edit made after a deletion leaves its «Deshacer» there, for that deletion.
  await ev(page, "Cita").click();
  await page.keyboard.press("Delete");
  await ev(page, NAME).first().click();
  await title(page).fill("Dentista nuevo");
  await page.keyboard.press("Enter");
  await toast(page).getByRole("button", { name: "Deshacer" }).click();
  await expect(ev(page, "Cita")).toHaveCount(1);
  await expect(ev(page, "Dentista nuevo")).toHaveCount(1);
});

test("undo and redo over an event, its copy and a deletion go one step at a time", async ({
  page,
}) => {
  await open(page);
  await create(page, "Cita 16:00-17:00");
  await detail(page).getByTitle("Más acciones").click();
  await detail(page).getByRole("menuitem", { name: "Duplicar" }).click();
  await expect.poll(async () => (await events(page, "Cita")).length).toBe(2);
  await detail(page).getByTitle("Más acciones").click();
  await detail(page).getByRole("menuitem", { name: "Eliminar evento" }).click();
  const count = async () => (await events(page, "Cita")).length;
  expect(await count()).toBe(1);
  const seen: number[] = [];
  for (const key of ["z", "z", "z", "y", "y", "y"]) {
    await page.keyboard.press(`Control+${key}`);
    seen.push(await count());
  }
  expect(seen).toEqual([2, 1, 0, 1, 2, 1]);
});

test("«Todo el día» ticked and unticked gives the event its hours back, also on another day", async ({
  page,
}) => {
  await open(page);
  await create(page, "Cita 16:15-17:45");
  await allDay(page).click();
  await expect(detail(page).locator(".time-input")).toHaveCount(0);
  // Closed and opened again in between.
  await page.keyboard.press("Escape");
  await page.locator(".bar", { hasText: "Cita" }).click();
  await allDay(page).click();
  expect(await times(page)).toEqual(["16:15", "17:45"]);

  // The hours it was given after that are the ones to come back, also when it is made all day somewhere else.
  await detail(page).locator(".time-input").first().fill("10:00");
  await page.keyboard.press("Enter");
  await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: the app's store, exposed for tests
    const app = (window as any).__app;
    const { data } = app.getState();
    const at = (e: { title: string }) => e.title === "Cita";
    const { start } = data.events.find(at).when;
    const day = Math.floor(start / 86_400_000);
    const when = { kind: "allday", startDay: day, endDay: day };
    const events = data.events.map((e: { title: string }) => (at(e) ? { ...e, when } : e));
    app.setState({ data: { ...data, events } });
  });
  await allDay(page).click();
  expect(await times(page)).toEqual(["10:00", "11:30"]);

  // Two days, over midnight; and moved a day while it was all day.
  await detail(page).locator(".time-input").nth(1).fill("2:00");
  await page.keyboard.press("Enter");
  await expect(detail(page).locator(".date-field.end:not(.same)")).toHaveCount(1);
  const before = await events(page, "Cita");
  await allDay(page).click();
  await allDay(page).click();
  expect(await events(page, "Cita")).toEqual(before);
  await allDay(page).click();
  await detail(page).locator(".date-native").first().fill("2025-09-18");
  await allDay(page).click();
  expect(await events(page, "Cita")).toEqual([["Cita", "2025-09-18 10:00", "2025-09-19 02:00"]]);
});

test("an event over the hour March skips keeps its length, and the preview says when it will be", async ({
  page,
}) => {
  await open(page, { now: "2027-03-26T10:00" });
  await page.keyboard.press("n");
  await page.locator(".palette-input").fill("Prim dos 28/03 2:30-3:30");
  await expect(page.locator(".palette-preview .chip").first()).toHaveText("03:30–04:30");
  await page.keyboard.press("Enter");
  await expect(detail(page)).toBeVisible();
  expect(await times(page)).toEqual(["03:30", "04:30"]);
  // A series every day at 2:30: that day too it lasts its half hour. (In the panel: its hour is out of sight.)
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  await page.evaluate(() => (window as any).__app.getState().setDetailMode("panel"));
  await create(page, "Guardia 27/03 2:30-3:00");
  await detail(page).locator(".prop-row", { hasText: "Repetir" }).locator(".choice-btn").click();
  await page.locator(".choice-menu .menu-item", { hasText: "Cada día" }).click();
  const days = await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: the app's store, exposed for tests
    const all = (window as any).__app.getState().expanded();
    return all
      .filter((e: { title: string }) => e.title === "Guardia")
      .slice(0, 3)
      .map((e: { when: { start: number; end: number } }) => (e.when.end - e.when.start) / 60_000);
  });
  expect(days).toEqual([30, 30, 30]);
});

/** Every item of the open menu is inside the window and nothing covers it. */
async function wholeInSight(menu: Locator) {
  await expect(menu).toBeVisible();
  const hidden = await menu.locator(".menu-item").evaluateAll((items) =>
    items
      .filter((el) => {
        const r = el.getBoundingClientRect();
        const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !(at && el.contains(at)) || r.top < 0 || r.bottom > window.innerHeight;
      })
      .map((el) => el.textContent),
  );
  expect(hidden).toEqual([]);
}

test("the reminders menu shows whole, in the popover, in the panel and in a low window", async ({
  page,
}) => {
  await open(page);
  const row = detail(page).locator(".prop-row", { hasText: "Avisos" });
  const menu = page.locator(".choice-menu");
  await ev(page, NAME).first().click();
  await row.locator(".choice-btn").click();
  await wholeInSight(menu);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  await page.evaluate(() => (window as any).__app.getState().setDetailMode("panel"));
  await page.setViewportSize({ width: 1280, height: 620 });
  if (!(await detail(page).isVisible())) await ev(page, NAME).first().click();
  await row.locator(".choice-btn").click();
  await wholeInSight(menu);
  await menu.getByText("1 día antes").click();
  await wholeInSight(menu);
  await expect(row).toContainText("1 día antes");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await ev(page, NAME).first().click();
  await expect(row).not.toContainText("1 día antes");
});

test("the sample says that nothing done in it is kept, also in Settings", async ({ page }) => {
  await open(page);
  await expect(page.locator(".topbar")).toContainText("Ejemplo: no se guarda");
  await page.keyboard.press("Control+,");
  await expect(page.locator(".modal")).toContainText("Tus cambios no se guardan");
});

test("an external calendar over a limit is not added, and the form says which", async ({
  page,
}) => {
  await page.route("https://example.com/**", (r) =>
    r.fulfill({ body: "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n" }),
  );
  await open(page);
  await page.keyboard.press("Control+,");
  await page.locator(".modal").getByRole("button", { name: "Añadir calendario externo" }).click();
  const form = page.locator(".ext-form");
  const [name, url] = [form.locator("input").nth(0), form.locator("input").nth(1)];
  const add = form.getByRole("button", { name: "Añadir", exact: true });
  const address = (n: number) => `https://example.com/${"x".repeat(n - 20)}`;
  await name.fill("n".repeat(201));
  await url.fill(address(2001));
  await expect(form.getByRole("alert")).toHaveText([
    "Máximo 200 caracteres",
    "Máximo 2000 caracteres",
  ]);
  await expect(add).toBeDisabled();
  await name.press("Enter");
  await expect(form).toBeVisible();
  await name.fill("n".repeat(200));
  await url.fill(address(2000));
  await expect(form.getByRole("alert")).toHaveCount(0);
  await add.click();
  await expect(form).toHaveCount(0);

  await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: the app's store, exposed for tests
    const app = (window as any).__app.getState();
    const externals = Array.from({ length: 50 }, (_, i) => ({
      id: `ext-${i}`,
      name: `Calendario ${i}`,
      url: `https://example.com/${i}.ics`,
      color: "#60a5fa",
    }));
    app.setSettings({ externals });
  });
  await page.locator(".modal").getByRole("button", { name: "Añadir calendario externo" }).click();
  await name.fill("El 51");
  await url.fill("https://example.com/51.ics");
  await expect(form.getByRole("alert")).toHaveText("Máximo 50 calendarios externos");
  await expect(add).toBeDisabled();
});

test("a menu over the detail goes with it when the grid is scrolled", async ({ page }) => {
  await open(page);
  await ev(page, NAME).first().click();
  const button = detail(page).locator(".prop-row", { hasText: "Avisos" }).locator(".choice-btn");
  await button.click();
  const menu = page.locator(".choice-menu");
  const apart = async () => {
    const [a, b] = [await button.boundingBox(), await menu.boundingBox()];
    return a && b ? Math.round(b.x - a.x) : null;
  };
  const before = await apart();
  await page.locator(".col").nth(5).hover();
  await page.keyboard.down("Shift");
  await page.mouse.wheel(0, 120);
  await page.keyboard.up("Shift");
  await page.waitForFunction(() => !document.querySelector(".is-scrolling"));
  await expect.poll(apart).toBe(before);
  await wholeInSight(menu);
});

test.describe("on a phone, in English", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("the external calendar's form says its limits; Tab goes through it and Esc adds nothing", async ({
    page,
  }) => {
    await open(page, { locale: "en" });
    await page.keyboard.press("Control+,");
    await page.getByRole("tab", { name: "External calendars" }).tap();
    await page.locator(".modal").getByRole("button", { name: "Add external calendar" }).tap();
    const form = page.locator(".ext-form");
    await form.locator("input").nth(0).fill("n".repeat(201));
    await expect(form.getByRole("alert")).toHaveText("Maximum 200 characters");
    await expect(form.getByRole("button", { name: "Add", exact: true })).toBeDisabled();
    const wide = await form.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(wide).toBe(0);
    await page.keyboard.press("Tab");
    await expect(form.locator("input").nth(1)).toBeFocused();
    await page.keyboard.type("https://example.com/a.ics");
    await page.keyboard.press("Escape");
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const kept = page.evaluate(() => (window as any).__app.getState().settings.externals.length);
    expect(await kept).toBe(0);
  });

  test("the reminders menu shows whole, the hours come back and the sample says it keeps nothing", async ({
    page,
  }) => {
    await open(page, { locale: "en" });
    const note = page.locator(".topbar").getByText("Sample: nothing is saved");
    await expect(note).toBeVisible();
    expect(await note.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    await ev(page, "Natación").first().tap();
    const row = detail(page).locator(".prop-row", { hasText: "Reminders" });
    await row.locator(".choice-btn").tap();
    await wholeInSight(page.locator(".choice-menu"));
    await page.keyboard.press("Escape");
    const before = await times(page);
    await detail(page).getByLabel("All day").tap();
    await expect(detail(page).locator(".time-input")).toHaveCount(0);
    await detail(page).getByLabel("All day").tap();
    expect(await times(page)).toEqual(before);
  });
});
