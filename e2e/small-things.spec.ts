/**
 * The small problems of the test campaign in the calendar (task 224), on a computer: each test's name says the number
 * of its problem. Those of a phone: small-things-phone.spec.ts.
 */
import { expect, type Page, test } from "@playwright/test";
import { type Ev, ev, open, stored } from "./calendar-page.ts";

const DAY = "2025-09-17";
const MEETING: Ev = { title: "Reunión", day: DAY, from: "10:00", to: "11:00" };
const detail = (page: Page) => page.locator(".detail");
const toast = (page: Page) => page.locator(".toast");
const settings = (page: Page) => page.keyboard.press("Control+,");
/** Spaces that keep a date or an hour in one line, read as spaces. */
const text = async (page: Page, css: string) =>
  (await page.locator(css).allInnerTexts()).map((s) => s.replace(/\s+/g, " ").trim());
/** What the app keeps: events that do not fit through `open`, or how many steps «Deshacer» has. */
const app = <T>(page: Page, read: string) =>
  page.evaluate(
    (read) =>
      new Function("s", `return ${read}`)(
        // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
        (window as any).__app.getState(),
      ),
    read,
  ) as Promise<T>;
/** A proposal of Boni's inbox, as the server sends one. */
const propose = (page: Page, title: string) =>
  page.evaluate((title) => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    const a = (window as any).__app;
    const { data } = a.getState();
    const like = data.events.find((e: { calendarId: string }) => e.calendarId === "health");
    const when = {
      ...like.when,
      start: like.when.start + 7_200_000,
      end: like.when.end + 7_200_000,
    };
    a.setState({
      data: { ...data, events: [...data.events, { ...like, id: "ghost:p1", title, when }] },
    });
  }, title);

const store = (page: Page, call: string) =>
  page.evaluate((call) => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    new Function("s", call)((window as any).__app.getState());
  }, call);

