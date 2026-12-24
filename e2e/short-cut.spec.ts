import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { calendarDef } from "../apps/server/src/seed.test-util.ts";
import { mcpOf, seedAccount } from "./server-data.ts";

/**
 * A short cut of the network, with a real server (task 215): what is changed meanwhile is said to wait and goes by
 * itself when the network is back, once each and with nothing else done; and what cannot be kept (a value its field
 * does not take, a text half typed as the window closes, a name given in two tabs) is said. An account a test, all
 * invented.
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
] as const;
type Account = (typeof ACCOUNTS)[number];

const note = (title: string, date: string, start: string, more = "") =>
  `---\ntitle: "${title}"\ndate: "${date}"\nstartTime: "${start}"\nendTime: "${String(Number(start.slice(0, 2)) + 1).padStart(2, "0")}${start.slice(2)}"\ntimezone: "Europe/Madrid"\n${more}---\n`;
const SERIES =
  'series: "s-mf3k8q1-r2d7w"\nseries_rule: "FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=2025-10-02"\n';
const NOTES: Record<string, string> = {
  "agenda/docencia/tutoria.md": note(
    "Tutoría con Ana",
    "2025-09-17",
    "16:00",
    'Sala: "B-1"\ncreditos: 6\nEnlace: "https://example.com/tutoria"\n',
  ),
  "agenda/docencia/yoga.md": note("Clase de yoga", "2025-09-18", "18:00"),
  "agenda/docencia/guardia.md": note("Guardia", "2025-09-15", "10:00"),
  "agenda/planes/cena.md": note("Cena con Marta", "2025-09-20", "20:00"),
  ...Object.fromEntries(
    ["09-16", "09-18", "09-23", "09-25", "09-30", "10-02"].map((d) => [
      `agenda/docencia/seminario-${d}.md`,
      note("Seminario", `2025-${d}`, "12:00", SERIES),
    ]),
  ),
};
const TUTORIA = "agenda/docencia/tutoria.md";
const YOGA = "agenda/docencia/yoga.md";
const GUARDIA = "agenda/docencia/guardia.md";
const seminario = (d: string) => `agenda/docencia/seminario-${d}.md`;

let dir: string;
let proc: ChildProcess | null = null;
let url: string;
const ids = new Map<Account, Map<string, string>>();
const mcps = new Map<Account, ReturnType<typeof mcpOf>>();
const mcp = (who: Account) => mcps.get(who) as ReturnType<typeof mcpOf>;
const idOf = (who: Account, path: string) => ids.get(who)?.get(path) as string;

test.beforeAll(async () => {
  // An account a test, each seeded in a second or two: on a loaded machine more than a test's own limit.
  test.setTimeout(180_000);
  dir = mkdtempSync(join(tmpdir(), "boni-e2e-cut-"));
  const docencia = calendarDef("docencia", "Docencia", "agenda/docencia");
  const planes = calendarDef("planes", "Planes", "agenda/planes");
  const { location: _, ...mapping } = planes.mapping;
  const types = [
    {
      key: "docencia",
      name: "Docencia",
      folder: "agenda/docencia/",
      calendar: {
        ...docencia,
        columns: [
          ...docencia.columns,
          { id: "sala", name: "Sala", type: "text" },
          { id: "cr", name: "creditos", type: "text" },
          { id: "lk", name: "Enlace", type: "url" },
        ],
      },
    },
    {
      key: "planes",
      name: "Planes",
      folder: "agenda/planes/",
      // A collection without a place.
      calendar: {
        ...planes,
        columns: planes.columns.filter((c) => c.id !== "location"),
        mapping,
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
  await expect(ev(page, "Cena con Marta")).toHaveCount(1);
}

/** What the server has, as another device of the account reads it: the titles of all its events, in order. */
async function onServer(who: Account) {
  const call = async (path: string, init: RequestInit = {}) =>
    (await fetch(`${url}${path}`, init)).json();
  const { token } = await call("/api/login", {
    method: "POST",
    body: JSON.stringify({ user: who, password: PASSWORD, device: "Móvil de prueba" }),
  });
  const headers = { authorization: `Bearer ${token}` };
  return {
    headers,
    titles: async () => {
      const snap = await call("/api/snapshot", { headers });
      return (snap.rows as { values: { title: string } }[]).map((r) => r.values.title).sort();
    },
  };
}
/** Changes a field of «Docencia» in Boni (its table's column menu): its name or its type. */
async function changeField(who: Account, name: string, to: { name?: string; type?: string }) {
  const { headers } = await onServer(who);
  const { types } = (await (await fetch(`${url}/api/data/types`, { headers })).json()) as {
    types: { id: string; name: string; fields: { id: string; name: string }[] }[];
  };
  const docencia = types.find((t) => t.name === "Docencia");
  const field = docencia?.fields.find((f) => f.name === name);
  const r = await fetch(`${url}/api/data/types/${docencia?.id}/fields/${field?.id}`, {
    method: "PUT",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify(to),
  });
  expect(r.ok).toBe(true);
}
const SEEDED = [
  "Cena con Marta",
  "Clase de yoga",
  "Guardia",
  ...Array.from({ length: 6 }, () => "Seminario"),
  "Tutoría con Ana",
];

