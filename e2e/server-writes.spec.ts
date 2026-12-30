import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { calendarDef } from "../apps/server/src/seed.test-util.ts";
import { mcpOf, seedAccount } from "./server-data.ts";

/**
 * What the app writes to a real server stays within what the person changed (task 209): an edit of a repeated event
 * with a scope touches only its series, and a change the server refuses takes no other waiting change with it. Each
 * test has an account of its own (invented data, the same week in each), so any of them runs alone or in any order.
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
  "gala",
  "hugo",
  "irene",
  "julia",
  "karim",
  "lola",
  "mario",
  "nuria",
  "olga",
  "petra",
] as const;
type Account = (typeof ACCOUNTS)[number];

const plusHour = (t: string) => t.replace(/^(\d\d)/, (h) => String(Number(h) + 1).padStart(2, "0"));
const note = (title: string, date: string, start: string, series?: [string, string]) =>
  `---\ntitle: "${title}"\ndate: "${date}"\nstartTime: "${start}"\nendTime: "${plusHour(start)}"\ntimezone: "Europe/Madrid"\ncompleted:\n${series ? `series: "${series[0]}"\nseries_rule: "${series[1]}"\n` : ""}---\n`;

/** Two series kept as one note per day, as the app makes them, and loose events before and after Wednesday 17. */
const SEMINARIO: [string, string] = ["s-mf3k8q1-r2d7w", "FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=2025-10-02"];
const NATACION: [string, string] = ["s-mf3k9b4-h5n9c", "FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=2025-10-01"];
const NOTES: Record<string, string> = {
  "agenda/docencia/2025-09-15 Guardia.md": note("Guardia", "2025-09-15", "10:00"),
  "agenda/docencia/2025-09-17 Tutoría con Ana.md": note("Tutoría con Ana", "2025-09-17", "16:00"),
  "agenda/docencia/2025-09-18 Clase de yoga.md": note("Clase de yoga", "2025-09-18", "18:00"),
  "agenda/planes/2025-09-15 Dentista.md": note("Dentista", "2025-09-15", "17:00"),
  "agenda/planes/2025-09-18 Reunión de vecinos.md": note(
    "Reunión de vecinos",
    "2025-09-18",
    "20:00",
  ),
  "agenda/planes/2025-09-19 Revisión del coche.md": note(
    "Revisión del coche",
    "2025-09-19",
    "09:00",
  ),
  "agenda/planes/2025-09-20 Cena con Marta.md": note("Cena con Marta", "2025-09-20", "21:00"),
  ...Object.fromEntries(
    ["09-16", "09-18", "09-23", "09-25", "09-30", "10-02"].map((d) => [
      `agenda/docencia/2025-${d} Seminario.md`,
      note("Seminario", `2025-${d}`, "12:00", SEMINARIO),
    ]),
  ),
  ...Object.fromEntries(
    ["09-15", "09-17", "09-22", "09-24", "09-29", "10-01"].map((d) => [
      `agenda/planes/2025-${d} Natación.md`,
      note("Natación", `2025-${d}`, "19:00", NATACION),
    ]),
  ),
};

let dir: string;
let proc: ChildProcess | null = null;
let url: string;
/** Each account's entry for each invented note, and its MCP (as an assistant reads Boni). */
const ids = new Map<Account, Map<string, string>>();
const mcps = new Map<Account, ReturnType<typeof mcpOf>>();
const mcp = (who: Account) => mcps.get(who) as ReturnType<typeof mcpOf>;

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => resolve(p));
    });
  });

test.beforeAll(async () => {
  // An account a test, each seeded in a second or two: on a loaded machine more than a test's own limit.
  test.setTimeout(180_000);
  dir = mkdtempSync(join(tmpdir(), "boni-e2e-writes-"));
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
      calendar: calendarDef("planes", "Planes", "agenda/planes"),
    },
  ];
  for (const who of ACCOUNTS) ids.set(who, seedAccount(dir, who, PASSWORD, types, NOTES));
  const port = await freePort();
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
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await page.waitForSelector(".ev");
  await page.keyboard.press("Control+,");
  const form = page.locator(".modal .server-form");
  await form.locator("input").nth(0).fill(url);
  await form.locator("input").nth(1).fill(who);
  await form.locator("input").nth(2).fill(PASSWORD);
  await form.getByRole("button", { name: "Conectar" }).click();
  await expect(page.locator(".modal")).toContainText("En directo");
  await page.keyboard.press("Escape");
  await expect(page.locator(".ev", { hasText: "Cena con Marta" })).toHaveCount(1);
}

/** Another device of the account (its own name and session, as Boni on a phone): what it writes straight to the server. */
async function otherDevice(who: Account) {
  const call = async (path: string, init: RequestInit = {}) =>
    (await fetch(`${url}${path}`, init)).json();
  const { token } = await call("/api/login", {
    method: "POST",
    body: JSON.stringify({ user: who, password: PASSWORD, device: "Móvil de prueba" }),
  });
  const headers = { authorization: `Bearer ${token}` };
  return async (id: string, values: Record<string, string>) => {
    const snap = await call("/api/snapshot", { headers });
    const row = snap.rows.find((r: { id: string }) => r.id === id);
    const r = await call("/api/apply", {
      method: "POST",
      headers,
      body: JSON.stringify({
        base: snap.version,
        changes: [{ op: "upsert", row: { ...row, values: { ...row.values, ...values } } }],
      }),
    });
    expect(r.version).toBeGreaterThan(snap.version);
  };
}
const noteOf = (who: Account, path: string) => ids.get(who)?.get(path) as string;
const YOGA = "agenda/docencia/2025-09-18 Clase de yoga.md";
const ANA = "agenda/docencia/2025-09-17 Tutoría con Ana.md";
const DENTISTA = "agenda/planes/2025-09-15 Dentista.md";
const GUARDIA = "agenda/docencia/2025-09-15 Guardia.md";
const CONFLICT = "La entrada cambió en otro sitio: se ha recargado y tu cambio no se guardó";

/** Renames an event from its detail and closes it. */
async function rename(page: Page, from: string, to: string) {
  await ev(page, from).first().click();
  const input = page.locator(".popover .title-input");
  await input.fill(to);
  await input.press("Enter");
  await page.keyboard.press("Escape");
}

const ev = (page: Page, title: string) => page.locator(".ev", { hasText: title });
/** Events titled `title` in the day columns really on screen (the render window keeps spare days aside). */
const onScreen = (page: Page, title: string) =>
  page.evaluate((t) => {
    const vp = document.querySelector(".cols-viewport")?.getBoundingClientRect();
    if (!vp) return 0;
    return [...document.querySelectorAll<HTMLElement>(".ev")].filter((el) => {
      if (!el.textContent?.includes(t)) return false;
      const r = el.getBoundingClientRect();
      return r.left >= vp.left - 2 && r.right <= vp.right + 2;
    }).length;
  }, title);

