import { expect, type Locator, type Page, test } from "@playwright/test";

/**
 * What is typed in the fields of an event's detail: Esc discards it, Enter saves it, a change of the same event from
 * elsewhere does not replace it, and it never shows up in another event.
 */
const NOW = "2025-09-17T14:29";
const NEAR = "Bienvenida de curso";
const OTHER = "Dentista";

async function open(page: Page) {
  await page.goto(`/?sample&now=${NOW}&tz=Europe/Madrid`);
  await expect(ev(page, OTHER)).toBeVisible();
}

const ev = (page: Page, title: string) => page.locator(".ev", { hasText: title }).first();
const detail = (page: Page) => page.locator(".detail");
const title = (page: Page) => detail(page).locator(".title-input");
const field = (page: Page, name: string) =>
  detail(page).locator(".prop-row", { hasText: name }).locator(".field-input");

async function show(page: Page, name: string) {
  await ev(page, name).click();
  await expect(title(page)).toHaveValue(name);
}

/** Types over what a field has, as a person does (the field focused, its text chosen). */
async function typeOver(page: Page, input: Locator, text: string) {
  await input.click();
  await input.press("Control+a");
  await page.keyboard.type(text);
  await expect(input).toHaveValue(text);
}

const idOf = (page: Page, name: string) =>
  page.evaluate(
    (n) =>
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      (window as any).__app.getState().data.events.find((e: { title: string }) => e.title === n)
        .id as string,
    name,
  );
const eventOf = (page: Page, id: string) =>
  page.evaluate((i) => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const e = (window as any).__app.getState().getEvent(i);
    return { title: e.title, location: e.location, description: e.description };
  }, id);
/**
 * The event changed without touching the detail nor the undo history, as a change that arrives from another device
 * does; `later` moves it by that many minutes.
 */
const changeElsewhere = (page: Page, id: string, patch: Record<string, string>, later = 0) =>
  page.evaluate(
    ([i, p, minutes]) => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      const app = (window as any).__app;
      const s = app.getState();
      const { when } = s.getEvent(i);
      const ms = minutes * 60_000;
      const moved = ms ? { when: { ...when, start: when.start + ms, end: when.end + ms } } : {};
      s.updateEvent(i, { ...p, ...moved });
      app.setState({ past: s.past, future: s.future });
    },
    [id, patch, later] as const,
  );
/** Another event's detail opened without a press, as a reminder's notification does. */
const openElsewhere = (page: Page, id: string) =>
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  page.evaluate((i) => (window as any).__app.getState().select(i, true), id);

for (const mode of ["popover", "panel"] as const) {
  test(`Esc discards what was typed in a field, Enter saves it (${mode})`, async ({ page }) => {
    await open(page);
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    await page.evaluate((m) => (window as any).__app.getState().setDetailMode(m), mode);
    const id = await idOf(page, NEAR);
    const before = await eventOf(page, id);

    for (const input of [title(page), field(page, "Lugar"), field(page, "Descripción")]) {
      await show(page, NEAR);
      await typeOver(page, input, "Cambio no deseado");
      await page.keyboard.press("Escape");
      await expect(detail(page)).toHaveCount(0);
      expect(await eventOf(page, id)).toEqual(before);
    }
    await expect(ev(page, NEAR)).toBeVisible();
    await expect(ev(page, "Cambio no deseado")).toHaveCount(0);
    await show(page, NEAR);
    await expect(field(page, "Lugar")).toHaveValue(before.location);
    await expect(field(page, "Descripción")).toHaveValue(before.description);

    await typeOver(page, field(page, "Lugar"), "Aula de ejemplo");
    await page.keyboard.press("Enter");
    await typeOver(page, title(page), "Bienvenida cambiada");
    await page.keyboard.press("Enter");
    await expect(ev(page, "Bienvenida cambiada")).toBeVisible();
    expect(await eventOf(page, id)).toEqual({
      ...before,
      title: "Bienvenida cambiada",
      location: "Aula de ejemplo",
    });
  });
}

test("Esc discards a time typed, Enter saves it", async ({ page }) => {
  await open(page);
  const start = detail(page).locator(".time-input").first();
  await show(page, OTHER);
  const before = await start.inputValue();
  const shown = await ev(page, OTHER).locator(".ev-time").textContent();
  await typeOver(page, start, "7:15");
  await page.keyboard.press("Escape");
  await expect(detail(page)).toHaveCount(0);
  await expect(ev(page, OTHER).locator(".ev-time")).toHaveText(shown ?? "");
  await show(page, OTHER);
  await expect(start).toHaveValue(before);

  await typeOver(page, start, "7:15");
  await page.keyboard.press("Enter");
  await expect(ev(page, OTHER).locator(".ev-time")).toContainText("7:15");
});

