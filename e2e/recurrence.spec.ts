import { expect, type Locator, type Page, test } from "@playwright/test";

const NOW = "2025-09-17T14:29";

async function open(page: Page) {
  await page.goto(`/?sample&now=${NOW}&tz=Europe/Madrid`);
  await page.waitForSelector(".ev");
  await page.waitForTimeout(400);
}

const box = async (l: Locator) => {
  const b = await l.boundingBox();
  if (!b) throw new Error("no box");
  return b;
};
const timeOf = async (page: Page, title: string) =>
  (await page.locator(".ev", { hasText: title }).first().locator(".ev-time").textContent()) ?? "";
const nextWeek = async (page: Page) => {
  await page.locator(".topbar").getByRole("button", { name: "Siguiente" }).click();
  await page.waitForTimeout(900);
};
const prevWeek = async (page: Page) => {
  await page.locator(".topbar").getByRole("button", { name: "Anterior" }).click();
  await page.waitForTimeout(900);
};
const evs = (page: Page, title: string) => page.locator(".ev", { hasText: title });
/** Events rendered in the day columns that are really on screen (the render window keeps a spare day on each side). */
const onScreen = (page: Page, title: string) =>
  page.evaluate((t) => {
    const vp = document.querySelector(".cols-viewport")?.getBoundingClientRect();
    if (!vp) return 0;
    return [...document.querySelectorAll<HTMLElement>(".ev")].filter((el) => {
      if (!el.textContent?.includes(t)) return false;
      const r = el.getBoundingClientRect();
      return r.left >= vp.left - 2 && r.right <= vp.right + 2;
    }).length;
  }, title);
const expectOnScreen = (page: Page, title: string, n: number) =>
  expect.poll(() => onScreen(page, title)).toBe(n);

test("recurring events show a repeat icon, single ones do not", async ({ page }) => {
  await open(page);
  await expect(evs(page, "Clase IPM").first().locator(".rep")).toBeVisible();
  await expect(evs(page, "Dentista").first().locator(".rep")).toHaveCount(0);
});

test("moving one occurrence 'only this' leaves the rest of the series alone", async ({ page }) => {
  await open(page);
  const before = await timeOf(page, "Clase IPM");
  const b = await box(evs(page, "Clase IPM").first());
  await page.mouse.move(b.x + b.width / 2, b.y + 14);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + 14 + 70, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByRole("dialog", { name: "Editar evento recurrente" })).toBeVisible();
  await page.screenshot({ path: "e2e/screenshots/scope-prompt.png" });
  await page.getByRole("button", { name: "Solo este evento" }).click();
  expect(await timeOf(page, "Clase IPM")).not.toBe(before);
  await nextWeek(page);
  expect(await timeOf(page, "Clase IPM")).toBe(before);
  await prevWeek(page);
  await page.keyboard.press("Control+z");
  expect(await timeOf(page, "Clase IPM")).toBe(before);
});

test("moving with 'all events' changes every week", async ({ page }) => {
  await open(page);
  const before = await timeOf(page, "Clase IPM");
  const b = await box(evs(page, "Clase IPM").first());
  await page.mouse.move(b.x + b.width / 2, b.y + 14);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + 14 + 70, { steps: 8 });
  await page.mouse.up();
  await page.getByRole("button", { name: "Todos los eventos" }).click();
  const after = await timeOf(page, "Clase IPM");
  expect(after).not.toBe(before);
  await nextWeek(page);
  expect(await timeOf(page, "Clase IPM")).toBe(after);
});

test("cancelling the prompt leaves the event where it was", async ({ page }) => {
  await open(page);
  const before = await timeOf(page, "Clase IPM");
  const b = await box(evs(page, "Clase IPM").first());
  await page.mouse.move(b.x + b.width / 2, b.y + 14);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + 14 + 70, { steps: 8 });
  await page.mouse.up();
  await page.getByRole("button", { name: "Cancelar" }).click();
  expect(await timeOf(page, "Clase IPM")).toBe(before);
  await page.mouse.move(b.x + b.width / 2, b.y + 14);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + 14 + 70, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Editar evento recurrente" })).toHaveCount(0);
  expect(await timeOf(page, "Clase IPM")).toBe(before);
});

test("deleting 'this and following' ends the series there", async ({ page }) => {
  await open(page);
  await nextWeek(page);
  await evs(page, "Clase IPM").first().click({ button: "right" });
  await page.locator(".ctx").getByRole("menuitem", { name: "Eliminar" }).click();
  await expect(page.getByRole("dialog", { name: "Eliminar evento recurrente" })).toBeVisible();
  await page.getByRole("button", { name: "Este y los siguientes" }).click();
  await expect(evs(page, "Clase IPM")).toHaveCount(0);
  await nextWeek(page);
  await expect(evs(page, "Clase IPM")).toHaveCount(0);
  await prevWeek(page);
  await prevWeek(page);
  await expect(evs(page, "Clase IPM")).toHaveCount(1); // the week before is untouched
});