/** The event titled `title` in the week's column `col` (0 = Monday): the render window keeps spare days aside. */
async function inColumn(page: Page, title: string, col: number) {
  const cols = await page.locator(".cols-viewport").boundingBox();
  if (!cols) throw new Error("no grid");
  const w = cols.width / 7;
  const all = ev(page, title);
  for (let i = 0; i < (await all.count()); i++) {
    const b = await all.nth(i).boundingBox();
    const x = b ? b.x + b.width / 2 : -1;
    if (x > cols.x + w * col && x < cols.x + w * (col + 1)) return all.nth(i);
  }
  throw new Error(`no «${title}» in column ${col}`);
}

/** Every event of the account that is not in series `sid`, as the app has it: what an edit of that series must keep. */
const othersThan = (page: Page, sid: string) =>
  page.evaluate((sid) => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    const events = (window as any).__app.getState().data.events as any[];
    return events
      .filter((e) => e.series?.id !== sid)
      .map((e) => ({
        id: e.id,
        calendar: e.calendarId,
        title: e.title,
        when: e.when,
        series: e.series?.id ?? null,
      }))
      .sort((a, b) => (a.id < b.id ? -1 : 1));
  }, sid);

/** The notes of series `sid` as «YYYY-MM-DD HH:MM» (Madrid) with their titles, earliest first; and whether all are the server's. */
const seriesOf = (page: Page, sid: string) =>
  page.evaluate((sid) => {
    const at = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Europe/Madrid",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    const events = (window as any).__app.getState().data.events as any[];
    const mine = events.filter((e) => e.series?.id === sid && e.when.kind === "timed");
    return {
      // The device's own ids (`ev-…`) are replaced by the server's once it has taken them.
      saved: mine.every((e) => !String(e.id).startsWith("ev-")),
      notes: mine
        .map((e) => ({ id: e.id as string, at: at.format(e.when.start), title: e.title as string }))
        .sort((a, b) => (a.at < b.at ? -1 : 1)),
    };
  }, sid);

/** What Boni has of every invented note but «Guardia» (its title and properties), read through the MCP. */
async function othersInBoni(who: Account) {
  const out: Record<string, unknown> = {};
  for (const [path, id] of ids.get(who) ?? [])
    if (!path.endsWith("Guardia.md")) {
      const r = await mcp(who).read(id);
      out[path] = r && { title: r.title, properties: r.properties };
    }
  return out;
}

/**
 * Report's steps 1–2: «Guardia» (a loose event on Monday 15) gets «Repetir» › «Cada día», and the app makes its
 * notes up to a year ahead; waits until the server has them all. Returns the new series' id.
 */
async function repeatGuardiaDaily(page: Page): Promise<string> {
  await ev(page, "Guardia").first().click();
  await page.locator(".popover .prop-row", { hasText: "Repetir" }).locator(".choice-btn").click();
  await page.locator(".choice-menu").getByRole("menuitemradio", { name: "Cada día" }).click();
  await expect(page.locator(".popover .prop-row", { hasText: "Repetir" })).toContainText(
    "Cada día",
  );
  await page.keyboard.press("Escape");
  await expect.poll(() => onScreen(page, "Guardia")).toBe(7);
  const sid = await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    const events = (window as any).__app.getState().data.events as any[];
    return events.find((e) => e.title === "Guardia" && e.series)?.series.id as string;
  });
  expect(sid).toMatch(/^s-/);
  await expect
    .poll(
      async () => {
        const s = await seriesOf(page, sid);
        return s.saved && s.notes.length;
      },
      { timeout: 20_000 },
    )
    .toBeGreaterThan(300);
  return sid;
}

test("«Todos los eventos» on a repeated event renames only its series: the other series and the loose events keep title, time and day (task 209)", async ({
  page,
}) => {
  await connect(page, "elena");
  const sid = await repeatGuardiaDaily(page);
  const others = await othersThan(page, sid);
  expect(others.filter((e) => e.series).length).toBe(12); // Seminario and Natación are series of their own
  const inBoni = await othersInBoni("elena");

  // Report's steps 2–3: one note of the series renamed, for all of them.
  await (await inColumn(page, "Guardia", 3)).click();
  const input = page.locator(".popover .title-input");
  await input.fill("Guardia de tarde");
  await input.press("Enter");
  await expect(page.getByRole("dialog", { name: "Editar evento recurrente" })).toBeVisible();
  await page.getByRole("button", { name: "Todos los eventos" }).click();
  await page.keyboard.press("Escape");

  const series = await seriesOf(page, sid);
  expect(new Set(series.notes.map((n) => n.title))).toEqual(new Set(["Guardia de tarde"]));
  await expect.poll(() => onScreen(page, "Guardia de tarde")).toBe(7);
  expect(await othersThan(page, sid)).toEqual(others);
  // On the server: the last note of the series has it, and nothing else changed.
  const last = series.notes.at(-1)?.id as string;
  await expect.poll(async () => (await mcp("elena").read(last))?.title).toBe("Guardia de tarde");
  expect(await othersInBoni("elena")).toEqual(inBoni);

  // Report's step 4: the rest of the week, after a reload.
  await page.reload();
  await expect.poll(() => onScreen(page, "Guardia de tarde")).toBe(7);
  await expect.poll(() => othersThan(page, sid)).toEqual(others);
  for (const t of ["Seminario", "Natación"]) await expect.poll(() => onScreen(page, t)).toBe(2);
  for (const t of ["Dentista", "Tutoría con Ana", "Clase de yoga", "Revisión del coche"])
    await expect.poll(() => onScreen(page, t)).toBe(1);
});

test("«Este y los siguientes» on a repeated event moves only that series from that day: earlier notes, the other series and the loose events stay (task 209)", async ({
  page,
}) => {
  await connect(page, "bruno");
  const sid = await repeatGuardiaDaily(page);
  const others = await othersThan(page, sid);
  const inBoni = await othersInBoni("bruno");

  // Report's steps 2–3, by dragging: Wednesday's note an hour or so later, for it and the following ones.
  const b = await (await inColumn(page, "Guardia", 2)).boundingBox();
  if (!b) throw new Error("no box");
  await page.mouse.move(b.x + b.width / 2, b.y + 14);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + 14 + 70, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByRole("dialog", { name: "Editar evento recurrente" })).toBeVisible();
  await page.getByRole("button", { name: "Este y los siguientes" }).click();

  const { notes } = await seriesOf(page, sid);
  const day = (n: { at: string }) => n.at.slice(0, 10);
  const time = (n: { at: string }) => n.at.slice(11);
  expect(notes.filter((n) => day(n) < "2025-09-17").map(time)).toEqual(["10:00", "10:00"]);
  const later = new Set(notes.filter((n) => day(n) >= "2025-09-17").map(time));
  expect(later.size).toBe(1);
  expect(later.has("10:00")).toBe(false);
  expect(await othersThan(page, sid)).toEqual(others);
  // On the server: the last note of the series moved, and nothing else changed.
  const last = notes.at(-1)?.id as string;
  const moved = [...later][0];
  await expect.poll(async () => (await mcp("bruno").read(last))?.properties.Inicio).toBe(moved);
  expect(await othersInBoni("bruno")).toEqual(inBoni);

  await page.reload();
  await expect(ev(page, "Cena con Marta")).toHaveCount(1);
  await expect.poll(() => othersThan(page, sid)).toEqual(others);
  await expect
    .poll(async () => (await seriesOf(page, sid)).notes.slice(0, 3).map(time))
    .toEqual(["10:00", "10:00", moved]);
});

