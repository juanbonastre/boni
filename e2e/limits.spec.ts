import { expect, type Page, test } from "@playwright/test";

/**
 * A text over 10,000 characters in Boni Calendar (task 209): the field says its limit and holds the detail until the
 * text is shortened, so nothing typed is lost unsaid; what is typed within the limit is never lost by leaving.
 */
const NOW = "2025-09-17T14:29";
const LONG = "Notas de la reunión del jueves sobre el presupuesto. ".repeat(240).slice(0, 12_000);
const OVER = "Máximo 10.000 caracteres";

async function open(page: Page) {
  await page.goto(`/?sample&now=${NOW}&tz=Europe/Madrid`);
  await page.waitForSelector(".ev");
}
const ev = (page: Page, title: string) => page.locator(".ev", { hasText: title }).first();
const title = (page: Page) => page.locator(".popover .title-input");
const place = (page: Page) => page.locator(".popover .prop-row", { hasText: "Lugar" });
const alert = (page: Page) => page.locator(".popover [role=alert]");
// biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
const app = <T>(page: Page, fn: (s: any) => T) =>
  // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
  page.evaluate(`(${fn.toString()})(window.__app.getState())`) as Promise<any>;

/** A new event made by dragging on an empty stretch of the last day shown, `down` pixels from its first hour. */
async function newEvent(page: Page, down = 40) {
  const cols = await page.locator(".cols-viewport").boundingBox();
  if (!cols) throw new Error("no grid");
  const x = cols.x + cols.width * (6.5 / 7);
  const y = cols.y + down;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 60, { steps: 6 });
  await page.mouse.up();
  await expect(title(page)).toBeFocused();
}

test("Esc, a click elsewhere and a shortcut keep the detail open with a text over the limit; shortened, it is saved (task 209)", async ({
  page,
}) => {
  await open(page);
  await ev(page, "Formación en línea").click();
  await title(page).fill(LONG);
  await expect(alert(page)).toHaveText(OVER);

  const kept = async () => {
    await expect(title(page)).toHaveValue(LONG);
    await expect(title(page)).toBeFocused();
    await expect(alert(page)).toHaveText(OVER);
  };
  await page.keyboard.press("Escape");
  await kept();
  // Another event, the empty grid (its double click too), the toolbar.
  await ev(page, "Dentista").click();
  await kept();
  const cols = await page.locator(".cols-viewport").boundingBox();
  await page.mouse.dblclick((cols?.x ?? 0) + 5, (cols?.y ?? 0) + 10);
  await kept();
  await page.locator(".topbar").getByRole("button", { name: "Hoy" }).click();
  await kept();
  await page.keyboard.press("Control+k");
  await expect(page.locator(".palette")).toHaveCount(0);
  // «Ampliar» would take the text to nowhere too.
  await page.locator(".popover").getByTitle("Abrir como panel").click();
  await kept();
  // Tab goes on through the detail as always, and Esc from there comes back to the field.
  await page.keyboard.press("Tab");
  await expect(title(page)).not.toBeFocused();
  await expect(title(page)).toHaveValue(LONG);
  await page.keyboard.press("Escape");
  await kept();

  await title(page).fill("Formación de otoño");
  await expect(alert(page)).toHaveCount(0);
  await page.locator(".topbar").getByRole("button", { name: "Hoy" }).click();
  await expect(page.locator(".popover")).toHaveCount(0);
  await expect(ev(page, "Formación de otoño")).toHaveCount(1);
});

test("from an event reached with the keyboard, neither Enter, the arrows, Delete nor Esc lose a text over the limit (task 213)", async ({
  page,
}) => {
  await open(page);
  await ev(page, "Formación en línea").click();
  await title(page).fill(LONG);
  const other = ev(page, "Dentista");
  for (const key of ["Enter", "Escape"]) {
    await other.focus();
    for (const k of ["ArrowUp", "ArrowRight", "Delete"]) await page.keyboard.press(k);
    await expect(other).toBeFocused();
    await page.keyboard.press(key);
    await expect(title(page)).toBeFocused();
    await expect(title(page)).toHaveValue(LONG);
    await expect(alert(page)).toHaveText(OVER);
  }
});