test("renaming from the detail applies to the chosen scope", async ({ page }) => {
  await open(page);
  await evs(page, "Clase IPM").first().click();
  const input = page.locator(".popover .title-input");
  await input.fill("IPM laboratorio");
  await input.press("Enter");
  await page.getByRole("button", { name: "Todos los eventos" }).click();
  await expectOnScreen(page, "IPM laboratorio", 1);
  await nextWeek(page);
  await expectOnScreen(page, "IPM laboratorio", 1);
});

test("a single event can become a series and back", async ({ page }) => {
  await open(page);
  await evs(page, "Dentista").first().click();
  const row = page.locator(".popover .prop-row", { hasText: "Repetir" });
  await expect(row).toContainText("No se repite");
  await row.locator(".choice-btn").click();
  await page.locator(".choice-menu").getByRole("menuitemradio", { name: "Cada semana" }).click();
  await expect(page.locator(".popover .prop-row", { hasText: "Repetir" })).toContainText(
    "Cada semana",
  );
  // On a card this narrow the icon goes to its corner, over neither the title nor the hour.
  const card = evs(page, "Dentista").first();
  await expect(card.locator(".rep")).toBeVisible();
  const icon = await box(card.locator(".rep"));
  for (const part of [".ev-title", ".ev-time"]) {
    const text = card.locator(part);
    if (!(await text.isVisible())) continue;
    const b = await box(text);
    expect(icon.y >= b.y + b.height || icon.x >= b.x + b.width, `${part} under the icon`).toBe(
      true,
    );
  }
  // Picked again, it is the same repetition: it does not end (task 254).
  await row.locator(".choice-btn").click();
  await page.locator(".choice-menu").getByRole("menuitemradio", { name: "Cada semana" }).click();
  await expect(row).toContainText("Cada semana");
  await nextWeek(page);
  await expectOnScreen(page, "Dentista", 1);
  await prevWeek(page);

  await evs(page, "Dentista").first().click();
  await page.locator(".popover .prop-row", { hasText: "Repetir" }).locator(".choice-btn").click();
  await page.locator(".choice-menu").getByRole("menuitemradio", { name: "No se repite" }).click();
  // The later ones went: it says so, and «Deshacer» brings them back (task 258).
  const toast = page.locator(".toast");
  await expect(toast).toContainText("eliminados");
  await nextWeek(page);
  await expectOnScreen(page, "Dentista", 0);
  await toast.getByRole("button", { name: "Deshacer" }).click();
  await expectOnScreen(page, "Dentista", 1);
});

test("custom repetition: every 2 weeks", async ({ page }) => {
  await open(page);
  await evs(page, "Dentista").first().click();
  await page.locator(".popover .prop-row", { hasText: "Repetir" }).locator(".choice-btn").click();
  await page.locator(".choice-menu").getByRole("menuitemradio", { name: "Personalizado…" }).click();
  const dialog = page.getByRole("dialog", { name: "Repetición personalizada" });
  await dialog.locator("input[type=number]").first().fill("2");
  await page.screenshot({ path: "e2e/screenshots/recurrence-custom.png" });
  await dialog.getByRole("button", { name: "Guardar" }).click();
  await expect(page.locator(".popover .prop-row", { hasText: "Repetir" })).toContainText(
    "Cada 2 semanas",
  );
  await nextWeek(page);
  await expectOnScreen(page, "Dentista", 0);
  await nextWeek(page);
  await expectOnScreen(page, "Dentista", 1);
});

test("task 306 · every third weekday of the month, picked and changed", async ({ page }) => {
  await open(page);
  await evs(page, "Dentista").first().click();
  const row = page.locator(".popover .prop-row", { hasText: "Repetir" });
  const menu = page.locator(".choice-menu");
  await row.locator(".choice-btn").click();
  await menu.getByRole("menuitemradio", { name: /^Cada mes, el tercer lunes$/ }).click();
  await expect(row).toContainText(/Cada mes, el tercer lunes$/);
  // Picked again it is the same, and the others are offered by the day it is on.
  await row.locator(".choice-btn").click();
  await expect(menu.getByRole("menuitemradio", { name: /^Cada mes, el/ })).toHaveCount(1);
  await page.screenshot({ path: "e2e/screenshots/recurrence-nth.png" });
  await menu.getByRole("menuitemradio", { name: "Personalizado…" }).click();
  const dialog = page.getByRole("dialog", { name: "Repetición personalizada" });
  await expect(dialog.getByRole("radio", { name: /^el tercer/ })).toBeChecked();
  await expect(dialog.getByRole("radio", { name: /^el día 1\d$/ })).not.toBeChecked();
  await page.screenshot({ path: "e2e/screenshots/recurrence-nth-custom.png" });
  await dialog.locator("input[type=number]").first().fill("2");
  // Its radios go with the arrows, after the fields before them. Esc leaves it as it was.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("radio", { name: /^el tercer/ })).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(dialog.getByRole("radio", { name: /^el día 1\d$/ })).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(row).toContainText(/Cada mes, el tercer lunes$/);
  await row.locator(".choice-btn").click();
  await menu.getByRole("menuitemradio", { name: "Personalizado…" }).click();
  await dialog.locator("input[type=number]").first().fill("2");
  await dialog.getByRole("button", { name: "Guardar" }).click();
  await expect(row).toContainText(/Cada 2 meses, el tercer lunes/);
  await row.locator(".choice-btn").click();
  await menu.getByRole("menuitemradio", { name: /^Cada mes, el tercer/ }).click();
  await expect(row).toContainText(/Cada mes, el tercer lunes/);
  await page.keyboard.press("Escape");
  // Five weeks later, the third Monday of October; not the week before, which has the same day of the month.
  for (let i = 0; i < 4; i++) await nextWeek(page);
  await expectOnScreen(page, "Dentista", 0);
  await nextWeek(page);
  await expectOnScreen(page, "Dentista", 1);
  // Undone, the last thing picked: every two months, so not in October.
  await page.keyboard.press("Control+z");
  await expectOnScreen(page, "Dentista", 0);
});