test("task 254 · a series that only ends at another time keeps its later events, with what was written in them", async ({
  page,
}) => {
  await connect(page, "nuria");
  const sid = NATACION[0];
  const others = await othersThan(page, sid);
  const before = (await seriesOf(page, sid)).notes;
  expect(before).toHaveLength(6);
  const repeats = page.locator(".popover .prop-row", { hasText: "Repetir" });
  const ends = async (radio: string, times?: string) => {
    await (await inColumn(page, "Natación", 0)).click();
    await repeats.locator(".choice-btn").click();
    await page
      .locator(".choice-menu")
      .getByRole("menuitemradio", { name: "Personalizado…" })
      .click();
    const dialog = page.getByRole("dialog", { name: "Repetición personalizada" });
    await dialog.getByRole("radio", { name: radio }).check();
    if (times) await dialog.locator("input[type=number]").last().fill(times);
    await dialog.getByRole("button", { name: "Guardar" }).click();
    await expect(dialog).toHaveCount(0);
    await page.keyboard.press("Escape");
  };

  // Wednesday's gets a title of its own.
  await (await inColumn(page, "Natación", 2)).click();
  const title = page.locator(".popover .title-input");
  await title.fill("Natación con Olga");
  await title.press("Enter");
  await page.getByRole("button", { name: "Solo este evento" }).click();
  await page.keyboard.press("Escape");
  const own = before.map((n, i) => (i === 1 ? { ...n, title: "Natación con Olga" } : n));
  await expect.poll(async () => (await seriesOf(page, sid)).notes).toEqual(own);

  // From Monday's, it does not end: the six there were are the same, and more come after them.
  await ends("Nunca");
  await expect.poll(async () => (await seriesOf(page, sid)).notes.length).toBeGreaterThan(90);
  expect((await seriesOf(page, sid)).notes.slice(0, 6)).toEqual(own);
  await expect.poll(async () => (await seriesOf(page, sid)).saved, { timeout: 20_000 }).toBe(true);

  // And it ends after four times: the first four, as they were.
  await ends("Después de", "4");
  await expect.poll(async () => (await seriesOf(page, sid)).notes).toEqual(own.slice(0, 4));
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await seriesOf(page, sid)).notes.length).toBeGreaterThan(90);
  expect((await seriesOf(page, sid)).notes.slice(0, 6)).toEqual(own);
  await ends("Después de", "4");
  await expect.poll(async () => (await seriesOf(page, sid)).notes).toEqual(own.slice(0, 4));

  // Looked at and left as it was, or the same one picked again, it goes on as it is.
  await (await inColumn(page, "Natación", 0)).click();
  const pick = async (name: string) => {
    await repeats.locator(".choice-btn").click();
    await page.locator(".choice-menu").getByRole("menuitemradio", { name }).click();
  };
  await pick("Personalizado…");
  await page
    .getByRole("dialog", { name: "Repetición personalizada" })
    .getByRole("button", { name: "Cancelar" })
    .click();
  await expect(repeats).toContainText("4 veces");
  await page.keyboard.press("Escape");
  expect((await seriesOf(page, sid)).notes).toEqual(own.slice(0, 4));

  await page.reload();
  await expect(ev(page, "Natación con Olga")).toHaveCount(1);
  await expect.poll(async () => (await seriesOf(page, sid)).notes).toEqual(own.slice(0, 4));
  expect(await othersThan(page, sid)).toEqual(others);
});

test("D-107 · every third Monday on a real server: refused it goes back and is said, without a connection it waits over a reload, and an app that cannot read it does not take it away (task 306)", async ({
  page,
}) => {
  await connect(page, "petra");
  const boni = mcp("petra");
  const guardia = noteOf("petra", GUARDIA);
  const row = page.locator(".popover .prop-row", { hasText: "Repetir" });
  const pick = async () => {
    await ev(page, "Guardia").first().click();
    await row.locator(".choice-btn").click();
    await page
      .locator(".choice-menu")
      .getByRole("menuitemradio", { name: "Cada mes, el tercer lunes" })
      .click();
  };
  const inBoni = async () => (await boni.read(guardia))?.properties ?? {};
  await page.route("**/api/apply", (r) =>
    r.fulfill({ status: 500, contentType: "application/json", body: "{}" }),
  );
  await pick();
  await expect(page.locator(".toast")).toContainText("No se pudo guardar: se ha recargado");
  await expect(row).toContainText("No se repite");
  await page.keyboard.press("Escape");

  await page.unroute("**/api/apply");
  await page.route("**/api/apply", (r) => r.abort("internetdisconnected"));
  await pick();
  await expect(row).toContainText("Cada mes, el tercer lunes");
  await page.reload();
  await ev(page, "Guardia").first().click();
  await expect(row).toContainText("Cada mes, el tercer lunes");
  expect(JSON.stringify(await inBoni())).not.toContain("FREQ");
  await page.unroute("**/api/apply");
  await page.reload();
  await expect.poll(async () => JSON.stringify(await inBoni())).toContain("BYDAY=3MO");
  // What waited goes out as the page starts, before main.tsx gives the hook and paints.
  const made = await page.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    const events = (window as any).__app?.getState().data.events as any[] | undefined;
    return events?.find((e) => e.title === "Guardia" && e.series)?.series.id as string | undefined;
  });
  const sid = (await made.jsonValue()) as string;
  const days = async () => (await seriesOf(page, sid)).notes.slice(0, 4).map((n) => n.at);
  const all = ["2025-09-15 10:00", "2025-10-20 10:00", "2025-11-17 10:00", "2025-12-15 10:00"];
  await expect.poll(days).toEqual(all);

  // Another device, whose app is from before: it says nothing of repetitions, and writes that there is none.
  const change = await otherDevice("petra");
  await change(guardia, { title: "Guardia de tarde", series_rule: "" });
  await expect(ev(page, "Guardia de tarde")).toHaveCount(1);
  expect(JSON.stringify(await inBoni())).toContain("BYDAY=3MO");
  await expect.poll(days).toEqual(all);
});

