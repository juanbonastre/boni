/**
 * Ajustes › «Conexiones» as a person uses it (docs/internet.md §12, D-183): a service asked with its key, where each datum
 * goes, the table and the automation that «Crear» makes, and what is not lost when something fails. Nothing is asked of any
 * site: the stand-in answers as an invented meter (`webs` of fixtures.ts). What the server keeps and refuses is
 * apps/server/src/webKeys.test.ts's; what the form works out, apps/boni-web/src/automations/connection.test.ts's.
 */
import { expect, type Page, test } from "@playwright/test";
import { SHOTS } from "./automations-kit.ts";
import { elsewhere, fault, type Options, openApp } from "./fixtures.ts";

const SECRET = "clave-inventada-0001";
const SITE = "api.contador.example";
const ADDRESS = `https://${SITE}/lecturas`;
const READINGS = Array.from({ length: 48 }, (_, i) => ({
  instante: `2026-11-${String(1 + Math.floor(i / 24)).padStart(2, "0")}T${String(i % 24).padStart(2, "0")}:00:00Z`,
  tarifa: ["Valle", "Llano", "Punta"][i % 3],
  consumo: { kwh: 0.25 + (i % 10) },
  estimada: i % 7 === 0,
  tramos: [1, 2],
}));
const METER: NonNullable<Options["webs"]> = {
  accepts: SECRET,
  rows: [{ contrato: "A-1", lecturas: READINGS }],
  lists: [{ path: "$/lecturas", n: 48, fields: ["instante", "tarifa", "consumo", "estimada"] }],
};
const KEY = { id: "k_01jcontador000000000001", site: SITE, header: "Authorization", bearer: true };

const pane = (page: Page) => page.locator("#settings-pane");
const button = (page: Page, name: string | RegExp) =>
  pane(page).getByRole("button", { name, exact: true });
const field = (page: Page, name: string) => pane(page).getByLabel(name, { exact: true });
const line = (page: Page, name: string) => pane(page).locator(".setting").filter({ hasText: name });
async function enter(page: Page) {
  await page.getByRole("button", { name: "Ajustes", exact: true }).first().click();
  await page.locator(".modal").getByRole("tab", { name: "Conexiones" }).click();
}
async function open(page: Page, webs: Options["webs"] = METER, more: Partial<Options> = {}) {
  await openApp(page, "/?still", { webs, ...more });
  await enter(page);
}
async function written(page: Page, name = "Contador", address = ADDRESS) {
  await button(page, "Conexión nueva").click();
  await field(page, "Nombre").fill(name);
  await field(page, "Dirección").fill(address);
  await field(page, "Dirección").blur();
}
async function withKey(page: Page, key = SECRET) {
  await field(page, "Clave").selectOption({ label: "Clave nueva" });
  await field(page, "La clave que te da el servicio").fill(key);
}
const came = (page: Page) => pane(page).locator(".connection-came");
/** What the app sent: «METHOD path {json}». */
const bodies = (page: Page): Promise<string[]> =>
  page.evaluate(() => (window as unknown as { __bodies?: string[] }).__bodies ?? []);
/** Every draft the app sent, whole, the last one last. */
const drafts = async (page: Page) =>
  (await bodies(page))
    .filter((b) => /^PUT api\/agent\/automations\/[^/ ]+\/draft /.test(b))
    .map((b) => JSON.parse(b.replace(/^\S+ \S+ /, "")).automation);
const inside = (page: Page) =>
  pane(page).evaluate((el) => {
    const box = el.getBoundingClientRect();
    return [...el.querySelectorAll("button, input, select, p, span")]
      .filter((x) => {
        const r = x.getBoundingClientRect();
        return r.width > 1 && (r.right > box.right + 0.5 || r.left < box.left - 0.5);
      })
      .map((x) => x.textContent || x.getAttribute("aria-label"));
  });