test("a change from elsewhere does not replace what is being typed", async ({ page }) => {
  await open(page);
  const id = await idOf(page, OTHER);
  await show(page, OTHER);

  // Focused, nothing typed: the field follows the event.
  await title(page).click();
  await changeElsewhere(page, id, { title: "Cambiado en otro sitio" });
  await expect(title(page)).toHaveValue("Cambiado en otro sitio");

  // With something typed: the text stays, and Enter saves it.
  await typeOver(page, title(page), "Lo que escribo");
  await changeElsewhere(page, id, { title: "Cambiado otra vez" });
  await expect(ev(page, "Cambiado otra vez")).toBeVisible();
  await expect(title(page)).toHaveValue("Lo que escribo");
  await page.keyboard.press("Enter");
  await expect(ev(page, "Lo que escribo")).toBeVisible();
  expect((await eventOf(page, id)).title).toBe("Lo que escribo");

  // Saved, the field follows the event again.
  await changeElsewhere(page, id, { title: "Cambiado al final" });
  await expect(title(page)).toHaveValue("Cambiado al final");
});

test("a time changed elsewhere does not replace the one being typed", async ({ page }) => {
  await open(page);
  const id = await idOf(page, OTHER);
  await show(page, OTHER);
  const start = detail(page).locator(".time-input").first();
  await typeOver(page, start, "7:15");
  await changeElsewhere(page, id, {}, 30);
  await expect(start).toHaveValue("7:15");
  await page.keyboard.press("Enter");
  await expect(ev(page, OTHER).locator(".ev-time")).toContainText("7:15");
});

const toast = (page: Page) => page.locator(".toast");
const ALSO_CHANGED = "También cambió en otro sitio";

test("a text saved over a change from elsewhere says so, and «Deshacer» brings the other back", async ({
  page,
}) => {
  await open(page);
  const id = await idOf(page, OTHER);
  for (const [name, key] of [
    ["", "title"],
    ["Lugar", "location"],
    ["Descripción", "description"],
  ] as const) {
    await openElsewhere(page, id);
    const input = name ? field(page, name) : title(page);
    await typeOver(page, input, "Lo que escribo");
    await changeElsewhere(page, id, { [key]: `Cambiado fuera (${key})` });
    await expect(toast(page)).toHaveCount(0);
    if (key === "description") await title(page).click();
    else await page.keyboard.press("Enter");
    await expect(toast(page)).toContainText(ALSO_CHANGED);
    expect((await eventOf(page, id))[key]).toBe("Lo que escribo");
    await toast(page).getByRole("button", { name: "Deshacer" }).click();
    await expect(toast(page)).toHaveCount(0);
    expect((await eventOf(page, id))[key]).toBe(`Cambiado fuera (${key})`);
  }
});

test("a time saved over a change from elsewhere says so, and «Deshacer» brings the other back", async ({
  page,
}) => {
  await open(page);
  const id = await idOf(page, OTHER);
  for (const which of [0, 1]) {
    await openElsewhere(page, id);
    const times = detail(page).locator(".time-input");
    const before = await times.nth(which).inputValue();
    await typeOver(page, times.nth(which), "23:15");
    await changeElsewhere(page, id, {}, 30);
    await expect(times.nth(1 - which)).not.toHaveValue(before);
    const other = await ev(page, OTHER).locator(".ev-time").textContent();
    await page.keyboard.press("Enter");
    await expect(toast(page)).toContainText(ALSO_CHANGED);
    await expect(ev(page, OTHER).locator(".ev-time")).toContainText("23:15");
    await toast(page).getByRole("button", { name: "Deshacer" }).click();
    await expect(ev(page, OTHER).locator(".ev-time")).toHaveText(other ?? "");
  }
});