test("D-116 · the first and the third Monday on a real server: refused it goes back and is said, without a connection it waits over a reload, and an app that cannot read it does not take it away (task 365)", async ({
  page,
}) => {
  await connect(page, "petra");
  const boni = mcp("petra");
  const guardia = noteOf("petra", GUARDIA);
  const row = page.locator(".popover .prop-row", { hasText: "Repetir" });
  const rule = async () => JSON.stringify((await boni.read(guardia))?.properties ?? {});
  const pick = async () => {
    await ev(page, "Guardia").first().click();
    await row.locator(".choice-btn").click();
    await page
      .locator(".choice-menu")
      .getByRole("menuitemradio", { name: "Personalizado…" })
      .click();
    const dialog = page.getByRole("dialog", { name: "Repetición personalizada" });
    await dialog.locator(".select").selectOption("monthly");
    await dialog.getByRole("radio", { name: "varios lunes" }).check();
    await dialog.getByRole("button", { name: "primer lunes" }).click();
    await dialog.getByRole("button", { name: "Guardar" }).click();
  };
  const was = await rule();
  await page.route("**/api/apply", (r) =>
    r.fulfill({ status: 500, contentType: "application/json", body: "{}" }),
  );
  await pick();
  await expect(page.locator(".toast")).toContainText("No se pudo guardar: se ha recargado");
  await expect(row).not.toContainText("el primer y el tercer lunes");
  await page.keyboard.press("Escape");

  await page.unroute("**/api/apply");
  await page.route("**/api/apply", (r) => r.abort("internetdisconnected"));
  await pick();
  await expect(row).toContainText("Cada mes, el primer y el tercer lunes");
  await page.reload();
  await ev(page, "Guardia").first().click();
  await expect(row).toContainText("Cada mes, el primer y el tercer lunes");
  expect(await rule()).toBe(was);
  await page.unroute("**/api/apply");
  await page.reload();
  await expect.poll(rule).toContain("BYDAY=1MO,3MO");
  const made = await page.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    const events = (window as any).__app?.getState().data.events as any[] | undefined;
    return events?.find((e) => e.title.startsWith("Guardia") && e.series)?.series.id as
      | string
      | undefined;
  });
  const sid = (await made.jsonValue()) as string;
  const days = async () => (await seriesOf(page, sid)).notes.slice(0, 4).map((n) => n.at);
  const all = ["2025-09-15 10:00", "2025-10-06 10:00", "2025-10-20 10:00", "2025-11-03 10:00"];
  await expect.poll(days).toEqual(all);

  // Another device, whose app is from before: it says nothing of repetitions, and writes that there is none.
  const change = await otherDevice("petra");
  await change(guardia, { title: "Guardia de noche", series_rule: "" });
  await expect(ev(page, "Guardia de noche").first()).toBeVisible();
  expect(await rule()).toContain("BYDAY=1MO,3MO");
  await expect.poll(days).toEqual(all);
});

test("a stale change another tab already sent does not take a new event with it: it is saved and still there after a reload (task 209)", async ({
  browser,
}) => {
  // Report's step 1: two tabs of one browser (one device: they share its storage and its session).
  const context = await browser.newContext();
  const first = await context.newPage();
  await connect(first, "carla");
  const second = await context.newPage();
  await second.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await expect(ev(second, "Reunión de vecinos")).toHaveCount(1);
  await expect(ev(second, "Cena con Marta")).toHaveCount(1);

  // Step 2: the first tab, with no connection for its writes, deletes an event; it waits on the device.
  let refused = 0;
  await first.route("**/api/apply", (r) => {
    refused++;
    return r.abort("internetdisconnected");
  });
  await ev(first, "Reunión de vecinos").click({ button: "right" });
  await first.locator(".ctx").getByRole("menuitem", { name: "Eliminar" }).click();
  await expect(ev(first, "Reunión de vecinos")).toHaveCount(0);
  await expect.poll(() => refused).toBeGreaterThan(0);

  // Step 3: the second tab deletes it too, and its deletion arrives; then the first, which has its own waiting (one
  // tab does not send what another that is open has, D-77), is back online.
  const gone = ids.get("carla")?.get("agenda/planes/2025-09-18 Reunión de vecinos.md") as string;
  await ev(second, "Reunión de vecinos").click({ button: "right" });
  await second.locator(".ctx").getByRole("menuitem", { name: "Eliminar" }).click();
  await expect.poll(async () => await mcp("carla").read(gone)).toBeNull();
  await first.unroute("**/api/apply");

  // Step 4: the first tab makes an event with «N»; its old deletion, still queued there, goes with it.
  await first.bringToFront();
  await first.keyboard.press("n");
  await first.locator(".palette-input").fill("Cita con la gestoría mañana 10:00 #docencia");
  await first.keyboard.press("Enter");
  await expect(ev(first, "Cita con la gestoría")).toHaveCount(1);
  await first.keyboard.press("Escape");
  const made = async () => {
    const r = await mcp("carla").call("read", {
      collection: "Docencia",
      title: "Cita con la gestoría",
    });
    return r.error ? null : (JSON.parse(r.text) as { id: string }).id;
  };
  await expect.poll(made, { timeout: 10_000 }).not.toBeNull();
  await expect(ev(first, "Cita con la gestoría")).toHaveCount(1);
  await expect(first.locator(".toast", { hasText: "cambió en otro sitio" })).toHaveCount(0);
  await expect(ev(second, "Cita con la gestoría")).toHaveCount(1);

  await first.reload();
  await expect(ev(first, "Cena con Marta")).toHaveCount(1);
  await expect(ev(first, "Cita con la gestoría")).toHaveCount(1);
  await expect(ev(first, "Reunión de vecinos")).toHaveCount(0);
  await context.close();
});

test("a title over 10,000 characters: the field says its limit and the other waiting changes are saved (task 209)", async ({
  page,
}) => {
  await connect(page, "dario");
  // Report's step 1: no connection for writes, and an event made meanwhile.
  await page.route("**/api/apply", (r) => r.abort("internetdisconnected"));
  await page.keyboard.press("n");
  await page.locator(".palette-input").fill("Llamar al fontanero mañana 9:00 #docencia");
  await page.keyboard.press("Enter");
  await expect(ev(page, "Llamar al fontanero")).toHaveCount(1);
  await page.keyboard.press("Escape");

  // Step 2: 12,000 characters pasted in another event's title, and Enter.
  const long = "Notas de la reunión del jueves sobre el presupuesto. ".repeat(240).slice(0, 12_000);
  await ev(page, "Clase de yoga").click();
  const input = page.locator(".popover .title-input");
  await input.fill(long);
  await input.press("Enter");
  await expect(page.locator(".popover [role=alert]")).toHaveText("Máximo 10.000 caracteres");
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await page.locator(".popover").getByTitle("Cerrar").click();
  await expect(ev(page, "Clase de yoga")).toHaveCount(1);
  // The same in another one's «Lugar».
  await ev(page, "Tutoría con Ana").click();
  const place = page.locator(".popover .prop-row", { hasText: "Lugar" });
  await place.locator("input").fill(long);
  await place.locator("input").press("Enter");
  await expect(place.locator("[role=alert]")).toHaveText("Máximo 10.000 caracteres");
  await page.locator(".popover").getByTitle("Cerrar").click();

  // Step 3: the connection back, and another event.
  await page.unroute("**/api/apply");
  await page.keyboard.press("n");
  await page.locator(".palette-input").fill("Recoger el paquete viernes 18:00 #docencia");
  await page.keyboard.press("Enter");
  await expect(ev(page, "Recoger el paquete")).toHaveCount(1);
  await page.keyboard.press("Escape");

  // Step 4: both new events are in Boni, and the long title is not.
  const made = async (title: string) => {
    const r = await mcp("dario").call("read", { collection: "Docencia", title });
    return r.error ? null : (JSON.parse(r.text) as { id: string }).id;
  };
  await expect.poll(() => made("Llamar al fontanero"), { timeout: 10_000 }).not.toBeNull();
  await expect.poll(() => made("Recoger el paquete"), { timeout: 10_000 }).not.toBeNull();
  const yoga = ids.get("dario")?.get("agenda/docencia/2025-09-18 Clase de yoga.md") as string;
  expect((await mcp("dario").read(yoga))?.title).toBe("Clase de yoga");
  const ana = ids.get("dario")?.get("agenda/docencia/2025-09-17 Tutoría con Ana.md") as string;
  expect((await mcp("dario").read(ana))?.properties.Lugar ?? "").toBe("");
  await page.reload();
  await expect(ev(page, "Cena con Marta")).toHaveCount(1);
  for (const t of ["Llamar al fontanero", "Recoger el paquete", "Clase de yoga"])
    await expect(ev(page, t)).toHaveCount(1);
});