test("the cross leaves a text over the limit: the event keeps its last title, and a new one what else it has (task 209)", async ({
  page,
}) => {
  await open(page);
  await ev(page, "Dentista").click();
  await title(page).fill(LONG);
  await page.locator(".popover").getByTitle("Cerrar").click();
  await expect(page.locator(".popover")).toHaveCount(0);
  await expect(ev(page, "Dentista")).toHaveCount(1);

  await newEvent(page);
  await place(page).locator("input").fill("Aula 7");
  await title(page).fill(LONG);
  await page.locator(".popover").getByTitle("Cerrar").click();
  await expect(page.locator(".popover")).toHaveCount(0);
  const made = () =>
    app(page, (s) =>
      s.data.events
        .filter((e: { location: string }) => e.location === "Aula 7")
        .map((e: { title: string }) => e.title),
    );
  expect(await made()).toEqual([""]);
  // It is an event like any other, shown as one without a title.
  await ev(page, "Sin título").click();
  await expect(place(page).locator("input")).toHaveValue("Aula 7");
  await page.keyboard.press("Escape");
  expect(await made()).toEqual([""]);

  // With nothing but the long title there is nothing to keep.
  const count = await app(page, (s) => s.data.events.length);
  await newEvent(page, 160);
  await title(page).fill(LONG);
  await page.locator(".popover").getByTitle("Cerrar").click();
  expect(await app(page, (s) => s.data.events.length)).toBe(count);
});

test("a notification clicked over a text past its limit goes back to that text, and opens its event once it is within it (task 209)", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const w = window as never as { boniNotify: unknown; clicked: (id: string) => void };
    w.boniNotify = {
      schedule() {},
      onOpen(open: (id: string) => void) {
        w.clicked = open;
      },
    };
  });
  await open(page);
  await ev(page, "Formación en línea").click();
  await place(page).locator("input").fill(LONG);
  const click = () =>
    app(page, (s) => {
      const e = s.data.events.find((x: { title: string }) => x.title === "Dentista");
      (window as never as { clicked: (id: string) => void }).clicked(e.id);
    });
  await click();
  await expect(alert(page)).toHaveText(OVER);
  await expect(place(page).locator("input")).toHaveValue(LONG);
  await expect(place(page).locator("input")).toBeFocused();
  await place(page).locator("input").fill("Aula 7");
  await click();
  await expect(title(page)).toHaveValue("Dentista");
});

test("what is being typed in one event never shows in another opened over it (task 209)", async ({
  page,
}) => {
  await open(page);
  await ev(page, "Formación en línea").click();
  await place(page).locator("input").fill(LONG);
  await expect(alert(page)).toHaveText(OVER);
  // Opened with no press on the page (what the app itself opens).
  const other = await app(page, (s) => {
    const e = s.data.events.find((x: { title: string }) => x.title === "Dentista");
    s.select(e.id, true);
    return e.location as string;
  });
  await expect(title(page)).toHaveValue("Dentista");
  await expect(place(page).locator("input")).toHaveValue(other);
  await expect(alert(page)).toHaveCount(0);
});

test("the palette makes no event with a title over the limit, says so and keeps the text (task 209)", async ({
  page,
}) => {
  await open(page);
  const count = await app(page, (s) => s.data.events.length);
  await page.keyboard.press("n");
  const box = page.locator(".palette-input");
  await box.fill(`${LONG} mañana 10:00`);
  await expect(page.locator(".palette [role=alert]")).toHaveText(OVER);
  await expect(page.locator(".palette-item", { hasText: "Crear evento" })).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(box).toHaveValue(`${LONG} mañana 10:00`);
  expect(await app(page, (s) => s.data.events.length)).toBe(count);
  await box.fill("Llamar al taller mañana 10:00");
  await expect(page.locator(".palette [role=alert]")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(ev(page, "Llamar al taller")).toHaveCount(1);
});