test.describe("the grid", () => {
  test("problem 412 · hundreds of events at once: the first ones and a «+N» that lists the rest", async ({
    page,
  }) => {
    const many = Array.from({ length: 200 }, (_, i) => ({ ...MEETING, title: `Turno ${i + 1}` }));
    await open(page, many);
    const box = page.locator(`.col[data-day] .ev-crowd`);
    await expect(box).toHaveCount(1);
    const shown = await ev(page, "Turno").count();
    await expect(box).toHaveText(`+${200 - shown}`);
    for (const e of await ev(page, "Turno").all())
      expect((await e.boundingBox())?.width).toBeGreaterThan(20);
    await box.click();
    const lines = page.getByRole("menuitem");
    await expect(lines).toHaveCount(200 - shown);
    await lines.last().click();
    await expect(page.locator(".popover .title-input")).toHaveValue("Turno 200");
    // From the keyboard the same: it is a stop, and its list goes with the arrows.
    await page.keyboard.press("Escape");
    await box.focus();
    await page.keyboard.press("Enter");
    await expect(lines.first()).toBeFocused();
    await page.keyboard.press("Escape");
    // Pressing it makes no event under it.
    await box.dblclick();
    expect((await stored(page)).length).toBe(200);
  });

  test("problems 429, 515 and 514 · seven whole days with nothing of the next, and the first hour whole", async ({
    page,
  }) => {
    const next: Ev = {
      title: "Del lunes siguiente",
      day: "2025-09-22",
      from: "10:00",
      to: "11:00",
    };
    for (const width of [1280, 1283, 1286]) {
      await page.setViewportSize({ width, height: 800 });
      await open(page, [next]);
      const over = await page.evaluate(() => {
        const box = document.querySelector(".cols-viewport")?.getBoundingClientRect() as DOMRect;
        const days = [];
        for (let x = box.right - 9; x < box.right; x++)
          days.push(
            document.elementFromPoint(x, box.top + 200)?.closest<HTMLElement>("[data-day]")?.dataset
              .day,
          );
        return [...new Set(days.filter(Boolean))];
      });
      expect(over).toEqual([String(Date.parse("2025-09-21T00:00Z") / 86_400_000)]);
      const top = (await page.locator(".body").boundingBox())?.y ?? 0;
      const hours = page.locator(".gutter").first().locator(".hour-label");
      const first = (await Promise.all((await hours.all()).map((h) => h.boundingBox()))).find(
        (b) => b && b.y + b.height > top,
      );
      expect(first?.y).toBeGreaterThanOrEqual(top);
    }
  });

  test("problem 434 · the current time never lies over an hour's label", async ({ page }) => {
    for (const now of ["2025-09-17T13:56", "2025-09-17T14:05", "2025-09-17T14:29"]) {
      await open(page, [], { now });
      const now1 = await page.locator(".now-label").first().boundingBox();
      for (const h of await page.locator(".gutter").first().locator(".hour-label").all()) {
        // One that it would touch gives it its place.
        if ((await h.evaluate((e) => getComputedStyle(e).opacity)) === "0") continue;
        const b = await h.boundingBox();
        if (b && now1)
          expect(b.y + b.height <= now1.y + 1 || now1.y + now1.height <= b.y + 1).toBe(true);
      }
    }
  });

  test("problem 536 · an event over midnight says its real hours, and that it goes on, on its second day", async ({
    page,
  }) => {
    await open(page, [
      { title: "Guardia", day: DAY, end: "2025-09-18", from: "20:00", to: "06:00" },
    ]);
    await page.locator(".body").hover();
    const parts = ev(page, "Guardia");
    await expect(parts).toHaveCount(2);
    await expect(parts.nth(1)).toContainText("20:00–06:00");
    await expect(parts.nth(1).locator(".goes-on")).toHaveCount(1);
    await expect(parts.nth(0).locator(".goes-on")).toHaveCount(0);
    await page.keyboard.press("m");
    await expect(page.locator(".mchip", { hasText: "Guardia" }).nth(1)).toContainText("–06:00");
  });

  test("problem 418 · dropped where it was, an event leaves nothing to undo", async ({ page }) => {
    await open(page, [MEETING]);
    const before = await app<number>(page, "s.past.length");
    const box = await ev(page, "Reunión").boundingBox();
    if (!box) throw new Error("no event");
    const [x, y] = [box.x + box.width / 2, box.y + 12];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 100, { steps: 6 });
    await page.mouse.move(x, y, { steps: 6 });
    await page.mouse.up();
    expect((await stored(page))[0]?.[1]).toBe(`${DAY}T08:00`);
    expect(await app<number>(page, "s.past.length")).toBe(before);
  });

  test("problems 430 and 431 · the week's number is that of most of its days, in the month and the small month too", async ({
    page,
  }) => {
    await open(page, [], { now: "2026-12-22T10:00", settings: { firstDay: 0, weekNumbers: true } });
    await expect(page.locator(".week-no")).toHaveText("Sem 52");
    await expect(page.locator(".sidebar .mini-week")).toHaveCount(6);
    await page.keyboard.press("m");
    await expect(page.locator(".week-row", { hasText: "Sem 52" })).toContainText("22");
    await expect.poll(() => text(page, ".sidebar .mini-week")).toContain("52");
  });

  test("problems 432 and 433 · a week of summer says GMT+2 in winter, and one of two months says both", async ({
    page,
  }) => {
    await open(page, [], { now: "2026-12-30T10:00" });
    await expect(page.locator(".title")).toHaveText(/Dic(iembre)?\s*2026\s*–\s*Ene(ro)?\s*2027/);
    await expect(page.locator(".tz-label").first()).toHaveText("GMT+1");
    await page.evaluate(() => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
      (window as any).__app.getState().goTo(Date.parse("2027-07-14T00:00Z") / 86_400_000);
    });
    await expect(page.locator(".tz-label").first()).toHaveText("GMT+2");
  });
});

test.describe("the month", () => {
  test("problem 365 · the month of the day asked for, also at its end or its start", async ({
    page,
  }) => {
    await open(page);
    for (const [day, title] of [
      ["2026-05-31", "Mayo"],
      ["2026-06-01", "Junio"],
      ["2026-08-31", "Agosto"],
      ["2026-11-01", "Noviembre"],
    ] as const) {
      await page.keyboard.press("w");
      await page.evaluate((d) => {
        // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
        (window as any).__app.getState().goTo(Date.parse(`${d}T00:00Z`) / 86_400_000);
      }, day);
      await page.keyboard.press("m");
      await expect(page.locator(".title"), day).toContainText(title);
    }
  });

  test("problem 527 · in English the first of each month is written «1 Oct»", async ({ page }) => {
    await open(page, [], { settings: { locale: "en" } });
    await page.keyboard.press("m");
    await expect(page.locator(".mnum", { hasText: "1 Oct" })).toBeVisible();
  });
});