test("IN-38 · a service with its key: what came, its table and its automation are made with one press, and the list says how it goes", async ({
  page,
}) => {
  await open(page);
  await expect(pane(page)).toContainText("consulta una web cada cierto tiempo");
  await written(page);
  await field(page, "Nombre").focus();
  await page.keyboard.press("Tab");
  await expect(field(page, "Dirección")).toBeFocused();
  await expect(button(page, "Crear")).toBeDisabled();
  await expect(pane(page)).toContainText(`${SITE} verá la dirección de internet de tu casa`);
  await withKey(page);
  await button(page, "Consultar").click();
  await expect(came(page)).toContainText("Contestó con 48 filas");
  // What the key is does not stay on the screen, nor where it was written.
  expect(await page.content()).not.toContain(SECRET);
  await expect(field(page, "Clave")).toHaveValue(/^k_/);
  await expect(pane(page)).toContainText("1 dato es una lista");
  await expect(field(page, "Tipo de «instante»")).toHaveValue("datetime");
  await expect(field(page, "Tipo de «consumo › kwh»")).toHaveValue("number");
  await expect(pane(page).getByLabel("Instante", { exact: true })).toBeChecked();
  await page.screenshot({ path: `${SHOTS}/connection-new.png` });
  await field(page, "Guardar «estimada»").uncheck();
  await field(page, "Columna de «consumo › kwh»").fill("Consumo");
  await pane(page).getByRole("button", { name: "Cada hora" }).click();
  await expect(pane(page).locator(".connection-says")).toHaveText(
    `Consultará ${SITE} al crearla y después cada hora, y guardará en «Contador».`,
  );
  await button(page, "Crear").click();
  await expect(line(page, "Contador").first()).toContainText(SITE);
  await expect(page.locator(".toast")).toContainText("Conexión creada");
  await expect(field(page, "Encendida: Contador")).toBeChecked();
  await expect(line(page, "Contador").first()).toContainText("Última consulta", {
    timeout: 15_000,
  });
  await expect(pane(page).getByRole("region", { name: "Claves" })).toContainText(
    "La usa «Contador»",
  );
  const sent = await bodies(page);
  const table = sent.find((b) => b.startsWith("POST api/data/types "));
  expect(JSON.parse(table?.slice("POST api/data/types ".length) ?? "")).toEqual({
    name: "Contador",
    title: "Tarifa",
    columns: [
      { name: "Instante", type: "datetime" },
      { name: "Consumo", type: "number" },
    ],
  });
  const doc = (await drafts(page)).at(-1);
  expect(doc.steps.map((s: { type: string }) => s.type)).toEqual(["schedule", "web", "collection"]);
  expect(doc.steps[1].params).toMatchObject({
    address: [ADDRESS],
    list: "$/lecturas",
    required: [{ field: "instante" }],
  });
  expect(doc.steps[2].params).toMatchObject({
    action: "upsert",
    match: [{ field: "instante" }],
  });
  // The key goes once, in the request that keeps it, and no draft carries it.
  expect(sent.filter((b) => b.includes(SECRET)).map((b) => b.split(" ")[1])).toEqual([
    expect.stringMatching(/^api\/agent\/webs\/keys\/k_/),
  ]);
  await button(page, "Abrir: Contador").click();
  await expect(page.locator(".modal")).toHaveCount(0);
  await expect(page.locator(".react-flow__node")).toHaveCount(3);
});

test("IN-30 · a key the service does not take is said, and the one written after it takes its place", async ({
  page,
}) => {
  await open(page);
  await written(page);
  await withKey(page, "corta");
  await field(page, "La clave que te da el servicio").blur();
  await expect(pane(page)).toContainText("Una clave tiene 8 letras como mínimo");
  await expect(button(page, "Consultar")).toBeDisabled();
  await field(page, "La clave que te da el servicio").fill("clave-inventada-mala");
  await button(page, "Consultar").click();
  await expect(pane(page).locator(".form-error")).toContainText("no acepta la clave");
  await field(page, "La clave que te da el servicio").fill(SECRET);
  await button(page, "Consultar").click();
  await expect(came(page)).toContainText("48 filas");
  await expect(field(page, "Clave").locator("option")).toHaveText([
    "Sin clave",
    "Contador",
    "Clave nueva",
  ]);
});

test("IN-35 · a key is of its site: with another address it is not offered, and what came is of another question", async ({
  page,
}) => {
  await open(page, { ...METER, accepts: undefined, keys: [{ ...KEY, name: "La del contador" }] });
  await written(page);
  await field(page, "Clave").selectOption({ label: "La del contador" });
  await button(page, "Consultar").click();
  await expect(came(page)).toBeVisible();
  await field(page, "Dirección").fill("https://otra.example.org/lecturas");
  await expect(pane(page)).toContainText("consulta otra vez");
  await expect(field(page, "Clave")).toHaveValue("");
  await expect(field(page, "Clave").locator("option")).toHaveText(["Sin clave", "Clave nueva"]);
  await expect(button(page, "Crear")).toBeDisabled();
});

