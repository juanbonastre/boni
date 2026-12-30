/** What several specs of Boni Calendar share: a calendar with only the events a test gives it, on a phone or a desktop. */
import type { Locator, Page } from "@playwright/test";

export interface Ev {
  title: string;
  /** Civil day, "2025-09-17". */
  day: string;
  /** "10:00", with `to`; without them it lasts whole days, to `end`. */
  from?: string;
  to?: string;
  end?: string;
  extra?: object;
}

/** A phone held upright, its fingers included. */
export const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

/** Wednesday 17 September 2025, 14:29. */
export const NOW = "2025-09-17T14:29";

/** Opens the invented calendar (`?sample`, only in a build for the tests) with these events and no other. */
export async function open(
  page: Page,
  events: Ev[] = [],
  { now = NOW, settings = {} }: { now?: string; settings?: object } = {},
) {
  await page.addInitScript((s) => {
    if (!localStorage.getItem("boni-calendar:settings"))
      localStorage.setItem("boni-calendar:settings", JSON.stringify(s));
  }, settings);
  await page.goto(`/?sample&now=${now}&tz=Europe/Madrid`);
  await page.locator(".grid-head").waitFor();
  await page.evaluate((events) => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    const app = (window as any).__app;
    const s = app.getState();
    for (const c of s.data.calendars) if (c.visible !== (c.id === "health")) s.toggleCalendar(c.id);
    const own = s.data.events.filter((e: { calendarId: string }) => e.calendarId === "health");
    if (own.length) s.removeEvents(own.map((e: { id: string }) => e.id));
    const civil = (d: string) => Date.parse(`${d}T00:00Z`) / 86_400_000;
    for (const e of events) {
      const when = e.from
        ? {
            kind: "timed",
            start: Date.parse(`${e.day}T${e.from}:00+02:00`),
            end: Date.parse(`${e.end ?? e.day}T${e.to}:00+02:00`),
            tz: "Europe/Madrid",
          }
        : { kind: "allday", startDay: civil(e.day), endDay: civil(e.end ?? e.day) };
      app.getState().addEvent({ title: e.title, when, calendarId: "health", ...e.extra });
    }
    app.setState({ newEventId: null, toast: null });
    app.getState().clearSelection();
  }, events);
}

/** Signs in on the screen there is while nobody is in (A-64), and waits for the calendar to take its place. */
export async function signIn(page: Page, url: string, user: string, password: string) {
  const inputs = page.locator(".sign-in .server-form input");
  await inputs.nth(0).fill(url);
  await inputs.nth(1).fill(user);
  await inputs.nth(2).fill(password);
  await page.locator(".sign-in").getByRole("button", { name: "Conectar" }).click();
  await page.locator(".sign-in").waitFor({ state: "detached" });
}

/** Settings, where it says how the server is («Datos»: on a phone, a tab). */
export async function openData(page: Page) {
  await page.keyboard.press("Control+,");
  await page.locator(".modal").waitFor();
  const tab = page.getByRole("tab", { name: "Datos" });
  if (await tab.isVisible()) await tab.click();
}

/** An event painted in the grid, in the all-day row, in the month or in the phone's week. */
export const ev = (page: Page, title: string): Locator =>
  page
    .locator(".ev:visible, .bar:visible, .mchip:visible, .wl-ev:visible")
    .filter({ hasText: title });

/** The title and the instants (or civil days) of every event of the test's calendar. */
export const stored = (page: Page) =>
  page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    const s = (window as any).__app.getState();
    const day = (d: number) => new Date(d * 86_400_000).toISOString().slice(0, 10);
    return s.data.events
      .filter((e: { calendarId: string }) => e.calendarId === "health")
      .map((e: { title: string; when: Record<string, number | string> }) =>
        e.when.kind === "timed"
          ? [
              e.title,
              new Date(e.when.start).toISOString().slice(0, 16),
              new Date(e.when.end).toISOString().slice(0, 16),
            ]
          : [e.title, day(e.when.startDay as number), day(e.when.endDay as number)],
      ) as [string, string, string][];
  });

/** Contrast between an element's text and what is painted behind it (WCAG), its own opacity counted. */
export const contrast = (el: Locator) =>
  el.evaluate((node) => {
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    if (!canvas) throw new Error("no canvas");
    const paint = (color: string, alpha = 1) => {
      canvas.globalAlpha = alpha;
      canvas.fillStyle = color;
      canvas.fillRect(0, 0, 1, 1);
      return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3) as number[];
    };
    const chain: Element[] = [];
    for (let e: Element | null = node; e; e = e.parentElement) chain.unshift(e);
    paint("#fff");
    let behind: number[] = [];
    let alpha = 1;
    for (const e of chain) {
      const s = getComputedStyle(e);
      alpha *= Number(s.opacity);
      behind = paint(s.backgroundColor, alpha);
    }
    const text = paint(getComputedStyle(node).color, alpha);
    const light = (rgb: number[]) => {
      const [r = 0, g = 0, b = 0] = rgb.map((v) => {
        const x = v / 255;
        return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [a, b] = [light(text), light(behind)];
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