test.describe("the detail", () => {
  test("problems 414 and 516 · the date opens the app's own picker, of mouse and keyboard", async ({
    page,
  }) => {
    await open(page, [MEETING], { settings: { theme: "dark" } });
    await ev(page, "Reunión").click();
    const date = detail(page).locator(".date-btn").first();
    await expect
      .poll(() => text(page, ".detail .date-btn"))
      .toEqual(["Mié 17 sept ’25", "Mié 17 sept ’25"]);
    await date.click();
    const picker = page.getByRole("dialog", { name: "Elegir día" });
    await expect(picker).toBeVisible();
    await expect(picker).toHaveCSS("background-color", "rgb(29, 30, 34)");
    await expect(picker.locator(".mini-day.chosen")).toBeFocused();
    // Tab and Esc: Esc closes only it, and the focus is back on its date.
    await page.keyboard.press("Escape");
    await expect(picker).toBeHidden();
    await expect(detail(page)).toBeVisible();
    await expect(date).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await stored(page))[0]?.[1]).toBe("2025-09-25T08:00");
    await expect(picker).toBeHidden();
  });

  test("problem 417 · undo and redo leave the detail open on its event", async ({ page }) => {
    await open(page, [MEETING]);
    await ev(page, "Reunión").click();
    await detail(page).getByRole("radio", { name: "Tarea" }).check();
    await page.locator(".detail-kind").click();
    await page.keyboard.press("Control+z");
    await expect(detail(page).getByRole("radio", { name: "Evento" })).toBeChecked();
    await page.keyboard.press("Control+Shift+z");
    await expect(detail(page).getByRole("radio", { name: "Tarea" })).toBeChecked();
    await expect(detail(page).locator(".title-input")).toHaveValue("Reunión");
    // Also over what makes it a series, which changes its id.
    await store(page, 's.select(s.data.events.find((e) => e.title === "Reunión").id, true)');
    const repeat = detail(page).getByRole("button", { name: /^Repetir/ });
    await repeat.click();
    await detail(page).getByText("Cada día", { exact: true }).click();
    await expect(ev(page, "Reunión").nth(1)).toBeVisible();
    await page.keyboard.press("Control+z");
    await expect(ev(page, "Reunión")).toHaveCount(1);
    await expect(detail(page)).toBeVisible();
    await page.keyboard.press("Control+Shift+z");
    await expect(ev(page, "Reunión").nth(1)).toBeVisible();
    await expect(detail(page)).toBeVisible();
  });

  test("problems 415 and 416 · «21h» and «3 p. m.» are hours; an impossible one is said", async ({
    page,
  }) => {
    await open(page, [MEETING], { settings: { h24: false } });
    await expect(ev(page, "Reunión")).toContainText(/10\sa\.\sm\./);
    await ev(page, "Reunión").click();
    const from = detail(page).locator(".time-input").first();
    await from.fill("25:61");
    await from.press("Enter");
    await expect(toast(page)).toContainText("«25:61» no es una hora");
    await expect(from).toHaveValue(/^10\sa\.\sm\.$/);
    await from.fill("3 p. m.");
    await from.press("Enter");
    await expect.poll(async () => (await stored(page))[0]?.[1]).toBe(`${DAY}T13:00`);
    await from.fill("21h");
    await from.press("Enter");
    await expect.poll(async () => (await stored(page))[0]?.[1]).toBe(`${DAY}T19:00`);
  });

  test("problems 364, 413 and 517 · one line for each value, and two left edges", async ({
    page,
  }) => {
    await open(page, [MEETING], { settings: { h24: false } });
    await ev(page, "Reunión").click();
    const ro = detail(page).locator(".prop-value.ro");
    await expect(ro).toHaveCount(3);
    for (const v of await ro.all()) {
      const box = await v.boundingBox();
      expect(box?.height).toBeLessThan(24);
      await expect(v).toHaveCSS("text-overflow", "ellipsis");
    }
    // Where each text starts: what names, and what it is worth.
    const lefts = await detail(page).evaluate((root) => {
      const x0 = root.getBoundingClientRect().left;
      const start = (el: Element) => {
        const s = getComputedStyle(el);
        return Math.round(
          el.getBoundingClientRect().left -
            x0 +
            Number.parseFloat(s.paddingLeft) +
            Number.parseFloat(s.borderLeftWidth),
        );
      };
      const all = (css: string) => [...new Set([...root.querySelectorAll(css)].map(start))];
      return {
        names: all(
          ".prop-name, .when-row > :first-child .date-btn, .when-row > .time-input:first-child, .flags .toggle-row",
        ),
        values: all(
          ".prop-value.ro, .prop-value > .field-input, .prop-value > .choice > .choice-btn, .prop-value > .field-limited > .field-input",
        ),
      };
    });
    expect(lefts.names).toHaveLength(1);
    expect(lefts.values).toHaveLength(1);
  });

  test("problem 437 · a task's detail says «Tarea», and its whole «Hecha» line ticks it", async ({
    page,
  }) => {
    await open(page, [{ ...MEETING, extra: { isTask: true } }]);
    await ev(page, "Reunión").click();
    await expect(page.locator(".detail-kind")).toHaveText("Tarea");
    await detail(page).locator(".prop-name", { hasText: "Hecha" }).click();
    await expect(detail(page).getByRole("checkbox", { name: "Hecha" })).toBeChecked();
  });

  test("problem 550 · a link without «https://» is completed, and what is no link is said", async ({
    page,
  }) => {
    await open(page, [MEETING]);
    await page.evaluate(() => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
      (window as any).__app
        .getState()
        .setSchema("health", [{ id: "web", name: "Web", type: "url" }]);
    });
    await ev(page, "Reunión").click();
    const web = detail(page).getByRole("textbox", { name: "Web" });
    await web.fill("ejemplo.com");
    await web.press("Enter");
    await expect(web).toHaveValue("https://ejemplo.com");
    await web.fill("esto no es");
    await web.press("Enter");
    await expect(toast(page)).toContainText("«esto no es» no es un enlace");
    // Nothing typed is lost.
    await expect(web).toHaveValue("esto no es");
  });
});