test("a change another device's edit refuses takes nothing else with it: the later one of the same event is refused too, a deletion undone stays undone (task 209)", async ({
  page,
}) => {
  await connect(page, "elsa");
  const change = await otherDevice("elsa");
  await page.route("**/api/apply", (r) => r.abort("internetdisconnected"));
  await rename(page, "Tutoría con Ana", "Tutoría con Ana y Luis");
  // A deletion, undone from its notice.
  await ev(page, "Dentista").click({ button: "right" });
  await page.locator(".ctx").getByRole("menuitem", { name: "Eliminar" }).click();
  await expect(ev(page, "Dentista")).toHaveCount(0);
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(ev(page, "Dentista")).toHaveCount(1);
  // The other device gives the same event another title and room, and this one hears it (only its writes do not go).
  const heard = () =>
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    page.evaluate(() => (window as any).__app.getState().rows.length as number);
  await change(noteOf("elsa", ANA), { title: "Tutoría con Ana y Eva", location: "Aula 9" });
  await change(noteOf("elsa", YOGA), { location: "Gimnasio" });
  await ev(page, "Clase de yoga").click();
  await expect(
    page.locator(".popover .prop-row", { hasText: "Lugar" }).locator("input"),
  ).toHaveValue("Gimnasio");
  await page.keyboard.press("Escape");
  expect(await heard()).toBeGreaterThan(0);
  // The same event changed again here, still without the other's title; then the connection is back.
  await rename(page, "Tutoría con Ana y Luis", "Tutoría de Ana");
  await page.unroute("**/api/apply");
  await rename(page, "Guardia", "Guardia de tarde");

  await expect(page.locator(".toast")).toContainText(CONFLICT);
  await expect(ev(page, "Tutoría de Ana")).toHaveCount(0);
  await ev(page, "Tutoría con Ana y Eva").click();
  await expect(
    page.locator(".popover .prop-row", { hasText: "Lugar" }).locator("input"),
  ).toHaveValue("Aula 9");
  await page.keyboard.press("Escape");
  const boni = mcp("elsa");
  await expect
    .poll(async () => (await boni.read(noteOf("elsa", GUARDIA)))?.title)
    .toBe("Guardia de tarde");
  expect(await boni.read(noteOf("elsa", ANA))).toMatchObject({
    title: "Tutoría con Ana y Eva",
    properties: { Lugar: "Aula 9" },
  });
  expect((await boni.read(noteOf("elsa", DENTISTA)))?.title).toBe("Dentista");
  // Ctrl+Z takes back the last change that did happen, and nothing of what the other device wrote.
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await boni.read(noteOf("elsa", GUARDIA)))?.title).toBe("Guardia");
  expect((await boni.read(noteOf("elsa", ANA)))?.properties.Lugar).toBe("Aula 9");
  await page.reload();
  for (const t of ["Tutoría con Ana y Eva", "Dentista", "Guardia"])
    await expect(ev(page, t)).toHaveCount(1);
});

test("DT-15 · the title changed here and the room on another device both stay, with nothing refused, and Undo takes back only the title (task 262)", async ({
  page,
}) => {
  await connect(page, "olga");
  const change = await otherDevice("olga");
  const boni = mcp("olga");
  await page.route("**/api/apply", (r) => r.abort("internetdisconnected"));
  await rename(page, "Tutoría con Ana", "Tutoría con Ana y Luis");
  await change(noteOf("olga", ANA), { location: "Aula 12" });
  await page.unroute("**/api/apply");
  await rename(page, "Guardia", "Guardia de tarde");
  const both = { title: "Tutoría con Ana y Luis", properties: { Lugar: "Aula 12" } };
  await expect.poll(() => boni.read(noteOf("olga", ANA))).toMatchObject(both);
  await expect
    .poll(async () => (await boni.read(noteOf("olga", GUARDIA)))?.title)
    .toBe("Guardia de tarde");
  await expect(page.locator(".toast", { hasText: CONFLICT })).toHaveCount(0);
  // The other's room is on this screen too, without a reload.
  await ev(page, "Tutoría con Ana y Luis").click();
  await expect(
    page.locator(".popover .prop-row", { hasText: "Lugar" }).locator("input"),
  ).toHaveValue("Aula 12");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await boni.read(noteOf("olga", GUARDIA)))?.title).toBe("Guardia");
  await page.keyboard.press("Control+z");
  const undone = { title: "Tutoría con Ana", properties: { Lugar: "Aula 12" } };
  await expect.poll(() => boni.read(noteOf("olga", ANA))).toMatchObject(undone);
});

test("«Todos los eventos» refused by another device's edit is said and changes no event of the series; made again, Undo takes back only its own (task 209)", async ({
  page,
}) => {
  await connect(page, "fabio");
  const change = await otherDevice("fabio");
  const seminario = (d: string) => noteOf("fabio", `agenda/docencia/2025-${d} Seminario.md`);
  const boni = mcp("fabio");
  const renameAll = async (to: string) => {
    await (await inColumn(page, "Seminario", 3)).click();
    const input = page.locator(".popover .title-input");
    await input.fill(to);
    await input.press("Enter");
    await page.getByRole("button", { name: "Todos los eventos" }).click();
    await page.keyboard.press("Escape");
  };
  await page.route("**/api/apply", (r) => r.abort("internetdisconnected"));
  await renameAll("Seminario de acentos");
  await expect.poll(() => onScreen(page, "Seminario de acentos")).toBe(2);
  await change(seminario("09-23"), { title: "Seminario abierto", location: "Aula 3" });
  await page.unroute("**/api/apply");
  await rename(page, "Guardia", "Guardia de tarde");
  await expect(page.locator(".toast")).toContainText(CONFLICT);
  await expect.poll(() => onScreen(page, "Seminario de acentos")).toBe(0);
  await expect.poll(() => onScreen(page, "Seminario")).toBe(2);
  expect((await boni.read(seminario("10-02")))?.title).toBe("Seminario");

  // Made again on what the server has, it goes; then the other device writes in it and beside it.
  await renameAll("Seminario de acentos");
  await expect
    .poll(async () => (await boni.read(seminario("10-02")))?.title)
    .toBe("Seminario de acentos");
  await change(seminario("09-25"), { location: "Aula 5" });
  await change(noteOf("fabio", YOGA), { location: "Gimnasio" });
  await expect
    .poll(() =>
      page.evaluate(
        (id) =>
          // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
          (window as any).__app.getState().data.events.find((e: any) => e.id === id)?.location,
        noteOf("fabio", YOGA),
      ),
    )
    .toBe("Gimnasio");
  await page.keyboard.press("Control+z");
  await expect.poll(() => onScreen(page, "Seminario de acentos")).toBe(0);
  for (const d of ["09-16", "09-18", "09-25", "09-30", "10-02"])
    await expect.poll(async () => (await boni.read(seminario(d)))?.title).toBe("Seminario");
  await expect
    .poll(async () => (await boni.read(seminario("09-23")))?.title)
    .toBe("Seminario abierto");
  expect((await boni.read(seminario("09-23")))?.properties.Lugar).toBe("Aula 3");
  expect((await boni.read(seminario("09-25")))?.properties.Lugar).toBe("Aula 5");
  expect((await boni.read(noteOf("fabio", YOGA)))?.properties.Lugar).toBe("Gimnasio");
});