test("IN-39 · in a table of his each datum goes to the column he says, and one that does not fit stops «Crear» saying which", async ({
  page,
}) => {
  await open(page, { ...METER, accepts: undefined });
  await written(page);
  await button(page, "Consultar").click();
  await pane(page).getByLabel("Guardar en").selectOption({ label: "Libros" });
  await expect(pane(page)).toContainText("Falta elegir algún dato que guardar");
  await field(page, "Columna de «instante»").selectOption({ label: "Título" });
  await expect(pane(page).getByLabel("Título", { exact: true })).toBeEnabled();
  await pane(page).getByRole("checkbox", { name: "Título" }).check();
  await field(page, "Columna de «tarifa»").selectOption({ label: "Páginas" });
  await expect(pane(page).locator(".connection-left")).toHaveText(
    "«Valle» no vale para «Páginas»: cambia su tipo",
  );
  await expect(button(page, "Crear")).toBeDisabled();
  await field(page, "Columna de «tarifa»").selectOption({ label: "No guardar" });
  await field(page, "Columna de «consumo › kwh»").selectOption({ label: "Páginas" });
  await button(page, "Crear").click();
  await expect(field(page, "Encendida: Contador")).toBeChecked();
  expect((await bodies(page)).some((b) => b.startsWith("POST api/data/types "))).toBe(false);
  expect((await drafts(page)).at(-1).steps[2].params).toMatchObject({
    collection: "libros",
    match: [{ field: "titulo" }],
  });
});

test("§12.3 · a column deleted elsewhere before «Crear» is said and nothing is published", async ({
  page,
}) => {
  await open(page, { ...METER, accepts: undefined });
  await written(page);
  await button(page, "Consultar").click();
  await pane(page).getByLabel("Guardar en").selectOption({ label: "Libros" });
  await field(page, "Columna de «instante»").selectOption({ label: "Título" });
  await pane(page).getByRole("checkbox", { name: "Título" }).check();
  await field(page, "Columna de «consumo › kwh»").selectOption({ label: "Páginas" });
  await expect(button(page, "Crear")).toBeEnabled();
  await elsewhere(page, "DELETE", "api/data/types/t_libro/fields/f_paginas");
  await button(page, "Crear").click();
  await expect(pane(page).locator(".form-error")).toHaveText(
    "La columna de «consumo › kwh» ya no está en la tabla: elige otra",
  );
  await expect(button(page, "Crear")).toBeDisabled();
  await field(page, "Columna de «consumo › kwh»").selectOption({ label: "No guardar" });
  await expect(button(page, "Crear")).toBeEnabled();
  expect((await bodies(page)).some((b) => b.includes("/publish "))).toBe(false);
});

test("§12.3 · an answer with no rows has nothing to choose from", async ({ page }) => {
  await open(page, { rows: [{ lecturas: [] }], lists: [] });
  await written(page);
  await button(page, "Consultar").click();
  await expect(pane(page).locator(".connection-left")).toHaveText(
    "No ha llegado ningún dato: prueba más tarde",
  );
  await expect(button(page, "Crear")).toBeDisabled();
});

test("IN-35 · a key deleted elsewhere while the form is filled is said, and it is no longer offered", async ({
  page,
}) => {
  await open(page);
  // Longer than a key's name may be: the key is called by its start.
  const name = "Contador de la luz de la casa de la playa que no es la de siempre ".trim();
  await written(page, name);
  await withKey(page);
  await button(page, "Consultar").click();
  await expect(came(page)).toBeVisible();
  const key = await field(page, "Clave").inputValue();
  await elsewhere(page, "DELETE", `api/agent/webs/keys/${key}`);
  await button(page, "Consultar otra vez").click();
  await expect(pane(page).locator(".form-error")).toContainText("ya no está");
  await expect(field(page, "Clave").locator("option")).toHaveText(["Sin clave", "Clave nueva"]);
  await expect(button(page, "Crear")).toBeDisabled();
});

test("IN-38 · a web that only says how something is now keeps when it was asked, which tells its rows apart", async ({
  page,
}) => {
  await open(page, { rows: [{ saldo: 12.5, divisa: "EUR" }], lists: [] });
  await written(page, "Saldo", `https://${SITE}/saldo`);
  await button(page, "Consultar").click();
  await expect(came(page)).toHaveText("Contestó con 1 fila");
  await expect(pane(page).getByLabel("Consultado", { exact: true })).toBeChecked();
  await expect(button(page, "Crear")).toBeEnabled();
});