const ev = (page: Page, title: string) => page.locator(".ev", { hasText: title });
const title = (page: Page) => page.locator(".popover .title-input");
const cut = (page: Page) => page.locator(".topbar .title-note");
const toast = (page: Page) => page.locator(".toast");
const row = (page: Page, name: string) =>
  page.locator(".popover .prop-row").filter({ has: page.getByText(name, { exact: true }) });
const close = async (page: Page) => {
  await page.locator(".popover").getByTitle("Cerrar").click();
  await expect(page.locator(".popover")).toHaveCount(0);
};

async function rename(page: Page, from: string, to: string) {
  await ev(page, from).first().click();
  await title(page).fill(to);
  await title(page).press("Enter");
  await close(page);
}
/** A new event, typed in the quick create. */
async function create(page: Page, text: string) {
  await page.keyboard.press("Control+k");
  await page.locator(".palette-input").fill(text);
  await page.locator(".palette-item").first().click();
  await expect(page.locator(".palette-input")).toHaveCount(0);
}
/** Each change sent to the server, as it goes. */
function sends(page: Page) {
  const all: { op: string; title?: string }[] = [];
  page.on("request", (r) => {
    if (!r.url().endsWith("/api/apply")) return;
    for (const c of r.postDataJSON().changes) all.push({ op: c.op, title: c.row?.values?.title });
  });
  return all;
}

