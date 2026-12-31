import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { calendarDef } from "../apps/server/src/seed.test-util.ts";
import { openData, signIn } from "./calendar-page.ts";
import { mcpOf, seedAccount } from "./server-data.ts";

/**
 * «Propiedades del calendario» with a server account (task 210): the name and the calendar's own properties are still
 * there after a reload, one with a column in Boni is shown and only taken out, and what is refused goes back in sight.
 * A real server (apps/server) with an invented account.
 */
const NOW = "2025-09-17T14:29";
const PASSWORD = "una contraseña larga de ejemplo";
const CLASS = "agenda/docencia/clase.md";
const OTHER = "agenda/docencia/otra.md";
test.describe.configure({ mode: "serial" });

let dir: string;
let proc: ChildProcess | null = null;
let url: string;
let id: string;
let other: string;
let mcp: ReturnType<typeof mcpOf>;

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-e2e-properties-"));
  const ids = seedAccount(
    dir,
    "elena",
    PASSWORD,
    [
      {
        key: "docencia",
        name: "Docencia",
        folder: "agenda/docencia/",
        fields: { Nivel: { type: "select", options: ["alto", "bajo"] } },
        calendar: calendarDef("docencia", "Docencia", "agenda/docencia"),
      },
    ],
    {
      [CLASS]:
        '---\ntitle: "Clase del servidor"\ndate: "2025-09-17"\nstartTime: "09:00"\nendTime: "10:00"\ntimezone: "Europe/Madrid"\nNivel: alto\n---\n',
      [OTHER]:
        '---\ntitle: "Otra clase"\ndate: "2025-09-18"\nstartTime: "09:00"\nendTime: "10:00"\ntimezone: "Europe/Madrid"\nNivel: bajo\n---\n',
    },
  );
  id = ids.get(CLASS) as string;
  other = ids.get(OTHER) as string;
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
  mcp = mcpOf(dir, () => url, "elena");
});

test.afterAll(() => {
  proc?.kill();
  rmSync(dir, { recursive: true, force: true });
});

async function connect(page: Page) {
  await page.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await signIn(page, url, "elena", PASSWORD);
  await openData(page);
  await expect(page.locator(".modal")).toContainText("En directo");
  await page.keyboard.press("Escape");
}
const modal = (page: Page) => page.locator(".modal");
async function openProperties(page: Page) {
  const row = page.locator(".cal-list .cal-row").first();
  await row.hover();
  await row.locator(".gear").click();
  await expect(modal(page)).toBeVisible();
}
const setting = (page: Page, label: string) => modal(page).locator(".setting", { hasText: label });
const calendarName = (page: Page) => setting(page, "Nombre del calendario").locator("input");
const properties = (page: Page) => modal(page).locator(".schema-main input");
const names = (page: Page) =>
  properties(page).evaluateAll((all) => all.map((i) => (i as HTMLInputElement).value));
const typeOf = (page: Page, i: number) =>
  modal(page).locator(".schema-row").nth(i).locator(".schema-main select");
/** Every change is in the server: nothing says «Guardando…» any more. */
const saved = (page: Page) => expect(modal(page).getByText("Guardando…")).toHaveCount(0);
async function reload(page: Page) {
  await page.reload();
  await expect(page.locator(".ev", { hasText: "Clase del servidor" })).toHaveCount(1);
}

