import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { calendarDef } from "../apps/server/src/seed.test-util.ts";
import { openData, PHONE, signIn } from "./calendar-page.ts";
import { mcpOf, seedAccount } from "./server-data.ts";

/**
 * Every event keeps its real moment when the time zone changes (task 239), with a real server: its hours are told in the
 * chosen zone everywhere, what is changed there is kept in the event's own, and nothing is written by looking. An
 * account a test, all invented: «Planes» keeps no zone and «Docencia» keeps each event's.
 */
const NOW = "2025-09-17T14:29";
const PASSWORD = "una contraseña larga de ejemplo";
const ACCOUNTS = [
  "elena",
  "bruno",
  "carla",
  "dario",
  "elsa",
  "fabio",
  "greta",
  "hugo",
  "irene",
  "julia",
] as const;
type Account = (typeof ACCOUNTS)[number];

const note = (title: string, date: string, from: string, to: string, more = "") =>
  `---\ntitle: "${title}"\ndate: "${date}"\nstartTime: "${from}"\nendTime: "${to}"\n${more}---\n`;
const WEEKLY = 'series: "s-mf3k8q1-r2d7w"\nseries_rule: "FREQ=WEEKLY;BYDAY=TH;UNTIL=2025-10-02"\n';
const CITA = "agenda/planes/cita.md";
const NOTES: Record<string, string> = {
  [CITA]: note("Cita en Madrid", "2025-09-17", "11:00", "12:00"),
  "agenda/planes/ensayo-1.md": note("Ensayo", "2025-09-18", "18:00", "19:00", WEEKLY),
  "agenda/planes/ensayo-2.md": note("Ensayo", "2025-09-25", "18:00", "19:00", WEEKLY),
  "agenda/docencia/clase.md": note(
    "Clase a distancia",
    "2025-09-16",
    "20:00",
    "21:00",
    'timezone: "Asia/Tokyo"\n',
  ),
};
const CLASE = "agenda/docencia/clase.md";

let dir: string;
let proc: ChildProcess | null = null;
let url: string;
const ids = new Map<Account, Map<string, string>>();
const mcps = new Map<Account, ReturnType<typeof mcpOf>>();

