import { expect, type Locator, type Page, test } from "@playwright/test";

/** Boni Calendar from the keyboard alone (task 213, problems 40 and 51): the events, and the dialogs over them. */
const NOW = "2025-09-17T14:29";

/** One calendar with a few events of its own: the week from Monday 15, and one the week after. */
async function open(page: Page) {
  await page.goto(`/?sample&now=${NOW}&tz=Europe/Madrid`);
  await page.locator(".ev").first().waitFor();
  await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    const app = (window as any).__app;
    const s = app.getState();
    for (const c of s.data.calendars) if (c.visible !== (c.id === "health")) s.toggleCalendar(c.id);
    const at = (d: number, from: string, to: string, end = d) => ({
      kind: "timed",
      start: Date.parse(`2025-09-${d}T${from}:00+02:00`),
      end: Date.parse(`2025-09-${end}T${to}:00+02:00`),
      tz: "Europe/Madrid",
    });
    const day = Date.UTC(2025, 8, 17) / 86_400_000;
    const add = (title: string, when: object) => s.addEvent({ title, when, calendarId: "health" });
    add("Análisis", { kind: "allday", startDay: day, endDay: day + 1 });
    const untitled = add("Por borrar", at(17, "08:00", "09:00"));
    add("Revisión", at(17, "10:00", "11:00"));
    add("Guardia", at(17, "23:00", "01:00", 18));
    add("Óptica", at(19, "17:00", "18:00"));
    add("Vacuna", at(23, "09:00", "09:30"));
    app.getState().clearSelection();
    app.getState().editEvents([untitled], { title: "" });
  });
  await expect(page.locator(".ev", { hasText: "Óptica" })).toBeVisible();
}

const named = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
/** Tab from the last control before the events. */
async function tabToEvents(page: Page, before = ".day-head") {
  await page.locator(before).last().focus();
  await page.keyboard.press("Tab");
}
const firstDay = (page: Page) => page.locator(".mini-day.in-start:not(.other)").first();
const inside = (box: Locator) => box.evaluate((el) => el.contains(document.activeElement));

test("the events are one Tab stop and the arrows go over them in time order, naming each", async ({
  page,
}) => {
  await open(page);
  await tabToEvents(page);
  const dentist = named(page, "Dentista, lunes, 15 de septiembre, de 13:00 a 14:15");
  await expect(dentist).toBeFocused();
  await expect(dentist).toHaveCSS("outline-style", "solid");
  await expect(page.locator('.grid [data-id][tabindex="0"]')).toHaveCount(1);

  // Tuesday has none: the nearest in time of Wednesday.
  await page.keyboard.press("ArrowRight");
  const review = named(page, "Revisión, miércoles, 17 de septiembre, de 10:00 a 11:00");
  await expect(review).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(
    named(page, "Sin título, miércoles, 17 de septiembre, de 08:00 a 09:00"),
  ).toBeFocused();
  await page.keyboard.press("ArrowUp");
  const allDay = named(
    page,
    "Análisis, del miércoles, 17 de septiembre al jueves, 18 de septiembre, todo el día",
  );
  await expect(allDay).toBeFocused();
  await page.keyboard.press("ArrowUp"); // the first of the day: it stays
  await expect(allDay).toBeFocused();

  // One out of sight comes into it.
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowDown");
  const night = page.locator(".col[data-day] .ev:focus");
  await expect(night).toHaveAccessibleName(
    "Guardia, del miércoles, 17 de septiembre, 23:00, al jueves, 18 de septiembre, 01:00",
  );
  await expect(night).toBeInViewport({ ratio: 0.9 });
  await page.screenshot({ path: "e2e/screenshots/keyboard-focus.png" });

  await page.keyboard.press("ArrowRight"); // Thursday has, besides it, only the all-day one
  await expect(allDay).toBeFocused();
  await page.keyboard.press("ArrowRight");
  const optician = named(page, "Óptica, viernes, 19 de septiembre, de 17:00 a 18:00");
  await expect(optician).toBeFocused();

  // The next one is a week ahead: the view goes with the focus, and back.
  await page.keyboard.press("ArrowRight");
  await expect(named(page, "Vacuna, martes, 23 de septiembre, de 09:00 a 09:30")).toBeFocused();
  await expect(firstDay(page)).toHaveText("22");
  await page.keyboard.press("ArrowLeft");
  await expect(optician).toBeFocused();
  await expect(firstDay(page)).toHaveText("15");
  await expect(page.locator('.grid [data-id][tabindex="0"]')).toHaveCount(1);

  // One more Tab and the events are behind.
  await page.keyboard.press("Tab");
  await expect(page.locator(".grid [data-id]:focus")).toHaveCount(0);
});