test("a change of a whole series without a connection waits on the device over a reload; one still asking which events changes none, and is asked again (tasks 209, 215)", async ({
  page,
}) => {
  await connect(page, "gala");
  await page.route("**/api/apply", (r) => r.abort("internetdisconnected"));
  const boni = mcp("gala");
  const last = noteOf("gala", "agenda/docencia/2025-10-02 Seminario.md");
  const ask = async (to: string) => {
    await (await inColumn(page, "Seminario", 3)).click();
    const input = page.locator(".popover .title-input");
    await input.fill(to);
    await input.press("Enter");
    await expect(page.getByRole("dialog", { name: "Editar evento recurrente" })).toBeVisible();
  };
  // Esc on the question changes nothing, and the title typed is still in its field.
  await ask("Seminario de acentos");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Editar evento recurrente" })).toHaveCount(0);
  await expect(page.locator(".popover .title-input")).toHaveValue("Seminario de acentos");
  expect(await onScreen(page, "Seminario de acentos")).toBe(0);
  await page.locator(".popover").getByTitle("Cerrar").click();
  await expect(page.locator(".popover")).toHaveCount(0);
  await ask("Seminario de acentos");
  await page.reload();
  await expect(ev(page, "Cena con Marta")).toHaveCount(1);
  const again = page.getByRole("dialog", { name: "Editar evento recurrente" });
  await expect(again).toContainText("Al cerrar quedó sin guardar: «Seminario de acentos»");
  await page.keyboard.press("Escape");
  await expect(again).toHaveCount(0);
  await page.locator(".popover").getByTitle("Cerrar").click();
  await expect.poll(() => onScreen(page, "Seminario")).toBe(2);
  expect(await onScreen(page, "Seminario de acentos")).toBe(0);
  await ask("Seminario de acentos");
  await page.getByRole("button", { name: "Todos los eventos" }).click();
  await expect.poll(() => onScreen(page, "Seminario de acentos")).toBe(2);
  expect((await boni.read(last))?.title).toBe("Seminario");
  await page.unroute("**/api/apply");
  await page.reload();
  await expect.poll(async () => (await boni.read(last))?.title).toBe("Seminario de acentos");
  await expect.poll(() => onScreen(page, "Seminario de acentos")).toBe(2);
});

test("a title half typed: a reload saves it, the server's answer to the new event does not take it, and one over the limit is not kept (task 209)", async ({
  page,
}) => {
  await connect(page, "hugo");
  const input = page.locator(".popover .title-input");
  await ev(page, "Clase de yoga").click();
  await input.fill("Clase de yoga y pilates");
  await page.reload();
  await expect(ev(page, "Clase de yoga y pilates")).toHaveCount(1);
  const yoga = noteOf("hugo", YOGA);
  await expect
    .poll(async () => (await mcp("hugo").read(yoga))?.title)
    .toBe("Clase de yoga y pilates");

  await ev(page, "Dentista").click();
  await input.fill("x".repeat(10_001));
  await expect(page.locator(".popover [role=alert]")).toHaveText("Máximo 10.000 caracteres");
  await page.reload();
  await expect(ev(page, "Dentista")).toHaveCount(1);

  // A new event whose id comes from the server while its title is being typed.
  let answer = () => {};
  const held = new Promise<void>((go) => {
    answer = go;
  });
  await page.route("**/api/apply", async (r) => {
    await held;
    await r.continue();
  });
  const cols = await page.locator(".cols-viewport").boundingBox();
  if (!cols) throw new Error("no grid");
  const x = cols.x + cols.width * (5.5 / 7);
  await page.mouse.move(x, cols.y + 40);
  await page.mouse.down();
  await page.mouse.move(x, cols.y + 100, { steps: 6 });
  await page.mouse.up();
  await expect(input).toBeFocused();
  await page.keyboard.type("Paseo por el");
  const id = () =>
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    page.evaluate(() => (window as any).__app.getState().popoverId as string);
  expect(await id()).toMatch(/^ev-/);
  answer();
  await expect.poll(id).toMatch(/^e_/);
  await expect(input).toBeFocused();
  await page.keyboard.type(" río");
  await expect(input).toHaveValue("Paseo por el río");
  await input.press("Enter");
  await expect
    .poll(async () => (await mcp("hugo").read(await id()))?.title)
    .toBe("Paseo por el río");
});