test.describe("choosing, deleting and undoing", () => {
  test("problems 362 and 420 · a proposal is not chosen with the others, and its menu offers only to open it", async ({
    page,
  }) => {
    await open(page, [MEETING, { ...MEETING, title: "Comida", from: "14:00", to: "15:00" }]);
    await propose(page, "Propuesta de correo");
    await expect(page.locator(".ev.proposal")).toBeVisible();
    await page.keyboard.press("Control+a");
    await expect(page.locator(".selbar-count")).toHaveText("2 seleccionados");
    await page.locator(".ev.proposal").click({ modifiers: ["Control"] });
    await expect(toast(page)).toContainText("no se pueden elegir");
    await expect(page.locator(".selbar-count")).toHaveText("2 seleccionados");
    await page.keyboard.press("Escape");
    await page.locator(".ev.proposal").click({ button: "right" });
    await expect(page.locator(".ctx")).toBeVisible();
    await expect(page.locator(".ctx")).not.toContainText(/Eliminar|Duplicar|Convertir/);
  });

  test("problem 366 · «Convertir en tarea» counts only what it changes", async ({ page }) => {
    await open(page, [
      MEETING,
      { ...MEETING, title: "Comprar", from: "14:00", to: "15:00", extra: { isTask: true } },
    ]);
    await ev(page, "Reunión").click();
    await page.keyboard.press("Escape");
    await ev(page, "Reunión").click({ modifiers: ["Control"] });
    await page.keyboard.press("Control+a");
    await ev(page, "Reunión").click({ button: "right" });
    await expect(page.locator(".ctx")).toContainText("Convertir en tarea (1)");
    await expect(page.locator(".ctx")).toContainText("Eliminar (2)");
  });

  test("problem 419 · deleting a whole series says how many events went, and the question talks of what is chosen", async ({
    page,
  }) => {
    await open(page, [MEETING]);
    await page.evaluate(() => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
      const s = (window as any).__app.getState();
      const id = s.data.events.find((e: { calendarId: string }) => e.calendarId === "health").id;
      s.updateEvent(id, { recurrence: { freq: "daily", interval: 1, count: 30 } });
    });
    await expect(ev(page, "Reunión").nth(1)).toBeVisible();
    await ev(page, "Reunión").first().click();
    await page.keyboard.press("Escape");
    await ev(page, "Reunión")
      .first()
      .click({ modifiers: ["Control"] });
    await ev(page, "Reunión")
      .nth(1)
      .click({ modifiers: ["Control"] });
    await page.keyboard.press("Delete");
    const ask = page.getByRole("dialog");
    await expect(ask).toContainText("elegidos");
    await ask.getByRole("button", { name: "Todos los de sus series" }).click();
    await expect(toast(page)).toContainText("30 eventos eliminados");
    await toast(page).getByRole("button", { name: "Deshacer" }).click();
    await expect(ev(page, "Reunión").nth(1)).toBeVisible();
    // With no end there is no number to say.
    await store(
      page,
      `s.updateEvent(s.data.events.find((e) => e.title === "Reunión").id, {
        recurrence: { freq: "daily", interval: 1 },
      })`,
    );
    await page.keyboard.press("Escape");
    await ev(page, "Reunión").first().click();
    await page.keyboard.press("Delete");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^Todos/ })
      .click();
    await expect(toast(page).locator(".toast-text")).toHaveText("Serie eliminada");
  });

  test("problem 533 · the notice with «Deshacer» lasts as Boni's, and Ctrl+Z still undoes after it", async ({
    page,
  }) => {
    await page.clock.install({ time: new Date("2025-09-17T12:29:00Z") });
    await open(page, [MEETING]);
    await ev(page, "Reunión").click();
    await page.keyboard.press("Delete");
    await expect(toast(page)).toContainText("Evento eliminado");
    await page.mouse.move(5, 5);
    await page.clock.runFor(5500);
    await expect(toast(page)).toBeVisible();
    await page.clock.runFor(1000);
    await expect(toast(page)).toBeHidden();
    await page.keyboard.press("Control+z");
    await expect(ev(page, "Reunión")).toBeVisible();
  });
});

