/**
 * What the days on screen show and how they change (task 218): titles that can be read, a week of its own size, days
 * that never go by uncounted, the light theme's contrast and midnight.
 */
import { expect, type Page, test } from "@playwright/test";
import { contrast, type Ev, ev, open, stored } from "./calendar-page.ts";

const heads = (page: Page) =>
  page.locator(".day-head .dh-num").evaluateAll((els) => {
    const grid = document.querySelector(".cols-viewport")?.getBoundingClientRect();
    return els
      .filter((e) => {
        const r = e.closest(".day-head")?.getBoundingClientRect();
        return !!grid && !!r && r.left > grid.left - 2 && r.right < grid.right + 2;
      })
      .map((e) => e.textContent);
  });
const state = <T>(page: Page, read: string) =>
  page.evaluate(
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    (read) => new Function("s", `return ${read}`)((window as any).__app.getState()),
    read,
  ) as Promise<T>;

test("a bar that began before the days in view has its title in view; hours at once keep every title at hand", async ({
  page,
}) => {
  const at = (title: string): Ev => ({ title, day: "2025-09-17", from: "10:00", to: "12:00" });
  await open(page, [
    { title: "Viaje largo de estudios", day: "2025-09-10", end: "2025-09-24" },
    ...["Matrícula", "Tutoría", "Análisis", "Gestoría", "Reparto", "Ensayo"].map(at),
  ]);
  const grid = await page.locator(".grid").boundingBox();
  const text = await ev(page, "Viaje largo").evaluate((bar) => {
    const range = document.createRange();
    range.selectNodeContents(bar);
    return range.getBoundingClientRect().left;
  });
  expect(text).toBeGreaterThan((grid?.x ?? 0) + 60);
  // Six at the same time: narrow, each one's words go up its own column, and the whole title is its tooltip.
  for (const title of ["Matrícula", "Ensayo"]) {
    await expect(ev(page, title)).toHaveAttribute("title", `${title}\n10:00–12:00`);
    const { seen, whole } = await ev(page, title)
      .locator(".ev-title")
      .evaluate((el) => ({
        seen: Math.max(el.clientHeight, el.clientWidth),
        whole: Math.max(el.scrollHeight, el.scrollWidth),
      }));
    expect(whole - seen).toBeLessThanOrEqual(1);
  }
});

test("every press of an arrow counts, also in the middle of the way, and «Hoy» then another view is today", async ({
  page,
}) => {
  await open(page);
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  await expect.poll(() => heads(page)).toEqual(["20", "21", "22", "23", "24", "25", "26"]);
  await page.keyboard.press("t");
  await page.keyboard.press("d");
  await expect.poll(() => heads(page)).toEqual(["17"]);
  await page.keyboard.press("m");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".title")).toHaveText("Noviembre 2025");
});

test("a number of days that is not whole becomes whole, and stays so after a reload", async ({
  page,
}) => {
  await open(page);
  await page.locator(".view-picker .pill").click();
  await page.locator("#custom-days").fill("3.7");
  await page.keyboard.press("Enter");
  await expect(page.locator(".view-picker .pill")).toHaveText("4 días");
  await expect.poll(() => heads(page)).toHaveLength(4);
  for (const [typed, days] of [
    ["99", 14],
    ["1", 2],
    ["4", 4],
  ] as const) {
    await page.locator(".view-picker .pill").click();
    await page.locator("#custom-days").fill(typed);
    await page.keyboard.press("Enter");
    expect(await state(page, "s.nDays")).toBe(days);
  }
  // What an older version left kept.
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) {
      const v = localStorage.getItem(k) ?? "";
      if (v.includes('"nDays":4')) localStorage.setItem(k, v.replace('"nDays":4', '"nDays":3.7'));
    }
  });
  await page.reload();
  await page.locator(".grid-head").waitFor();
  expect(await state(page, "s.nDays")).toBe(4);
});

