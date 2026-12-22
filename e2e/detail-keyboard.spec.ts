/**
 * An event's detail, the menus and the notices with the keyboard and a screen reader (task 218): every field says what
 * it is, the focus is never lost, and an event can end on another day.
 */
import { expect, type Page, test } from "@playwright/test";
import { type Ev, ev, open, stored } from "./calendar-page.ts";

const dentist: Ev = { title: "Dentista", day: "2025-09-17", from: "10:00", to: "11:00" };
const detail = (page: Page) => page.locator(".popover");

test("every field of the detail says its name with its value", async ({ page }) => {
  await open(page, [dentist]);
  await ev(page, "Dentista").click();
  const d = detail(page);
  await expect(d.getByRole("textbox", { name: "Título del evento" })).toHaveValue("Dentista");
  await expect(d.getByRole("textbox", { name: "Inicio" })).toHaveValue("10:00");
  await expect(d.getByRole("textbox", { name: "Fin" })).toHaveValue("11:00");
  await expect(d.getByRole("textbox", { name: "Lugar" })).toHaveValue("");
  await expect(d.getByRole("textbox", { name: "Descripción" })).toHaveValue("");
  await expect(d.getByRole("button", { name: /^Repetir.*No se repite/ })).toBeVisible();
  await expect(d.getByRole("button", { name: /^Calendario.*Médico/ })).toBeVisible();
  await expect(d.getByRole("button", { name: /^Avisos/ })).toBeVisible();
  // None is left with no name of its own.
  const nameless = await d
    .locator(":is(input, textarea, select, button):not([aria-hidden])")
    .evaluateAll(
      (els) =>
        (els as HTMLInputElement[]).filter(
          (e) =>
            !(e.ariaLabel || e.title || e.textContent?.trim() || e.labels?.length) &&
            !e.getAttribute("aria-labelledby"),
        ).length,
    );
  expect(nameless).toBe(0);
});

test("a description being written stays in its event when another one opens", async ({ page }) => {
  await open(page, [dentist, { title: "Taller", day: "2025-09-15", from: "10:00", to: "11:00" }]);
  await ev(page, "Dentista").click();
  await detail(page).getByRole("textbox", { name: "Descripción" }).fill("Llevar la tarjeta");
  await ev(page, "Taller").click();
  await expect(detail(page).locator(".title-input")).toHaveValue("Taller");
  await expect(detail(page).getByRole("textbox", { name: "Descripción" })).toHaveValue("");
  await page.keyboard.press("Escape");
  await ev(page, "Dentista").click();
  await expect(detail(page).getByRole("textbox", { name: "Descripción" })).toHaveValue(
    "Llevar la tarjeta",
  );
});

test("an event with hours ends on the day chosen, days later or the same one", async ({ page }) => {
  await open(page, [dentist]);
  await ev(page, "Dentista").click();
  const end = detail(page).locator(".date-field.end input[type=date]");
  await expect(end).toHaveAttribute("min", "2025-09-17");
  await end.fill("2025-09-20");
  await expect
    .poll(() => stored(page))
    .toEqual([["Dentista", "2025-09-17T08:00", "2025-09-20T09:00"]]);
  await detail(page).getByRole("textbox", { name: "Fin" }).fill("18:00");
  await page.keyboard.press("Enter");
  expect(await stored(page)).toEqual([["Dentista", "2025-09-17T08:00", "2025-09-20T16:00"]]);
  await end.fill("2025-09-17");
  expect(await stored(page)).toEqual([["Dentista", "2025-09-17T08:00", "2025-09-17T16:00"]]);
  // Each change is one step back.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  expect(await stored(page)).toEqual([["Dentista", "2025-09-17T08:00", "2025-09-20T16:00"]]);
});

