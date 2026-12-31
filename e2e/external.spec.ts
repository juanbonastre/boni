import { expect, type Page, test } from "@playwright/test";

/**
 * External calendars (iCal, read-only). The network is a test double (`window.boniNet`, like the
 * desktop shell's) serving an invented feed; `__net.fail` makes every download fail.
 */
const NOW = "2025-09-17T14:29";

const FEED = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "X-WR-CALNAME:Calendario inventado",
  "X-WR-TIMEZONE:Europe/Madrid",
  "BEGIN:VEVENT",
  "UID:fiesta@example.com",
  "DTSTART;VALUE=DATE:20250918",
  "DTEND;VALUE=DATE:20250919",
  "SUMMARY:Fiesta inventada",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:taller@example.com",
  "DTSTART;TZID=Europe/Madrid:20250915T190000",
  "DTEND;TZID=Europe/Madrid:20250915T200000",
  "RRULE:FREQ=WEEKLY;BYDAY=MO,TH",
  "SUMMARY:Taller externo",
  "LOCATION:Sala de ejemplo",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

async function open(page: Page, served = FEED) {
  await page.addInitScript((feed) => {
    const net = { fail: false, asked: [] as string[] };
    // biome-ignore lint/suspicious/noExplicitAny: test hooks
    (window as any).__net = net;
    // biome-ignore lint/suspicious/noExplicitAny: test double of the desktop shell's downloader
    (window as any).boniNet = {
      fetchText: async (url: string) => {
        net.asked.push(url);
        if (net.fail || !url.includes("ejemplo"))
          return { ok: false, code: "fetch", message: "HTTP 404" };
        return { ok: true, value: feed };
      },
    };
  }, served);
  await page.goto(`/?sample&now=${NOW}&tz=Europe/Madrid`);
  await page.waitForSelector(".ev");
  await page.waitForTimeout(300);
}

/** Occurrences of the weekly external event rendered (the grid renders a few days around the week). */
const taller = (page: Page) => page.locator(".ev", { hasText: "Taller externo" });

/** From the sidebar, or from Settings when it is already open. */
async function addCalendar(page: Page, name: string, url: string) {
  const inSettings = await page.locator(".modal").isVisible();
  await (inSettings
    ? page.locator(".ext-settings").getByRole("button", { name: "Añadir calendario externo" })
    : page.locator(".add-account")
  ).click();
  const form = page.locator(".ext-form");
  await expect(form).toBeVisible();
  await form.locator("input").first().fill(name);
  await form.locator("input").nth(1).fill(url);
  await form.getByRole("button", { name: "Añadir", exact: true }).click();
}

test("an event of a calendar kept in another zone is told in the one chosen (task 239)", async ({
  page,
}) => {
  // Mondays and Thursdays at 7:00 in New York are 13:00 in Madrid.
  const feed = FEED.replace("Madrid:20250915T190000", "NY:20250915T070000")
    .replace("Madrid:20250915T200000", "NY:20250915T080000")
    .replaceAll("Europe/NY", "America/New_York");
  await open(page, feed);
  await addCalendar(page, "Calendario de ejemplo", "https://example.com/ejemplo.ics");
  await expect(page.locator(".ext-settings")).toContainText(/\d+ eventos/);
  await page.keyboard.press("Escape");
  await expect(taller(page).first()).toContainText("13:00");
  await page.goto(`/?sample&now=${NOW}&tz=Europe/London`);
  await expect(taller(page).first()).toContainText("12:00");
});