test("the name and a new property are there after a reload; with a value it is Boni's column, only taken out here", async ({
  page,
}) => {
  await connect(page);
  await openProperties(page);
  // Renamed by clicking the next control, as one does: that click is not lost.
  await calendarName(page).fill("Mis clases");
  await modal(page).getByRole("button", { name: "Añadir propiedad" }).click();
  await expect(properties(page)).toHaveCount(1);
  await properties(page).first().fill("Aula");
  await modal(page).getByRole("button", { name: "Añadir propiedad" }).click();
  await expect(properties(page)).toHaveCount(2);
  await properties(page).nth(1).fill("Turno");
  await properties(page).nth(1).blur();
  await typeOf(page, 1).selectOption({ label: "Opción" });
  await modal(page).getByRole("button", { name: "Añadir opción" }).click();
  await modal(page).locator(".option-edit input").fill("Mañana");
  await modal(page).locator(".option-edit input").blur();
  await saved(page);
  await expect(page.locator(".cal-list")).toContainText("Mis clases");

  await reload(page);
  await expect(page.locator(".cal-list")).toContainText("Mis clases");
  await openProperties(page);
  await expect(calendarName(page)).toHaveValue("Mis clases");
  await expect.poll(() => names(page)).toEqual(["Aula", "Turno"]);
  await expect(modal(page).locator(".option-edit input")).toHaveValue("Mañana");
  await page.keyboard.press("Escape");

  // A value in each: Boni's record has them under their names, the option by its word.
  await page.locator(".ev", { hasText: "Clase del servidor" }).click();
  const prop = (name: string) => page.locator(".popover .prop-row", { hasText: name });
  await prop("Aula").locator("input").fill("B-12");
  await prop("Aula").locator("input").blur();
  await prop("Turno").getByRole("button").first().click();
  await page.getByText("Mañana", { exact: true }).click();
  await expect
    .poll(async () => (await mcp.read(id))?.properties)
    .toMatchObject({ Aula: "B-12", Turno: "Mañana" });
  const said = Object.keys((await mcp.read(id))?.properties ?? {});
  expect(said.filter((k) => /^[po]-?m/.test(k))).toEqual([]);

  // Both have their column now, by their name: what the collection has is changed in Boni.
  await reload(page);
  await openProperties(page);
  for (const i of [0, 1]) {
    await expect(properties(page).nth(i)).toBeDisabled();
    await expect(typeOf(page, i)).toBeDisabled();
  }
  await expect(modal(page).locator(".option-edit input")).toBeDisabled();
  await expect(modal(page).getByRole("button", { name: "Añadir opción" })).toBeDisabled();
  await modal(page).locator(".schema-row").first().getByTitle("Quitar propiedad").click();
  await expect.poll(() => names(page)).toEqual(["Turno"]);
  await saved(page);
  await reload(page);
  await openProperties(page);
  await expect.poll(() => names(page)).toEqual(["Turno"]);
  // Out of the calendar only: the record keeps it.
  expect((await mcp.read(id))?.properties).toMatchObject({ Aula: "B-12", Turno: "Mañana" });
});

test("what is refused or does not arrive goes back to what the server has, and says so; the collection's roles are not offered", async ({
  page,
}) => {
  await connect(page);
  await openProperties(page);
  const toast = page.locator(".toast");
  // A name another property has.
  await modal(page).getByRole("button", { name: "Añadir propiedad" }).click();
  await expect(properties(page)).toHaveCount(2);
  await expect(properties(page).nth(1)).toBeEnabled();
  await properties(page).nth(1).fill("Turno");
  await properties(page).nth(1).blur();
  await expect(toast).toContainText("Nombre repetido");
  await expect.poll(() => names(page)).toEqual(["Turno", "Sin título"]);

  // Without a connection: the name on the screen is again the server's.
  await page.route("**/api/collections/**", (r) => r.abort());
  await calendarName(page).fill("Perdido");
  await calendarName(page).blur();
  await expect(toast).toContainText("No se pudo guardar");
  await expect(calendarName(page)).toHaveValue("Mis clases");
  await expect(page.locator(".cal-list")).not.toContainText("Perdido");
  // The colour too, here and in the calendar's menu.
  const on = modal(page).locator(".swatch.pick.on").first();
  const colour = await on.getAttribute("aria-label");
  await modal(page).locator(".swatch.pick:not(.on)").first().click();
  await expect(on).toHaveAttribute("aria-label", colour as string);
  await page.unroute("**/api/collections/**");

  // The day and the times are the collection's: shown, not changed here, and it says where. Its box is (D-173).
  for (const role of ["Fecha", "Hora de inicio", "Hora de fin"])
    await expect(modal(page).getByLabel(role, { exact: true })).toBeDisabled();
  await expect(modal(page)).toContainText("se eligen en Boni, en la página de la colección");
  await expect(modal(page).getByLabel("Tareas", { exact: true })).toHaveCount(0);
  await expect(modal(page).getByRole("combobox", { name: "Casilla" })).toBeEnabled();
  await expect(typeOf(page, 0).locator("option", { hasText: "Proyecto" })).toHaveCount(0);
  // The link to external events is the calendar's own.
  await modal(page).getByLabel("Evento externo", { exact: true }).selectOption("Sin título");
  await expect.poll(() => names(page)).toEqual(["Turno"]);
  await saved(page);
  await reload(page);
  await openProperties(page);
  await expect(
    modal(page).getByLabel("Evento externo", { exact: true }).locator("option:checked"),
  ).toHaveText("Sin título");
});