test("what is written is there after Esc, after another section and after a cut, and «Crear» pressed again repeats nothing", async ({
  page,
}) => {
  await open(page, { ...METER, accepts: undefined });
  await written(page);
  await fault(page, { on: "PUT api/agent/webs/keys/", status: 500 });
  await withKey(page);
  await button(page, "Consultar").click();
  await expect(pane(page).locator(".form-error")).toBeVisible();
  await expect(field(page, "La clave que te da el servicio")).toHaveValue(SECRET);
  await fault(page, null);
  await page.keyboard.press("Escape");
  await expect(button(page, "Conexión nueva")).toBeFocused();
  await page.locator(".modal").getByRole("tab", { name: "Modelos" }).click();
  await page.locator(".modal").getByRole("tab", { name: "Conexiones" }).click();
  await button(page, "Conexión nueva").click();
  await expect(field(page, "Nombre")).toHaveValue("Contador");
  await button(page, "Consultar").click();
  await expect(came(page)).toBeVisible();
  // The table is made and its answer never arrives; then publishing does not.
  await fault(page, { on: "POST api/data/types", lost: true });
  await button(page, "Crear").click();
  await expect(pane(page).locator(".form-error")).toBeVisible();
  await fault(page, { on: "POST api/agent/automations/a_01jejemplo0001/publish", lost: true });
  await button(page, "Crear").click();
  await expect(pane(page).locator(".form-error")).toBeVisible();
  await fault(page, null);
  await button(page, "Crear").click();
  await expect(field(page, "Encendida: Contador")).toBeChecked();
  const all = (await elsewhere(page, "GET", "api/data/types")).body as {
    types: { name: string }[];
  };
  expect(all.types.filter((x) => x.name === "Contador")).toHaveLength(1);
  await expect(pane(page).locator(".connection")).toHaveCount(1);
});