test.beforeAll(async () => {
  test.setTimeout(180_000);
  dir = mkdtempSync(join(tmpdir(), "boni-e2e-zone-"));
  const planes = calendarDef("planes", "Planes", "agenda/planes");
  const { timezone: _, ...when } = planes.mapping.when;
  const types = [
    {
      key: "docencia",
      name: "Docencia",
      folder: "agenda/docencia/",
      calendar: calendarDef("docencia", "Docencia", "agenda/docencia"),
    },
    {
      key: "planes",
      name: "Planes",
      folder: "agenda/planes/",
      calendar: {
        ...planes,
        columns: planes.columns.filter((c) => c.id !== "timezone"),
        mapping: { ...planes.mapping, when },
      },
    },
  ];
  for (const who of ACCOUNTS) ids.set(who, seedAccount(dir, who, PASSWORD, types, NOTES));
  const port = await new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => resolve(p));
    });
  });
  url = `http://127.0.0.1:${port}`;
  proc = spawn(
    process.execPath,
    ["--disable-warning=ExperimentalWarning", "apps/server/src/main.ts"],
    {
      env: {
        ...process.env,
        BONI_DB: join(dir, "db.sqlite"),
        BONI_PORT: String(port),
        BONI_WRITE: "1",
        BONI_TZ: "Europe/Madrid",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  await new Promise<void>((resolve, reject) => {
    proc?.stdout?.on("data", (d) => String(d).includes("boni-calendar-server on") && resolve());
    proc?.on("exit", (c) => reject(new Error(`server exited ${c}`)));
  });
  for (const who of ACCOUNTS)
    mcps.set(
      who,
      mcpOf(dir, () => url, who),
    );
});

test.afterAll(() => {
  proc?.kill();
  proc = null;
  rmSync(dir, { recursive: true, force: true });
});

async function connect(page: Page, who: Account) {
  await page.goto(`/?now=${NOW}`);
  await signIn(page, url, who, PASSWORD);
  await openData(page);
  await expect(page.locator(".modal")).toContainText("En directo");
  await page.keyboard.press("Escape");
  await expect(ev(page, "Cita en Madrid")).toHaveCount(1);
}

/** Chooses the time zone, as the person does. */
async function goTo(page: Page, zone: string) {
  await page.keyboard.press("Control+,");
  const row = page.locator(".modal .setting", {
    has: page.getByText("Zona horaria", { exact: true }),
  });
  await row.locator("select").selectOption(zone);
  await page.keyboard.press("Escape");
  await expect(page.locator(".modal")).toHaveCount(0);
}

const ev = (page: Page, title: string) =>
  page.locator(".ev:visible, .wl-ev:visible").filter({ hasText: title });
const times = (page: Page) => page.locator(".popover .time-input");
const close = async (page: Page) => {
  await page.locator(".popover").getByTitle("Cerrar").click();
  await expect(page.locator(".popover")).toHaveCount(0);
};
/** An event's day and hours as Boni keeps them, and its zone when it has one. */
const kept = async (who: Account, path: string) => {
  const p = (await mcps.get(who)?.read(ids.get(who)?.get(path) as string))?.properties ?? {};
  const zone = p.Zona ?? p["Zona horaria"];
  return [p.Fecha, p.Inicio, p.Fin, ...(zone ? [zone] : [])];
};
const NY = "America/New_York";
const chip = (page: Page) => page.locator(".popover .tz-chip");
/** Gives the open event another zone: its city is searched, and the first found taken with Enter. */
const choose = async (page: Page, typed: string) => {
  await chip(page).click();
  await page.locator(".zone-menu input").fill(typed);
  await page.keyboard.press("Enter");
  await expect(page.locator(".zone-menu")).toHaveCount(0);
};
/** The rows sent to the server. */
const writes = (page: Page) => {
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/apply")) sent.push(r.postData() ?? "");
  });
  return sent;
};

test("D-74 · an event is told at its real moment in each zone, in the grid and in its detail, and looking writes nothing (task 239)", async ({
  page,
}) => {
  await connect(page, "elena");
  const sent = writes(page);
  await expect(ev(page, "Cita en Madrid")).toContainText("11:00");
  // A zone of its own: 20:00 in Tokyo.
  await expect(ev(page, "Clase a distancia")).toContainText("13:00");
  await expect(ev(page, "Clase a distancia")).toContainText("20:00 en Tokio");
  const top = async () => (await ev(page, "Cita en Madrid").boundingBox())?.y ?? 0;
  const before = await top();

  await goTo(page, "Europe/London");
  await expect(ev(page, "Cita en Madrid")).toContainText("10:00");
  await expect(ev(page, "Clase a distancia")).toContainText("12:00");
  expect(await top()).toBeLessThan(before);
  await ev(page, "Cita en Madrid").click();
  await expect(times(page).first()).toHaveValue("10:00");
  await expect(times(page).last()).toHaveValue("11:00");
  await expect(page.locator(".popover .tz-chip")).toContainText("Londres");
  await close(page);

  // In the month too.
  await page.keyboard.press("m");
  await expect(page.locator(".mchip", { hasText: "Cita en Madrid" })).toContainText("10:00");
  await page.keyboard.press("w");

  await goTo(page, "Asia/Kolkata");
  await expect(ev(page, "Cita en Madrid")).toContainText("14:30");
  // The same after a reload, from the copy the device keeps.
  await page.reload();
  await expect(ev(page, "Cita en Madrid")).toContainText("14:30");
  await goTo(page, "Europe/Madrid");
  await expect(ev(page, "Cita en Madrid")).toContainText("11:00");
  expect(sent).toEqual([]);
  expect(await kept("elena", CITA)).toEqual(["2025-09-17", "11:00", "12:00"]);
});

