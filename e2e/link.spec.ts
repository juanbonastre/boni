import { expect, type Page, test } from "@playwright/test";

/**
 * A record of the user's linked to an external calendar's event (task 50): made from it («Crear nota»), chosen among
 * the records near it («Enlazar») or the one the code suggests («¿Es «X»?»). The calendar paints one item at the
 * external event's time; «Quitar enlace» leaves two again. The network is the same test double as `external.spec.ts`.
 */
const NOW = "2025-09-17T14:29";

const FEED = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "X-WR-CALNAME:Calendario inventado",
  "X-WR-TIMEZONE:Europe/Madrid",
  "BEGIN:VEVENT",
  "UID:taller@example.com",
  "DTSTART;TZID=Europe/Madrid:20250915T190000",
  "DTEND;TZID=Europe/Madrid:20250915T200000",
  "RRULE:FREQ=WEEKLY;BYDAY=MO,TH",
  "SUMMARY:Taller externo",
  "LOCATION:Sala de ejemplo",
  "DESCRIPTION:Enlace: https://zoom.us/j/123456789",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

async function open(page: Page) {
  await page.addInitScript((feed) => {
    // biome-ignore lint/suspicious/noExplicitAny: test double of the desktop shell's downloader
    const w = window as any;
    // `__serve`, when a test sets it, answers instead.
    w.boniNet = {
      fetchText: async (url: string) => w.__serve?.(url) ?? { ok: true, value: feed },
    };
  }, FEED);
  await page.goto(`/?sample&now=${NOW}&tz=Europe/Madrid`);
  await page.waitForSelector(".ev");
  await page.locator(".add-account").click();
  const form = page.locator(".ext-form");
  await form.locator("input").first().fill("Calendario de ejemplo");
  await form.locator("input").nth(1).fill("https://example.com/ejemplo.ics");
  await form.getByRole("button", { name: "Añadir", exact: true }).click();
  await expect(page.locator(".ext-settings")).toContainText(/\d+ eventos?/);
  await page.keyboard.press("Escape");
}

const taller = (page: Page) => page.locator(".ev", { hasText: "Taller externo" });

test("an external event becomes a record of the user's, at its time, linked and unlinked", async ({
  page,
}) => {
  await open(page);
  await expect(taller(page).first()).toBeVisible();
  const n = await taller(page).count();
  // One occurrence, followed by its id through the test (it goes while linked and comes back after).
  const extId = await taller(page).first().getAttribute("data-id");
  expect(extId).toMatch(/^ext:/);
  const external = page.locator(`.ev[data-id="${extId}"]`);
  const pop = page.locator(".popover");
  const linked = page.locator(".ev.linked");
  const menuItems = pop.locator(".choice-menu .menu-item");

  // «Crear nota»: a record in a calendar of the user's, at the external event's time; the external event goes.
  await external.click();
  await expect(pop.locator(".title-input")).toBeDisabled();
  await expect(pop.locator(".detail-link")).toContainText("Enlazar");
  await pop.locator(".detail-link .choice-btn", { hasText: "Crear nota" }).click();
  await menuItems.first().click();
  await expect(linked).toHaveCount(1);
  await expect(linked).toContainText("Taller externo");
  await expect(external).toHaveCount(0);
  await expect(taller(page)).toHaveCount(n);
  // Its detail: the user's own title, «Enlace» with the calendar it follows, and a time that is not edited here;
  // the external event's video call stays with it («Unirse», task 49).
  await expect(pop.locator(".title-input")).toBeEnabled();
  await expect(pop.locator(".detail-join")).toBeVisible();
  await expect(pop.locator(".linked-row")).toContainText("Calendario de ejemplo");
  await expect(pop.locator(".when-locked")).toHaveAttribute("disabled", "");
  await expect(pop.locator(".tz-chip")).toBeDisabled();
  await page.screenshot({ path: "e2e/screenshots/linked.png" });

  // Dragging does not move it: the external calendar rules its time.
  const box = await linked.boundingBox();
  if (!box) throw new Error("no linked event");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 120, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  expect((await linked.boundingBox())?.y).toBe(box.y);

  // «Quitar enlace»: two again, the record where it was shown.
  await linked.click();
  await pop.getByRole("button", { name: "Quitar enlace" }).click();
  await expect(linked).toHaveCount(0);
  await expect(external).toHaveCount(1);
  await expect(taller(page)).toHaveCount(n + 1);
  await page.keyboard.press("Escape");

  // «Enlazar» offers the records near the external event, the closest first: the one just unlinked.
  await external.click();
  await expect(pop.locator(".detail-link-ask")).toContainText("¿Es «Taller externo»?");
  await pop.locator(".detail-link .choice-btn", { hasText: "Enlazar" }).click();
  await expect(menuItems.first()).toContainText("Taller externo");
  await menuItems.first().click();
  await expect(linked).toHaveCount(1);
  await expect(pop.locator(".linked-row")).toContainText("Calendario de ejemplo");

  // Unlinked again, the external event's detail asks whether it is that record: «Sí» links it.
  await pop.getByRole("button", { name: "Quitar enlace" }).click();
  await expect(linked).toHaveCount(0);
  await page.keyboard.press("Escape");
  await external.click();
  await pop.getByRole("button", { name: "Sí" }).click();
  await expect(linked).toHaveCount(1);
  await expect(external).toHaveCount(0);
});

test("a link is not said lost while its calendar has not been read (task 278)", async ({
  page,
}) => {
  await open(page);
  const pop = page.locator(".popover");
  await taller(page).first().click();
  await pop.locator(".detail-link .choice-btn", { hasText: "Crear nota" }).click();
  await pop.locator(".choice-menu .menu-item").first().click();
  await expect(pop.locator(".linked-row")).toContainText("Calendario de ejemplo");
  // Another calendar is read; the linked one is asked for again and its answer is still on its way.
  await page.evaluate(async (feed) => {
    // biome-ignore lint/suspicious/noExplicitAny: test hooks
    const w = window as any;
    const app = w.__app.getState();
    const id = app.settings.externals[0].id;
    const other = "https://example.com/otro.ics";
    app.addExternal({ name: "Otro calendario", url: other, color: "blue", visible: true });
    let answer: (v: unknown) => void = () => {};
    const waiting = new Promise((ok) => {
      answer = ok;
    });
    w.__answer = (text: string) => answer({ ok: true, value: text });
    w.__serve = (url: string) => (url === other ? { ok: true, value: feed } : waiting);
    app.updateExternal(id, { url: "https://example.com/ejemplo-nuevo.ics" });
  }, FEED);
  await expect(pop.locator(".linked-row")).toHaveCount(0);
  await expect(page.getByText("Ya no está en Calendario de ejemplo")).toHaveCount(0);
  // Read, and without the event: now it is.
  const without = FEED.replace("taller@example.com", "otro-taller@example.com");
  // biome-ignore lint/suspicious/noExplicitAny: test hooks
  await page.evaluate((text) => (window as any).__answer(text), without);
  await expect(page.getByText("Ya no está en Calendario de ejemplo")).toBeVisible();
});
