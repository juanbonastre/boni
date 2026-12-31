import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { calendarDef } from "../apps/server/src/seed.test-util.ts";
import { openData, PHONE, signIn } from "./calendar-page.ts";
import { proposeEntries, seedAccount, setRoles } from "./server-data.ts";

/**
 * Boni Calendar against Boni (decided 2026-10-22: one truth): an account whose calendar and money are its own
 * collections (invented, as the owner's came into Boni). Its events come from Boni, its edits go to Boni, Boni's own
 * edits reach it live, the inbox's proposals show in it, and "Apuntar gasto" puts the movement into Boni.
 */
const NOW = "2025-09-17T14:29";
const PASSWORD = "una contraseña larga de ejemplo";
test.describe.configure({ mode: "serial" });

const note = (title: string, date: string, start: string, extra = "") =>
  `---\ntitle: "${title}"\ndate: "${date}"\nstartTime: "${start}"\nendTime: "${start.replace(/^(\d\d)/, (h) => String(Number(h) + 1).padStart(2, "0"))}"\ntimezone: "Europe/Madrid"\ncompleted:\n${extra}---\n`;
const CLASS = "agenda/docencia/2025-09-17 Clase del servidor.md";

let dir: string;
let proc: ChildProcess | null = null;
let url: string;
const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => resolve(p));
    });
  });

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-e2e-boni-"));
  seedAccount(
    dir,
    "elena",
    PASSWORD,
    [
      {
        key: "docencia",
        name: "Docencia",
        folder: "agenda/docencia/",
        // A list to split the calendar by («Separar por», D-24).
        fields: {
          area: { type: "select", options: ["Docencia", "Gestiones"] },
          tipo: { type: "select", options: ["Clase", "Tutoría"] },
        },
        calendar: calendarDef("docencia", "Docencia", "agenda/docencia"),
      },
      {
        key: "persona",
        name: "Persona",
        folder: "registros/personas/",
        thirdParty: true,
        // A date that is not its day in the calendar.
        fields: { birthday: "date" },
      },
      { key: "categoria", name: "Categorías", folder: "registros/finanzas/categorias/" },
      {
        key: "movimiento",
        name: "Movimiento",
        folder: "registros/finanzas/movimientos/",
        sensitivity: "sensitive",
        fields: {
          date: "date",
          category: { type: "relation", to: "categoria" },
          people: { type: "relation", to: "persona", many: true },
        },
      },
      // His tasks, with a day no one has chosen for the calendar yet (problem 61).
      {
        key: "tareas",
        name: "Tareas",
        folder: "tareas/",
        fields: { dia: "date", hecha: "checkbox" },
      },
      { key: "nota", name: "Nota", folder: "" },
    ],
    {
      [CLASS]: note("Clase del servidor", "2025-09-17", "09:00", "area: Docencia\ntipo: Clase\n"),
      "agenda/docencia/2025-09-18 Tutoría.md": note(
        "Tutoría",
        "2025-09-18",
        "12:00",
        "area: Gestiones\ntipo: Tutoría\n",
      ),
      // Money: a movement, a person, the categories (rows of Categorías).
      "registros/finanzas/categorias/comida-restaurante.md":
        "---\nnombre: comida/restaurante\n---\n\n# comida/restaurante\n",
      "registros/finanzas/categorias/bebida-cafe.md":
        "---\nnombre: bebida/cafe\n---\n\n# bebida/cafe\n",
      "tareas/pilas.md": "---\ndia: 2025-09-18\nhecha: false\n---\n\n# Comprar pilas\n",
      // As «Nuevo» makes one in Boni: nobody has touched its box (D-140).
      "tareas/plantas.md": "---\ndia: 2025-09-18\n---\n\n# Regar las plantas\n",
      "registros/personas/lucia-ferri.md":
        "---\ntype: person\nsummary: Amiga inventada\n---\n\n# Lucia Ferri\n",
      "registros/finanzas/movimientos/2026/10/2026-10-02-cafe.md":
        '---\ntype: movement\ndate: 2026-10-02\namount: -1.6\ncurrency: EUR\naccount: ing\ncategory: bebida/cafe\nmerchant: "Bar Ejemplo"\npeople: ["[[lucia-ferri]]"]\nstatus: pendiente\nsource: banco\n---\n',
    },
  );
  // Another account, with a collection that has a day and no calendar at all (task 338).
  seedAccount(
    dir,
    "sara",
    PASSWORD,
    [
      { key: "viajes", name: "Viajes", folder: "viajes/", fields: { salida: "date" } },
      // Two dates, none chosen, and no box (D-173).
      { key: "huerto", name: "Huerto", folder: "huerto/", fields: { riego: "date", poda: "date" } },
    ],
    {
      "viajes/lisboa.md": "---\nsalida: 2025-09-18\n---\n\n# Lisboa\n",
      "huerto/higuera.md": "---\npoda: 2025-09-18\n---\n\n# Higuera\n",
      "huerto/olivo.md": "---\npoda: 2025-09-19\n---\n\n# Olivo\n",
    },
  );
  setRoles(dir, 2, "viajes", { date: "salida" });
  // Two proposals waiting in the inbox (as a mail read in the background leaves them: values by field key).
  // Movimiento gets its roles as `roles --apply` gives them: its day makes it a calendar candidate, not a calendar
  // yet, and its amount makes it the money's (D-169).
  setRoles(dir, 1, "movimiento", { date: "date", amount: "amount", category: "category" });
  setRoles(dir, 1, "tareas", { done: "hecha" });
  // Docencia's, as the owner's Agenda has them: an account with roles goes by them alone (D-64).
  setRoles(dir, 1, "docencia", {
    date: "date",
    time: "starttime",
    endTime: "endtime",
    endDate: "enddate",
    done: "completed",
  });
  proposeEntries(dir, 1, "docencia", [
    { title: "Revisión propuesta", date: "2025-09-19", starttime: "10:00", endtime: "11:00" },
    { title: "Entrega hecha", date: "2025-09-19", starttime: "12:00", endtime: "13:00" },
  ]);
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
        // The inbox is the agent's; no model is called here.
        ANTHROPIC_API_KEY: "sk-invented-for-tests",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  await new Promise<void>((resolve, reject) => {
    proc?.stdout?.on("data", (d) => String(d).includes("boni-calendar-server on") && resolve());
    proc?.on("exit", (c) => reject(new Error(`server exited ${c}`)));
  });
});

