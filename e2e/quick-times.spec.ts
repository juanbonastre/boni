/**
 * Quick create (Ctrl+K) reads hours, days, durations and repetitions as they are said, and makes what its preview says
 * (task 218, problems 114, 197 to 203 and 317). Every form is in `quick.test.ts`; here, the way from the line to the event.
 */
import { expect, type Page, test } from "@playwright/test";
import { open, PHONE, stored } from "./calendar-page.ts";

const chips = (page: Page) => page.locator(".palette-preview .chip");
/** On Tuesday 22 December 2026, one hour behind UTC. */
const start = (page: Page, locale: "es" | "en" = "es") =>
  open(page, [], { now: "2026-12-22T09:00", settings: { locale } });
async function type(page: Page, line: string) {
  await page.keyboard.press("Control+k");
  await page.locator(".palette-input").fill(line);
}
/** Types a line, checks its preview and makes the event. */
async function make(page: Page, line: string, preview: (string | RegExp)[]) {
  await type(page, `${line} #medico`);
  await expect(chips(page)).toHaveText([...preview, "en Médico"]);
  await page.keyboard.press("Enter");
  await expect(page.locator(".popover .title-input")).toBeVisible();
  await page.keyboard.press("Escape");
}

test("the event is the one its preview says: past midnight, 24:00, spoken hours, relative days", async ({
  page,
}) => {
  await start(page);
  await make(page, "Turno 22:30-01:00", ["22:30–01:00", "mar, 22 dic"]);
  await make(page, "Brindis 23:00-24:00", ["23:00–00:00", "mar, 22 dic"]);
  await make(page, "Cena 21h", ["21:00–22:00", "mar, 22 dic"]);
  await make(page, "Café a las 5 de la tarde", ["17:00–18:00", "mar, 22 dic"]);
  await make(page, "Cita a las 9 de la mañana", ["09:00–10:00", "mar, 22 dic"]);
  await make(page, "Taller en 3 días a las 10", ["10:00–11:00", "vie, 25 dic"]);
  await make(page, "Carrera 3 mar 8:00", ["08:00–09:00", "mié, 3 mar 2027"]);
  expect(await stored(page)).toEqual([
    ["Turno", "2026-12-22T21:30", "2026-12-23T00:00"],
    ["Brindis", "2026-12-22T22:00", "2026-12-22T23:00"],
    ["Cena", "2026-12-22T20:00", "2026-12-22T21:00"],
    ["Café", "2026-12-22T16:00", "2026-12-22T17:00"],
    ["Cita", "2026-12-22T08:00", "2026-12-22T09:00"],
    ["Taller", "2026-12-25T09:00", "2026-12-25T10:00"],
    ["Carrera", "2027-03-03T07:00", "2027-03-03T08:00"],
  ]);
});

test("«todos los lunes» makes a repeated event, and a calendar that does not exist is said", async ({
  page,
}) => {
  await start(page);
  await make(page, "Inglés todos los lunes 18:00 2h", ["18:00–20:00", "lun, 28 dic", /semana/]);
  // The grid went to its first day, 28 December; each press of the arrow is the week after: 4 and 11 January.
  const on = (day: number) => page.locator(`.ev[data-id$="~${day}"]`, { hasText: "Inglés" });
  await expect(on(20815)).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("ArrowRight");
  await expect(on(20822)).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("ArrowRight");
  await expect(on(20829)).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Control+z");
  await expect(page.locator(".ev", { hasText: "Inglés" })).toHaveCount(0);
  await type(page, "Cena 21h #inventado");
  await expect(page.locator(".palette-preview .chip.missing")).toHaveText(
    "No existe el calendario «inventado»",
  );
  // Nothing is lost of what was typed: the name stays in the title.
  await expect(page.locator(".palette-item").first()).toContainText("Cena");
});

test("a click inside the palette leaves the typing where it was, and Esc closes it", async ({
  page,
}) => {
  await start(page);
  await type(page, "Cita");
  const box = await page.locator(".palette-preview").boundingBox();
  if (!box) throw new Error("no preview");
  await page.mouse.click(box.x + box.width - 6, box.y + box.height / 2);
  await page.keyboard.type(" larga");
  await expect(page.locator(".palette-input")).toHaveValue("Cita larga");
  await page.keyboard.press("Tab");
  await page.keyboard.type("s");
  await expect(page.locator(".palette-input")).toHaveValue("Cita largas");
  await page.keyboard.press("Escape");
  await expect(page.locator(".palette")).toHaveCount(0);
  await page.keyboard.press("m");
  await expect(page.locator(".month-body")).toBeVisible();
});

test.describe("on a phone, in English", () => {
  test.use(PHONE);
  test("the same line makes the same event, in one tap", async ({ page }) => {
    await start(page, "en");
    await type(page, "Shift 10:30pm-1am every monday #nowhere");
    await expect(chips(page).first()).toHaveText("22:30–01:00");
    await expect(page.locator(".palette-preview .chip.missing")).toHaveText(
      "No calendar called “nowhere”",
    );
    await page.locator(".palette-item").first().tap();
    await expect(page.locator(".popover .title-input")).toHaveValue(/^Shift/);
    await expect(page.locator(".popover")).toContainText("Every week");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    // Made in a hidden calendar, its detail stays to say so.
    await page.evaluate(() => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
      const s = (window as any).__app.getState();
      const at = s.data.calendars.find((c: { name: string }) => c.name === "Docencia");
      if (at.visible) s.toggleCalendar(at.id);
    });
    await type(page, "Class tomorrow 10am #docencia");
    await page.locator(".palette-item").first().tap();
    await page.waitForTimeout(400);
    await expect(page.locator(".popover .title-input")).toHaveValue("Class");
  });
});