test("changed during a short cut: it says so, and all of it goes by itself when the network is back, once each (task 215, problem 34)", async ({
  page,
  context,
}) => {
  await connect(page, "elena");
  const server = await onServer("elena");
  expect(await server.titles()).toEqual(SEEDED);
  await expect(cut(page)).toHaveCount(0);

  await context.setOffline(true);
  await expect(cut(page)).toHaveText("Sin conexión");
  await rename(page, "Tutoría con Ana", "Tutoría con Eva");
  await expect(cut(page)).toHaveText("Sin conexión · 1 cambio por enviar");
  await create(page, "Repaso viernes 11-12");
  await expect(ev(page, "Repaso")).toHaveCount(1);
  if (await page.locator(".popover").count()) await close(page);
  await ev(page, "Guardia").click();
  await page.keyboard.press("Delete");
  await expect(ev(page, "Guardia")).toHaveCount(0);
  await expect(cut(page)).toHaveText(/^Sin conexión · \d cambios por enviar$/);
  await page.keyboard.press("Control+,");
  await expect(page.locator(".modal")).toContainText("Sin conexión: se ve la última copia · ");
  await expect(page.locator(".modal")).not.toContainText("En directo");
  expect(await server.titles()).toEqual(SEEDED);

  // Back, with Settings open and nothing touched.
  const sent = sends(page);
  await context.setOffline(false);
  const after = [
    "Cena con Marta",
    "Clase de yoga",
    "Repaso",
    ...SEEDED.filter((t) => t === "Seminario"),
    "Tutoría con Eva",
  ];
  await expect.poll(server.titles, { timeout: 5_000 }).toEqual(after);
  await expect(page.locator(".modal")).toContainText("En directo");
  await expect(page.locator(".modal")).not.toContainText("por enviar");
  await expect(cut(page)).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Live again: what changes in Boni arrives, and what is changed here goes at once.
  await mcp("elena").call("set_properties", {
    id: idOf("elena", YOGA),
    properties: { Título: "Clase de pilates" },
  });
  await expect(ev(page, "Clase de pilates")).toHaveCount(1);
  await rename(page, "Repaso", "Repaso de álgebra");
  await expect.poll(server.titles).toContain("Repaso de álgebra");
  // Nothing was sent twice, and a reload finds nothing left.
  expect(sent.filter((c) => c.op === "remove")).toHaveLength(1);
  expect(sent.filter((c) => c.title === "Repaso").length).toBeLessThanOrEqual(1);
  await page.reload();
  await expect(ev(page, "Repaso de álgebra")).toHaveCount(1);
  await expect(ev(page, "Tutoría con Eva")).toHaveCount(1);
  expect(await server.titles()).toHaveLength(SEEDED.length);
});

test("the server takes a change and the network goes before its answer: sent again, it is there once (task 215)", async ({
  page,
}) => {
  await connect(page, "bruno");
  const server = await onServer("bruno");
  let lost = 0;
  // The first two requests arrive whole and their answers do not.
  await page.route("**/api/apply", async (r) => {
    if (lost++ >= 2) return r.continue();
    await r.fetch();
    await r.abort("connectionreset");
  });
  await create(page, "Repaso viernes 11-12");
  await expect(cut(page)).toContainText("1 cambio por enviar");
  await expect.poll(server.titles).toContain("Repaso");
  if (await page.locator(".popover").count()) await close(page);
  await rename(page, "Repaso", "Repaso de álgebra");
  await expect(cut(page)).toHaveCount(0, { timeout: 20_000 });
  expect(lost).toBeGreaterThan(2);
  await expect.poll(server.titles).toEqual([...SEEDED, "Repaso de álgebra"].sort());
  await expect(toast(page)).toHaveCount(0);
  await expect(ev(page, "Repaso de álgebra")).toHaveCount(1);
});

test("a cut the browser does not notice, and a request that hangs in it: sent again without a touch, also what waited over a reload (task 215)", async ({
  page,
  context,
}) => {
  await connect(page, "carla");
  const server = await onServer("carla");
  // The server is out of reach though the device has a network (a private network that dropped).
  await page.route(`${url}/**`, (r) => r.abort("connectionrefused"));
  await rename(page, "Clase de yoga", "Clase de pilates");
  await expect(cut(page)).toHaveText("Sin conexión · 1 cambio por enviar");
  await page.reload();
  await expect(ev(page, "Clase de pilates")).toHaveCount(1);
  await expect(cut(page)).toHaveText("Sin conexión · 1 cambio por enviar");
  await page.unroute(`${url}/**`);
  await expect.poll(server.titles, { timeout: 20_000 }).toContain("Clase de pilates");
  await expect(cut(page)).toHaveCount(0);

  // One that never answers is let go as the network comes back.
  await page.route("**/api/apply", () => new Promise(() => {}));
  await rename(page, "Guardia", "Guardia de tarde");
  await context.setOffline(true);
  await expect(cut(page)).toContainText("Sin conexión");
  await page.unroute("**/api/apply");
  await context.setOffline(false);
  await expect.poll(server.titles, { timeout: 5_000 }).toContain("Guardia de tarde");
  await expect(cut(page)).toHaveCount(0);
  expect(await server.titles()).toHaveLength(SEEDED.length);
});

