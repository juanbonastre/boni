/** The small problems of the test campaign in the calendar on a phone (task 224), the number of each in its test. */
import { expect, type Page, test } from "@playwright/test";
import { type Ev, ev, open, PHONE } from "./calendar-page.ts";

test.use(PHONE);
const MEETING: Ev = { title: "Reunión", day: "2025-09-17", from: "10:00", to: "11:00" };
const store = (page: Page, call: string) =>
  page.evaluate((call) => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    new Function("s", call)((window as any).__app.getState());
  }, call);

test("problem 367 · «Abrir como ventana» goes back to the sheet with the same event", async ({
  page,
}) => {
  await open(page, [MEETING]);
  await ev(page, "Reunión").tap();
  await page.getByTitle("Abrir como panel").tap();
  await expect(page.locator(".detail-panel .title-input")).toHaveValue("Reunión");
  await page.getByTitle("Abrir como ventana").tap();
  await expect(page.locator(".popover .title-input")).toHaveValue("Reunión");
});

test("problem 436 · in the month «+N» is for a finger, and the «+» covers no week", async ({
  page,
}) => {
  await open(
    page,
    Array.from({ length: 9 }, (_, i) => ({ ...MEETING, title: `Cita ${i}` })),
    { settings: { weekNumbers: true } },
  );
  await store(page, 's.setView("month")');
  const more = page.locator(".more:visible");
  await expect(more).toHaveText(/^\+\d+$/);
  await expect(more).toHaveAccessibleName(/^\+\d+ más$/);
  expect((await more.boundingBox())?.height).toBeGreaterThanOrEqual(28);
  const fab = await page.locator(".fab").boundingBox();
  // Six weeks whole over it.
  const rows = await page.locator(".week-row").evaluateAll((all) => {
    const top = document.querySelector(".month-body")?.getBoundingClientRect().top ?? 0;
    const boxes = all.map((e) => e.getBoundingClientRect()).filter((r) => r.top >= top - 1);
    return boxes.map((r) => r.bottom).sort((a, b) => a - b);
  });
  expect(rows[5]).toBeLessThanOrEqual((fab?.y ?? 0) + 1);
  // The number of the week and «1 sept» share the corner of a day 55 px wide without touching.
  const [w, d] = await Promise.all([
    page.locator(".week-row", { hasText: "1 sept" }).locator(".month-week").boundingBox(),
    page.locator(".mnum", { hasText: "1 sept" }).boundingBox(),
  ]);
  expect((w?.x ?? 0) + (w?.width ?? 0)).toBeLessThanOrEqual((d?.x ?? 0) + 3);
});

test("problem 438 · «Evento eliminado» is one line, and its «Deshacer» is for a finger", async ({
  page,
}) => {
  await open(page, [MEETING]);
  await store(page, 's.showToast("event.deleted", true)');
  const toast = page.locator(".toast");
  expect((await toast.boundingBox())?.height).toBeLessThan(56);
  const undo = await toast.getByRole("button", { name: "Deshacer" }).boundingBox();
  expect(undo?.height).toBeGreaterThanOrEqual(48);
});

test("problem 439 · the whole corner of the hours opens the time zones", async ({ page }) => {
  await open(page);
  const corner = await page.locator(".gutter-head").first().boundingBox();
  if (!corner) throw new Error("no corner");
  await page.touchscreen.tap(corner.x + 12, corner.y + corner.height / 2);
  await expect(page.getByRole("dialog", { name: "Ajustes" })).toBeVisible();
});

test("problem 433 · a week of two months and two years says both, and fits", async ({ page }) => {
  await open(page, [], { now: "2026-12-30T10:00" });
  await store(page, 's.setView("week")');
  const title = page.locator(".title");
  await expect(title).toHaveText(/^Dic–Ene\s*’27$/);
  await expect(title).toHaveAttribute("aria-label", "Dic 2026 – Ene 2027");
  expect(await title.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
});

test("problem 440 · with a keyboard, Esc closes the sidebar", async ({ page }) => {
  await open(page);
  await page.locator(".topbar .icon-btn").first().tap();
  await expect(page.locator(".sidebar")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".sidebar")).toBeHidden();
});

test("problem 441 · the help explains the gestures, in both languages", async ({ page }) => {
  await open(page);
  await page.locator(".topbar .icon-btn").first().tap();
  await page.locator(".sidebar").getByTitle("Gestos").tap();
  const help = page.getByRole("dialog", { name: "Gestos" });
  await expect(help).toContainText("Mantener pulsado");
  await expect(help).not.toContainText("Ctrl");
  await store(page, 's.setSettings({ locale: "en" })');
  await expect(page.getByRole("dialog", { name: "Gestures" })).toContainText("Hold an event");
});

test("problem 474 · in «Ajustes» every choice is as wide as the others and fits", async ({
  page,
}) => {
  await open(page);
  await store(page, "s.set({ settingsOpen: true })");
  await page.getByRole("tab", { name: "Tiempo" }).tap();
  const boxes = await page
    .locator(".setting-control > :is(.segmented, .select)")
    .evaluateAll((all) =>
      all.map((e) => {
        const r = e.getBoundingClientRect();
        return {
          at: `${Math.round(r.left)}-${Math.round(r.right)}`,
          cut: e.scrollWidth > e.clientWidth + 1,
        };
      }),
    );
  expect(boxes.length).toBeGreaterThan(5);
  expect(new Set(boxes.map((b) => b.at)).size).toBe(1);
  expect(boxes.filter((b) => b.cut)).toEqual([]);
});