test("nothing is said of a change from elsewhere that is not replaced, nor of the user's own", async ({
  page,
}) => {
  await open(page);
  const id = await idOf(page, OTHER);
  const place = field(page, "Lugar");
  const placeNow = async () => (await eventOf(page, id)).location;

  // Discarded with Esc.
  await show(page, OTHER);
  await typeOver(page, place, "Aula 1");
  await changeElsewhere(page, id, { location: "Aula 2" });
  await page.keyboard.press("Escape");
  await expect(detail(page)).toHaveCount(0);
  await expect(toast(page)).toHaveCount(0);
  expect(await placeNow()).toBe("Aula 2");

  // The same value in both.
  await show(page, OTHER);
  await typeOver(page, place, "Aula 3");
  await changeElsewhere(page, id, { location: "Aula 3" });
  await page.keyboard.press("Enter");
  await expect(toast(page)).toHaveCount(0);

  // Another field changed elsewhere: both stay.
  await typeOver(page, place, "Aula 4");
  await changeElsewhere(page, id, { description: "Cambiada fuera" });
  await page.keyboard.press("Enter");
  await expect.poll(placeNow).toBe("Aula 4");
  await expect(toast(page)).toHaveCount(0);

  // Changed elsewhere before the typing began: it was there to be seen.
  await place.click();
  await changeElsewhere(page, id, { location: "Aula 5" });
  await expect(place).toHaveValue("Aula 5");
  await typeOver(page, place, "Aula 6");
  await page.keyboard.press("Enter");
  await expect.poll(placeNow).toBe("Aula 6");
  await expect(toast(page)).toHaveCount(0);

  // The user's own edit in this window.
  await typeOver(page, place, "Aula 7");
  await page.evaluate(
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    (i) => (window as any).__app.getState().updateEvent(i, { location: "Aula 8" }),
    id,
  );
  await expect.poll(placeNow).toBe("Aula 8");
  await page.keyboard.press("Enter");
  await expect.poll(placeNow).toBe("Aula 7");
  await expect(toast(page)).toHaveCount(0);
});

test("what is typed in an event is saved in it and never shows in the next one", async ({
  page,
}) => {
  await open(page);
  const near = await idOf(page, NEAR);
  const other = await idOf(page, OTHER);

  // A click on another event: saved in the first.
  await show(page, NEAR);
  await typeOver(page, field(page, "Descripción"), "Texto del primero");
  await show(page, OTHER);
  await expect(field(page, "Descripción")).toHaveValue("");
  expect((await eventOf(page, near)).description).toBe("Texto del primero");

  // The detail goes to another event with the field still focused.
  await typeOver(page, field(page, "Descripción"), "Texto del segundo");
  await openElsewhere(page, near);
  await expect(title(page)).toHaveValue(NEAR);
  await expect(field(page, "Descripción")).toHaveValue("Texto del primero");
  expect((await eventOf(page, other)).description).toBe("Texto del segundo");
  expect((await eventOf(page, near)).description).toBe("Texto del primero");
});

test("a text left unsaved (the series question cancelled) does not show in the next event", async ({
  page,
}) => {
  await open(page);
  await show(page, "Clase IPM");
  await typeOver(page, field(page, "Descripción"), "Texto de la serie");
  await title(page).click(); // leaves the field: it asks which occurrences
  await expect(page.locator(".modal.scope")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".modal.scope")).toHaveCount(0);
  await show(page, OTHER);
  await expect(field(page, "Descripción")).toHaveValue("");
});

test("Tab saves the text typed and goes through the times and the day; after Esc the keyboard is the calendar's", async ({
  page,
}) => {
  await open(page);
  const id = await idOf(page, OTHER);
  await show(page, OTHER);
  await typeOver(page, title(page), "Dentista con Tab");
  const times = detail(page).locator(".time-input");
  const days = detail(page).locator(".date-btn");
  for (const next of [times.first(), times.last(), days.first(), days.last()]) {
    await page.keyboard.press("Tab");
    await expect(next).toBeFocused();
  }
  expect((await eventOf(page, id)).title).toBe("Dentista con Tab");
  await typeOver(page, title(page), "No lo quiero");
  await page.keyboard.press("Escape");
  await expect(detail(page)).toHaveCount(0);
  await expect(ev(page, "Dentista con Tab")).toBeVisible();
  await page.keyboard.press("m");
  await expect(page.locator(".mchip").first()).toBeVisible();
});

test.describe("on a phone, in English", () => {
  test.use({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });

  test("the detail is a sheet with its fields and its notice in English", async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem("boni-calendar:settings", JSON.stringify({ locale: "en" })),
    );
    await page.goto(`/?sample&now=${NOW}&tz=Europe/Madrid`);
    // Of today: a phone shows three days.
    await ev(page, NEAR).tap();
    const id = await idOf(page, NEAR);
    await expect(title(page)).toHaveValue(NEAR);
    await expect(title(page)).toHaveAttribute("placeholder", "Event title");
    const box = await page.locator(".popover").boundingBox();
    expect([box?.x, box?.width]).toEqual([0, 412]);
    const place = field(page, "Location");
    await expect(field(page, "Description")).toBeVisible();
    await place.tap();
    await page.keyboard.type("Room 1");
    await changeElsewhere(page, id, { location: "Room 2" });
    await page.keyboard.press("Enter");
    await expect(toast(page)).toContainText("It also changed elsewhere");
    await expect(toast(page)).toBeInViewport({ ratio: 1 });
    await toast(page).getByRole("button", { name: "Undo" }).tap();
    expect((await eventOf(page, id)).location).toBe("Room 2");
  });
});