test.describe("repeating", () => {
  test("problems 428, 518 and 527 · an end before the event is refused, and one is «1 semana» and «1 week»", async ({
    page,
  }) => {
    await open(page, [MEETING]);
    await ev(page, "Reunión").click();
    const custom = async (name: string) => {
      await detail(page)
        .locator(".prop-row", { hasText: /Repetir|Repeat/ })
        .locator(".choice-btn")
        .click();
      await page.getByText(name).click();
      return page.getByRole("dialog", { name: /Repetición|recurrence/ });
    };
    const box = await custom("Personalizado…");
    await box.locator(".select").selectOption("weekly");
    await expect(box.locator(".select option:checked")).toHaveText("semana");
    await box.locator(".num").first().fill("2");
    await expect(box.locator(".select option:checked")).toHaveText("semanas");
    // «Termina» is on the line of its first choice.
    const y = async (css: string) => {
      const b = await box.locator(css).first().boundingBox();
      return b ? b.y + b.height / 2 : 0;
    };
    expect(Math.abs((await y(".rec-name")) - (await y(".rec-ends label")))).toBeLessThan(3);
    await box.getByRole("radio", { name: "El día" }).check();
    await box.locator(".date-btn").click();
    // No day before the event can be picked.
    const picker = page.getByRole("dialog", { name: "Elegir día" });
    while (!(await picker.locator(".mini-title").innerText()).startsWith("Septiembre"))
      await picker.getByTitle("Mes anterior").click();
    await expect(
      picker.locator(`[data-date="${Date.parse("2025-09-16T00:00Z") / 86_400_000}"]`),
    ).toBeDisabled();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.evaluate(() => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
      (window as any).__app.getState().setSettings({ locale: "en" });
    });
    const en = await custom("Custom…");
    await expect(en.locator(".select option:checked")).toHaveText("week");
    await expect(en.getByTitle("Close")).toBeVisible();
  });
});