test("a server that fails: the change it refuses goes back and is said, in one event and in a whole series, and the next one is saved; one it never answers waits over a reload; logging out leaves nothing (task 209)", async ({
  page,
}) => {
  await connect(page, "julia");
  const boni = mcp("julia");
  const last = noteOf("julia", "agenda/docencia/2025-10-02 Seminario.md");
  const toast = page.locator(".toast");
  const renameAll = async (to: string) => {
    await (await inColumn(page, "Seminario", 3)).click();
    const input = page.locator(".popover .title-input");
    await input.fill(to);
    await input.press("Enter");
    await page.getByRole("button", { name: "Todos los eventos" }).click();
    await page.keyboard.press("Escape");
  };
  // The server fails for two changes and takes the others.
  await page.route("**/api/apply", (r) =>
    /revisión anual|de acentos/.test(r.request().postData() ?? "")
      ? r.fulfill({ status: 500, contentType: "application/json", body: "{}" })
      : r.continue(),
  );
  await rename(page, "Dentista", "Dentista, revisión anual");
  await expect(toast).toContainText("No se pudo guardar: se ha recargado");
  await expect(ev(page, "revisión anual")).toHaveCount(0);
  await expect(ev(page, "Dentista")).toHaveCount(1);
  await expect(toast).toHaveCount(0, { timeout: 15_000 });
  await renameAll("Seminario de acentos");
  await expect(toast).toContainText("No se pudo guardar: se ha recargado");
  await expect.poll(() => onScreen(page, "Seminario de acentos")).toBe(0);
  await expect.poll(() => onScreen(page, "Seminario")).toBe(2);
  await rename(page, "Guardia", "Guardia de tarde");
  await expect
    .poll(async () => (await boni.read(noteOf("julia", GUARDIA)))?.title)
    .toBe("Guardia de tarde");
  expect((await boni.read(noteOf("julia", DENTISTA)))?.title).toBe("Dentista");
  expect((await boni.read(last))?.title).toBe("Seminario");

  // Now it never answers: what is changed shows, and waits on the device over a reload.
  await page.unroute("**/api/apply");
  await page.route("**/api/apply", () => new Promise(() => {}));
  await rename(page, "Dentista", "Dentista a las cinco");
  await renameAll("Seminario de voces");
  for (const again of [false, true]) {
    if (again) await page.reload();
    await expect(ev(page, "Dentista a las cinco")).toHaveCount(1);
    await expect.poll(() => onScreen(page, "Seminario de voces")).toBe(2);
  }
  expect((await boni.read(last))?.title).toBe("Seminario");
  await page.unroute("**/api/apply");
  await page.reload();
  await expect.poll(async () => (await boni.read(last))?.title).toBe("Seminario de voces");
  await expect
    .poll(async () => (await boni.read(noteOf("julia", DENTISTA)))?.title)
    .toBe("Dentista a las cinco");

  // The account's requests fail while logging out with a calendar it does not have yet.
  await page.route(/\/api\/(account\/externals|logout)$/, (r) =>
    r.fulfill({ status: 500, contentType: "application/json", body: "{}" }),
  );
  // What waited goes out as the page starts, before main.tsx gives the hook.
  await page.waitForFunction(() => "__app" in window);
  await page.evaluate(() =>
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    (window as any).__app.getState().addExternal({
      name: "Club de ejemplo",
      url: "https://calendar.example.com/ical/club/private-7d1e4b/basic.ics",
      color: "#3b82f6",
    }),
  );
  await page.keyboard.press("Control+,");
  await expect(page.locator(".ext-settings")).toContainText("Club de ejemplo");
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(toast).toContainText("no se han guardado");
  await expect(page.locator(".ext-settings")).not.toContainText("Club de ejemplo");
  expect(await page.evaluate(() => JSON.stringify(Object.values(localStorage)))).not.toContain(
    "private-7d1e4b",
  );
});

test("on a phone, in English: a text over the limit, a refused change, the question of a repeated event and logging out offline (task 209)", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 412, height: 860 },
    hasTouch: true,
    isMobile: true,
  });
  const change = await otherDevice("irene");
  const { token } = (await (
    await fetch(`${url}/api/login`, {
      method: "POST",
      body: JSON.stringify({ user: "irene", password: PASSWORD, device: "Android" }),
    })
  ).json()) as { token: string };
  const external = {
    id: "ext-k3v9q2m1",
    name: "Club de ejemplo",
    url: "https://calendar.example.com/ical/club/private-5f2c9a/basic.ics",
    color: "#3b82f6",
  };
  const page = await context.newPage();
  await page.addInitScript(
    ([url, token, external]) => {
      if (localStorage.getItem("boni-calendar:settings")) return;
      localStorage.setItem(
        "boni-calendar:settings",
        JSON.stringify({ locale: "en", server: { url, user: "irene" }, externals: [external] }),
      );
      localStorage.setItem("boni-calendar:server-token", token as string);
    },
    [url, token, external] as const,
  );
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await expect(ev(page, "Tutoría con Ana")).toHaveCount(1);
  const field = page.locator(".popover .title-input");
  const sheetFits = async () => {
    const box = await page.locator(".popover").boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(412);
  };

  // The field's limit, and a tap elsewhere that keeps what was typed.
  await ev(page, "Tutoría con Ana").tap();
  await field.fill("x".repeat(10_001));
  await expect(page.locator(".popover [role=alert]")).toHaveText("Maximum 10,000 characters");
  await expect(page.locator(".popover [role=alert]")).toBeInViewport();
  await sheetFits();
  await page.locator(".topbar").tap({ position: { x: 200, y: 20 } });
  await expect(field).toHaveValue("x".repeat(10_001));
  // The phone's back: the same key the Android app sends (`BACK_JS` in its MainActivity.kt).
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
  await expect(field).toHaveValue("x".repeat(10_001));
  await expect(page.locator(".popover [role=alert]")).toBeInViewport();
  await field.fill("Tutoring Ana");

  // A change refused because another device wrote there first.
  await page.route("**/api/apply", (r) => r.abort("internetdisconnected"));
  await field.press("Enter");
  await page.locator(".popover").getByTitle("Close").tap();
  await expect(ev(page, "Tutoring Ana")).toHaveCount(1);
  await change(noteOf("irene", ANA), { title: "Tutoría con Ana y Eva" });
  await page.unroute("**/api/apply");

  // A repeated event asks which ones, and the question fits.
  await ev(page, "Natación").first().tap();
  await field.fill("Swimming");
  await field.press("Enter");
  const ask = page.getByRole("dialog", { name: "Edit recurring event" });
  await expect(ask).toContainText(
    "This event is part of a series. Which ones does the change apply to?",
  );
  for (const name of ["Only this event", "This and following events", "All events", "Cancel"])
    await expect(ask.getByRole("button", { name })).toBeInViewport({ ratio: 1 });
  await ask.getByRole("button", { name: "Only this event" }).tap();
  const toast = page.locator(".toast");
  await expect(toast).toContainText(
    "The entry changed elsewhere, so it was reloaded and your change was not saved",
  );
  await expect(toast).toBeInViewport({ ratio: 1 });
  await expect(ev(page, "Tutoría con Ana")).toHaveCount(1);
  await expect
    .poll(
      async () =>
        (await mcp("irene").read(noteOf("irene", "agenda/planes/2025-09-17 Natación.md")))?.title,
    )
    .toBe("Swimming");
  await page.locator(".popover").getByTitle("Close").tap();

  // Logging out without a connection, with a calendar the account never got.
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("boni-calendar:account-synced")))
    .toContain("irene");
  await page.route(`${url}/**`, (r) => r.abort("internetdisconnected"));
  await page.evaluate(
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    () => (window as any).__app.getState().updateExternal("ext-k3v9q2m1", { name: "Club" }),
  );
  await page.evaluate(
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    () => (window as any).__app.getState().set({ settingsOpen: true }),
  );
  await page.getByRole("tab", { name: "Data" }).tap();
  await page.getByRole("button", { name: "Log out" }).tap();
  await expect(toast).toContainText(
    "Signed out without a connection: account changes not yet sent (external calendars, preferences) were not saved",
  );
  await expect(toast).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => JSON.stringify(Object.values(localStorage)))).not.toContain(
    "private-5f2c9a",
  );
  await context.close();
});