test("what is changed, moved or made in another zone is kept at the moment it was given (task 239)", async ({
  page,
}) => {
  await connect(page, "bruno");
  await goTo(page, "Europe/London");
  await ev(page, "Cita en Madrid").click();
  await times(page).first().fill("12:00");
  await times(page).first().press("Enter");
  await expect(ev(page, "Cita en Madrid")).toContainText("12:00");
  await close(page);
  await expect.poll(() => kept("bruno", CITA)).toEqual(["2025-09-17", "13:00", "14:00"]);

  // Dragged a day on: the hour stays.
  const box = await ev(page, "Cita en Madrid").boundingBox();
  const next = await page
    .locator(".day-col:visible, .ev:visible", { hasText: "Ensayo" })
    .first()
    .boundingBox();
  if (!box || !next) throw new Error("not painted");
  await page.mouse.move(box.x + 20, box.y + 15);
  await page.mouse.down();
  await page.mouse.move(next.x + 10, box.y + 15, { steps: 8 });
  await page.mouse.move(next.x + 20, box.y + 15);
  await page.mouse.up();
  await expect.poll(() => kept("bruno", CITA)).toEqual(["2025-09-18", "13:00", "14:00"]);
  await page.keyboard.press("Control+z");
  await expect.poll(() => kept("bruno", CITA)).toEqual(["2025-09-17", "13:00", "14:00"]);

  // One with a zone of its own is told and changed by that place's clock.
  await ev(page, "Clase a distancia").click();
  await expect(times(page).first()).toHaveValue("20:00");
  await expect(page.locator(".popover .here-line")).toHaveText(
    /^En Londres: Mar\s16\ssept?, 12:00–13:00$/,
  );
  await times(page).first().fill("21:00");
  await times(page).first().press("Enter");
  await expect(page.locator(".popover .here-line")).toContainText("13:00–14:00");
  await close(page);
  await expect
    .poll(() => kept("bruno", CLASE))
    .toEqual(["2025-09-16", "21:00", "22:00", "Asia/Tokyo"]);

  // A new one: eleven in London is noon in Madrid.
  await page.keyboard.press("Control+k");
  await page.locator(".palette-input").fill("Repaso viernes 11-12");
  await page.locator(".palette-item").first().click();
  // The device's own and the server's are both there for an instant.
  await expect(ev(page, "Repaso")).toHaveCount(1);
  await expect(page.locator(".topbar .title-note")).toHaveCount(0);
  await expect(ev(page, "Repaso")).toContainText("11:00");
  if (await page.locator(".popover").count()) await close(page);
  await goTo(page, "Europe/Madrid");
  await expect(ev(page, "Repaso")).toContainText("12:00");
  await goTo(page, "Europe/London");

  // All day by mistake and back: the hours it had.
  await ev(page, "Cita en Madrid").click();
  const allDay = page.locator(".popover").getByLabel("Todo el día");
  await allDay.click();
  await expect(times(page)).toHaveCount(0);
  await allDay.click();
  await expect(times(page).first()).toHaveValue("12:00");
  await close(page);
  await expect.poll(() => kept("bruno", CITA)).toEqual(["2025-09-17", "13:00", "14:00"]);
});

