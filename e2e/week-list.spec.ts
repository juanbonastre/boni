/**
 * Boni Calendar's week on a phone (task 235, problem 224 of the test campaign): a list of its days where every event is
 * read, instead of seven columns with a letter each.
 */
import { expect, type Locator, type Page, test } from "@playwright/test";
import { contrast, type Ev, ev, open, PHONE, stored } from "./calendar-page.ts";

test.use(PHONE);

const WEEK: Ev[] = [
  { title: "Reunión de coordinación del proyecto", day: "2025-09-15", from: "09:00", to: "10:00" },
  { title: "Viaje", day: "2025-09-16", end: "2025-09-18" },
  { title: "Guardia", day: "2025-09-17", from: "22:30", to: "01:00", end: "2025-09-18" },
  {
    title: "Dentista",
    day: "2025-09-17",
    from: "10:00",
    to: "11:00",
    extra: { location: "Calle Ejemplo, 3" },
  },
  { title: "Comida", day: "2025-09-17", from: "10:30", to: "11:30" },
  { title: "Cine", day: "2025-09-21", from: "20:00", to: "22:00" },
];
/** From one day to the next, with its hours. */
const CONGRESO: Ev = {
  title: "Congreso",
  day: "2025-09-20",
  from: "09:30",
  to: "13:45",
  end: "2025-09-21",
};

const list = (page: Page) => page.locator(".week-list");
const day = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const rows = (l: Locator) => l.locator(".wl-ev");
const box = async (l: Locator) => {
  const b = await l.boundingBox();
  if (!b) throw new Error("not painted");
  return { ...b, right: b.x + b.width, bottom: b.y + b.height };
};
/** The first day of the list, as its number. */
const firstDay = (page: Page) => list(page).locator(".wl-num").first();

async function openWeek(page: Page, events: Ev[] = WEEK, settings: object = {}) {
  await open(page, events, { settings });
  await page.locator(".view-picker > button").tap();
  await page.getByRole("menuitemradio", { name: /^(Semana|Week)/ }).tap();
  await expect(list(page)).toBeVisible();
}

