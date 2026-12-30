import { expect, type Page, test } from "@playwright/test";

/**
 * The time grid shows what it is asked for: the hours of the event that is opened or changed (problem 38), and the
 * second zone's hours on the lines of the first's, with the offsets of the days in view (problem 62).
 */
const NOW = "2025-09-17T14:29"; // a Wednesday: the week shown is Mon 15 to Sun 21, from 07:00

interface App {
  addEvent: (e: object) => string;
  goTo: (day: number, animate?: boolean) => void;
  setSettings: (p: object) => void;
  updateEvent: (id: string, patch: object) => void;
  getEvent: (id: string) => { when: { start: number; end: number; tz: string } } | null;
  set: (p: object) => void;
}

/** Runs `fn` with the app's store in the page. */
const app = <T, A = undefined>(page: Page, fn: (s: App, arg: A) => T, arg?: A): Promise<T> =>
  page.evaluate(
    ([src, a]) => {
      const store = (window as unknown as { __app: { getState: () => App } }).__app;
      return new Function("s", "a", `return (${src})(s, a)`)(store.getState(), a) as T;
    },
    [fn.toString(), arg] as const,
  );

async function open(page: Page) {
  await page.addInitScript(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test double of the desktop shell
    const w = window as any;
    w.boniNotify = {
      schedule: () => {},
      onOpen: (cb: (id: string) => void) => {
        w.__openNotice = cb;
      },
    };
  });
  await page.goto(`/?sample&now=${NOW}&tz=Europe/Madrid`);
  await page.waitForSelector(".ev");
}

/** An hour's event, with a title, on a day of September 2025 (Madrid is at UTC+2 then). */
async function add(page: Page, title: string, day: number, hour: number): Promise<string> {
  const start = Date.UTC(2025, 8, day, hour - 2);
  const id = await app(
    page,
    (s, a) => {
      const id = s.addEvent({
        title: a.title,
        when: { kind: "timed", start: a.start, end: a.start + 3_600_000, tz: "Europe/Madrid" },
      });
      s.set({ newEventId: null, popoverId: null, selectedId: null, selectedIds: [] });
      return id;
    },
    { title, start },
  );
  return id;
}

/** How far the grid is scrolled, once it is still. */
async function restingScroll(page: Page): Promise<number> {
  const read = () =>
    page.evaluate(() => {
      const strip = document.querySelector<HTMLElement>(".cols-strip");
      return 0 - Number(/px, (-?[\d.]+)px/.exec(strip?.style.transform ?? "")?.[1] ?? 0);
    });
  let last = Number.NaN;
  await expect
    .poll(
      async () => {
        const now = await read();
        const still = now === last;
        last = now;
        return still;
      },
      { intervals: [150] },
    )
    .toBe(true);
  return last;
}

/** The whole block of an event lies inside the grid's body, and its detail shows. */
async function expectShown(page: Page, id: string) {
  await expect
    .poll(async () => {
      const body = await page.locator(".cols-viewport").boundingBox();
      const ev = await page.locator(`.ev[data-id="${id}"]`).first().boundingBox();
      if (!body || !ev) return "not drawn";
      const inside =
        ev.y >= body.y - 1 &&
        ev.y + ev.height <= body.y + body.height + 1 &&
        ev.x >= body.x - 1 &&
        ev.x + ev.width <= body.x + body.width + 1;
      return inside ? "in view" : "out of view";
    })
    .toBe("in view");
  await expect(page.locator(".popover")).not.toHaveClass(/is-hidden/);
}

async function search(page: Page, title: string) {
  await page.keyboard.press("n");
  await page.locator(".palette-input").fill(title);
  await page.locator(".palette-item", { hasText: `${title} ·` }).click();
  await expect(page.locator(".popover .title-input")).toHaveValue(title);
}

test("the search and a notice bring the grid to the event's hour, and leave it still when it is in view", async ({
  page,
}) => {
  await open(page);
  const late = await add(page, "Ronda de noche", 18, 22);
  const early = await add(page, "Salida al alba", 25, 4);
  const noon = await add(page, "Repaso corto", 18, 12);

  const start = await restingScroll(page);
  await search(page, "Repaso corto");
  await expectShown(page, noon);
  expect(await restingScroll(page)).toBe(start);
  await page.keyboard.press("Escape");

  await search(page, "Ronda de noche");
  await expectShown(page, late);
  await page.screenshot({ path: "e2e/screenshots/in-view-search.png" });
  await page.keyboard.press("Escape");

  // Another week and the small hours, from a notice.
  await page.evaluate((id) => {
    (window as unknown as { __openNotice: (id: string) => void }).__openNotice(id);
  }, early);
  await expectShown(page, early);
  await expect(page.locator(".popover .title-input")).toHaveValue("Salida al alba");
});

test("the grid follows the open event to its new hour and day; scrolled away by hand, it stays away", async ({
  page,
}) => {
  await open(page);
  const id = await add(page, "Revisión de actas", 18, 17);
  await page.locator(`.ev[data-id="${id}"]`).click();
  await expectShown(page, id);
  const before = await restingScroll(page);

  // A change that keeps it in view moves nothing.
  const start = page.locator(".popover .time-input").first();
  await start.fill("16:00");
  await start.press("Enter");
  await expect(start).toHaveValue("16:00");
  expect(await restingScroll(page)).toBe(before);

  await start.fill("23:00");
  await start.press("Enter");
  await expectShown(page, id);
  await page.screenshot({ path: "e2e/screenshots/in-view-follow.png" });

  // The same hour the week after.
  await page.locator(".popover .date-native").first().fill("2025-09-25");
  await expectShown(page, id);

  // Away by hand: the detail hides with its event and the grid does not come back.
  const body = await page.locator(".cols-viewport").boundingBox();
  if (!body) throw new Error("no grid");
  await page.mouse.move(body.x + 40, body.y + 200);
  await page.mouse.wheel(0, -3000);
  await expect(page.locator(".popover")).toHaveClass(/is-hidden/);
  expect(await restingScroll(page)).toBe(0);

  // Esc closes the detail and undoing the changes does not move the grid either.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect(page.locator(".popover")).toHaveCount(0);
  expect(await restingScroll(page)).toBe(0);
});