test("a series falls on the days it is seen on, and one of them changed is only that one (task 239)", async ({
  page,
}) => {
  await connect(page, "carla");
  await goTo(page, "Asia/Tokyo");
  // Thursdays at 18:00 in Madrid are Fridays at 1:00 in Tokyo.
  await expect(ev(page, "Ensayo")).toHaveAttribute("aria-label", /viernes, 19 .* de 01:00 a 02:00/);
  await page.mouse.move(700, 500);
  await page.mouse.wheel(0, -2000);
  await ev(page, "Ensayo").click();
  const popover = page.locator(".popover");
  await expect(popover).toContainText("(Vie)");
  await expect(popover).toContainText("3 oct");
  await times(page).first().fill("02:00");
  await times(page).first().press("Enter");
  await page.getByText("Solo este evento").click();
  await expect
    .poll(() => kept("carla", "agenda/planes/ensayo-1.md"))
    .toEqual(["2025-09-18", "19:00", "20:00"]);
  expect(await kept("carla", "agenda/planes/ensayo-2.md")).toEqual([
    "2025-09-25",
    "18:00",
    "19:00",
  ]);
  await expect(popover).toContainText("(Vie)");
});

test("an outside calendar that says no zone is in the account's, also when the zone changes with it open (task 239)", async ({
  page,
}) => {
  await page.route("**/api/external?*", (r) =>
    r.fulfill({
      json: {
        text: [
          "BEGIN:VCALENDAR",
          "BEGIN:VEVENT",
          "UID:cine@example.com",
          "DTSTART:20250918T190000",
          "DTEND:20250918T200000",
          "SUMMARY:Cine de ejemplo",
          "END:VEVENT",
          "END:VCALENDAR",
        ].join("\r\n"),
        at: Date.now(),
      },
    }),
  );
  await connect(page, "elsa");
  await page.getByRole("button", { name: "Añadir calendario externo" }).click();
  const form = page.locator(".ext-form");
  await form.locator("input").first().fill("Ocio");
  await form.locator("input").nth(1).fill("https://example.com/ocio.ics");
  await form.getByRole("button", { name: "Añadir", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(ev(page, "Cine de ejemplo")).toContainText("19:00");
  await goTo(page, "Europe/London");
  await expect(ev(page, "Cine de ejemplo")).toContainText("18:00");
  await page.reload();
  await expect(ev(page, "Cine de ejemplo")).toContainText("18:00");
  // Its hours are its calendar's: it says its zone and does not choose another (D-141).
  await ev(page, "Cine de ejemplo").click();
  await expect(chip(page)).toBeDisabled();
});

test("on a phone the week's list puts each event on the day it falls there (task 239)", async ({
  page,
}) => {
  await connect(page, "dario");
  await goTo(page, "Asia/Tokyo");
  await page.setViewportSize(PHONE.viewport);
  await page.locator(".app.compact .week-list").waitFor();
  const day = (name: string) => page.locator(".week-list .wl-day").filter({ hasText: name });
  await expect(day("Ensayo")).toHaveCount(1);
  await expect(day("Ensayo")).toContainText("19");
  await expect(day("Ensayo")).toContainText("01:00");
  await expect(day("Cita en Madrid")).toContainText("18:00");
});

test("D-141 · an event takes the zone of a place: its hour there stays, it goes to its moment, and moving it or undoing keeps it whole (task 388)", async ({
  page,
}) => {
  await connect(page, "fabio");
  await ev(page, "Cita en Madrid").click();
  await expect(chip(page)).toContainText("Madrid");
  await choose(page, "nueva y");
  await expect(chip(page)).toContainText("Nueva York");
  await expect(times(page).first()).toHaveValue("11:00");
  await expect(page.locator(".popover .here-line")).toContainText("17:00–18:00");
  await expect(ev(page, "Cita en Madrid")).toContainText("17:00–18:00");
  await expect(ev(page, "Cita en Madrid")).toContainText("11:00 en Nueva York");
  await expect(ev(page, "Cita en Madrid")).toHaveAttribute(
    "aria-label",
    /de 17:00 a 18:00, 11:00 en Nueva York$/,
  );
  await expect.poll(() => kept("fabio", CITA)).toEqual(["2025-09-17", "11:00", "12:00", NY]);

  // One step back, and forward.
  await close(page);
  await page.keyboard.press("Control+z");
  await expect(ev(page, "Cita en Madrid")).toContainText("11:00–12:00");
  await expect.poll(() => kept("fabio", CITA)).toEqual(["2025-09-17", "11:00", "12:00"]);
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(() => kept("fabio", CITA)).toEqual(["2025-09-17", "11:00", "12:00", NY]);

  // Read from anywhere it says the same hour there; after a reload too.
  await goTo(page, "Asia/Tokyo");
  await page.reload();
  await expect(ev(page, "Cita en Madrid")).toContainText("11:00 en Nueva York");
  await goTo(page, NY);
  await expect(ev(page, "Cita en Madrid")).toContainText("11:00–12:00");
  await expect(ev(page, "Cita en Madrid")).not.toContainText("Nueva York");
  await goTo(page, "Europe/Madrid");

  // Taken away with the first line: the hour stays, and is of here.
  await ev(page, "Cita en Madrid").click();
  await chip(page).click();
  await page.getByRole("menuitemradio", { name: /Tu zona \(Madrid\)/ }).click();
  await expect(page.locator(".popover .here-line")).toHaveCount(0);
  await expect.poll(() => kept("fabio", CITA)).toEqual(["2025-09-17", "11:00", "12:00"]);
  await close(page);
});

test("D-141 · moved to a calendar where no event said its zone, it keeps it; and a series takes one whole (task 388)", async ({
  page,
}) => {
  await connect(page, "greta");
  await ev(page, "Clase a distancia").click();
  await page.locator(".popover .choice-btn", { hasText: "Docencia" }).click();
  await page.getByRole("menuitemradio", { name: "Planes" }).click();
  await expect(chip(page)).toContainText("Tokio");
  await close(page);
  await expect(ev(page, "Clase a distancia")).toContainText("20:00 en Tokio");
  await expect
    .poll(() => kept("greta", CLASE))
    .toEqual(["2025-09-16", "20:00", "21:00", "Asia/Tokyo"]);

  await ev(page, "Ensayo").click();
  await choose(page, "Tokio");
  await page.getByText("Todos los eventos").click();
  await expect(chip(page)).toContainText("Tokio");
  for (const [n, day] of [
    [1, "2025-09-18"],
    [2, "2025-09-25"],
  ] as const)
    await expect
      .poll(() => kept("greta", `agenda/planes/ensayo-${n}.md`))
      .toEqual([day, "18:00", "19:00", "Asia/Tokyo"]);
  await expect(ev(page, "Ensayo")).toContainText("11:00–12:00");
});

test("D-141 · a server that cannot keep the zone, or none in reach, is said and changes nothing (task 388)", async ({
  page,
}) => {
  await connect(page, "hugo");
  const sent = writes(page);
  await ev(page, "Cita en Madrid").click();
  await page.route("**/api/collections/zone-column", (r) =>
    r.fulfill({ status: 404, json: { error: "not-found" } }),
  );
  await choose(page, "Tokio");
  await expect(page.locator(".toast")).toContainText("actualízalo antes");
  await expect(chip(page)).toContainText("Madrid");
  await page.unroute("**/api/collections/zone-column");
  await page.route("**/api/collections/zone-column", (r) => r.abort());
  await choose(page, "Tokio");
  await expect(page.locator(".toast")).toContainText("hace falta conexión");
  await expect(chip(page)).toContainText("Madrid");
  await expect(ev(page, "Cita en Madrid")).toContainText("11:00–12:00");
  expect(sent).toEqual([]);

  // Back in reach, it is kept also when the page goes at once.
  await page.unroute("**/api/collections/zone-column");
  await choose(page, "Londres");
  await expect(chip(page)).toContainText("Londres");
  await page.reload();
  await expect(ev(page, "Cita en Madrid")).toContainText("11:00 en Londres");
  await expect
    .poll(() => kept("hugo", CITA))
    .toEqual(["2025-09-17", "11:00", "12:00", "Europe/London"]);
  // The calendar says zones already: with no connection the next one waits its turn, as any change.
  await page.context().setOffline(true);
  await ev(page, "Cita en Madrid").click();
  await choose(page, "Nueva York");
  await expect(chip(page)).toContainText("Nueva York");
  expect(await kept("hugo", CITA)).toContain("Europe/London");
  await page.context().setOffline(false);
  await expect.poll(() => kept("hugo", CITA)).toContain(NY);
});

test("D-141 · on a phone, in English, and with the hour changed on another device meanwhile (task 388)", async ({
  page,
  browser,
}) => {
  await connect(page, "irene");
  const other = await (await browser.newContext()).newPage();
  await connect(other, "irene");
  await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    (window as any).__app.getState().setSettings({ locale: "en" });
  });
  await page.setViewportSize(PHONE.viewport);
  await page.locator(".app.compact .week-list").waitFor();

  await ev(other, "Cita en Madrid").click();

  await ev(page, "Cita en Madrid").click();
  await chip(page).click();
  const menu = page.locator(".zone-menu");
  await expect(menu.getByRole("menuitemradio", { name: /Your zone \(Madrid\)/ })).toBeVisible();
  await menu.locator("input").fill("colombia");
  await menu.getByRole("menuitemradio", { name: /Bogotá/ }).click();
  await expect(chip(page)).toContainText("Bogotá");
  // The label fits on one line beside «All day», whole on the screen.
  const box = await chip(page).boundingBox();
  expect(box && box.x + box.width).toBeLessThanOrEqual(PHONE.viewport.width);
  await expect(chip(other)).toContainText("Bogotá");
  await times(other).first().fill("12:00");
  await times(other).first().press("Enter");
  await expect(times(page).first()).toHaveValue("12:00");
  await expect
    .poll(() => kept("irene", CITA))
    .toEqual(["2025-09-17", "12:00", "13:00", "America/Bogota"]);
  await page.locator(".popover").getByTitle("Close").click();
  await expect(ev(page, "Cita en Madrid")).toContainText("12:00 in Bogotá");
  await other.context().close();
});