test("dragged to the edge of the week, an event goes on to the next one", async ({ page }) => {
  await open(page, [{ title: "Reparto", day: "2025-09-19", from: "10:00", to: "11:00" }]);
  const box = await ev(page, "Reparto").boundingBox();
  const grid = await page.locator(".grid").boundingBox();
  if (!box || !grid) throw new Error("no event");
  await page.mouse.move(box.x + 30, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(grid.x + grid.width - 8, box.y + 10, { steps: 10 });
  await expect
    .poll(() => state<number>(page, "s.drag?.when.start"), { timeout: 10_000 })
    .toBeGreaterThan(Date.parse("2025-09-23T00:00Z"));
  await page.mouse.move(grid.x + grid.width / 2, box.y + 10, { steps: 4 });
  await page.mouse.up();
  const [[, start = ""] = []] = await stored(page);
  expect(start > "2025-09-19T24" && start.endsWith("T08:00")).toBe(true);
  await expect(ev(page, "Reparto")).toBeInViewport();
  await page.keyboard.press("Control+z");
  expect((await stored(page))[0]?.[1]).toBe("2025-09-19T08:00");
});

test("beside the edge of the week, a drag to another hour stays on its day", async ({ page }) => {
  await open(page, [{ title: "Reparto", day: "2025-09-15", from: "10:00", to: "11:00" }]);
  const box = await ev(page, "Reparto").boundingBox();
  if (!box) throw new Error("no event");
  await page.mouse.move(box.x + 8, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 8, box.y + 100, { steps: 10 });
  // Longer than the edge takes to bring the next day.
  await page.waitForTimeout(1200);
  await page.mouse.up();
  const [[, start = ""] = []] = await stored(page);
  expect(start).toMatch(/^2025-09-15T(09|10):/);
  await expect.poll(() => heads(page)).toEqual(["15", "16", "17", "18", "19", "20", "21"]);
});

test("the month: hundreds of whole-day events stay in their week, and a double click on an empty day makes one", async ({
  page,
}) => {
  await open(
    page,
    Array.from({ length: 200 }, (_, i) => ({ title: `Aviso ${i + 1}`, day: "2025-09-10" })),
  );
  await page.keyboard.press("m");
  const cell = page.locator(".mcell", {
    has: page.locator('.mnum[aria-label*="10 de septiembre"]'),
  });
  await expect(cell.locator(".more")).toHaveText(/^\+19\d más$/);
  const row = await cell.boundingBox();
  const bottoms = await page
    .locator(".bar", { hasText: "Aviso" })
    .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().bottom));
  expect(Math.max(...bottoms)).toBeLessThanOrEqual((row?.y ?? 0) + (row?.height ?? 0) + 1);

  const empty = await page
    .locator(".mcell", { has: page.locator('.mnum[aria-label*="24 de septiembre"]') })
    .boundingBox();
  if (!empty) throw new Error("no day");
  await page.mouse.dblclick(empty.x + empty.width / 2, empty.y + empty.height / 2);
  await expect(page.locator(".popover .title-input")).toBeFocused();
  await page.keyboard.type("Entrega");
  await page.keyboard.press("Enter");
  expect(await stored(page)).toContainEqual(["Entrega", "2025-09-24", "2025-09-24"]);
  await page.keyboard.press("Escape");
  // The title, and then the event.
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  expect(await stored(page)).toHaveLength(200);
});

test("in the month Tab goes over the days on screen only", async ({ page }) => {
  await open(page);
  await page.keyboard.press("m");
  await expect(page.locator(".mnum").first()).toBeAttached();
  const out = await page
    .locator('.mnum[tabindex="0"], .mnum:not([tabindex])')
    .evaluateAll((els) => {
      const body = document.querySelector(".month-body")?.getBoundingClientRect();
      return els.filter((e) => {
        const y = e.getBoundingClientRect().top;
        return !body || y < body.top - 1 || y > body.bottom;
      }).length;
    });
  expect(out).toBe(0);
  await expect(page.locator('.mnum[tabindex="0"]')).toHaveCount(42);
});