test("one left half made says «Sin terminar» and goes on where it was; «Cancelar» takes it away", async ({
  page,
}) => {
  await open(page, { ...METER, accepts: undefined });
  await written(page);
  await button(page, "Consultar").click();
  await expect(came(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(line(page, "Contador")).toContainText("Sin terminar");
  await button(page, "Seguir: Contador").click();
  await expect(came(page)).toContainText("48 filas");
  await button(page, "Cancelar").click();
  await expect(pane(page).locator(".connection")).toHaveCount(0);
  await button(page, "Conexión nueva").click();
  await expect(field(page, "Nombre")).toHaveValue("");
});

test("one left half made before a reload goes on from its draft; changed elsewhere meanwhile, it is said and nothing is written over", async ({
  page,
}) => {
  const id = "a_01jcontador";
  const steps = [
    {
      id: "s_1",
      name: "Programada",
      type: "schedule",
      params: { rules: [{ key: "r_hora", every: "week", at: "08:30", day: "friday" }] },
    },
    { id: "s_2", name: "Consultar una web", type: "web", params: { address: [ADDRESS] } },
  ];
  const arrows = [{ from: { step: "s_1", output: "main" }, to: { step: "s_2", input: "main" } }];
  await open(
    page,
    { ...METER, accepts: undefined },
    { automations: [{ id, name: "Contador", steps, arrows }] },
  );
  await button(page, "Seguir: Contador").click();
  await expect(field(page, "Nombre")).toHaveValue("Contador");
  await expect(field(page, "Dirección")).toHaveValue(ADDRESS);
  await button(page, "Consultar").click();
  await expect(came(page)).toContainText("48 filas");
  await expect(field(page, "A las")).toHaveValue("08:30");
  page.on("dialog", (d) => void d.accept());
  await page.reload();
  await enter(page);
  await button(page, "Seguir: Contador").click();
  await expect(field(page, "Dirección")).toHaveValue(ADDRESS);
  await button(page, "Consultar").click();
  await expect(came(page)).toContainText("48 filas");
  const now = (await elsewhere(page, "GET", `api/agent/automations/${id}`)).body as {
    rev: number;
    automation: { name: string };
  };
  await elsewhere(page, "PUT", `api/agent/automations/${id}/draft`, {
    rev: now.rev,
    automation: { ...now.automation, name: "Cambiado en otro sitio" },
  });
  await button(page, "Crear").click();
  await expect(pane(page).locator(".form-error")).toContainText("ha cambiado en otro sitio");
  const after = (await elsewhere(page, "GET", `api/agent/automations/${id}`)).body as typeof now;
  expect(after.automation.name).toBe("Cambiado en otro sitio");
});

test("IN-30 · a key is renamed with the key left empty, asked about before it goes, and what fails is said", async ({
  page,
}) => {
  await open(page, { ...METER, keys: [{ ...KEY, name: "Contador" }] });
  await button(page, "Cambiar: Contador").click();
  await field(page, "Nombre").fill("Contador de casa");
  await fault(page, { on: "PUT api/agent/webs/keys/", status: 400, error: "web-key-many" });
  await button(page, "Guardar").click();
  await expect(page.locator(".toast")).toContainText("Ya hay 50 claves");
  await expect(field(page, "Nombre")).toHaveValue("Contador de casa");
  await fault(page, null);
  await button(page, "Guardar").click();
  await expect(line(page, "Contador de casa")).toContainText("No la usa ninguna conexión");
  const sent = (await bodies(page)).filter((b) => b.startsWith("PUT api/agent/webs/keys"));
  expect(sent.at(-1)).not.toContain('"key"');
  const del = pane(page).getByRole("region", { name: "Claves" });
  await fault(page, { on: "DELETE api/agent/webs/keys/", status: 500 });
  await del.getByRole("button", { name: /^Eliminar/ }).click();
  await del.getByRole("button", { name: /^¿Eliminarla/ }).click();
  await expect(page.locator(".toast")).not.toContainText("Clave eliminada");
  await expect(line(page, "Contador de casa")).toBeVisible();
  await fault(page, null);
  await del
    .getByRole("button", { name: /Eliminar/ })
    .first()
    .click();
  const sure = del.getByRole("button", { name: /^¿Eliminarla/ });
  if (await sure.isVisible()) await sure.click();
  await expect(del).toHaveCount(0);
});

test("one that fails says why in the list, and deleting it can be undone", async ({ page }) => {
  await open(
    page,
    { ...METER, keys: [{ ...KEY, name: "Contador" }] },
    {
      automations: [
        {
          id: "a_01jcontador",
          name: "Contador",
          steps: [
            { id: "s_1", name: "Programada", type: "schedule", params: {} },
            {
              id: "s_2",
              name: "Consultar una web",
              type: "web",
              params: { address: [ADDRESS], key: KEY.id },
            },
          ],
          arrows: [],
          published: { versions: 1, enabled: true },
          runs: [
            {
              id: "r_1",
              at: Date.now() - 3_600_000,
              state: "failed",
              error: { code: "step", web: { code: "web.key", detail: { status: 401 } } },
            } as never,
          ],
        },
      ],
    },
  );
  await expect(line(page, "Contador").first()).toContainText("no acepta la clave");
  await pane(page).getByRole("button", { name: "Cambiar la clave" }).click();
  await expect(field(page, "La clave que te da el servicio")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(field(page, "La clave que te da el servicio")).toHaveCount(0);
  // Deleting a key that is in use says first what stops working.
  const kept = pane(page).getByRole("region", { name: "Claves" });
  await kept.getByRole("button", { name: /^Eliminar/ }).click();
  await expect(kept).toContainText("«Contador» dejará de funcionar");
  await expect(kept.getByRole("button", { name: /^¿Eliminarla/ })).toBeVisible();
  await page.locator(".modal").getByRole("tab", { name: "Modelos" }).click();
  await page.locator(".modal").getByRole("tab", { name: "Conexiones" }).click();
  const first = pane(page).locator(".connection");
  await first.getByRole("button", { name: /^Eliminar/ }).click();
  await first.getByRole("button", { name: /^¿Eliminarla/ }).click();
  await expect(first).toHaveCount(0);
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(first).toHaveCount(1);
});

test("on the phone and in English it fits, and it is made the same", async ({ page }) => {
  await openApp(page, "/?still", { webs: { ...METER, accepts: undefined }, language: "en" });
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 780 });
  await expect(page.locator(".m-tabs")).toHaveCount(1);
  await page.locator(".modal").getByRole("tab", { name: "Connections" }).click();
  await button(page, "New connection").click();
  await field(page, "Name").fill("Meter");
  await field(page, "Address").fill(ADDRESS);
  await field(page, "Address").blur();
  await button(page, "Ask").click();
  await expect(came(page)).toContainText("48 rows");
  expect(await inside(page)).toEqual([]);
  await page.screenshot({ path: `${SHOTS}/connection-new-phone.png` });
  await button(page, "Create").click();
  await expect(field(page, "On: Meter")).toBeChecked();
  expect(await inside(page)).toEqual([]);
});

test("a server from before them, and a shared device, have no «Conexiones»", async ({ page }) => {
  await openApp(page, "/?still", { webs: METER, sharedDevice: true });
  await page.getByRole("button", { name: "Ajustes", exact: true }).click();
  await expect(page.locator(".modal").getByRole("tab", { name: "Apariencia" })).toBeVisible();
  await expect(page.locator(".modal").getByRole("tab", { name: "Conexiones" })).toHaveCount(0);
});
