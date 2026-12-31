import { expect, type Page, test } from "@playwright/test";
import { type Ev, ev, open, PHONE, stored } from "./calendar-page.ts";

/**
 * What a usability review found that did something else than it said (task 375): a menu line that went to another
 * calendar, a search that made an event instead of opening the one found, and events of a day cut with no «+N más».
 */
const day = "2025-09-17";
const DONE = { isTask: true, done: true };
const TASK = { isTask: true };

const month = (page: Page) =>
  page.locator(".mcell", { has: page.locator('.mnum[aria-label*="17 de septiembre"]') });

test("the whole-day row says how many it has no line for, and lists them", async ({ page }) => {
  await open(page, [
    ...Array.from({ length: 8 }, (_, i): Ev => ({ title: `Aviso ${i + 1}`, day })),
    { title: "Viaje", day: "2025-09-18" },
  ]);
  const more = page.locator(".allday-more");
  await expect(more).toHaveCount(1);
  await expect(more).toHaveText("+4 más");
  await expect(ev(page, "Aviso")).toHaveCount(4);
  await expect(ev(page, "Viaje")).toHaveCount(1);
  await more.click();
  const lines = page.locator(".ctx").getByRole("menuitem");
  await expect(lines).toHaveCount(4);
  // They last the whole day: no hour is said.
  await expect(page.locator(".ctx .ctx-time")).toHaveCount(0);
  await lines.last().click();
  await expect(page.locator(".popover .title-input")).toHaveValue(/^Aviso \d$/);
  // Chosen, it is seen: it takes the place of another, and its detail is beside it.
  await expect(page.locator(".allday-row .bar.selected")).toHaveCount(1);
  await expect(more).toHaveText("+4 más");
  await page.keyboard.press("Escape");
  // From the keyboard the same, and pressing it makes no event under it.
  await more.focus();
  await page.keyboard.press("Enter");
  await expect(lines.first()).toBeFocused();
  await page.keyboard.press("Escape");
  await more.dblclick();
  expect(await stored(page)).toHaveLength(9);
});

test("five whole-day events fit, and what is done gives its line to what is not", async ({
  page,
}) => {
  await open(page, [
    ...Array.from({ length: 5 }, (_, i): Ev => ({ title: `Hecha ${i + 1}`, day, extra: DONE })),
  ]);
  await expect(page.locator(".allday-more")).toHaveCount(0);
  await expect(ev(page, "Hecha")).toHaveCount(5);
  await open(page, [
    ...Array.from({ length: 5 }, (_, i): Ev => ({ title: `Hecha ${i + 1}`, day, extra: DONE })),
    { title: "Zeta por hacer", day, extra: TASK },
  ]);
  await expect(ev(page, "Zeta por hacer")).toHaveCount(1);
  await expect(page.locator(".allday-more")).toHaveText("+2 más");
});

test("in the month the day's appointments go before its done tasks", async ({ page }) => {
  await open(page, [
    ...Array.from({ length: 9 }, (_, i): Ev => ({ title: `Hecha ${i + 1}`, day, extra: DONE })),
    { title: "Dentista", day, from: "10:00", to: "11:00" },
    { title: "Pendiente", day, extra: TASK },
  ]);
  await page.keyboard.press("m");
  await expect(ev(page, "Dentista")).toHaveCount(1);
  await expect(ev(page, "Pendiente")).toHaveCount(1);
  const done = ev(page, "Hecha");
  const y = async (l: ReturnType<typeof ev>) => (await l.boundingBox())?.y ?? 0;
  expect(await y(done.first())).toBeGreaterThan(await y(ev(page, "Dentista")));
  const shown = await done.count();
  await expect(month(page).locator(".more")).toHaveText(`+${9 - shown} más`);
  await page.screenshot({ path: "e2e/screenshots/month-done-last.png" });
  // Its box still takes the mark away, and it goes up with what is to be done; undone, it comes back.
  await done.first().locator("[data-check]").click();
  const open1 = page.locator(".week-row .bar:not(.done)", { hasText: "Hecha" });
  await expect(open1).toHaveCount(1);
  expect(await y(open1)).toBeLessThan(await y(ev(page, "Dentista")));
  await page.keyboard.press("Control+z");
  await expect(open1).toHaveCount(0);
});