test.describe("the sidebar and the keyboard", () => {
  test("problem 421 · from the sidebar to the grid the small month is one stop, and its days go with the arrows", async ({
    page,
  }) => {
    await open(page, [MEETING]);
    const today = page.locator(
      `.sidebar [data-date="${Date.parse(`${DAY}T00:00Z`) / 86_400_000}"]`,
    );
    await expect(page.locator('.sidebar .mini-day[tabindex="0"]')).toHaveCount(1);
    await today.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowDown");
    const on = page.locator(
      `.sidebar [data-date="${Date.parse("2025-09-25T00:00Z") / 86_400_000}"]`,
    );
    await expect(on).toBeFocused();
    await page.keyboard.press("PageDown");
    await expect(page.locator(".sidebar .mini-title")).toHaveText("Octubre 2025");
    await page.keyboard.press("Tab");
    await expect(page.locator(".sidebar .mini-day:focus")).toHaveCount(0);
  });

  test("problems 435 and 479 · the sidebar folds by itself in a narrow window, and its buttons say what they do", async ({
    page,
  }) => {
    await open(page);
    await expect(page.locator(".sidebar").getByTitle("Mes anterior")).toBeVisible();
    await expect(page.locator(".sidebar").getByTitle("Mes siguiente")).toBeVisible();
    await expect(page.locator(".sidebar").getByTitle(/hoy/i).first()).toBeVisible();
    await page.setViewportSize({ width: 800, height: 700 });
    await expect(page.locator(".sidebar")).toBeHidden();
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.locator(".sidebar")).toBeVisible();
  });

  test("problem 478 · one left edge for the sidebar's titles and rows", async ({ page }) => {
    await open(page);
    const lefts = await page.locator(".sidebar").evaluate((root) => {
      const x0 = root.getBoundingClientRect().left;
      const text = (css: string) => {
        const el = root.querySelector(css) as Element;
        return Math.round(
          el.getBoundingClientRect().left +
            Number.parseFloat(getComputedStyle(el).paddingLeft) -
            x0,
        );
      };
      return [".mini-title", ".account-head", ".cal-row .swatch", ".foot-btn", ".add-account"].map(
        text,
      );
    });
    expect(new Set(lefts).size).toBe(1);
  });

  test("problem 491 · quick create is the same box as Boni's search", async ({ page }) => {
    await open(page);
    await page.keyboard.press("Control+k");
    await expect(page.locator(".palette-box svg")).toBeVisible();
    await expect(page.locator(".palette")).toHaveCSS("border-radius", "12px");
    expect((await page.locator(".palette-box").boundingBox())?.height).toBe(48);
    await expect(page.locator(".palette-input")).toHaveCSS("font-size", "16px");
    // Problem 535: a day of another year says it.
    await page.keyboard.type("cena 5 ene 21-22");
    await expect
      .poll(() => text(page, ".palette-preview"))
      .toEqual([expect.stringMatching(/21:00–22:00.*Lun 5 ene 2026/)]);
  });
});