test("the event's menu opens with its key and is walked with the arrows; Esc gives the focus back", async ({
  page,
}) => {
  await open(page, [dentist]);
  await page.locator(".day-head").last().focus();
  await page.keyboard.press("Tab");
  await expect(ev(page, "Dentista")).toBeFocused();
  await page.keyboard.press("Shift+F10");
  const menu = page.locator(".ctx");
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(menu.getByRole("menuitem", { name: /Eliminar/ })).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(menu.getByRole("menuitem", { name: /Mover a/ })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(menu.getByRole("menuitemradio", { name: "Médico" })).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(menu.getByRole("menuitem", { name: /Mover a/ })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(ev(page, "Dentista")).toBeFocused();

  // One selected with the mouse, the focus elsewhere: the key opens its menu all the same.
  await page.keyboard.press("Escape");
  await ev(page, "Dentista").click({ modifiers: ["Control"] });
  await expect(ev(page, "Dentista")).not.toBeFocused();
  await page.keyboard.press("Shift+F10");
  await expect(menu.getByRole("menuitem", { name: /Mover a/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  const view = page.locator(".view-picker .pill");
  await view.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitemradio", { name: /Semana/ })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(view).toHaveText("Mes");
  await expect(view).toBeFocused();
});

test("the focus stays on what was used: a field saved with Enter, a choice made, a value ticked", async ({
  page,
}) => {
  await open(page, [dentist]);
  await ev(page, "Dentista").click();
  const place = detail(page).getByRole("textbox", { name: "Lugar" });
  await place.fill("Calle de ejemplo");
  await page.keyboard.press("Enter");
  await expect(place).toBeFocused();
  const repeat = detail(page).getByRole("button", { name: /^Repetir/ });
  await repeat.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(repeat).toBeFocused();
  // The search from the keyboard, closed, too.
  await page.keyboard.press("Escape");
  await page.locator(".topbar").getByRole("button", { name: "Hoy" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".topbar").getByRole("button", { name: "Hoy" })).toBeFocused();
});

test("a notice stays while its button has the focus or the pointer, and goes once left", async ({
  page,
}) => {
  await page.clock.install();
  await open(page, [dentist]);
  await ev(page, "Dentista").click({ modifiers: ["Control"] });
  await page.keyboard.press("Delete");
  const undo = page.locator(".toast button");
  await undo.focus();
  await page.clock.runFor(30_000);
  await expect(undo).toBeFocused();
  await page.locator(".toast").hover();
  await undo.blur();
  await page.clock.runFor(30_000);
  await expect(undo).toBeVisible();
  await page.mouse.move(5, 5);
  await page.clock.runFor(8_000);
  await expect(undo).toHaveCount(0);
  await page.keyboard.press("Control+z");
  expect(await stored(page)).toHaveLength(1);
});

test("a whole series made all-day from a later repetition keeps the earlier ones, and back with its hours", async ({
  page,
}) => {
  await open(page, [
    { ...dentist, day: "2025-09-15", extra: { recurrence: { freq: "daily", interval: 1 } } },
  ]);
  const shown = page.locator(".ev:visible", { hasText: "Dentista" });
  const day = await page.locator(".ev[data-id$='~20348']").getAttribute("data-id"); // the 17th
  await page.locator(`[data-id="${day}"]`).click();
  const allDay = detail(page).getByLabel("Todo el día");
  await allDay.click();
  await page.getByRole("button", { name: "Todos los eventos" }).click();
  await expect(page.locator(".bar[data-id$='~20346']")).toBeVisible(); // the 15th
  await expect(shown).toHaveCount(0);
  expect(await stored(page)).toEqual([["Dentista", "2025-09-15", "2025-09-15"]]);
  await page.locator(".bar[data-id$='~20348']").click();
  await allDay.click();
  await page.getByRole("button", { name: "Todos los eventos" }).click();
  await expect(page.locator(".ev[data-id$='~20346']")).toBeVisible();
  expect(await stored(page)).toEqual([["Dentista", "2025-09-15T08:00", "2025-09-15T09:00"]]);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  expect(await stored(page)).toEqual([["Dentista", "2025-09-15", "2025-09-15"]]);
  await page.keyboard.press("Control+z");
  expect(await stored(page)).toEqual([["Dentista", "2025-09-15T08:00", "2025-09-15T09:00"]]);
});