test("task 245 · two tabs of one browser: what waited in one does not write over what the other changed", async ({
  page,
  context,
}) => {
  await connect(page, "karim");
  // The same session, as a tab opened beside it has it.
  const other = await context.newPage();
  await other.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await expect(ev(other, "Clase de yoga")).toHaveCount(1);
  await other.route("**/api/apply", (r) => r.abort("internetdisconnected"));
  await rename(other, "Clase de yoga", "Yoga sin red");
  await rename(page, "Clase de yoga", "Yoga a las siete");
  const title = async () => (await mcp("karim").read(noteOf("karim", YOGA)))?.title;
  await expect.poll(title).toBe("Yoga a las siete");
  await other.unroute("**/api/apply");
  await rename(other, "Dentista", "Dentista de Ana");
  await expect(other.locator(".toast")).toContainText(CONFLICT);
  await expect(ev(other, "Yoga a las siete")).toHaveCount(1);
  expect(await title()).toBe("Yoga a las siete");
  // What nobody else touched goes, and each goes on writing after the other.
  await expect
    .poll(async () => (await mcp("karim").read(noteOf("karim", DENTISTA)))?.title)
    .toBe("Dentista de Ana");
  await expect(ev(page, "Dentista de Ana")).toHaveCount(1);
  await rename(page, "Dentista de Ana", "Dentista el lunes");
  await expect(ev(other, "Dentista el lunes")).toHaveCount(1);
  // Loaded again, a tab is the same one to the server: what it sent just before is no other's.
  const by: unknown[] = [];
  page.on("request", (r) => r.url().endsWith("/api/apply") && by.push(r.postDataJSON().by));
  await rename(page, "Dentista el lunes", "Dentista el martes");
  await expect.poll(() => by.length).toBeGreaterThan(0);
  const sent = () => new Set(by.map((x) => JSON.stringify(x)));
  await expect(ev(other, "Dentista el martes")).toHaveCount(1);
  await page.reload();
  const before = by.length;
  await rename(page, "Dentista el martes", "Dentista el jueves");
  await expect.poll(() => by.length).toBeGreaterThan(before);
  expect(sent().size).toBe(1);
  await expect(ev(other, "Dentista el jueves")).toHaveCount(1);
});

test("task 246 · several tabs changed without a connection and closed: all of it is saved once it is back, from a tab that stayed open or the next one", async ({
  page,
  context,
}) => {
  await connect(page, "mario");
  const tab = async () => {
    const p = await context.newPage();
    await p.goto(`/?now=${NOW}&tz=Europe/Madrid`);
    await expect(ev(p, "Cena con Marta")).toHaveCount(1);
    return p;
  };
  /** Closed as a person does: its `pagehide` runs. */
  const close = (p: Page) =>
    Promise.all([p.waitForEvent("close"), p.close({ runBeforeUnload: true })]);
  const titles = async () => {
    const all = [YOGA, DENTISTA, ANA, GUARDIA].map((n) => mcp("mario").read(noteOf("mario", n)));
    return (await Promise.all(all)).map((r) => r?.title);
  };
  const [second, third] = [await tab(), await tab()];
  const was = await titles();
  await context.route("**/api/apply", (r) => r.abort("internetdisconnected"));
  await rename(page, "Clase de yoga", "Yoga sin red");
  await rename(second, "Dentista", "Dentista sin red");
  await rename(third, "Tutoría con Ana", "Tutoría sin red");
  await rename(second, "Guardia", "Guardia sin red");
  expect(await titles()).toEqual(was);
  await Promise.all([close(page), close(second)]);
  await context.unroute("**/api/apply");
  const all = ["Yoga sin red", "Dentista sin red", "Tutoría sin red", "Guardia sin red"];
  // The next one sends what the closed ones left, and not what the open one has: that one goes on by itself.
  const next = await tab();
  await expect.poll(titles, { timeout: 15_000 }).toEqual(all);
  for (const title of all) await expect(ev(next, title)).toHaveCount(1);

  // Now the one that stays open is the only one when the connection is back.
  await context.setOffline(true);
  await rename(third, "Yoga sin red", "Yoga otra vez");
  await rename(next, "Dentista sin red", "Dentista otra vez");
  await close(next);
  await context.setOffline(false);
  all.splice(0, 2, "Yoga otra vez", "Dentista otra vez");
  await expect.poll(titles, { timeout: 15_000 }).toEqual(all);
  await expect(ev(third, "Dentista otra vez")).toHaveCount(1);

  // With one connected all along: it looks every minute.
  const connected = await context.newPage();
  await connected.clock.install();
  await connected.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await expect(ev(connected, "Guardia sin red")).toHaveCount(1);
  await third.route("**/api/apply", (r) => r.abort("internetdisconnected"));
  await rename(third, "Guardia sin red", "Guardia otra vez");
  await close(third);
  await connected.clock.runFor(61_000);
  all[3] = "Guardia otra vez";
  await expect.poll(titles, { timeout: 15_000 }).toEqual(all);
  await expect(ev(connected, "Guardia otra vez")).toHaveCount(1);
  // Nothing is left on the device to be sent again over a later change.
  const kept = () =>
    connected.evaluate(() => Object.keys(localStorage).filter((k) => /outbox|:tab:/.test(k)));
  await expect.poll(kept).toEqual([]);
});

for (const phone of [false, true])
  test(`task 245 · with no date column left, the calendar says so, not «Sin conexión», ${phone ? "on a phone, in English" : "on a computer"}`, async ({
    browser,
  }) => {
    const who = "lola";
    const context = await browser.newContext(
      phone
        ? { viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true }
        : { viewport: { width: 1280, height: 800 } },
    );
    const page = await context.newPage();
    const { token } = await (
      await fetch(`${url}/api/login`, {
        method: "POST",
        body: JSON.stringify({ user: who, password: PASSWORD, device: "Móvil de prueba" }),
      })
    ).json();
    // One taken away on its page in Boni («Calendario»), the other by deleting its only date column.
    const none = { date: null, start: null, end: null, endDate: null, endTime: null, time: null };
    const headers = { authorization: `Bearer ${token}` };
    for (const send of [
      () =>
        fetch(`${url}/api/data/types/t_planes/roles`, {
          method: "PUT",
          headers,
          body: JSON.stringify({ roles: none }),
        }),
      () => fetch(`${url}/api/data/types/t_docencia/fields/f_date`, { method: "DELETE", headers }),
    ]) {
      const gone = await send();
      // The second time (the other size), its column has gone already.
      expect([200, 404], await gone.text()).toContain(gone.status);
    }
    const snap = await fetch(`${url}/api/snapshot`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(snap.status).toBe(403);
    await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
    await page.waitForSelector(".ev");
    // The language once in: it is the account's, and what it had would take the place of one chosen before (task 338).
    await page.evaluate(
      async ([to, user, password, locale]) => {
        // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
        const app = (window as any).__app.getState();
        await app.connectServer(to, user, password);
        app.setSettings({ locale });
      },
      [url, who, PASSWORD, phone ? "en" : "es"],
    );
    const notice = page.locator(".vault-notice");
    await expect(notice).toHaveText(
      phone ? "No calendar has a date column" : "Ningún calendario tiene una columna de fecha",
    );
    const box = (await notice.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(phone ? 390 : 1280);
    await context.close();
  });