test("a value its field cannot keep goes back to what it was and is said by its name, now or after a cut (task 215)", async ({
  page,
  context,
}) => {
  const boni = async () => (await mcp("dario").read(idOf("dario", TUTORIA)))?.properties;
  // Its column was a text and Boni keeps numbers there since.
  await changeField("dario", "creditos", { type: "number" });
  await expect.poll(boni).toMatchObject({ creditos: 6 });
  await connect(page, "dario");
  await ev(page, "Tutoría con Ana").click();
  const write = async (name: string, text: string) => {
    const field = row(page, name).locator("input");
    await field.fill(text);
    await field.press("Enter");
  };
  await write("creditos", "seis");
  await expect(toast(page)).toContainText("No se guardó «seis»: no vale para «creditos»");
  await expect(row(page, "creditos").locator("input")).toHaveValue("6");
  await write("Enlace", "apuntes de Ana");
  await expect(toast(page)).toContainText("No se guardó «apuntes de Ana»: no vale para «Enlace»");
  expect(await boni()).toMatchObject({ creditos: 6, Enlace: "https://example.com/tutoria" });

  // Made during a cut, it is said when the network is back; what was good of it is kept.
  await expect(toast(page)).toHaveCount(0, { timeout: 15_000 });
  await context.setOffline(true);
  await write("Sala", "C-3");
  await write("creditos", "ocho");
  await context.setOffline(false);
  await expect(toast(page)).toContainText("No se guardó «ocho»: no vale para «creditos»");
  await expect.poll(boni).toMatchObject({ creditos: 6, Sala: "C-3" });
  await expect(row(page, "Sala").locator("input")).toHaveValue("C-3");
});

test("a repeated event half typed as the window closes: it asks which ones when it opens, and saves the text (task 215)", async ({
  page,
}) => {
  await connect(page, "elsa");
  const boni = async (d: string) => (await mcp("elsa").read(idOf("elsa", seminario(d))))?.title;
  const ask = page.getByRole("dialog", { name: "Editar evento recurrente" });
  await ev(page, "Seminario").first().click();
  await title(page).fill("Seminario de voces");
  await page.reload();
  await expect(ask).toContainText("Al cerrar quedó sin guardar: «Seminario de voces»");
  await ask.getByRole("button", { name: "Todos los eventos" }).click();
  await expect.poll(() => boni("10-02")).toBe("Seminario de voces");
  await expect.poll(() => boni("09-16")).toBe("Seminario de voces");
  await expect(ask).toHaveCount(0);

  // A property: only what was typed is saved, not the others as they were (another device wrote them meanwhile).
  if (await page.locator(".popover").count()) await close(page);
  await ev(page, "Seminario de voces").first().click();
  await row(page, "Sala").locator("input").fill("C-3");
  await page.goto("about:blank");
  for (const d of ["09-16", "09-18"])
    await mcp("elsa").call("set_properties", {
      id: idOf("elsa", seminario(d)),
      properties: { creditos: "4" },
    });
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await expect(ask).toContainText("Al cerrar quedó sin guardar: «C-3»");
  await ask.getByRole("button", { name: "Todos los eventos" }).click();
  const values = async (d: string) =>
    (await mcp("elsa").read(idOf("elsa", seminario(d))))?.properties;
  for (const d of ["09-16", "09-18"])
    await expect.poll(() => values(d)).toMatchObject({ Sala: "C-3", creditos: "4" });
  await expect.poll(() => values("10-02")).toMatchObject({ Sala: "C-3" });

  // Asked once: said no, it is not asked again.
  if (await page.locator(".popover").count()) await close(page);
  await ev(page, "Seminario de voces").first().click();
  await title(page).fill("Seminario de nada");
  await page.reload();
  await expect(ask).toBeVisible();
  await ask.getByRole("button", { name: "Cancelar" }).click();
  await page.reload();
  await expect(ev(page, "Cena con Marta")).toHaveCount(1);
  await expect(ask).toHaveCount(0);
  expect(await boni("09-23")).toBe("Seminario de voces");

  // Its event deleted meanwhile: what was typed is not lost in silence.
  await ev(page, "Seminario de voces").first().click();
  await title(page).fill("Seminario perdido");
  await page.goto("about:blank");
  const { headers } = await onServer("elsa");
  for (const d of ["09-16", "09-18"])
    await fetch(`${url}/api/data/rows/${idOf("elsa", seminario(d))}`, {
      method: "DELETE",
      headers,
    });
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await expect(toast(page)).toContainText("«Seminario perdido» se borró en otro sitio");
  await expect(ask).toHaveCount(0);
  await toast(page).getByRole("button", { name: "Conservar" }).click();
  await expect(ev(page, "Seminario perdido")).toHaveCount(1);
});