test.describe("Settings", () => {
  test("problems 422, 423, 471 and 518 · one stop for each choice, Esc closes only the list, and one height and one right edge", async ({
    page,
  }) => {
    await open(page);
    await settings(page);
    const theme = page.getByRole("radio", { name: "Oscuro" });
    await theme.focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("radio", { name: "Claro" })).toBeChecked();
    const boxes = await page
      .locator(".modal .setting-control > :is(.segmented, .select)")
      .evaluateAll((all) =>
        all.map((e) => {
          const r = e.getBoundingClientRect();
          return [Math.round(r.height), Math.round(r.right)].join();
        }),
      );
    expect(boxes.length).toBeGreaterThan(5);
    expect(new Set(boxes).size).toBe(1);
    await page.locator(".reminders-picker .choice-btn").first().click();
    await expect(page.locator(".choice-menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".choice-menu")).toBeHidden();
    await expect(page.getByRole("dialog", { name: "Ajustes" })).toBeVisible();
  });

  test("problems 350, 424 and 473 · «Añadir» says what is missing, and the instructions are one line and a fold", async ({
    page,
  }) => {
    await open(page);
    await page.locator(".add-account").click();
    const form = page.locator(".ext-form");
    await form.getByRole("button", { name: "Añadir", exact: true }).click();
    await expect(form.getByRole("alert")).toHaveText("Falta el nombre");
    await form.locator("input").first().fill("Festivos");
    await form.getByRole("button", { name: "Añadir", exact: true }).click();
    await expect(form.getByRole("alert")).toContainText("Falta la dirección");
    await expect(form.locator("input").nth(1)).toBeFocused();
    for (const p of await page.locator(".section-hint").all())
      expect((await p.boundingBox())?.height).toBeLessThan(20);
    await expect(form.getByText("Dirección secreta en formato iCal")).toBeHidden();
    await form.getByText("Dónde está la dirección").click();
    await expect(form.getByText("Dirección secreta en formato iCal")).toBeVisible();
  });

  test("problem 427 · an external calendar taken away comes back with «Deshacer»", async ({
    page,
  }) => {
    await open(page);
    await page.locator(".add-account").click();
    const form = page.locator(".ext-form");
    await form.locator("input").first().fill("Festivos");
    await form.locator("input").nth(1).fill("https://example.com/ejemplo.ics");
    await form.getByRole("button", { name: "Añadir", exact: true }).click();
    const line = page.locator(".ext-settings .setting", { hasText: "Festivos" });
    await line.getByTitle("Quitar").click();
    await expect(line).toHaveCount(0);
    await expect(toast(page)).toContainText("«Festivos» quitado");
    await toast(page).getByRole("button", { name: "Deshacer" }).click();
    await expect(line).toHaveCount(1);
    expect(await app<string>(page, "s.settings.externals[0].url")).toBe(
      "https://example.com/ejemplo.ics",
    );
  });

  test("problems 426 and 472 · «Propiedades»: colours with a name, fields of one width, and the new one ready to be named", async ({
    page,
  }) => {
    await open(page);
    await page.evaluate(() => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
      (window as any).__app.setState({ schemaCalendarId: "health" });
    });
    const box = page.getByRole("dialog");
    await expect(box.getByRole("button", { name: "Coral" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const widths = await box
      .locator(".setting-control > :is(.select, .field-input)")
      .evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().width)));
    expect(new Set(widths).size).toBe(1);
    await box.getByRole("button", { name: "Añadir propiedad" }).click();
    await expect(box.getByRole("textbox", { name: "Nombre de la propiedad" })).toBeFocused();
    await page.keyboard.type("Sala");
    await box.getByRole("button", { name: "Añadir propiedad" }).click();
    await expect(box.getByRole("textbox", { name: "Nombre de la propiedad" }).last()).toBeFocused();
    await expect(box.getByRole("textbox", { name: "Nombre de la propiedad" }).first()).toHaveValue(
      "Sala",
    );
  });

  test("problem 528 · in English the delete key is «Del», in the menu and in the help", async ({
    page,
  }) => {
    await open(page, [MEETING], { settings: { locale: "en" } });
    await ev(page, "Reunión").click({ button: "right" });
    await expect(page.locator(".ctx kbd", { hasText: "Del" })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.keyboard.press("?");
    await expect(page.locator(".shortcut kbd", { hasText: /^Del$/ })).toBeVisible();
    await expect(page.locator(".shortcuts")).not.toContainText("Supr");
  });
});

test.describe("the light theme", () => {
  test("problems 509 and 513 · light from the first paint, also behind the app and under what is dragged", async ({
    page,
  }) => {
    await open(page, [MEETING], { settings: { theme: "light" } });
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(255, 255, 255)");
    // Before the app's own code runs: only the page and what it loads first.
    await page.route(/\/assets\/.*\.js/, (r) => r.abort());
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.unroute(/\/assets\/.*\.js/);
    await open(page, [MEETING], { settings: { theme: "light" } });
    const box = await ev(page, "Reunión").boundingBox();
    if (!box) throw new Error("no event");
    await page.mouse.move(box.x + 30, box.y + 12);
    await page.mouse.down();
    await page.mouse.move(box.x + 30, box.y + 80, { steps: 5 });
    await expect(page.locator(".ev.dragging")).toHaveCSS("box-shadow", /rgba\(20, 20, 40/);
    await page.mouse.up();
  });
});

test("problem 553 · a setting changed just before reloading is kept", async ({ page }) => {
  await open(page);
  await settings(page);
  await page.getByRole("radio", { name: "Domingo" }).check();
  await page.reload();
  await page.locator(".grid-head").waitFor();
  expect(await app<number>(page, "s.settings.firstDay")).toBe(0);
});