test.afterAll(() => {
  proc?.kill();
  rmSync(dir, { recursive: true, force: true });
});

async function connect(page: Page, user = "elena", said = "En directo") {
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await signIn(page, url, user, PASSWORD);
  await openData(page);
  await expect(page.locator(".modal")).toContainText(said);
  await page.keyboard.press("Escape");
}
async function token(device = "portatil-boni") {
  const r = await fetch(`${url}/api/login`, {
    method: "POST",
    body: JSON.stringify({ user: "elena", password: PASSWORD, device }),
  });
  return ((await r.json()) as { token: string }).token;
}
type Rows = { rows: { id: string; title?: string; values: Record<string, unknown> }[] };
const rowsOf = async (type: string, h: Record<string, string>) =>
  (await (await fetch(`${url}/api/data/types/${type}/rows`, { headers: h })).json()) as Rows;

test("the calendar comes from Boni: its edits go to Boni", async ({ page }) => {
  await connect(page);
  await expect(page.locator(".ev", { hasText: "Clase del servidor" })).toHaveCount(1);
  await expect(page.locator(".ev", { hasText: "Tutoría" })).toHaveCount(1);
  await page.locator(".ev", { hasText: "Clase del servidor" }).click();
  await page.locator(".popover .title-input").fill("Clase renombrada en el calendario");
  await page.locator(".popover .title-input").press("Enter");
  await page.keyboard.press("Escape");
  // In Boni (its rows, as Boni's own pages see them).
  const h = { authorization: `Bearer ${await token()}` };
  await expect
    .poll(async () => JSON.stringify(await rowsOf("t_docencia", h)))
    .toContain("Clase renombrada en el calendario");
});

test("a new event typed in the calendar is an entry titled as typed, never «Sin título»", async ({
  page,
}) => {
  await connect(page);
  const cols = await page.locator(".cols-viewport").boundingBox();
  if (!cols) throw new Error("no grid");
  const x = cols.x + (cols.width / 7) * 4.5; // Friday 19
  await page.mouse.move(x, cols.y + 300);
  await page.mouse.down();
  await page.mouse.move(x, cols.y + 360, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator(".popover .title-input")).toBeFocused();
  await page
    .locator(".popover .title-input")
    .pressSequentially("Resonancia inventada", { delay: 80 });
  await page.locator(".popover .title-input").press("Enter");
  await page.keyboard.press("Escape");
  const h = { authorization: `Bearer ${await token()}` };
  const titles = async () => {
    const r = await rowsOf("t_docencia", h);
    return r.rows.map((row) => String(row.values.f_title ?? ""));
  };
  await expect
    .poll(async () => (await titles()).filter((t) => t === "Resonancia inventada"), {
      timeout: 40_000,
    })
    .toHaveLength(1);
  expect((await titles()).filter((t) => t === "" || t.startsWith("Sin título"))).toEqual([]);
});

test("Boni's own edits reach the calendar live", async ({ page }) => {
  await connect(page);
  const h = { authorization: `Bearer ${await token()}` };
  const tut = (await rowsOf("t_docencia", h)).rows.find((r) => r.values.f_title === "Tutoría");
  await fetch(`${url}/api/data/rows/${tut?.id}`, {
    method: "PUT",
    headers: h,
    body: JSON.stringify({ values: { f_title: "Tutoría cambiada en Boni" } }),
  });
  await expect(page.locator(".ev", { hasText: "Tutoría cambiada en Boni" })).toHaveCount(1, {
    timeout: 5000,
  });
});