test("another week leaves the detail and the selection behind, and Supr deletes only what is on screen", async ({
  page,
}) => {
  await open(page, [{ title: "Dentista", day: "2025-09-17", from: "10:00", to: "11:00" }]);
  await ev(page, "Dentista").click();
  await expect(page.locator(".popover")).toBeVisible();
  await page.locator(".topbar").getByTitle("Siguiente").click();
  await expect(page.locator(".popover")).toHaveCount(0);
  await page.keyboard.press("Delete");
  expect(await stored(page)).toHaveLength(1);
  // The wheel leaves it chosen, and out of sight it is not deleted either.
  await page.keyboard.press("t");
  await ev(page, "Dentista").click();
  await page.keyboard.press("Escape");
  await ev(page, "Dentista").click({ modifiers: ["Control"] });
  await page.locator(".grid").hover();
  for (let i = 0; i < 9; i++) await page.mouse.wheel(100, 0);
  await expect.poll(() => heads(page)).toContain("26");
  await page.keyboard.press("Delete");
  expect(await stored(page)).toHaveLength(1);
});

test("the light theme's small texts reach 4.5 to 1, also done and to delete", async ({ page }) => {
  await open(
    page,
    [
      { title: "Clase", day: "2025-09-17", from: "10:00", to: "12:00" },
      {
        title: "Entregado",
        day: "2025-09-18",
        from: "10:00",
        to: "12:00",
        extra: { isTask: true, done: true },
      },
    ],
    { settings: { theme: "light" } },
  );
  expect(await contrast(ev(page, "Clase").locator(".ev-time"))).toBeGreaterThan(4.5);
  expect(await contrast(ev(page, "Entregado").locator(".ev-title"))).toBeGreaterThan(4.5);
  await ev(page, "Clase").click({ button: "right" });
  expect(await contrast(page.locator(".ctx .danger"))).toBeGreaterThan(4.5);
});

for (const [width, sidebar] of [
  [800, false],
  [1024, true],
] as const)
  test(`a ${width} px window with the panel open keeps its buttons whole and shows the days that fit`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 768 });
    await open(page, [{ title: "Vacuna", day: "2025-09-21", from: "10:00", to: "11:00" }]);
    // It folds by itself where it leaves no room (task 224).
    await expect(page.locator(".sidebar")).toBeVisible({ visible: sidebar });
    await expect.poll(() => heads(page)).toHaveLength(7);
    await ev(page, "Vacuna").click();
    await page.locator(".popover").getByTitle("Abrir como panel").click();
    await expect(page.locator(".detail-panel")).toBeVisible();
    const sizes = await page
      .locator(".topbar .icon-btn")
      .evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
    expect(new Set(sizes)).toEqual(new Set([28]));
    // Sunday's event stays in sight among fewer days.
    await expect.poll(async () => (await heads(page)).length).toBeLessThan(7);
    expect(await heads(page)).toContain("21");
    const day = await page.locator(".day-head").first().boundingBox();
    expect(day?.width ?? 0).toBeGreaterThanOrEqual(70);
    // No day of the week is skipped going back and forth, and closed, the week is whole again.
    const seen = new Set(await heads(page));
    for (let i = 0; i < 3 && !seen.has("15"); i++) {
      await page.locator(".topbar").getByTitle("Anterior").click();
      await page.waitForTimeout(500);
      for (const d of await heads(page)) seen.add(d);
    }
    for (const d of ["15", "16", "17", "18", "19", "20", "21"]) expect(seen).toContain(d);
  });

test("at midnight the new day is today in the grid, the month and the small month", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2025-09-17T21:59:30Z") });
  await open(page, [], { now: "2025-09-17T23:59" });
  await page.keyboard.press("m");
  await expect(page.locator(".mini-day.today")).toHaveText("17");
  await page.clock.runFor(90_000);
  await expect(page.locator(".mini-day.today")).toHaveText("18");
  await expect(page.locator(".mcell.today .mnum")).toHaveText("18");
});