test("in the month a task marked done from the keyboard keeps the focus, and is dragged as before", async ({
  page,
}) => {
  await open(page, [
    { title: "Dentista", day, from: "10:00", to: "11:00" },
    { title: "Pendiente", day, extra: TASK },
  ]);
  await page.keyboard.press("m");
  const task = ev(page, "Pendiente");
  await task.focus();
  await page.keyboard.press("Shift+F10");
  await page.keyboard.press("Home");
  await page.getByRole("menuitem", { name: "Marcar como hecha" }).focus();
  await page.keyboard.press("Enter");
  await expect(task).toHaveClass(/\bdone\b/);
  await expect(task).toBeFocused();
  const [from, to] = [await task.boundingBox(), await month(page).boundingBox()];
  if (!from || !to) throw new Error("not on screen");
  await page.mouse.move(from.x + from.width / 2, from.y + 8);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width * 1.5, to.y + to.height - 10, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => stored(page)).toContainEqual(["Pendiente", "2025-09-18", "2025-09-18"]);
});

test("in the month a day's done tasks use the lines a full week leaves free", async ({ page }) => {
  await open(page, [
    ...Array.from({ length: 12 }, (_, i): Ev => ({ title: `Aviso ${i + 1}`, day })),
    { title: "Hecha", day: "2025-09-15", extra: DONE },
  ]);
  await page.keyboard.press("m");
  await expect(ev(page, "Hecha")).toHaveCount(1);
});

test("a full day hides nothing of the others, and what is dragged onto it is always seen", async ({
  page,
}) => {
  await open(page, [
    ...Array.from({ length: 5 }, (_, i): Ev => ({ title: `Aviso ${i + 1}`, day })),
    { title: "Viaje", day, end: "2025-09-20" },
    { title: "Zeta", day: "2025-09-15" },
  ]);
  const more = page.locator(".allday-more");
  await expect(more).toHaveCount(1);
  await expect(more).toHaveText("+2 más");
  await expect(ev(page, "Viaje")).toHaveCount(1);
  const [from, to] = [await ev(page, "Zeta").boundingBox(), await more.boundingBox()];
  if (!from || !to) throw new Error("not on screen");
  await page.mouse.move(from.x + from.width / 2, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, from.y + 10, { steps: 8 });
  await expect(ev(page, "Zeta")).toHaveCount(1);
  await page.mouse.up();
  await expect.poll(() => stored(page)).toContainEqual(["Zeta", day, day]);
  await expect(ev(page, "Zeta")).toHaveCount(1);
  await expect(more).toHaveText("+3 más");
});

test("a search opens the event found; «N» makes one, and the pencil too, at once", async ({
  page,
}) => {
  await open(page, [{ title: "Dentista", day: "2025-09-19", from: "10:00", to: "11:00" }]);
  await page.getByTitle("Buscar y comandos").click();
  await page.locator(".palette-input").fill("dentista");
  await expect(page.locator(".palette-item").first()).toContainText("Dentista ·");
  await expect(page.locator(".palette-item").nth(1)).toContainText("Crear evento");
  // Enter opens one found: nothing is said of the one it does not make.
  await expect(page.locator(".palette-preview")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page.locator(".popover .title-input")).toHaveValue("Dentista");
  expect(await stored(page)).toHaveLength(1);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");

  await page.keyboard.press("n");
  await page.locator(".palette-input").fill("dentista");
  await expect(page.locator(".palette-item").first()).toContainText("Crear evento");
  await page.keyboard.press("Escape");

  await page.getByTitle("Nuevo evento").click();
  await expect(page.locator(".palette")).toHaveCount(0);
  await expect(page.locator(".popover .title-input")).toBeFocused();
  await page.keyboard.type("Entrega");
  await page.keyboard.press("Enter");
  await expect.poll(() => stored(page)).toHaveLength(2);
});