test("a proposal waiting in Boni's inbox shows dashed in the calendar, read only, and goes once decided", async ({
  page,
}) => {
  await connect(page);
  const h = { authorization: `Bearer ${await token()}` };
  const ghost = page.locator(".ev.proposal", { hasText: "Revisión propuesta" });
  await expect(ghost).toHaveCount(1, { timeout: 15_000 });
  await expect(ghost).toHaveCSS("outline-style", "dashed");
  await page
    .locator(".cols-viewport")
    .screenshot({ path: "e2e/screenshots/calendar-proposal.png" });
  // Dragging it moves nothing; its detail has the way to where it is decided, with every field off and no inner code.
  const box = await ghost.boundingBox();
  if (!box) throw new Error("no proposal");
  await page.mouse.move(box.x + box.width / 2, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + 120, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await ghost.boundingBox())?.y).toBe(box.y);
  await ghost.click();
  await expect(page.locator(".popover .detail-kind")).toHaveText("Propuesta");
  await expect(page.locator(".popover .title-input")).toBeDisabled();
  await expect(page.locator(".popover .prop-name", { hasText: /^ID$/ })).toHaveCount(0);
  const opened = page.waitForEvent("popup");
  await page
    .locator(".popover")
    .getByRole("button", { name: "Abrir en la Bandeja de Boni" })
    .click();
  expect((await opened).url()).toMatch(/\/boni\/\?open=proposal(:|%3A)/);
  await (await opened).close();
  await page.keyboard.press("Escape");
  // Still only a proposal: nothing in Boni's rows.
  const rows = (await (
    await fetch(`${url}/api/data/types/t_docencia/rows`, { headers: h })
  ).json()) as { rows: unknown[]; ghosts: unknown[] };
  expect(JSON.stringify(rows.rows)).not.toContain('"Revisión propuesta"');
  expect(JSON.stringify(rows.ghosts)).toContain('"Revisión propuesta"');
  const list = (await (await fetch(`${url}/api/agent/proposals`, { headers: h })).json()) as {
    proposals: {
      id: string;
      card?: { canMarkDone?: boolean; now?: { state: string | null } };
    }[];
  };
  const p = list.proposals.find((x) => JSON.stringify(x).includes("Revisión propuesta"));
  expect(p).toBeTruthy();
  await fetch(`${url}/api/agent/proposals/${p?.id}/reject`, { method: "POST", headers: h });
  await expect(ghost).toHaveCount(0, { timeout: 5000 });
  // «Ya lo hice» on the other one: it is made already done (the calendar's task column), struck through here.
  const done = list.proposals.find((x) => JSON.stringify(x).includes("Entrega hecha"));
  expect(done?.card?.canMarkDone).toBe(true);
  // Its day is gone, so its card says «Ya pasó»; accepting sends the word the card showed, as the Bandeja does
  // (D-57: without it the server answers 409 «changed»).
  expect(done?.card?.now?.state).toBe("past");
  const accepted = await fetch(`${url}/api/agent/proposals/${done?.id}/accept`, {
    method: "POST",
    headers: h,
    body: JSON.stringify({ edits: { done: true }, seen: done?.card?.now?.state }),
  });
  expect(((await accepted.json()) as { error: unknown }).error).toBeNull();
  await expect(page.locator(".ev.done", { hasText: "Entrega hecha" })).toHaveCount(1, {
    timeout: 5000,
  });
  await expect(page.locator(".ev.proposal", { hasText: "Entrega hecha" })).toHaveCount(0);
});

test('"Apuntar gasto": the movement goes into Boni, never as a proposal; Undo takes it out', async () => {
  const h = { authorization: `Bearer ${await token()}` };
  const r = await fetch(`${url}/api/v1/actions`, {
    method: "POST",
    headers: h,
    body: JSON.stringify({
      action: "expenses.capture",
      client_id: "0f8a4c9e-3b5d-4e1a-9c2f-7d6b5a4e3c21",
      values: {
        kind: "gasto",
        amount: 12.5,
        account: "revolut",
        category: "comida/restaurante",
        concept: "Menu con Lucia",
        merchant: "Bar Pepe",
        people: ["lucia-ferri"],
        shared: false,
        date: "2026-10-12",
      },
      created_at: "2026-10-12T18:30:00+02:00",
    }),
  });
  expect(((await r.json()) as { status: string }).status).toBe("ok");
  const rows = JSON.stringify(await rowsOf("t_movimiento", h));
  expect(rows).toContain("Bar Pepe");
  // The owner's own capture is never a proposal in his inbox.
  const inbox = (await (await fetch(`${url}/api/agent/proposals`, { headers: h })).json()) as {
    proposals: unknown[];
  };
  expect(JSON.stringify(inbox.proposals)).not.toContain("menu-con-lucia");
  expect(JSON.stringify(inbox.proposals)).not.toContain("Bar Pepe");
  // A shortcut that saves at once is counted at once; Undo in its notice takes the movement out (the same device).
  const cafe = "5b1d2c3e-4f50-4a6b-8c7d-9e0f1a2b3c4d";
  const saved = await fetch(`${url}/api/v1/actions`, {
    method: "POST",
    headers: h,
    body: JSON.stringify({
      action: "expenses.capture",
      client_id: cafe,
      values: {
        kind: "gasto",
        amount: 1.6,
        account: "efectivo",
        category: "comida/restaurante",
        concept: "Cafe deshecho",
        date: "2026-10-13",
      },
      created_at: new Date().toISOString(),
    }),
  });
  expect(((await saved.json()) as { status: string }).status).toBe("ok");
  const rowsNow = async () => JSON.stringify(await rowsOf("t_movimiento", h));
  expect(await rowsNow()).toContain("Cafe deshecho");
  const other = { authorization: `Bearer ${await token("movil-ejemplo")}` };
  expect(
    (await fetch(`${url}/api/v1/actions/${cafe}`, { method: "DELETE", headers: other })).status,
  ).toBe(404);
  const undone = await fetch(`${url}/api/v1/actions/${cafe}`, { method: "DELETE", headers: h });
  expect(undone.status).toBe(200);
  expect(await rowsNow()).not.toContain("Cafe deshecho");
  expect(
    (await fetch(`${url}/api/v1/actions/${cafe}`, { method: "DELETE", headers: h })).status,
  ).toBe(422);
});