test("D-116 · several days of the month, by their weekday and by their number, picked and changed (task 365)", async ({
  page,
}) => {
  await open(page);
  await evs(page, "Dentista").first().click();
  const row = page.locator(".popover .prop-row", { hasText: "Repetir" });
  const dialog = page.getByRole("dialog", { name: "Repetición personalizada" });
  const custom = async () => {
    await row.locator(".choice-btn").click();
    await page
      .locator(".choice-menu")
      .getByRole("menuitemradio", { name: "Personalizado…" })
      .click();
  };
  const pick = (name: string) => dialog.getByRole("button", { name, exact: true });
  await custom();
  await dialog.locator(".select").selectOption("monthly");
  await dialog.getByRole("radio", { name: "varios lunes" }).check();
  // The event's own is one of them and stays; its button says why.
  await expect(pick("tercer lunes")).toHaveAttribute("aria-pressed", "true");
  await expect(pick("tercer lunes")).toHaveAttribute("title", "El día del evento va siempre.");
  await pick("tercer lunes").click({ force: true });
  await expect(pick("tercer lunes")).toHaveAttribute("aria-pressed", "true");
  // Picked with the keyboard, in order after its radio.
  await dialog.getByRole("radio", { name: "varios lunes" }).focus();
  await page.keyboard.press("Tab");
  await expect(pick("primer lunes")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(pick("primer lunes")).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({ path: "e2e/screenshots/recurrence-several.png" });
  // Esc leaves it as it was.
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(row).toContainText("No se repite");
  await custom();
  await dialog.locator(".select").selectOption("monthly");
  await dialog.getByRole("radio", { name: "varios lunes" }).check();
  await pick("primer lunes").click();
  await dialog.getByRole("button", { name: "Guardar" }).click();
  await expect(row).toContainText("Cada mes, el primer y el tercer lunes");
  // Opened again it is as it was picked; by their number, on the 15th and the last day.
  await custom();
  await expect(dialog.getByRole("radio", { name: "varios lunes" })).toBeChecked();
  await expect(dialog.locator(".month-pick [aria-pressed=true]")).toHaveText(["1.º", "3.º"]);
  await dialog.getByRole("button", { name: "Cancelar" }).click();
  await page.keyboard.press("Escape");
  // Three weeks later, the first Monday of October; not the week before.
  await nextWeek(page);
  await nextWeek(page);
  await expectOnScreen(page, "Dentista", 0);
  await nextWeek(page);
  await expectOnScreen(page, "Dentista", 1);
  await evs(page, "Dentista").first().click();
  await custom();
  await dialog.getByRole("radio", { name: "varios días" }).check();
  await pick("último día").click();
  await expect(dialog.locator(".month-pick [aria-pressed=true]")).toHaveText(["6", "Último"]);
  await pick("día 31").click();
  await expect(dialog.locator(".month-pick p")).toContainText("se lo saltan");
  await pick("día 31").click();
  await page.screenshot({ path: "e2e/screenshots/recurrence-several-days.png" });
  await dialog.getByRole("button", { name: "Guardar" }).click();
  await expect(row).toContainText("Cada mes, el día 6 y el último día");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await evs(page, "Dentista").first().click();
  await expect(row).toContainText("Cada mes, el primer y el tercer lunes");
});

test("duplicating an occurrence creates a single, non-recurring copy", async ({ page }) => {
  await open(page);
  await evs(page, "Clase IPM").first().click({ button: "right" });
  await page.locator(".ctx").getByRole("menuitem", { name: "Duplicar" }).click();
  await expect(evs(page, "Clase IPM (2)")).toHaveCount(1);
  await expect(evs(page, "Clase IPM (2)").locator(".rep")).toHaveCount(0);
  await nextWeek(page);
  await expect(evs(page, "Clase IPM (2)")).toHaveCount(0);
});