test("Enter opens an event's detail with the focus in it and Esc comes back; Ctrl+Space selects", async ({
  page,
}) => {
  await open(page);
  await tabToEvents(page);
  await page.keyboard.press("ArrowRight");
  const review = page.locator(".ev", { hasText: "Revisión" });
  await expect(review).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Revisión" })).toBeFocused();
  await page.keyboard.press("Tab");
  expect(await inside(page.locator(".popover"))).toBe(true);
  // From inside a field too: the first Esc closes the detail.
  await page.locator(".popover .title-input").focus();
  await page.keyboard.press("Escape");
  await expect(page.locator(".popover")).toHaveCount(0);
  await expect(review).toBeFocused();

  await page.keyboard.press("Control+Space");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Control+Space");
  await expect(page.locator(".selbar-count")).toHaveText("2 seleccionados");
  await expect(page.locator(".popover")).toHaveCount(0);
  await page.keyboard.press("Escape"); // the selection goes, the focus stays
  await expect(page.locator(".ev.selected")).toHaveCount(0);
  await expect(page.locator(".ev", { hasText: "Sin título" })).toBeFocused();

  // Deleted, the nearest takes the focus; undone, it comes back without taking it.
  await page.keyboard.press("Control+Space");
  await page.keyboard.press("Delete");
  await expect(page.locator(".ev", { hasText: "Sin título" })).toHaveCount(0);
  await expect(review).toBeFocused();
  await page.keyboard.press("Control+z");
  await expect(page.locator(".ev", { hasText: "Sin título" })).toHaveCount(1);
  await expect(review).toBeFocused();

  // Found with the search: its detail takes the focus and Esc leaves it on the event, wherever it is.
  await page.keyboard.press("Control+k");
  await page.keyboard.type("vacuna");
  await expect(page.locator(".palette-item", { hasText: "Vacuna ·" })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Vacuna" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".ev", { hasText: "Vacuna" })).toBeFocused();
});

test("Delete deletes the event with the focus, once however long it is held; with several selected, those", async ({
  page,
}) => {
  await open(page);
  await tabToEvents(page);
  await page.keyboard.press("ArrowRight");
  const review = page.locator(".ev", { hasText: "Revisión" });
  const untitled = page.locator(".ev", { hasText: "Sin título" });
  await expect(review).toBeFocused();
  // Its detail opened and closed, and on to another: that one goes, not the one opened before.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(review).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(untitled).toBeFocused();
  await page.keyboard.down("Delete");
  await expect(untitled).toHaveCount(0);
  await expect(review).toBeFocused();
  await page.keyboard.down("Delete"); // the key repeats
  await page.keyboard.up("Delete");
  await expect(review).toBeFocused();
  await page.keyboard.press("Control+z");
  await expect(untitled).toHaveCount(1);

  // Two selected and the focus on a third: the two of the bar.
  await page.keyboard.press("Control+Space");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Control+Space");
  await expect(page.locator(".selbar-count")).toHaveText("2 seleccionados");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Delete");
  await expect(untitled).toHaveCount(0);
  await expect(review).toHaveCount(0);
  await expect(page.locator(".bar", { hasText: "Análisis" }).first()).toBeVisible();
});

test("without an event with the focus, and after a click on one, the arrows move the dates as before", async ({
  page,
}) => {
  await open(page);
  await page.keyboard.press("ArrowRight");
  await expect(firstDay(page)).toHaveText("22");
  await page.keyboard.press("ArrowLeft");
  await expect(firstDay(page)).toHaveText("15");
  for (const target of [
    page.locator(".ev", { hasText: "Revisión" }),
    page.locator(".bar", { hasText: "Análisis" }),
  ]) {
    await target.click();
    await expect(page.locator(".popover")).toBeVisible();
    await expect(target).not.toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator(".popover")).toHaveCount(0);
    await page.keyboard.press("ArrowRight");
    await expect(firstDay(page)).toHaveText("22");
    await page.keyboard.press("ArrowLeft");
    await expect(firstDay(page)).toHaveText("15");
    await expect(page.locator("[data-id]:focus")).toHaveCount(0);
  }
});

test("the month's events go the same way, and the days are named whole", async ({ page }) => {
  await open(page);
  await expect(named(page, "miércoles, 17 de septiembre")).toHaveAttribute("aria-current", "date");
  await page.keyboard.press("m");
  await page.locator(".mchip", { hasText: "Dentista" }).waitFor();
  await expect(page.locator('.month [data-id][tabindex="0"]')).toHaveCount(1);
  await page.locator('.month [data-id][tabindex="0"]').focus();
  await expect(named(page, "Dentista, lunes, 15 de septiembre, de 13:00 a 14:15")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".mchip", { hasText: "Revisión" })).toBeFocused();
  for (let i = 0; i < 2; i++) await page.keyboard.press("ArrowUp");
  await expect(page.locator(".bar", { hasText: "Análisis" })).toBeFocused();
  for (let i = 0; i < 2; i++) await page.keyboard.press("ArrowRight");
  await expect(page.locator(".mchip", { hasText: "Óptica" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".popover")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".mchip", { hasText: "Óptica" })).toBeFocused();
});