test("a colour from the calendar's menu is there after a reload", async ({ page }) => {
  await connect(page);
  const row = page.locator(".cal-list .cal-row").first();
  await row.click({ button: "right" });
  const other = page.locator(".ctx-colors .swatch:not(.on)").first();
  const colour = await other.evaluate((e) => getComputedStyle(e).getPropertyValue("--c"));
  const answered = page.waitForResponse((r) => r.url().endsWith("/api/collections/color"));
  await other.click();
  expect((await answered).ok()).toBe(true);
  await reload(page);
  await expect(row.locator(".swatch")).toHaveCSS("--c", colour);
});

test("a property by the name of a column shows it; Ctrl+Z after that rewrites no event", async ({
  page,
}) => {
  await connect(page);
  // An edit in the undo history, then a property over «Nivel», which changes the form of every event.
  await page.locator(".ev", { hasText: "Otra clase" }).click();
  await page.locator(".popover .title-input").fill("Otra clase editada");
  await page.locator(".popover .title-input").blur();
  await expect.poll(async () => (await mcp.read(other))?.title).toBe("Otra clase editada");
  await page.keyboard.press("Escape");
  await openProperties(page);
  const at = await properties(page).count();
  await modal(page).getByRole("button", { name: "Añadir propiedad" }).click();
  await expect(properties(page)).toHaveCount(at + 1);
  await properties(page).nth(at).fill("nivel");
  await properties(page).nth(at).blur();
  await expect(properties(page).nth(at)).toHaveValue("Nivel");
  await expect(properties(page).nth(at)).toBeDisabled();
  await expect(typeOf(page, at)).toBeDisabled();
  await expect(typeOf(page, at)).toHaveValue("select");
  await saved(page);
  await page.keyboard.press("Escape");

  let written = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/apply")) written++;
  });
  await page.keyboard.press("Control+z");
  // A write after it, so that anything Ctrl+Z sent is in the server too.
  await page.locator(".ev", { hasText: "Clase del servidor" }).click();
  const nivel = page.locator(".popover .prop-row", { hasText: "Nivel" });
  await expect(nivel).toContainText("alto");
  await nivel.getByRole("button").first().click();
  await page.locator(".choice-menu .menu-item", { hasText: "bajo" }).click();
  await expect
    .poll(async () => (await mcp.read(id))?.properties)
    .toMatchObject({ Nivel: "bajo", Aula: "B-12" });
  expect(written).toBe(1);
  expect(await mcp.read(other)).toMatchObject({
    title: "Otra clase editada",
    properties: { Nivel: "bajo" },
  });
});

const definition = "**/api/collections/definition";
const saving = (page: Page) => modal(page).getByText("Guardando…");
/** The calendar's name now, as the server has it. */
const nameNow = async (page: Page) =>
  (await page.locator(".cal-list .cal-row .cal-name").first().textContent()) as string;

test("a change with no answer in 15 seconds, or made offline, goes back to what the server has and says so", async ({
  page,
  context,
}) => {
  // The page's own clock, moved by the test: nobody waits the 15 seconds.
  await page.clock.install();
  await connect(page);
  const name = await nameNow(page);
  await openProperties(page);
  const toast = page.locator(".toast");
  let asked = 0;
  await page.route(definition, () => {
    asked++; // and never answered
  });
  await calendarName(page).fill("Sin respuesta");
  await calendarName(page).press("Enter");
  await expect(saving(page)).toBeVisible();
  await expect.poll(() => asked).toBe(1);
  await expect(toast).toHaveCount(0);
  await page.clock.fastForward(15_000);
  await expect(toast).toContainText("No se pudo guardar");
  await expect(calendarName(page)).toHaveValue(name);
  await expect(saving(page)).toHaveCount(0);
  await page.clock.fastForward(5_000);
  await expect(toast).toHaveCount(0);
  await page.unroute(definition);
  // How a done one looks (D-173) goes the same way.
  const done = "**/api/collections/done";
  const chosen = modal(page).getByRole("radio", { name: "Tachada" });
  await page.route(done, () => {
    asked++;
  });
  await modal(page).getByText("Atenuada", { exact: true }).click();
  await expect.poll(() => asked).toBe(2);
  await page.clock.fastForward(15_000);
  await expect(toast).toContainText("No se pudo guardar");
  await expect(chosen).toBeChecked();
  await page.clock.fastForward(5_000);
  await expect(toast).toHaveCount(0);
  await page.unroute(done);

  await context.setOffline(true);
  await modal(page).getByText("Atenuada", { exact: true }).click();
  await expect(toast).toContainText("No se pudo guardar");
  await expect(chosen).toBeChecked();
  await page.clock.fastForward(5_000);
  await expect(toast).toHaveCount(0);
  await calendarName(page).fill("Sin conexión");
  await calendarName(page).press("Enter");
  await expect(toast).toContainText("No se pudo guardar");
  await expect(calendarName(page)).toHaveValue(name);
  await context.setOffline(false);
  // Neither was kept to be sent later.
  await reload(page);
  await expect(page.locator(".cal-list")).toContainText(name);
});