test("the money's collections: the categories are rows of Categorías, and a capture is filed under its row", async () => {
  const h = { authorization: `Bearer ${await token()}` };
  // "Apuntar gasto": the categories from Categorías, the movement into Boni with its category.
  const options = (await (
    await fetch(`${url}/api/v1/options/categories`, { headers: h })
  ).json()) as { options: { value: string }[] };
  expect(options.options.map((o) => o.value)).toEqual(["bebida/cafe", "comida/restaurante"]);
  const r = await fetch(`${url}/api/v1/actions`, {
    method: "POST",
    headers: h,
    body: JSON.stringify({
      action: "expenses.capture",
      client_id: "5b2e7c1a-9d4f-4e8b-a6c3-2f1d0e9b8a77",
      values: {
        kind: "gasto",
        amount: 2.4,
        account: "efectivo",
        category: "bebida/cafe",
        concept: "Cafe con categoria",
        shared: false,
        date: "2026-10-13",
      },
      created_at: "2026-10-13T09:00:00+02:00",
    }),
  });
  expect(((await r.json()) as { status: string }).status).toBe("ok");
  const cafe = (await rowsOf("t_movimiento", h)).rows.find((x) =>
    JSON.stringify(x).includes("Cafe con categoria"),
  );
  expect(cafe).toBeTruthy();
  const cats = await rowsOf("t_categoria", h);
  const cafeCat = cats.rows.find((x) => x.values.f_nombre === "bebida/cafe")?.id;
  expect(cafeCat).toBeTruthy();
  expect(Object.values(cafe?.values ?? {})).toContain(cafeCat);
});

test("«Calendarios»: a dated collection is offered under «Añadir calendario», added it is a calendar, and «Quitar calendario» takes it away with its entries kept", async ({
  page,
}) => {
  await connect(page);
  const list = page.locator(".cal-list");
  await expect(list.locator(".account-name").first()).toHaveText("Calendarios");
  await list.getByRole("button", { name: "Añadir calendario", exact: true }).click();
  const item = list.getByRole("menuitem", { name: /Movimiento/ });
  await expect(item).toBeVisible();
  await item.click();
  await expect(list.locator(".cal-name", { hasText: "Movimiento" })).toBeVisible();
  // Nothing else has its day chosen; one with dates of its own can be added by one of them (D-173).
  await list.getByRole("button", { name: "Añadir calendario", exact: true }).click();
  await expect(list.getByRole("menuitem", { name: "Persona" })).toBeEnabled();
  await expect(list.locator(".menu")).not.toContainText("Sin fecha de Calendario");
  await page.keyboard.press("Escape");
  // Its properties take the calendar away; the movements stay in Boni, and «Deshacer» brings it back as it was.
  const row = list.locator(".cal-row", { hasText: "Movimiento" });
  await row.locator(".gear").click();
  // The colour chosen, not the row's: the list has it only once the server answers, and it may be taken away before.
  const pick = page.locator(".modal .swatch.pick").nth(3);
  const colour = await pick.evaluate((e) => getComputedStyle(e).getPropertyValue("--c"));
  await expect(row.locator(".swatch").first()).not.toHaveCSS("--c", colour);
  await pick.click();
  const remove = async () => {
    await page.locator(".modal").getByRole("button", { name: "Quitar calendario" }).click();
    await expect(list.locator(".cal-name", { hasText: "Movimiento" })).toHaveCount(0);
  };
  await remove();
  await expect(page.locator(".toast")).toContainText("Calendario quitado");
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(row).toHaveCount(1);
  await expect(row.locator(".swatch").first()).toHaveCSS("--c", colour);
  // Refused by the server, it stays and the notice says it.
  const refused = "**/api/collections/remove";
  await page.route(refused, (r) => r.fulfill({ status: 500, body: "{}" }));
  await row.locator(".gear").click();
  await page.locator(".modal").getByRole("button", { name: "Quitar calendario" }).click();
  await expect(page.locator(".toast")).toContainText("No se pudo guardar");
  await expect(row).toHaveCount(1);
  await page.unroute(refused);
  // Ctrl+Z is the same «Deshacer», unless something else was done since.
  await row.locator(".gear").click();
  await remove();
  await page.keyboard.press("Control+z");
  await expect(row).toHaveCount(1);
  await row.locator(".gear").click();
  await remove();
  const h = { authorization: `Bearer ${await token()}` };
  expect((await rowsOf("t_movimiento", h)).rows.length).toBeGreaterThan(0);
});