test("dragging an event partly out of view leaves the grid where the person has it", async ({
  page,
}) => {
  await open(page);
  const id = await add(page, "Turno largo", 21, 17);
  await app(page, (s) => s.set({ detailMode: "panel" }));
  await page.locator(`.ev[data-id="${id}"]`).click();
  const before = await restingScroll(page);
  const ev = await page.locator(`.ev[data-id="${id}"]`).boundingBox();
  const body = await page.locator(".cols-viewport").boundingBox();
  if (!ev || !body) throw new Error("no event");
  // Taken by its last minutes and dropped with its start above the first hour shown.
  const x = ev.x + ev.width / 2;
  const y = ev.y + ev.height - 12;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 60, { steps: 4 });
  await page.mouse.move(x, body.y + 34, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(async () => (await page.locator(`.ev[data-id="${id}"]`).boundingBox())?.y ?? 9999)
    .toBeLessThan(body.y);
  expect(await restingScroll(page)).toBe(before);
});

test("on a phone the search brings a late event into the grid", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const id = await add(page, "Ronda de noche", 18, 22);
  await search(page, "Ronda de noche");
  await expectShown(page, id);
});

/** The labels of both gutters, by the height at which they are drawn, and the zones' names. */
const hours = (page: Page) =>
  page.evaluate(() => {
    const read = (g: Element | undefined) =>
      [...(g?.querySelectorAll(".hour-label") ?? [])].map((l) => ({
        text: l.textContent ?? "",
        y: l.getBoundingClientRect().top,
      }));
    const [a, b] = document.querySelectorAll(".gutter");
    return {
      first: read(a),
      second: read(b),
      zones: [...document.querySelectorAll(".tz-label")].map((z) => z.textContent),
    };
  });

/** What the second gutter says on the line of `hour` in the first. */
async function beside(page: Page, hour: string): Promise<string | undefined> {
  const h = await hours(page);
  const y = h.first.find((l) => l.text === hour)?.y ?? Number.NaN;
  return h.second.find((l) => Math.abs(l.y - y) < 0.5)?.text;
}

test("a second zone added to a scrolled and zoomed grid is on the first's lines from its first frame", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page);
  const body = await page.locator(".cols-viewport").boundingBox();
  if (!body) throw new Error("no grid");
  await page.mouse.move(body.x + 300, body.y + 300);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -200);
  await page.keyboard.up("Control");
  await page.mouse.wheel(0, -120);
  await restingScroll(page);

  const gaps = await page.evaluate(async () => {
    const store = (window as unknown as { __app: { getState: () => App } }).__app;
    store.getState().setSettings({ secondTz: "America/New_York" });
    await new Promise((r) => requestAnimationFrame(r));
    const tops = (g: Element | undefined) =>
      [...(g?.querySelectorAll(".hour-label") ?? [])].map((l) => l.getBoundingClientRect().top);
    const [a, b] = document.querySelectorAll(".gutter");
    const first = tops(a);
    return tops(b).map((y, i) => Math.abs(y - (first[i] ?? Number.NaN)));
  });
  expect(gaps).toHaveLength(23);
  expect(Math.max(...gaps)).toBeLessThan(0.5);
  expect(await beside(page, "09:00")).toBe("03:00");
  await page.screenshot({ path: "e2e/screenshots/in-view-second-zone.png" });

  // The same after a reload, and in English with twelve hours.
  await page.reload();
  await page.waitForSelector(".ev");
  await expect.poll(() => beside(page, "09:00")).toBe("03:00");
  await app(page, (s) => s.setSettings({ locale: "en", h24: false }));
  await expect.poll(async () => (await hours(page)).first[8]?.text).toMatch(/^9.*AM$/i);
  const h = await hours(page);
  expect(h.second[8]?.text).toMatch(/^3.*AM$/i);
});

test("the zones' offsets are those of the days in view, also between two changes of hour", async ({
  page,
}) => {
  await open(page);
  await app(page, (s) => s.setSettings({ secondTz: "America/New_York" }));
  await expect.poll(async () => (await hours(page)).zones).toEqual(["GMT+2", "GMT-4"]);
  expect(await beside(page, "09:00")).toBe("03:00");

  const goTo = (month: number, day: number) =>
    app(page, (s, d) => s.goTo(d, false), Date.UTC(2025, month - 1, day) / 86_400_000);
  // Madrid changed on 26 October 2025, New York on 2 November.
  await goTo(10, 28);
  await expect.poll(async () => (await hours(page)).zones).toEqual(["GMT+1", "GMT-4"]);
  expect(await beside(page, "09:00")).toBe("04:00");
  await goTo(11, 5);
  await expect.poll(async () => (await hours(page)).zones).toEqual(["GMT+1", "GMT-5"]);
  expect(await beside(page, "09:00")).toBe("03:00");
});
