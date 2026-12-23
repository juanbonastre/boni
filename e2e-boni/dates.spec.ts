import { expect, type Locator, type Page, test } from "@playwright/test";
import { addFilter, openApp, recorded, removeFilter, setLayout } from "./fixtures.ts";

/**
 * A table's dates are the person's (task 213): just past midnight «Hoy» is the new day in the filter and in the
 * calendar, and a date-time is on the day and at the hour its cell shows in every view. The browser is in Madrid.
 */
const AVISOS = {
  // 0:30 of December the 23rd, kept in UTC; 8:30, in UTC too; 8:00, with its offset.
  r1: "2026-12-22T23:30:00.000Z",
  r2: "2026-12-23T07:30:00.000Z",
  r3: "2026-12-23T08:00:00+01:00",
};

async function libros(page: Page, now: string): Promise<Locator> {
  await page.clock.setFixedTime(new Date(now));
  await openApp(page, "/?still", { alerts: AVISOS });
  await page.locator(".sidebar").getByRole("button", { name: "Libros", exact: true }).click();
  await expect(page.locator(".db-table tbody tr")).toHaveCount(3);
  return page.locator(".db");
}
/** The calendar places its rows by «Aviso» (the view's settings). */
async function byAviso(page: Page, db: Locator) {
  await db.getByRole("button", { name: "Ajustes de la vista" }).click();
  const box = page.getByRole("dialog", { name: "Ajustes de la vista" });
  await box.getByRole("menuitem", { name: /^Fecha/ }).click();
  await box.getByRole("menuitemradio", { name: "Aviso" }).click();
  await page.keyboard.press("Escape");
}

test("at 0:05 «Hoy» is the new day in the filter and in the calendar, in winter and in summer", async ({
  page,
}) => {
  // Ficciones ended «today» on the device's day.
  for (const [now, day] of [
    ["2026-12-21T23:05:00Z", "22"],
    ["2026-07-14T22:05:00Z", "15"],
  ] as const) {
    const db = await libros(page, now);
    await addFilter(page, db, "Terminado", "Hoy");
    await expect(db.locator(".db-table tbody td.is-title")).toHaveText(["Ficciones"]);
    await removeFilter(page, db, "Terminado es Hoy");
    await setLayout(page, db, "Calendario");
    const today = db.locator(".db-cal-day.today");
    await expect(today.locator(".db-cal-num > span")).toHaveText(day);
    await expect(today).toContainText("Ficciones");
    // «Hoy» comes back to it from another month.
    await db.getByRole("button", { name: "Mes siguiente" }).click();
    await expect(today).toHaveCount(0);
    await db.getByRole("button", { name: "Hoy", exact: true }).click();
    await expect(today.locator(".db-cal-num > span")).toHaveText(day);
  }
});

test("a date-time is on its day and at its hour in the calendar, the filter and the order, and a new one at 9:00", async ({
  page,
}) => {
  const db = await libros(page, "2026-12-22T11:00:00Z");
  await expect(db.locator("tbody tr", { hasText: "Rayuela" })).toContainText("23 dic 2026, 00:30");
  await addFilter(page, db, "Aviso", "Una fecha");
  await page.getByRole("button", { name: /^Aviso es/ }).click();
  await page.getByLabel("Una fecha").last().fill("2026-12-23");
  await page.keyboard.press("Escape");
  await expect(db.locator(".db-table tbody tr")).toHaveCount(3);
  await removeFilter(page, db, "Aviso es 23 dic 2026");
  await setLayout(page, db, "Calendario");
  await byAviso(page, db);
  const day = (n: string) =>
    db.locator(".db-cal-day:not(.other)").filter({
      has: page.locator(".db-cal-num > span", { hasText: new RegExp(`^${n}$`) }),
    });
  await expect(day("23").locator(".db-cal-item")).toHaveText([
    /^00:30\s*Rayuela$/,
    /^08:00\s*Pedro Páramo$/,
    /^08:30\s*Ficciones$/,
  ]);
  await expect(day("22").locator(".db-cal-item")).toHaveCount(0);
  await day("24").hover();
  await day("24").getByRole("button", { name: "Nuevo: 24 dic 2026" }).click();
  await expect
    .poll(async () =>
      (await recorded(page)).requests.some(
        (r) => r.startsWith("POST api/data/types/t_libro/rows ") && r.includes("2026-12-24T08:00"),
      ),
    )
    .toBe(true);
});