test("problem 61 · a collection of tasks that is no calendar is offered under the calendars, whether its day is chosen or not (D-173), and «Ahora no» puts it away", async ({
  page,
}) => {
  await connect(page);
  const offer = page.locator(".cal-list .task-offer");
  await expect(offer).toHaveText("«Tareas» no está en el calendario Añadir", {
    useInnerText: true,
  });
  // Nothing was added by itself.
  await expect(page.locator(".bar", { hasText: "Comprar pilas" })).toHaveCount(0);
  // Its day is chosen in Boni meanwhile; back in this window, it is offered as before.
  const h = { authorization: `Bearer ${await token()}` };
  const types = (await (await fetch(`${url}/api/data/types`, { headers: h })).json()) as {
    types: { id: string; fields: { id: string; name: string }[] }[];
  };
  const day = types.types.find((x) => x.id === "t_tareas")?.fields.find((f) => f.name === "dia");
  const set = await fetch(`${url}/api/data/types/t_tareas/roles`, {
    method: "PUT",
    headers: { ...h, "content-type": "application/json" },
    body: JSON.stringify({ roles: { date: day?.id } }),
  });
  expect(set.status).toBe(200);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(offer).toHaveText("«Tareas» no está en el calendario Añadir", {
    useInnerText: true,
  });
  await page.screenshot({ path: "e2e/screenshots/task-offer.png" });
  // Refused, or with no connection: it says so, and the offer is still there.
  for (const broken of [500, null]) {
    await page.route("**/api/collections/add", (r) =>
      broken ? r.fulfill({ status: broken, body: "{}" }) : r.abort(),
    );
    await offer.getByRole("button", { name: "Añadir" }).click();
    await expect(page.locator(".toast")).toBeVisible();
    await expect(offer).toHaveCount(1);
    await page.unroute("**/api/collections/add");
  }
  // A list that cannot be read when coming back takes nothing away.
  await page.route("**/api/collections/candidates", (r) => r.abort());
  const lost = page.waitForEvent("requestfailed");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await lost;
  await expect(offer).toHaveCount(1);
  await page.unroute("**/api/collections/candidates");
  // Another tab has the same offer, and sees it go when it is added here.
  const other = await page.context().newPage();
  await other.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await expect(other.locator(".task-offer")).toBeVisible();
  await page.bringToFront();
  await offer.getByRole("button", { name: "Añadir" }).press("Enter");
  await expect(page.locator(".cal-list .cal-name", { hasText: "Tareas" })).toBeVisible();
  await expect(page.locator(".bar.task", { hasText: "Comprar pilas" })).toHaveCount(1);
  await expect(offer).toHaveCount(0);
  await expect(page.locator(".add-calendar > button")).toBeFocused();
  // All that is kept there is something to do, a box never touched too, and nothing there can be made an event.
  const plants = page.locator(".bar.task", { hasText: "Regar las plantas" });
  await expect(plants).toHaveCount(1);
  await plants.click({ button: "right" });
  const menu = page.getByRole("menu");
  await expect(menu).toContainText("Marcar como hecha");
  await expect(menu).not.toContainText("Convertir en evento");
  await page.keyboard.press("Escape");
  await plants.click();
  await expect(page.locator(".popover .title-input")).toHaveValue("Regar las plantas");
  await expect(page.locator(".popover").getByRole("radiogroup", { name: "Tipo" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(other.locator(".cal-list .cal-name", { hasText: "Tareas" })).toBeVisible();
  await expect(other.locator(".task-offer")).toHaveCount(0);
  await other.close();
  // Taken out by hand, it is not offered again.
  await page.locator(".cal-list .cal-row", { hasText: "Tareas" }).locator(".gear").click();
  await page.locator(".modal").getByRole("button", { name: "Quitar calendario" }).click();
  await expect(page.locator(".cal-list .cal-name", { hasText: "Tareas" })).toHaveCount(0);
  await expect(offer).toHaveCount(0);
  // Another device is asked, once: «Ahora no» stays after opening it again.
  await page.evaluate(() => localStorage.clear());
  await connect(page);
  // On a phone, in English, whole and in reach of a thumb.
  const speak = (locale: string) =>
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    page.evaluate((l) => (window as any).__app.getState().setSettings({ locale: l }), locale);
  const size = page.viewportSize();
  await speak("en");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".sidebar")).toBeHidden();
  await page.locator(".topbar .icon-btn").first().click();
  await expect(offer).toHaveText("“Tareas” is not in the calendar Add", { useInnerText: true });
  const box = await offer.boundingBox();
  expect(box && box.x >= 0 && box.x + box.width <= 390).toBe(true);
  await page.screenshot({ path: "e2e/screenshots/task-offer-phone.png" });
  const saved = page.waitForResponse((r) => r.url().includes("/api/account/prefs"));
  await speak("es");
  await saved;
  if (size) await page.setViewportSize(size);
  await expect(offer).toBeVisible();
  await offer.getByRole("button", { name: "Ahora no: Tareas" }).click();
  await expect(offer).toHaveCount(0);
  const asked = page.waitForResponse("**/api/collections/candidates");
  await page.reload();
  await asked;
  await expect(page.locator(".cal-list .cal-name").first()).toBeVisible();
  await expect(offer).toHaveCount(0);
});

test("an account with no calendar adds its first one here, and signing out ends its session on the server (D-23, A-61, task 338)", async ({
  page,
}) => {
  const undated = "Ningún calendario tiene una columna de fecha";
  await connect(page, "sara", undated);
  // An external calendar added as the connection fails, and the page reloaded: it goes to the account all the same.
  const externals = "**/api/account/externals";
  await page.route(externals, (r) => r.abort("connectionrefused"));
  const sent = page.waitForRequest(externals);
  await page.evaluate(() =>
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    (window as any).__app
      .getState()
      .addExternal({ name: "Festivos", url: "https://festivos.invalid/f.ics", color: "#f00" }),
  );
  const authorization = (await (await sent).allHeaders()).authorization ?? "";
  await page.unroute(externals);
  await page.reload();
  await expect
    .poll(async () => (await fetch(`${url}/api/account`, { headers: { authorization } })).json())
    .toMatchObject({ externals: [{ name: "Festivos" }] });
  const list = page.locator(".cal-list");
  await list.getByRole("button", { name: "Añadir calendario", exact: true }).click();
  await list.getByRole("menuitem", { name: /Viajes/ }).click();
  await expect(list.locator(".cal-name", { hasText: "Viajes" })).toBeVisible();
  await expect(page.locator(".bar", { hasText: "Lisboa" })).toHaveCount(1);
  // The only one taken away and brought back.
  await list.locator(".cal-row", { hasText: "Viajes" }).locator(".gear").click();
  await page.locator(".modal").getByRole("button", { name: "Quitar calendario" }).click();
  await expect(page.locator(".toast")).toContainText("Calendario quitado");
  await expect(page.locator(".vault-notice")).toContainText(undated);
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(page.locator(".bar", { hasText: "Lisboa" })).toHaveCount(1);
  await list.locator(".cal-row", { hasText: "Viajes" }).locator(".gear").click();
  await page.locator(".modal").getByRole("button", { name: "Quitar calendario" }).click();
  await expect(page.locator(".vault-notice")).toContainText(undated);
  // Out, with none again.
  const asked = page.waitForRequest("**/api/logout");
  await page.keyboard.press("Control+,");
  await page.locator(".modal").getByRole("button", { name: "Cerrar sesión" }).click();
  const headers = { authorization: (await (await asked).allHeaders()).authorization ?? "" };
  await expect.poll(async () => (await fetch(`${url}/api/account`, { headers })).status).toBe(401);
});

test("D-173 · from a table with no box: it becomes a calendar by the day chosen, a box is made for it, and which entries are tasks and how a done one looks are his, here and in Boni", async ({
  page,
}) => {
  await connect(page, "sara", "Ningún calendario tiene una columna de fecha");
  const list = page.locator(".cal-list");
  const add = list.getByRole("button", { name: "Añadir calendario", exact: true });
  // Two dates and none chosen: which one is asked, with the keyboard too.
  await add.click();
  await list.getByRole("menuitem", { name: "Huerto" }).press("Enter");
  await expect(list.locator(".menu")).toContainText("Qué fecha usa «Huerto»");
  await expect(list.getByRole("menuitem")).toHaveText(["riego", "poda"]);
  await expect(list.getByRole("menuitem", { name: "riego" })).toBeFocused();
  await list.getByRole("menuitem", { name: "poda" }).click();
  const row = list.locator(".cal-row", { hasText: "Huerto" });
  await expect(row).toHaveCount(1);
  const fig = page.locator(".bar", { hasText: "Higuera" });
  await expect(fig).toHaveCount(1);
  await expect(fig.locator(".ev-check")).toHaveCount(0);

  const modal = page.locator(".modal");
  const box = modal.getByRole("combobox", { name: "Casilla" });
  const pick = (name: string) => modal.getByText(name, { exact: true }).click();
  await row.locator(".gear").click();
  await expect(modal).toContainText("Vale para toda la colección «Huerto», también en Boni.");
  await expect(box.locator("option")).toHaveText(["No se marcan", "Casilla nueva"]);
  await expect(modal.getByText("Una vez hecha")).toHaveCount(0);

  // Refused, with no network, or never answered in time: said, and nothing is marked.
  for (const broken of [500, null]) {
    await page.route("**/api/collections/done", (r) =>
      broken ? r.fulfill({ status: broken, body: "{}" }) : r.abort(),
    );
    await box.selectOption({ label: "Casilla nueva" });
    await expect(page.locator(".toast")).toContainText("No se pudo guardar");
    await expect(box).toHaveValue("");
    await page.unroute("**/api/collections/done");
    await page.locator(".toast").waitFor({ state: "hidden" });
  }
  await box.selectOption({ label: "Casilla nueva" });
  await expect(box.locator("option:checked")).toHaveText("Hecha");
  await expect(modal.getByText("Una vez hecha")).toBeVisible();
  // Every entry is something to do; another tab sees it, and so does this one opened again.
  const other = await page.context().newPage();
  await other.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await expect(other.locator(".bar", { hasText: "Higuera" }).locator(".ev-check")).toHaveCount(1);
  await pick("Atenuada");
  await expect(modal.getByRole("radio", { name: "Atenuada" })).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  await fig.locator(".ev-check").click();
  await expect(fig).toHaveClass(/look-dim/);
  const struck = (p: Page) =>
    p
      .locator(".bar", { hasText: "Higuera" })
      .evaluate((e) =>
        [e, ...e.querySelectorAll("*")].some((x) =>
          getComputedStyle(x).textDecorationLine.includes("line-through"),
        ),
      );
  await expect(other.locator(".bar", { hasText: "Higuera" })).toHaveClass(/look-dim/);
  expect([await struck(page), await struck(other)]).toEqual([false, false]);
  await page.reload();
  await expect(fig).toHaveClass(/look-dim/);

  // Only some: one whose box nobody touched is an event again; the ticked one stays a task.
  await row.locator(".gear").click();
  await pick("Solo algunas");
  await expect(modal.getByRole("radio", { name: "Solo algunas" })).toBeChecked();
  await expect(modal).toContainText("Cada una es evento o tarea");
  await page.keyboard.press("Escape");
  const olive = page.locator(".bar", { hasText: "Olivo" });
  await expect(olive.locator(".ev-check")).toHaveCount(0);
  await expect(fig.locator(".ev-check")).toHaveCount(1);
  // As it was in the other tab.
  await expect(other.locator(".bar", { hasText: "Olivo" }).locator(".ev-check")).toHaveCount(0);
  await other.close();

  // On a phone, in English: whole, and struck through when he says so.
  await page.evaluate(() =>
    // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
    (window as any).__app.getState().setSettings({ locale: "en" }),
  );
  await expect(list.getByRole("button", { name: "Add calendar", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".sidebar")).toBeHidden();
  await page.locator(".topbar .icon-btn").first().click();
  await row.locator(".gear").click();
  await expect(modal).toContainText("Mark as done");
  await modal.getByText("Struck through", { exact: true }).scrollIntoViewIfNeeded();
  for (const el of await modal.locator(".seg, select").all()) {
    const at = await el.boundingBox();
    expect(at && at.x >= 0 && at.x + at.width <= 390).toBe(true);
  }
  // The same as any other: its box alone says it is done, also in the week of a phone.
  await pick("The same");
  await expect(modal.getByRole("radio", { name: "The same" })).toBeChecked();
  await expect(page.locator(".done.look-plain", { hasText: "Higuera" }).first()).toBeAttached();
  await pick("Struck through");
  await expect(modal.getByRole("radio", { name: "Struck through" })).toBeChecked();
  // None: its entries are events, and the column stays to be chosen again.
  const english = modal.getByRole("combobox", { name: "Checkbox" });
  await english.selectOption({ label: "Not marked" });
  await expect(modal.getByText("Once done")).toHaveCount(0);
  await expect(english.locator("option")).toHaveText(["Not marked", "Hecha", "New checkbox"]);
});

test("«Separar por»: a calendar split by a field is a folded group with one calendar per value, their colours kept; whole again", async ({
  page,
}) => {
  await connect(page);
  const list = page.locator(".cal-list");
  await list.locator(".cal-row", { hasText: "Docencia" }).locator(".gear").click();
  const modal = page.locator(".modal");
  await modal.getByLabel("Separar por").selectOption({ label: "area" });
  // The sidebar: the definition as a group («Docencia · por area») with a calendar per option inside.
  await expect(list.locator(".cal-group-head")).toContainText("Docencia");
  await expect(list.locator(".cal-group-by")).toHaveText("por area");
  const members = list.locator(".cal-row.member .cal-name");
  await expect(members.filter({ hasText: /^Docencia$/ })).toHaveCount(1);
  await expect(members.filter({ hasText: /^Gestiones$/ })).toHaveCount(1);
  // The properties stayed on the definition: the calendars by value, each with its colour; one chosen is kept.
  await expect(modal.locator(".schema-member")).toHaveCount(await members.count());
  await modal
    .locator(".schema-member", { hasText: "Gestiones" })
    .getByRole("button", { name: "Gestiones: Naranja" })
    .click();
  const h = { authorization: `Bearer ${await token()}` };
  await expect
    .poll(async () => {
      const snap = (await (await fetch(`${url}/api/snapshot`, { headers: h })).json()) as {
        views: { id: string; color: string; group?: { id: string } }[];
      };
      return snap.views.find((v) => v.id.endsWith("--o-gestiones"))?.color ?? "";
    })
    .toBe("#fb923c");
  await expect(
    list.locator(".cal-row.member", { hasText: "Gestiones" }).locator(".swatch"),
  ).toHaveCSS("--c", "#fb923c");
  await page.keyboard.press("Escape");
  // The group row is the definition's: its gear opens its properties, its eye hides every calendar inside.
  const groupRow = list.locator(".cal-group-row");
  await groupRow.getByRole("button", { name: "Propiedades de Docencia" }).click();
  await expect(modal).toContainText("Propiedades de Docencia");
  await expect(modal.getByLabel("Separar por")).toBeVisible();
  await page.keyboard.press("Escape");
  await groupRow.getByRole("button", { name: "Ocultar todos" }).click();
  await expect(list.locator(".cal-row.member.off")).toHaveCount(await members.count());
  await groupRow.getByRole("button", { name: "Mostrar todos" }).click();
  await expect(list.locator(".cal-row.member.off")).toHaveCount(0);
  // A calendar inside has its own properties: its colour, and the way to the definition's.
  await list.locator(".cal-row.member", { hasText: "Gestiones" }).locator(".gear").click();
  await expect(modal).toContainText("Propiedades de Gestiones");
  await expect(modal.locator(".swatch.pick.on")).toHaveCSS("--c", "#fb923c");
  await modal.getByRole("button", { name: "Ajustes de Docencia" }).click();
  await expect(modal).toContainText("Propiedades de Docencia");
  await page.keyboard.press("Escape");
  // A calendar inside split again, from its own properties: a node under the node, with the kinds found in it.
  await list
    .locator(".cal-row.member", { hasText: /^Docencia$/ })
    .locator(".gear")
    .click();
  await expect(modal).toContainText("Propiedades de Docencia");
  await modal.getByLabel("Separar por").selectOption({ label: "tipo" });
  const inner = list.locator(".cal-group .cal-group");
  await expect(inner.locator(".cal-group-head")).toContainText("Docencia");
  await expect(inner.locator(".cal-group-by")).toHaveText("por tipo");
  // «Clase», and «Sin tipo» when an event of the tests before, made with no kind, is in the area.
  await expect(inner.locator(".cal-row .cal-name").first()).toHaveText("Clase");
  await expect(
    inner.locator(".cal-row .cal-name", { hasNotText: /^(Clase|Sin tipo)$/ }),
  ).toHaveCount(0);
  await expect(list.locator(".cal-row.member", { hasText: /^Gestiones$/ })).toHaveCount(1);
  // Its properties stayed on the node; whole again from there, then the definition whole.
  await expect(modal).toContainText("Propiedades de Docencia");
  await modal.getByLabel("Separar por").selectOption("");
  await expect(list.locator(".cal-group .cal-group")).toHaveCount(0);
  await modal.getByRole("button", { name: "Ajustes de Docencia" }).click();
  // Whole again: one calendar, no group.
  await modal.getByLabel("Separar por").selectOption("");
  await expect(list.locator(".cal-group-head")).toHaveCount(0);
  await expect(list.locator(".cal-row", { hasText: "Docencia" })).toHaveCount(1);
  await page.keyboard.press("Escape");
});

test.describe("on a phone, in English", () => {
  test.use({ ...PHONE, locale: "en-GB" });
  test("a calendar taken away says so and comes back; without a connection it stays", async ({
    page,
  }) => {
    await connect(page);
    await page.evaluate(() =>
      // biome-ignore lint/suspicious/noExplicitAny: test hook exposed by main.tsx
      (window as any).__app.getState().setSettings({ locale: "en" }),
    );
    await page.locator(".topbar .icon-btn").first().tap();
    const list = page.locator(".cal-list");
    await list.getByRole("button", { name: "Add calendar", exact: true }).tap();
    await expect(list.locator(".menu")).not.toContainText("No calendar date: choose it in Boni");
    await list.getByRole("menuitem", { name: "Movimiento" }).tap();
    const row = list.locator(".cal-row", { hasText: "Movimiento" });
    await expect(row).toHaveCount(1);
    const remove = async () => {
      await row.locator(".gear").tap();
      await page.locator(".modal").getByRole("button", { name: "Remove calendar" }).tap();
    };
    await page.route("**/api/collections/remove", (r) => r.abort("internetdisconnected"));
    await remove();
    await expect(page.locator(".toast")).toContainText("Couldn't save");
    await expect(row).toHaveCount(1);
    await page.unroute("**/api/collections/remove");
    await remove();
    await expect(row).toHaveCount(0);
    await expect(page.locator(".toast")).toContainText("Calendar removed");
    await page.locator(".toast").getByRole("button", { name: "Undo" }).tap();
    await expect(row).toHaveCount(1);
    await remove();
    await expect(row).toHaveCount(0);
  });
});