test("an iCal calendar is added in Settings and shows read-only next to the others", async ({
  page,
}) => {
  await open(page);
  await addCalendar(page, "Calendario de ejemplo", "webcal://example.com/ejemplo.ics");
  // webcal:// is downloaded as https://
  await expect
    .poll(() =>
      page.evaluate(() => (window as never as { __net: { asked: string[] } }).__net.asked),
    )
    .toEqual(["https://example.com/ejemplo.ics"]);
  await expect(
    page.locator(".ext-settings .setting", { hasText: "Calendario de ejemplo" }),
  ).toContainText(/\d+ eventos/);
  await page.screenshot({ path: "e2e/screenshots/external-settings.png" });
  await page.keyboard.press("Escape");

  await expect(page.locator(".account", { hasText: "Calendarios externos" })).toContainText(
    "Calendario de ejemplo",
  );
  await expect(page.locator(".bar", { hasText: "Fiesta inventada" })).toHaveCount(1);
  await expect(taller(page).first()).toBeVisible();
  const n = await taller(page).count();
  expect(n).toBeGreaterThanOrEqual(2); // Monday and Thursday at least
  await page.screenshot({ path: "e2e/screenshots/external.png" });

  // Read-only: it can be looked at, not deleted or moved.
  const ev = page.locator(".ev", { hasText: "Taller externo" }).first();
  await ev.click();
  // The detail shows everything and lets nothing change.
  await expect(page.locator(".popover .title-input")).toHaveValue("Taller externo");
  await expect(page.locator(".popover .title-input")).toBeDisabled();
  await expect(page.locator(".popover")).toContainText("Calendario de ejemplo");
  await page.keyboard.press("Escape");
  await ev.click();
  await page.keyboard.press("Delete");
  await expect(page.locator(".toast")).toContainText("solo lectura");
  await expect(page.locator(".scrim")).toHaveCount(0);
  await expect(taller(page)).toHaveCount(n);
  await ev.click({ button: "right" });
  await expect(page.locator(".ctx")).toContainText(/solo lectura/i);
  await page.keyboard.press("Escape");

  // The eye hides it.
  await page.locator(".cal-row", { hasText: "Calendario de ejemplo" }).locator(".eye").click();
  await expect(taller(page)).toHaveCount(0);
  await page.locator(".cal-row", { hasText: "Calendario de ejemplo" }).locator(".eye").click();
  await expect(taller(page)).toHaveCount(n);
});

test("the last copy shows without a connection, and a failed download says so", async ({
  page,
}) => {
  await open(page);
  await addCalendar(page, "Calendario de ejemplo", "https://example.com/ejemplo.ics");
  await expect(page.locator(".ext-settings")).toContainText(/\d+ eventos/);
  await page.keyboard.press("Escape");
  await expect(taller(page).first()).toBeVisible();
  // The copy is saved a moment after the download: wait for it before starting again.
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const dbs = await indexedDB.databases();
        if (!dbs.some((d) => d.name === "boni-calendar-external")) return 0;
        return new Promise<number>((resolve) => {
          const req = indexedDB.open("boni-calendar-external");
          req.onerror = () => resolve(0);
          req.onsuccess = () => {
            const db = req.result;
            try {
              const n = db.transaction("feeds").objectStore("feeds").count();
              n.onsuccess = () => {
                db.close();
                resolve(n.result);
              };
              n.onerror = () => resolve(0);
            } catch {
              db.close();
              resolve(0);
            }
          };
        });
      }),
    )
    .toBeGreaterThan(0);

  // Offline on the next start: the saved copy is shown and Settings tells why it is not fresh.
  await page.addInitScript(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hooks
    const w = window as any;
    const wait = setInterval(() => {
      if (w.__net) {
        w.__net.fail = true;
        clearInterval(wait);
      }
    }, 0);
  });
  await page.reload();
  await page.waitForSelector(".ev");
  await expect(taller(page).first()).toBeVisible();
  await page.keyboard.press("Control+,");
  await expect(page.locator(".ext-settings")).toContainText("No se pudo descargar");

  // A wrong address: an error, nothing shown, and it can be removed.
  await addCalendar(page, "Mal", "https://example.com/otra.ics");
  await expect(page.locator(".ext-settings .setting", { hasText: "Mal" })).toContainText(
    "No se pudo descargar",
  );
  await page.locator(".ext-settings .setting", { hasText: "Mal" }).getByTitle("Quitar").click();
  await expect(page.locator(".ext-settings .setting", { hasText: "Mal" })).toHaveCount(0);
});

test("386 · opened from Boni on an event (`?event=`), it shows that one, also one day of a series; one that is gone is said, and a reload does not open it again", async ({
  page,
}) => {
  await open(page);
  await addCalendar(page, "Calendario de ejemplo", "https://example.com/ejemplo.ics");
  await expect(taller(page).first()).toBeAttached();
  const calendar = await page.evaluate(
    () =>
      (
        window as unknown as {
          __app: { getState(): { settings: { externals: { id: string }[] } } };
        }
      ).__app.getState().settings.externals[0]?.id,
  );
  const goTo = (id: string) =>
    page.goto(
      `/?sample&now=${NOW}&tz=Europe/Madrid&event=${encodeURIComponent(`ext:${calendar}:${id}`)}`,
    );
  // 2 October 2025, two weeks on from the week it opens in.
  const day = Math.floor(Date.UTC(2025, 9, 2) / 86_400_000);
  await goTo(`taller@example.com~${day}`);
  const detail = page.locator(".popover");
  await expect(detail).toHaveAccessibleName("Taller externo");
  await expect(detail).toContainText("2 oct");
  expect(new URL(page.url()).searchParams.has("event")).toBe(false);
  await page.reload();
  await page.waitForSelector(".ev");
  await expect(detail).toHaveCount(0);
  await goTo("fiesta@example.com");
  await expect(detail).toHaveAccessibleName("Fiesta inventada");
  await goTo("cancelado@example.com");
  await expect(page.locator(".toast")).toContainText("ya no está en su calendario");
  await expect(detail).toHaveCount(0);
});