test("changed in two tabs: what is typed stays, the last one saved is in both, and quick create reads the name of now", async ({
  page,
  context,
}) => {
  await connect(page);
  const tab = await context.newPage();
  await tab.goto(`/?now=${NOW}&tz=Europe/Madrid`);
  await expect(tab.locator(".ev", { hasText: "Clase del servidor" })).toHaveCount(1);
  await openProperties(page);
  await openProperties(tab);
  const count = await properties(page).count();

  await calendarName(page).fill("Escrito aquí");
  await calendarName(tab).fill("Cambiado allí");
  await calendarName(tab).press("Enter");
  await expect(page.locator(".cal-list")).toContainText("Cambiado allí");
  await expect(calendarName(page)).toHaveValue("Escrito aquí");
  await calendarName(page).press("Enter");
  await expect(calendarName(tab)).toHaveValue("Escrito aquí");
  await expect(page.locator(".cal-list")).toContainText("Escrito aquí");

  // A property made in one is in the other; taken out while its name is typed there, it goes there too.
  await modal(tab).getByRole("button", { name: "Añadir propiedad" }).click();
  await expect(properties(page)).toHaveCount(count + 1);
  await properties(page).last().fill("A medio escribir");
  await modal(tab).getByTitle("Quitar propiedad").last().click();
  await expect(properties(page)).toHaveCount(count);
  expect(await names(page)).toEqual(await names(tab));

  // Quick create, open while the calendar's name changes: the preview follows, before anything is made.
  await tab.keyboard.press("Escape");
  await tab.keyboard.press("Control+k");
  await tab.locator(".palette-input").fill("Repaso mañana 10-11 #escrito");
  const inCalendar = tab.locator(".palette-preview .chip", { hasText: "en Escrito aquí" });
  await expect(inCalendar).toBeVisible();
  await calendarName(page).fill("Mis clases");
  await calendarName(page).press("Enter");
  await expect(inCalendar).toHaveCount(0);
  await expect(tab.locator(".palette-item").first()).toHaveText("Crear evento: Repaso #escrito");
  await expect(tab.locator(".palette-preview .chip.missing")).toHaveText(
    "No existe el calendario «escrito»",
  );
});

test("reloaded with a name typed, or on its way and not in the server yet: the server's name, whole", async ({
  page,
}) => {
  await connect(page);
  const name = await nameNow(page);
  await openProperties(page);
  await calendarName(page).fill("A medio escribir");
  await reload(page);
  await expect(page.locator(".cal-list")).toContainText(name);
  await openProperties(page);
  await expect(calendarName(page)).toHaveValue(name);

  await page.route(definition, () => {}); // on its way: it does not arrive
  await calendarName(page).fill("De camino");
  await calendarName(page).press("Enter");
  await expect(saving(page)).toBeVisible();
  await reload(page);
  await expect(page.locator(".cal-list")).toContainText(name);
  await openProperties(page);
  await expect(calendarName(page)).toHaveValue(name);
  await expect(saving(page)).toHaveCount(0);
});