test("«Lugar» only where the calendar has one, and a field renamed in Boni is still its property (task 215)", async ({
  page,
}) => {
  await connect(page, "fabio");
  await ev(page, "Cena con Marta").click();
  await expect(row(page, "Avisos").or(row(page, "Repetir")).first()).toBeVisible();
  await expect(row(page, "Lugar")).toHaveCount(0);
  await close(page);
  await ev(page, "Tutoría con Ana").click();
  await expect(row(page, "Lugar")).toHaveCount(1);
  await expect(row(page, "Sala").locator("input")).toHaveValue("B-1");

  await changeField("fabio", "Sala", { name: "Aula magna" });
  // Here too, without a reload, with its value; and what is typed in it goes to the same field.
  const field = row(page, "Aula magna").locator("input");
  await expect(field).toHaveValue("B-1");
  await expect(row(page, "Sala")).toHaveCount(0);
  await field.fill("B-2");
  await field.press("Enter");
  await expect
    .poll(async () => (await mcp("fabio").read(idOf("fabio", TUTORIA)))?.properties)
    .toMatchObject({ "Aula magna": "B-2" });
  expect((await mcp("fabio").read(idOf("fabio", TUTORIA)))?.properties).not.toHaveProperty("Sala");
});

test("a calendar renamed in two tabs: the last name stays, and that tab says which one it replaced (task 215)", async ({
  page,
  context,
}) => {
  await connect(page, "gala");
  const tab = await context.newPage();
  await tab.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await expect(ev(tab, "Cena con Marta")).toHaveCount(1);
  const name = (p: Page) =>
    p.locator(".modal .setting", { hasText: "Nombre del calendario" }).locator("input");
  for (const p of [page, tab]) {
    const cal = p.locator(".cal-list .cal-row", { hasText: "Docencia" });
    await cal.hover();
    await cal.locator(".gear").click();
  }
  await name(page).fill("Escrito aquí");
  await name(tab).fill("Cambiado allí");
  await name(tab).press("Enter");
  await expect(page.locator(".cal-list")).toContainText("Cambiado allí");
  await expect(toast(tab)).toHaveCount(0);
  await name(page).press("Enter");
  await expect(toast(page)).toContainText(
    "También cambió en otro sitio: se llamaba «Cambiado allí»",
  );
  await expect(tab.locator(".cal-list")).toContainText("Escrito aquí");
});