test("on a phone and in English the events are said and walked too", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 860 });
  await open(page);
  await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    const s = (window as any).__app.getState();
    s.setSettings({ locale: "en", h24: false });
    s.goTo(Date.UTC(2025, 8, 17) / 86_400_000, false);
  });
  await tabToEvents(page);
  await expect(
    named(page, "Análisis, Wednesday, September 17 to Thursday, September 18, all day"),
  ).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(named(page, "Untitled, Wednesday, September 17, 8 AM to 9 AM")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".popover")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".ev", { hasText: "Untitled" })).toBeFocused();
});

test("a dialog takes the focus, keeps Tab inside and gives it back; Esc closes only the one on top", async ({
  page,
}) => {
  await open(page);
  const from = page.locator(".sidebar button").nth(1);
  await from.focus();
  await page.keyboard.press("Control+,");
  const settings = page.getByRole("dialog", { name: "Ajustes" });
  await expect(settings).toHaveAttribute("aria-modal", "true");
  const close = settings.getByRole("button", { name: "Cerrar" });
  await expect(close).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(close).not.toBeFocused();
  expect(await inside(settings)).toBe(true);
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press("Tab");
    expect(await inside(settings)).toBe(true);
  }

  // A second dialog on top: its Esc is only its own.
  const kept = await page.evaluateHandle(() => document.activeElement);
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Buscar y comandos" });
  await expect(palette.locator("input")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  expect(await inside(palette)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(palette).toHaveCount(0);
  await expect(settings).toBeVisible();
  expect(await kept.evaluate((el) => el === document.activeElement)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(settings).toHaveCount(0);
  await expect(from).toBeFocused();

  // Over the help too, which the app draws after the palette: what has the focus is what is seen.
  await page.keyboard.press("?");
  const help = page.getByRole("dialog", { name: "Atajos de teclado" });
  await expect(help).toBeVisible();
  await page.keyboard.press("Control+k");
  await palette.locator("input").click({ trial: true });
  await page.keyboard.press("Escape");
  await expect(palette).toHaveCount(0);
  await expect(help).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(help).toHaveCount(0);
  await expect(from).toBeFocused();
});

test("a menu inside a dialog closes alone with Esc, and a series' question gives the focus back", async ({
  page,
}) => {
  await page.goto(`/?sample&now=${NOW}&tz=Europe/Madrid`);
  await page.locator(".ev").first().waitFor();
  await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    (window as any).__app.getState().set({ schemaCalendarId: "admin" });
  });
  const props = page.locator(".modal");
  expect(await inside(props)).toBe(true);
  await props.getByLabel("Tareas", { exact: true }).selectOption({ label: "Estado" });
  const type = props.locator(".choice-btn").first();
  await type.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".choice-menu")).toBeVisible();
  await expect(page.locator(".choice-menu [aria-checked=true]")).toBeFocused();
  // Tab leaves it, and goes no further than the dialog.
  await page.keyboard.press("Tab");
  await expect(page.locator(".choice-menu")).toHaveCount(0);
  expect(await inside(props)).toBe(true);
  await type.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".choice-menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".choice-menu")).toHaveCount(0);
  await expect(type).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(props).toHaveCount(0);

  // «Clase FUP» is a weekly series: which ones to delete is asked in a dialog.
  await tabToEvents(page);
  for (let i = 0; i < 9; i++) {
    if (await page.locator(".ev:focus", { hasText: "Clase FUP" }).count()) break;
    await page.keyboard.press("ArrowDown");
  }
  await page.keyboard.press("Control+Space");
  const series = page.locator(".ev:focus", { hasText: "Clase FUP" });
  await expect(series).toHaveClass(/selected/);
  await page.keyboard.press("Delete");
  const ask = page.getByRole("dialog", { name: "Eliminar evento recurrente" });
  await expect(ask.getByRole("button", { name: "Solo este evento" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(ask).toHaveCount(0);
  await expect(series).toHaveCount(1);

  // Asked after a field saved with Enter, that Enter answers nothing, not even held down.
  await page.keyboard.press("Enter");
  await page.locator(".popover .title-input").fill("Clase FUP larga");
  for (let i = 0; i < 3; i++) await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  const edit = page.getByRole("dialog", { name: "Editar evento recurrente" });
  await expect(edit.getByRole("button", { name: "Solo este evento" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(edit).toHaveCount(0);
  await expect(page.locator(".popover")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(series).toHaveCount(1);

  await page.keyboard.press("Control+Space"); // that Esc cleared the selection
  await page.keyboard.press("Delete");
  await expect(ask).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(ask).toHaveCount(0);
  await expect(page.locator(".grid .ev:focus")).toHaveCount(1); // the nearest one
});
