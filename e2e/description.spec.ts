import { expect, type Page, test } from "@playwright/test";

/**
 * «Descripción» in an event's detail: offered, and kept, only where the event's calendar has a place for it. The
 * sample's calendars have a column; the server's definitions map none, and one of the sample's is given that shape here.
 */
const NOW = "2025-09-17T14:29";

const appState = (page: Page) =>
  page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    const s = (window as any).__app.getState();
    return { undoSteps: s.past.length as number, rows: s.rows as Record<string, unknown>[] };
  });

async function open(page: Page) {
  await page.goto(`/?sample&now=${NOW}&tz=Europe/Madrid`);
  await dentist(page).waitFor();
}
const dentist = (page: Page) => page.locator(".ev", { hasText: "Dentista" }).first();
const detail = (page: Page) => page.locator(".popover");
const row = (page: Page, name: string) =>
  detail(page).locator(".prop-row", { has: page.getByText(name, { exact: true }) });

/** Takes the description out of the calendar "Dentista" is in (its mapping and its column), as the server's are. */
const withoutDescription = (page: Page) =>
  page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    const s = (window as any).__app.getState();
    const { calendarId } = s.data.events.find((e: { title: string }) => e.title === "Dentista");
    const view = s.views.find((v: { id: string }) => v.id === calendarId);
    const { description, ...mapping } = view.mapping;
    s.setMapping(calendarId, mapping);
    // A column no role reads is a property of the event: with the properties it had before, the column goes too.
    s.setSchema(
      calendarId,
      s.data.calendars.find((c: { id: string }) => c.id === calendarId).schema,
    );
  });

test("a calendar with a description keeps what is typed in it", async ({ page }) => {
  await open(page);
  await dentist(page).click();
  const box = row(page, "Descripción").locator("textarea");
  await box.fill("Llevar la radiografía");
  await box.press("Tab");
  await page.keyboard.press("Escape");
  await expect(detail(page)).toHaveCount(0);

  await dentist(page).click();
  await expect(box).toHaveValue("Llevar la radiografía");
  expect((await appState(page)).undoSteps).toBe(1);
});

test("a calendar without a place for a description does not offer one", async ({ page }) => {
  await open(page);
  await withoutDescription(page);
  await dentist(page).click();
  await expect(row(page, "Lugar")).toBeVisible();
  await expect(row(page, "Descripción")).toHaveCount(0);
});

test("an edit no row can keep is no undo step, and undo takes back the last real one", async ({
  page,
}) => {
  await open(page);
  await withoutDescription(page);
  await dentist(page).click();
  const title = detail(page).locator(".title-input");
  await title.fill("Dentista nuevo");
  await title.press("Enter");
  await expect.poll(async () => (await appState(page)).undoSteps).toBe(1);

  const before = await appState(page);
  await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    const s = (window as any).__app.getState();
    s.editEvents([s.selectedId], { description: "No se puede guardar" });
  });
  expect(await appState(page)).toEqual(before);

  await page.keyboard.press("Escape");
  await expect(detail(page)).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(page.locator(".ev", { hasText: "Dentista nuevo" })).toHaveCount(0);
  await expect(dentist(page)).toBeVisible();
});

test("an external event's description is shown, read only", async ({ page }) => {
  const feed = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "X-WR-CALNAME:Calendario inventado",
    "BEGIN:VEVENT",
    "UID:charla@example.com",
    "DTSTART;TZID=Europe/Madrid:20250917T190000",
    "DTEND;TZID=Europe/Madrid:20250917T200000",
    "SUMMARY:Charla externa",
    "DESCRIPTION:Trae el cuaderno",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  await page.addInitScript((text) => {
    // biome-ignore lint/suspicious/noExplicitAny: test double of the desktop shell's downloader
    (window as any).boniNet = { fetchText: async () => ({ ok: true, value: text }) };
  }, feed);
  await open(page);
  await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    const s = (window as any).__app.getState();
    s.addExternal({ name: "Externo", url: "https://example.com/a.ics", color: "#22c55e" });
  });
  await page.locator(".ev", { hasText: "Charla externa" }).click();
  const box = row(page, "Descripción").locator("textarea");
  await expect(box).toHaveValue("Trae el cuaderno");
  await expect(box).toBeDisabled();
});