test("D-141 · a choice with no answer in 15 seconds, or left by a reload, changes nothing; and the list goes with the keyboard (task 388)", async ({
  page,
}) => {
  await connect(page, "julia");
  await ev(page, "Cita en Madrid").click();
  // Esc closes the list alone, with what was typed, and the focus goes back to its button.
  await chip(page).focus();
  await page.keyboard.press("Enter");
  await page.locator(".zone-menu input").fill("tokio");
  await page.keyboard.press("Escape");
  await expect(page.locator(".zone-menu")).toHaveCount(0);
  await expect(chip(page)).toBeFocused();
  await expect(chip(page)).toContainText("Madrid");

  let asked = 0;
  await page.route("**/api/collections/zone-column", () => {
    asked++; // and never answered
  });
  await page.clock.install();
  await choose(page, "Tokio");
  await expect.poll(() => asked).toBe(1);
  await page.clock.fastForward(15_000);
  await expect(page.locator(".toast")).toContainText("hace falta conexión");
  await expect(chip(page)).toContainText("Madrid");

  await choose(page, "Tokio");
  await expect.poll(() => asked).toBe(2);
  await page.reload();
  await expect(ev(page, "Cita en Madrid")).toContainText("11:00–12:00");
  expect(await kept("julia", CITA)).toEqual(["2025-09-17", "11:00", "12:00"]);
  await page.unroute("**/api/collections/zone-column");
  // By the keyboard: an arrow goes from the search to the list.
  await ev(page, "Cita en Madrid").click();
  await chip(page).focus();
  await page.keyboard.press("Enter");
  await page.locator(".zone-menu input").fill("nueva york");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitemradio", { name: /Nueva York/ })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => kept("julia", CITA)).toEqual(["2025-09-17", "11:00", "12:00", NY]);
});