test("external events are never edited or deleted with the calendar's own", async ({ page }) => {
  await page.addInitScript((feed) => {
    const ok = (value: unknown) => ({ ok: true, value });
    // biome-ignore lint/suspicious/noExplicitAny: test double of the desktop shell
    (window as any).boniNet = { fetchText: async () => ok(feed) };
  }, FEED);
  await page.goto(`/?sample&now=${NOW}&tz=Europe/Madrid`);
  await page.waitForSelector(".ev");
  await addCalendar(page, "Calendario de ejemplo", "https://example.com/ejemplo.ics");
  await page.keyboard.press("Escape");
  await expect(taller(page).first()).toBeAttached();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Delete");
  await page.waitForTimeout(500);
  // The sample's own events went; the external one is still there (it is never a row).
  await expect(taller(page).first()).toBeAttached();
});

test("an external calendar has its properties, as the others: name, address, colour and reminders (tasks 375 and 380)", async ({
  page,
}) => {
  await open(page);
  await addCalendar(page, "Uno de ejemplo", "https://example.com/ejemplo.ics");
  await addCalendar(page, "Dos de ejemplo", "https://example.com/ejemplo-dos.ics");
  await page.keyboard.press("Escape");
  await page.locator(".cal-row", { hasText: "Dos de ejemplo" }).click({ button: "right" });
  await page.locator(".ctx").getByRole("menuitem", { name: "Propiedades…" }).click();
  const box = page.getByRole("dialog", { name: /^Propiedades de Dos/ });
  const name = box.getByLabel("Nombre del calendario");
  await expect(name).toHaveValue("Dos de ejemplo");
  await name.fill("Dos con otro nombre");
  await name.press("Enter");
  // An address that is none stays typed and says so; nothing is downloaded from it.
  const address = box.getByLabel("Dirección iCal");
  await address.fill("ejemplo");
  await address.press("Tab");
  await expect(box.getByRole("alert")).toContainText("Falta la dirección");
  await expect(address).toHaveValue("ejemplo");
  const asked = () =>
    page.evaluate(() => (window as never as { __net: { asked: string[] } }).__net.asked.at(-1));
  expect(await asked()).toBe("https://example.com/ejemplo-dos.ics");
  await address.fill(`https://example.com/${"x".repeat(5000)}.ics`);
  await address.press("Tab");
  await expect(box.getByRole("alert")).toBeVisible();
  expect(await asked()).toBe("https://example.com/ejemplo-dos.ics");
  await address.fill("webcal://example.com/ejemplo-tres.ics");
  await address.press("Enter");
  await expect(box.getByRole("alert")).toHaveCount(0);
  await expect.poll(asked).toBe("https://example.com/ejemplo-tres.ics");
  const timed = box.locator(".setting", { hasText: "Eventos con hora" }).locator(".choice-btn");
  await timed.click();
  await box.getByRole("menuitemcheckbox", { name: "1 h antes" }).click();
  await expect(timed).toHaveText("1 h antes");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);

  const row = page.locator(".cal-row", { hasText: "Dos con otro nombre" });
  await row.hover();
  await row.locator(".gear").click();
  await expect(name).toHaveValue("Dos con otro nombre");
  await expect(timed).toHaveText("1 h antes");
  await page.keyboard.press("Escape");
  // From Settings too, over them; taken away there, Settings is where it was.
  await page.keyboard.press("Control+,");
  await expect(page.locator(".reminder-cal")).toContainText("Dos con otro nombre");
  await page
    .locator(".ext-settings .setting", { hasText: "Dos con otro nombre" })
    .getByTitle("Propiedades…")
    .click();
  await box.getByRole("button", { name: "Quitar calendario" }).click();
  await expect(box).toHaveCount(0);
  await expect(page.locator(".ext-settings")).not.toContainText("Dos con otro nombre");
  // «Deshacer» brings it back with its reminders.
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(page.locator(".reminder-cal")).toContainText("Dos con otro nombre");
  await page.keyboard.press("Escape");
  // «Añadir calendario externo» is still an empty form.
  await page.locator(".add-account").click();
  await expect(page.locator(".ext-form input").first()).toHaveValue("");
  await page.keyboard.press("Escape");
  // One of its events is only looked at: it cannot be deleted from here.
  await taller(page).first().click();
  await page.locator(".popover").getByTitle("Más acciones").click();
  await expect(page.locator(".popover").getByRole("menuitem", { name: "Eliminar" })).toBeDisabled();
});