/** A finger from one place to another, in steps, as a hand does. */
async function drag(page: Page, dx: number, dy: number, from = { x: 200, y: 400 }) {
  const cdp = await page.context().newCDPSession(page);
  const at = (k: number) => [{ x: from.x + dx * k, y: from.y + dy * k }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
  for (let i = 1; i <= 8; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(i / 8) });
    await page.waitForTimeout(16);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

/** A finger rests on it until its menu opens. */
async function hold(page: Page, l: Locator) {
  const b = await box(l);
  const cdp = await page.context().newCDPSession(page);
  const touchPoints = [{ x: b.x + Math.max(b.width / 2, b.width - 20), y: b.y + b.height / 2 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints });
  await expect(async () => {
    await page.waitForTimeout(500);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(page.locator(".ctx")).toBeVisible({ timeout: 1000 });
  }).toPass();
}

for (const [locale, width, dayOf, whole, none] of [
  ["es", 360, "miércoles, 17 de septiembre", "Todo el día, Mar 16–Jue 18", "Sin eventos"],
  ["en", 390, "Wednesday, September 17", "All day, Tue 16–Thu 18", "No events"],
] as const)
  test(`every event of the week is read whole, under its day (${locale}, ${width} px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await openWeek(page, [...WEEK, CONGRESO], { locale, h24: locale === "es" });
    await expect(list(page).locator(".wl-num")).toHaveText([
      "15",
      "16",
      "17",
      "18",
      "19",
      "20",
      "21",
    ]);
    // The whole-day ones first, then by hour, also the ones at once.
    const today = day(page, dayOf);
    await expect(rows(today).locator(".wl-title")).toHaveText([
      "Viaje",
      "Dentista",
      "Comida",
      "Guardia",
    ]);
    await expect(rows(today).first().locator(".wl-when")).toHaveText(whole);
    await expect(rows(today).nth(1).locator(".wl-when")).toContainText("Calle Ejemplo, 3");
    // What goes on from the day before says so, with its real hours.
    const next = list(page).locator(".wl-day").nth(3);
    await expect(rows(next).locator(".wl-title")).toHaveText(["Viaje", "Guardia"]);
    await expect(rows(next).locator(".goes-on")).toHaveCount(2);
    await expect(rows(next).last()).toContainText(
      locale === "es" ? "22:30–01:00" : /10:30\sPM–1\sAM/,
    );
    await expect(list(page).locator(".wl-day").nth(4)).toContainText(none);
    // One of more than a day says when it ends under each of its days, whole (task 245).
    for (const under of [5, 6])
      await expect(
        list(page).locator(".wl-day").nth(under).locator(".wl-ev", { hasText: "Congreso" }),
      ).toContainText(
        locale === "es" ? /Sáb\s20\s09:30–Dom\s21\s13:45/ : /Sat\s20\s9:30\sAM–Sun\s21\s1:45\sPM/,
      );
    expect(
      await list(page)
        .locator(".wl-when")
        .evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth).length),
    ).toBe(0);

    const cut = await list(page)
      .locator(".wl-title")
      .evaluateAll((els) =>
        els
          .filter((e) => e.scrollWidth > e.clientWidth || e.scrollHeight > e.clientHeight)
          .map((e) => e.textContent),
      );
    expect(cut).toEqual([]);
    const small = await list(page)
      .locator(".wl-ev, .wl-date")
      .evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 48).length);
    expect(small).toBe(0);
    expect(await list(page).evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
  });

test("a long title takes two lines, and the words are readable on both themes", async ({
  page,
}) => {
  const title =
    "Preparar la presentación de resultados del trimestre para todo el equipo, con las cifras";
  await openWeek(page, [
    { title, day: "2025-09-17", from: "10:00", to: "11:00" },
    { title: "Hecha", day: "2025-09-18", extra: { isTask: true, done: true } },
  ]);
  const long = ev(page, title).locator(".wl-title");
  expect((await box(long)).height).toBe(40);
  expect((await box(long)).right).toBeLessThanOrEqual((await box(ev(page, title))).right);
  for (const theme of ["dark", "light"]) {
    await page.evaluate((theme) => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
      (window as any).__app.getState().setSettings({ theme });
    }, theme);
    for (const l of [
      long,
      ev(page, "Hecha").locator(".wl-title"),
      page.locator(".wl-none").first(),
    ])
      await expect.poll(() => contrast(l)).toBeGreaterThanOrEqual(4.5);
  }
});

test("a tap opens the event, in sight over its sheet, and it stays so when its day or hour changes", async ({
  page,
}) => {
  await openWeek(page);
  const sheet = page.locator(".popover");
  const seen = (title: string) =>
    expect
      .poll(async () => {
        const row = await box(ev(page, title).first());
        return row.y >= (await box(list(page))).y && row.bottom <= (await box(sheet)).y;
      })
      .toBe(true);
  await ev(page, "Cine").tap();
  await expect(sheet.locator(".title-input")).toHaveValue("Cine");
  await seen("Cine");
  // To the first day of the week, out of sight above.
  const start = sheet.locator("input[type=date]").first();
  await start.fill("2025-09-15");
  await expect(rows(list(page).locator(".wl-day").first())).toHaveCount(2);
  await seen("Cine");
  // To another week: the list goes there.
  await start.fill("2025-10-02");
  await expect(firstDay(page)).toHaveText("29");
  await seen("Cine");
  await expect(list(page).locator(".wl-date").nth(2)).toContainText("oct");
  // A title over its limit is not lost by a tap on the list: the sheet stays with it, to be shortened.
  await sheet.locator(".title-input").fill("a".repeat(10_001));
  await page.locator(".wl-none").first().tap();
  await expect(sheet.locator(".field-limit")).toBeVisible();
  await expect(sheet.locator(".title-input")).toBeFocused();
  await sheet.locator(".title-input").fill("Cine");
  await sheet.getByTitle("Cerrar").tap();
  await expect(sheet).toHaveCount(0);
  // A tap where there is nothing opens nothing.
  await page.locator(".wl-none").first().tap();
  await expect(sheet).toHaveCount(0);
  expect((await stored(page)).find((e) => e[0] === "Cine")?.[1]).toBe("2025-10-02T18:00");
});

test("the arrows, «Hoy» and a finger sideways go to other weeks; up and down only scrolls", async ({
  page,
}) => {
  const many = Array.from({ length: 12 }, (_, i) => ({
    title: `Clase ${i + 1}`,
    day: "2025-09-15",
    from: `${String(8 + i).padStart(2, "0")}:00`,
    to: `${String(9 + i).padStart(2, "0")}:00`,
  }));
  await openWeek(page, [...WEEK, ...many]);
  const top = () => list(page).evaluate((e) => e.scrollTop);
  const today = page.locator(".wl-day.today");
  // It opens on today, under a long Monday.
  await expect(today).toBeInViewport({ ratio: 1 });
  await page.getByTitle("Siguiente").tap();
  await expect(firstDay(page)).toHaveText("22");
  expect(await top()).toBe(0);
  await expect(page.locator(".title")).toHaveAttribute("aria-label", "Septiembre 2025");
  await drag(page, -200, 10);
  await expect(firstDay(page)).toHaveText("29");
  await drag(page, 200, 10);
  await expect(firstDay(page)).toHaveText("22");
  // Little and slow, it comes back.
  await drag(page, 24, 0);
  await expect(firstDay(page)).toHaveText("22");
  expect(await page.locator(".week-list > div").last().getAttribute("style")).toBeFalsy();
  // No hand taps 60 ms after it lifted: so soon, on a busy machine, the browser at times makes no click of the tap.
  await page.waitForTimeout(400);
  await page.getByRole("button", { name: "Hoy", exact: true }).tap();
  await expect(firstDay(page)).toHaveText("15");
  await expect(today).toBeInViewport({ ratio: 1 });
  const before = await top();
  await drag(page, 10, 200);
  await expect.poll(top).toBeLessThan(before - 100);
  await expect(firstDay(page)).toHaveText("15");
  await expect(page.locator(".popover")).toHaveCount(0);
});

test("a day's date opens that day with its hours, and «Semana» comes back to its week", async ({
  page,
}) => {
  await openWeek(page);
  await page.getByTitle("Siguiente").tap();
  await list(page).locator(".wl-date").nth(3).tap();
  await expect(list(page)).toHaveCount(0);
  await expect(page.locator(".day-head").filter({ hasText: "25" })).toBeInViewport();
  await page.locator(".view-picker > button").tap();
  await page.getByRole("menuitemradio", { name: /^Semana/ }).tap();
  await expect(firstDay(page)).toHaveText("22");
});

test("a finger that rests opens the menu: of an event, to choose several; of a day, to make one there", async ({
  page,
}) => {
  await openWeek(page);
  await hold(page, ev(page, "Dentista"));
  await page.locator(".ctx").getByRole("menuitem", { name: "Seleccionar" }).tap();
  await ev(page, "Comida").tap();
  await expect(page.locator(".selbar")).toContainText("2 seleccionados");
  await page.locator(".selbar").getByRole("button", { name: "Eliminar" }).tap();
  await expect(ev(page, "Dentista")).toHaveCount(0);
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).tap();
  await expect(ev(page, "Dentista")).toHaveCount(1);
  await expect(ev(page, "Comida")).toHaveCount(1);

  await hold(page, list(page).locator(".wl-day").nth(4));
  await page.locator(".ctx").getByRole("menuitem", { name: "Nuevo evento aquí" }).tap();
  // With no title yet, only its place and its hours.
  const draft = page.locator(".wl-ev.draft");
  await expect(draft.locator(".wl-title")).toHaveText("");
  await expect(draft).toContainText("09:00–10:00");
  await page.locator(".popover .title-input").fill("Compra");
  await page.keyboard.press("Enter");
  await expect(rows(list(page).locator(".wl-day").nth(4))).toContainText("Compra");
  await page.locator(".popover").getByTitle("Cerrar").tap();
  // The «+» makes it today, in sight.
  await page.locator(".fab").tap();
  await expect(page.locator(".wl-day.today .wl-ev.draft")).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(page.locator(".wl-ev.draft")).toHaveCount(0);
  expect((await stored(page)).find((e) => e[0] === "Compra")?.[1]).toBe("2025-09-19T07:00");
});

test("a task's box marks it done with a finger, and Undo takes it back", async ({ page }) => {
  await openWeek(page, [
    { title: "Informe", day: "2025-09-17", from: "10:00", to: "11:00", extra: { isTask: true } },
  ]);
  const b = await box(ev(page, "Informe").locator(".ev-check"));
  // Beside the box, not on it: a finger is not that exact.
  await page.touchscreen.tap(b.x + b.width + 8, b.y - 8);
  await expect(ev(page, "Informe")).toHaveClass(/done/);
  await expect(page.locator(".popover")).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(ev(page, "Informe")).not.toHaveClass(/done/);
  // A finger that rests on it opens the event's menu and marks nothing.
  await hold(page, ev(page, "Informe").locator(".ev-check"));
  await expect(page.locator(".ctx").getByRole("menuitem", { name: "Seleccionar" })).toBeVisible();
  await expect(ev(page, "Informe")).not.toHaveClass(/done/);
});

test("turned sideways it is the seven columns of the same week, and back the list", async ({
  page,
}) => {
  await openWeek(page);
  await page.getByTitle("Siguiente").tap();
  await expect(firstDay(page)).toHaveText("22");
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(list(page)).toHaveCount(0);
  await expect(page.locator(".day-head").filter({ hasText: "22" })).toBeInViewport();
  await expect(page.locator(".day-head").filter({ hasText: "28" })).toBeInViewport();
  // Moved on by the wheel, which asks for no day: the list opens on the week that was on screen.
  await page.mouse.move(400, 250);
  await page.keyboard.down("Shift");
  await page.mouse.wheel(0, 1500);
  await page.keyboard.up("Shift");
  await expect(page.locator(".day-head").filter({ hasText: "28" })).not.toBeInViewport();
  const shown = () =>
    page.evaluate(() => {
      const grid = document.querySelector(".cols-viewport")?.getBoundingClientRect();
      const col = [...document.querySelectorAll<HTMLElement>(".col[data-day]")].find(
        (c) => c.getBoundingClientRect().left >= (grid?.left ?? 0) - 1,
      );
      return Number(col?.dataset.day);
    });
  let first = await shown();
  await expect(async () => {
    const was = first;
    await page.waitForTimeout(200);
    first = await shown();
    expect(first).toBe(was);
  }).toPass();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(list(page).locator(`[data-day="${first}"]`)).toHaveCount(1);
  // Narrowed while on the month, with the sidebar having left room for few days: the week still goes by sevens.
  await page.setViewportSize({ width: 700, height: 390 });
  await page.keyboard.press("t");
  await page.keyboard.press("[");
  await expect(page.locator(".sidebar")).toBeVisible();
  await expect
    .poll(() => page.locator(".grid").evaluate((e) => e.style.getPropertyValue("--n")))
    .not.toBe("7");
  await page.keyboard.press("m");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".app.compact")).toBeVisible();
  await page.keyboard.press("w");
  await expect(firstDay(page)).toHaveText("15");
  await page.getByTitle("Siguiente").tap();
  await expect(firstDay(page)).toHaveText("22");
  // Closed and opened again, the phone keeps the week.
  await page.reload();
  await expect(list(page)).toBeVisible();
  await expect(page.locator(".wl-day.today")).toBeInViewport();
});

test("with a keyboard at hand, the arrows go over the events, Enter opens and Esc comes back", async ({
  page,
}) => {
  await openWeek(page);
  await ev(page, "Reunión").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(":focus")).toContainText("Viaje");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(":focus")).toContainText("Dentista");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(":focus")).toContainText("Comida");
  await page.keyboard.press("ArrowUp");
  await expect(page.locator(":focus")).toContainText("Dentista");
  await page.keyboard.press("Enter");
  await expect(page.locator(".popover")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".popover")).toHaveCount(0);
  await expect(page.locator(":focus")).toContainText("Dentista");
  // Past the last event of the week, the next one that has any.
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(":focus")).toContainText("Cine");
  await expect(page.locator(":focus")).toBeInViewport({ ratio: 1 });
  // All of them are one stop of Tab: the next is a day's date.
  await page.keyboard.press("Tab");
  await expect(page.locator(".wl-ev:focus")).toHaveCount(0);
  await page.keyboard.press("Shift+Tab");
  await expect(page.locator(":focus")).toContainText("Cine");
});

/** Classes one after another on a day: more than a screen of them. */
const longDay = (day: string): Ev[] =>
  Array.from({ length: 14 }, (_, i) => ({
    title: `Clase ${i + 1}`,
    day,
    from: `${String(6 + i).padStart(2, "0")}:00`,
    to: `${String(7 + i).padStart(2, "0")}:00`,
  }));

test("on a long day its date stays in sight, and an event of several days opens where it was tapped", async ({
  page,
}) => {
  await openWeek(page, [...WEEK, ...longDay("2025-09-17")]);
  await list(page).evaluate((e) => e.scrollTo(0, 0));
  await ev(page, "Clase 12").evaluate((e) => e.scrollIntoView({ block: "center" }));
  await expect(page.locator(".wl-day.today .wl-num")).toBeInViewport({ ratio: 1 });
  // «Viaje» is also in Tuesday and Wednesday, far above.
  const thursday = list(page).locator(".wl-day").nth(3);
  await thursday.evaluate((e) => e.scrollIntoView({ block: "start" }));
  const trip = rows(thursday).first();
  await expect(trip).toContainText("Viaje");
  await trip.tap();
  await expect(page.locator(".popover .title-input")).toHaveValue("Viaje");
  await expect
    .poll(async () => (await box(trip)).bottom <= (await box(page.locator(".popover"))).y)
    .toBe(true);
  await expect(trip).toBeInViewport({ ratio: 1 });
});

test("with the sheet open, a tap on a date opens that day and not the one that would slide under the finger", async ({
  page,
}) => {
  await openWeek(page, [...WEEK, ...longDay("2025-09-19")]);
  await ev(page, "Cine").evaluate((e) => e.scrollIntoView());
  await ev(page, "Cine").tap();
  await expect(page.locator(".popover")).toBeVisible();
  const b = await box(list(page).locator(".wl-date").nth(5));
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  await expect(list(page)).toHaveCount(0);
  await expect(page.locator(".day-head").filter({ hasText: "20" })).toBeInViewport();
});

test("the phone's keyboard makes the app shorter, and the open event is still seen over the sheet", async ({
  page,
}) => {
  await openWeek(page, [...WEEK, ...longDay("2025-09-19")]);
  await ev(page, "Clase 9").evaluate((e) => e.scrollIntoView({ block: "end" }));
  await ev(page, "Clase 9").tap();
  await expect(page.locator(".popover")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 500 });
  await expect
    .poll(async () => {
      const row = await box(ev(page, "Clase 9"));
      return (
        row.y >= (await box(list(page))).y && row.bottom <= (await box(page.locator(".popover"))).y
      );
    })
    .toBe(true);
});

test("events that come after the first paint leave today in sight, unless the list was moved by hand", async ({
  page,
}) => {
  await openWeek(page, []);
  const add = (events: Ev[]) =>
    page.evaluate((events) => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
      const app = (window as any).__app;
      for (const e of events)
        app.getState().addEvent({
          title: e.title,
          when: {
            kind: "timed",
            start: Date.parse(`${e.day}T${e.from}:00+02:00`),
            end: Date.parse(`${e.day}T${e.to}:00+02:00`),
            tz: "Europe/Madrid",
          },
          calendarId: "health",
        });
      // As those that arrive: none is open.
      app.getState().set({ popoverId: null, selectedId: null, selectedIds: [], newEventId: null });
    }, events);
  await add(longDay("2025-09-15"));
  await expect(rows(list(page))).toHaveCount(14);
  await expect(page.locator(".wl-day.today")).toBeInViewport({ ratio: 1 });
  await drag(page, 0, 300);
  const top = () => list(page).evaluate((e) => e.scrollTop);
  let was = -1;
  await expect(async () => {
    const now = await top();
    const still = now === was;
    was = now;
    expect(still).toBe(true);
  }).toPass();
  await add([{ title: "Otra", day: "2025-09-21", from: "10:00", to: "11:00" }]);
  await expect(ev(page, "Otra")).toHaveCount(1);
  expect(await top()).toBe(was);
});

test("a second finger, or the system taking the touch, leaves the list in its place and its week", async ({
  page,
}) => {
  await openWeek(page);
  const cdp = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel", xs: number[]) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: xs.map((x, id) => ({ x, y: 400 + 60 * id, id })),
    });
  const still = async () => {
    await expect
      .poll(() =>
        list(page)
          .locator(".wl-day")
          .first()
          .evaluate((e) => e.getBoundingClientRect().x),
      )
      .toBe(0);
    await expect(firstDay(page)).toHaveText("15");
  };
  const swipe = async () => {
    await send("touchStart", [300]);
    for (const x of [280, 250, 220, 190]) await send("touchMove", [x]);
  };
  await swipe();
  expect(
    await list(page)
      .locator(".wl-day")
      .first()
      .evaluate((e) => e.getBoundingClientRect().x),
  ).toBeLessThan(-50);
  await send("touchStart", [190, 240]);
  await still();
  await send("touchCancel", []);
  await swipe();
  await send("touchCancel", []);
  await still();
  // The list still answers.
  await ev(page, "Dentista").tap();
  await expect(page.locator(".popover .title-input")).toHaveValue("Dentista");
});