test("Esc closes without saving the name typed; Tab and a click outside save it, and Tab follows the screen", async ({
  page,
}) => {
  await connect(page);
  const name = await nameNow(page);
  let sent = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/collections/definition")) sent++;
  });
  const focused = page.locator(":focus");
  await openProperties(page);
  await calendarName(page).fill("No lo quiero");
  await page.keyboard.press("Escape");
  await expect(modal(page)).toHaveCount(0);
  // The keyboard is the calendar's again.
  await page.keyboard.press("m");
  await expect(page.locator(".mchip").first()).toBeVisible();
  await page.keyboard.press("w");
  await openProperties(page);
  await expect(calendarName(page)).toHaveValue(name);
  expect(sent).toBe(0);

  // The name, then the first colour; in a property, its name, its type and the button that takes it out.
  await calendarName(page).fill("Clases con Tab");
  await page.keyboard.press("Tab");
  await expect(modal(page).locator(".swatch.pick").first()).toBeFocused();
  await saved(page);
  await expect(page.locator(".cal-list")).toContainText("Clases con Tab");
  const count = await properties(page).count();
  await modal(page).getByRole("button", { name: "Añadir propiedad" }).click();
  await expect(properties(page)).toHaveCount(count + 1);
  await properties(page).last().fill("Sede");
  await page.keyboard.press("Tab");
  await expect(focused).toHaveAttribute("aria-label", /^Tipo: /);
  await page.keyboard.press("Tab");
  await expect(focused).toHaveAttribute("title", "Quitar propiedad");
  await saved(page);
  await expect(properties(page).last()).toHaveValue("Sede");
  await page.keyboard.press("Enter");
  await expect(properties(page)).toHaveCount(count);

  await calendarName(page).fill(name);
  await page.mouse.click(5, 5);
  await expect(modal(page)).toHaveCount(0);
  await expect(page.locator(".cal-list")).toContainText(name);
});

test("a name, a property or an option takes 80 characters, in its field and in the server", async ({
  page,
}) => {
  await connect(page);
  await openProperties(page);
  const long = "Nombre largo ".repeat(10);
  const kept = long.slice(0, 80);
  const paste = async (input: ReturnType<typeof calendarName>) => {
    await input.click();
    await input.press("Control+a");
    await page.keyboard.insertText(long);
    await expect(input).toHaveValue(kept);
    await input.blur();
    await saved(page);
  };
  await paste(calendarName(page));
  const count = await properties(page).count();
  await modal(page).getByRole("button", { name: "Añadir propiedad" }).click();
  await expect(properties(page)).toHaveCount(count + 1);
  await paste(properties(page).last());
  await typeOf(page, count).selectOption({ label: "Opción" });
  await modal(page).locator(".schema-row").last().getByText("Añadir opción").click();
  const option = modal(page).locator(".schema-row").last().locator(".option-edit input");
  await paste(option);
  await reload(page);
  await openProperties(page);
  await expect(calendarName(page)).toHaveValue(kept.trim());
  await expect(properties(page).last()).toHaveValue(kept.trim());
  await expect(option).toHaveValue(kept.trim());
  await modal(page).getByTitle("Quitar propiedad").last().click();
  await expect(properties(page)).toHaveCount(count);
  await calendarName(page).fill("Mis clases");
  await calendarName(page).press("Enter");
  await saved(page);
});

test.describe("on a phone, in English", () => {
  test.use({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });

  test("the properties fit the screen, and say in English what is refused and what is Boni's", async ({
    page,
  }) => {
    await connect(page);
    await page.locator(".topbar .icon-btn").first().tap();
    const name = await nameNow(page);
    await page.evaluate(() =>
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      (window as any).__app.getState().setSettings({ locale: "en" }),
    );
    await page.locator(".cal-list .cal-row .gear").first().tap();
    await expect(modal(page).getByRole("heading").first()).toHaveText(`${name} properties`);
    const box = await modal(page).boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 412).toBe(true);
    for (const label of ["Calendar name", "Calendar color", "Split by", "Start time", "Tasks"])
      await expect(setting(page, label).first()).toBeVisible();
    for (const head of ["Calendar view", "Other properties"])
      await expect(modal(page).getByRole("heading", { name: head })).toBeVisible();

    // What the collection has is shown and not changed here.
    await expect(modal(page).getByLabel("Start time", { exact: true })).toBeDisabled();

    const count = await properties(page).count();
    const add = modal(page).getByRole("button", { name: "Add property" });
    for (const [i, typed] of ["Room", "room"].entries()) {
      await add.tap();
      await expect(properties(page)).toHaveCount(count + i + 1);
      await expect(properties(page).last()).toHaveValue("Untitled");
      await properties(page).last().fill(typed);
      await properties(page).last().press("Enter");
    }
    const toast = page.locator(".toast");
    await expect(toast).toHaveText("Name already in use");
    await expect(toast).toBeInViewport({ ratio: 1 });
    await expect(properties(page).last()).toHaveValue("Untitled");
    for (const left of [1, 0]) {
      await modal(page).getByTitle("Remove property").last().tap();
      await expect(properties(page)).toHaveCount(count + left);
    }
  });
});