test("on a phone, in English: the cut is said within the bar, and the question of a text half typed fits (task 215)", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 360, height: 740 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  const { headers, titles } = await onServer("hugo");
  await page.addInitScript(
    ([url, token]) => {
      if (localStorage.getItem("boni-calendar:settings")) return;
      localStorage.setItem(
        "boni-calendar:settings",
        JSON.stringify({ locale: "en", server: { url, user: "hugo" } }),
      );
      localStorage.setItem("boni-calendar:server-token", token as string);
    },
    [url, headers.authorization.slice("Bearer ".length)] as const,
  );
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await expect(ev(page, "Tutoría con Ana")).toHaveCount(1);
  await context.setOffline(true);
  await ev(page, "Tutoría con Ana").tap();
  await title(page).fill("Tutoring Ana");
  await title(page).press("Enter");
  await page.locator(".popover").getByTitle("Close").tap();
  await expect(cut(page)).toHaveText("Offline · 1 change to send");
  await expect(cut(page)).toBeInViewport({ ratio: 1 });
  expect(await cut(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await context.setOffline(false);
  await expect.poll(titles, { timeout: 5_000 }).toContain("Tutoring Ana");
  await expect(cut(page)).toHaveCount(0);

  // A value not kept, of more than the notice has room for.
  await ev(page, "Tutoring Ana").tap();
  const link = row(page, "Enlace").locator("input");
  await link.fill(`notes ${"of the class ".repeat(12)}`);
  await link.press("Enter");
  await expect(toast(page)).toContainText(
    /“notes of the class [a-z ]+…” was not saved: “Enlace” can't hold it/,
  );
  await expect(toast(page)).toBeInViewport({ ratio: 1 });
  await expect(link).toHaveValue("https://example.com/tutoria");
  await page.locator(".popover").getByTitle("Close").tap();

  await page.getByRole("button", { name: /^Seminario, Thursday, September 18/ }).tap();
  await title(page).fill(`Seminar ${"of voices ".repeat(60)}`);
  await page.reload();
  const ask = page.getByRole("dialog", { name: "Edit recurring event" });
  await expect(ask).toContainText("Not saved when you closed: “Seminar of voices");
  for (const name of ["Only this event", "This and following events", "All events", "Cancel"])
    await expect(ask.getByRole("button", { name })).toBeInViewport({ ratio: 1 });
  await context.close();
});

test("the phone's week, a list, with a server: a cut, a change made elsewhere, one refused and a reload (task 235)", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  const { headers, titles } = await onServer("irene");
  await page.addInitScript(
    ([url, token]) => {
      if (localStorage.getItem("boni-calendar:settings")) return;
      localStorage.setItem(
        "boni-calendar:settings",
        JSON.stringify({ server: { url, user: "irene" } }),
      );
      localStorage.setItem("boni-calendar:server-token", token as string);
    },
    [url, headers.authorization.slice("Bearer ".length)] as const,
  );
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await expect(ev(page, "Tutoría con Ana")).toHaveCount(1);
  await page.locator(".view-picker > button").tap();
  await page.getByRole("menuitemradio", { name: /^Semana/ }).tap();
  const inList = (title: string) => page.locator(".wl-ev", { hasText: title });
  await expect(inList("Cena con Marta")).toHaveCount(1);
  const retitle = async (from: string, to: string) => {
    await inList(from).tap();
    await title(page).fill(to);
    await title(page).press("Enter");
    await page.locator(".popover").getByTitle("Cerrar").tap();
  };

  await context.setOffline(true);
  await retitle("Guardia", "Guardia de tarde");
  await expect(inList("Guardia de tarde")).toHaveCount(1);
  await expect(cut(page)).toHaveText("Sin conexión · 1 cambio por enviar");
  await context.setOffline(false);
  await expect.poll(titles, { timeout: 5_000 }).toContain("Guardia de tarde");

  // Changed in Boni while the list is open.
  await mcp("irene").call("set_properties", {
    id: idOf("irene", YOGA),
    properties: { Título: "Clase de pilates" },
  });
  await expect(inList("Clase de pilates")).toHaveCount(1);
  await expect(inList("Clase de yoga")).toHaveCount(0);

  // Refused by the server: the list goes back to what it has, and it is said.
  await page.route("**/api/apply", (r) => r.fulfill({ status: 500, json: { error: "internal" } }));
  await retitle("Cena con Marta", "Cena con Eva");
  await expect(toast(page)).toBeVisible();
  await expect(inList("Cena con Marta")).toHaveCount(1);
  await page.unroute("**/api/apply");

  // Half typed as the window closes: saved, and the week is still the list.
  await inList("Tutoría con Ana").tap();
  await title(page).fill("Tutoría con Eva");
  await page.reload();
  await expect(inList("Tutoría con Eva")).toHaveCount(1);
  await expect.poll(titles).toContain("Tutoría con Eva");
  await context.close();
});