test("task 384 · the pencil makes the event in the days in sight: today when it is there, else the first of them", async ({
  page,
}) => {
  await open(page);
  const app = (run: string, ...args: unknown[]) =>
    page.evaluate(
      ([run, args]) => {
        // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
        const s = (window as any).__app.getState();
        s[run as string](...(args as unknown[]));
      },
      [run, args] as const,
    );
  const made = async () => {
    await page.getByTitle("Nuevo evento").click();
    await expect(page.locator(".popover .title-input")).toBeFocused();
    await expect.poll(() => stored(page)).toHaveLength(1);
    const day = (await stored(page))[0]?.[1].slice(0, 10);
    // With nothing written, Esc takes it back.
    await page.keyboard.press("Escape");
    await expect.poll(() => stored(page)).toHaveLength(0);
    return day;
  };
  expect(await made()).toBe("2025-09-17");
  // Two weeks on, its Monday; and the week stays where it was.
  await app("step", 1);
  await app("step", 1);
  expect(await made()).toBe("2025-09-29");
  await expect(page.locator(".grid-head")).toContainText("29");
  // A month: today's in its own, the first of any other.
  await app("setView", "month");
  await app("goToday");
  expect(await made()).toBe("2025-09-17");
  await app("step", 1);
  expect(await made()).toBe("2025-10-01");
  await app("setView", "day");
  await app("step", -1);
  expect(await made()).toBe("2025-09-30");
  // Written, Ctrl+Z takes back its title and then the event.
  await page.getByTitle("Nuevo evento").click();
  await expect(page.locator(".popover .title-input")).toBeFocused();
  await page.keyboard.type("Entrega");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect.poll(() => stored(page)).toHaveLength(1);
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect.poll(() => stored(page)).toHaveLength(0);
});

test("with several calendars hidden, one line of the menu shows them all", async ({ page }) => {
  await open(page, [{ title: "Dentista", day, from: "10:00", to: "11:00" }]);
  await page.locator(".cal-row:not(.off)").first().click({ button: "right" });
  const items = page.locator(".ctx").getByRole("menuitem");
  await expect(items.filter({ hasText: "Mostrar solo este calendario" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.locator(".cal-row.off").first().click({ button: "right" });
  await expect(items.filter({ hasText: "Mostrar solo este calendario" })).toHaveCount(1);
  await items.filter({ hasText: "Mostrar todos los calendarios" }).click();
  await expect(page.locator(".cal-row.off")).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use(PHONE);
  test("in English, the whole-day row's list opens from its «+N»", async ({ page }) => {
    await open(
      page,
      Array.from({ length: 7 }, (_, i): Ev => ({ title: `Notice ${i + 1}`, day })),
      { settings: { locale: "en" } },
    );
    await page.evaluate(() => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
      (window as any).__app.getState().setView("days", 3);
    });
    const more = page.locator(".allday-more");
    await expect(more).toHaveText("+3 more");
    await more.tap();
    await expect(page.locator(".ctx").getByRole("menuitem")).toHaveCount(3);
  });

  test("in English, a calendar's «Reminders…» opens its properties at them, and the pencil leaves the drawer", async ({
    page,
  }) => {
    await open(page, [], { settings: { locale: "en" } });
    const drawer = () =>
      page.evaluate(() => {
        // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
        (window as any).__app.getState().set({ sidebarOpen: true });
      });
    await drawer();
    const last = page.locator(".cal-row").filter({ hasText: "Gestiones" });
    await last.dispatchEvent("contextmenu", { button: 2, clientX: 80, clientY: 400 });
    await page.locator(".ctx").getByRole("menuitem", { name: "Reminders…" }).tap();
    const box = page.getByRole("dialog", { name: "Gestiones properties" });
    const timed = box.locator(".setting", { hasText: "Timed events" }).locator(".choice-btn");
    await expect(timed).toBeInViewport();
    await expect(timed).toBeFocused();
    await expect(timed).toContainText("Same as all");
    await page.keyboard.press("Escape");
    await drawer();
    await page.getByTitle("New event").first().tap();
    await expect(page.locator(".popover .title-input")).toBeVisible();
    await expect(page.locator(".sidebar")).not.toBeInViewport();
  });

  test("task 384 · in English, the «+» makes the event in the days in sight", async ({ page }) => {
    await open(page, [], { settings: { locale: "en" } });
    await page.evaluate(() => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
      const s = (window as any).__app.getState();
      s.setView("day");
      s.step(1);
      s.step(1);
    });
    await page.locator(".fab").tap();
    await expect(page.locator(".popover .title-input")).toBeVisible();
    await expect.poll(async () => (await stored(page))[0]?.[1].slice(0, 10)).toBe("2025-09-19");
  });
});
