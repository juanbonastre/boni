import { expect, type Page, test } from "@playwright/test";
import { HomeServer, Phone } from "./phone-shell.ts";

/**
 * Opening a collection and writing in it on the phone with no network, as behind a VPN: what is asked is not refused,
 * it is left waiting (task 353, I-51). The page, its copy of the collections and the server are the real ones; the
 * app's side is phone-shell.ts.
 */
test.use({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });
test.setTimeout(90_000);

const TYPE = "t_movimiento";
/** What there is on the device is on the screen by now, long before a request ends by itself (10 s). */
const SOON = { timeout: 8_000 };

let server: HomeServer;
let phone: Phone;
test.beforeEach(async () => {
  server = new HomeServer();
  const expenses = Array.from({ length: 1200 }, (_, i) => {
    const day = String((i % 28) + 1).padStart(2, "0");
    return [
      `movimientos/${i}.md`,
      `---\ndate: 2026-11-${day}\namount: ${i}\n---\n\n# Gasto ${i}\n`,
    ];
  });
  await server.start(
    [
      { key: "categoria", name: "Categorias", folder: "categorias/" },
      {
        key: "movimiento",
        name: "Movimiento",
        folder: "movimientos/",
        // The bank's reference: a column only the first Boni gave its movements, which have «Apuntar gasto» (D-177).
        fields: {
          date: "date",
          amount: "number",
          category: { type: "relation", to: "categoria" },
          bank_ref: "text",
        },
      },
    ],
    { "categorias/cafe.md": "---\nnombre: cafe\n---\n\n# cafe\n", ...Object.fromEntries(expenses) },
  );
  phone = new Phone(server, await server.login("movil-ejemplo"));
});
test.afterEach(() => server.end());

const tab = (page: Page, name: string) =>
  page.locator(".m-tabs").getByRole("button", { name, exact: true }).first();
const plus = (page: Page) => page.locator(".m-fab");
const item = (page: Page, name: string) => page.getByText(name, { exact: true }).first();
const name = (page: Page) => page.getByRole("textbox", { name: "Nombre de la página" });
/** The copy has every collection. */
const copied = () =>
  expect
    .poll(() => phone.asked.filter((a) => a.includes("data/copy?") && !a.includes("whole=")).length)
    .toBeGreaterThan(3);
async function openTable(page: Page) {
  await tab(page, "Páginas").tap();
  await item(page, "Movimiento").tap();
}

const waits = (page: Page) => page.locator(".waits-button");
/** The rows with that title, as the server has them. */
const named = async (title: string) =>
  (await phone.rows(TYPE)).filter((r) => Object.values(r.values).includes(title)).length;
async function find(page: Page, name: string) {
  await page.getByRole("searchbox").fill(name);
  await expect(item(page, name)).toBeVisible(SOON);
}

for (const net of ["airplane", "silent"] as const)
  test(`I-51 · with the copy, ${net === "airplane" ? "in airplane mode" : "with no signal"}: a new row opens to be written, the collection opens again after closing the app, and the row is once on the server`, async ({
    page,
  }) => {
    await phone.open(page);
    await copied();
    await openTable(page);
    await expect(item(page, "Gasto 7")).toBeVisible();

    await phone.network(net);
    await plus(page).tap();
    await expect(name(page)).toBeVisible({ timeout: 3_000 });
    await name(page).fill("Taxi de ejemplo");
    await expect(waits(page)).toHaveAccessibleName("Sin conexión. 1 cambio por enviar", SOON);
    expect(await phone.saidSlow()).toBe(false);

    await phone.reopen();
    await openTable(page);
    await find(page, "Taxi de ejemplo");
    await find(page, "Gasto 7");
    expect(await phone.saidSlow()).toBe(false);

    await phone.network("up");
    await expect.poll(() => named("Taxi de ejemplo"), SOON).toBe(1);
    await expect(waits(page)).toHaveCount(0, SOON);
    expect(await phone.rows(TYPE)).toHaveLength(1201);
    await find(page, "Taxi de ejemplo");
  });

test("I-51 · an expense of «+» noted with the app opened in airplane mode is said kept, waits with it closed, and is once on the server", async ({
  page,
}) => {
  await phone.open(page);
  await copied();
  await phone.network("airplane");
  await phone.reopen();
  await plus(page).tap();
  await page.locator(".m-capture").tap();
  const form = page.getByRole("dialog", { name: "Apuntar gasto" });
  await form.getByRole("textbox", { name: "Importe" }).fill("1");
  await form.getByRole("textbox", { name: "Categoría" }).fill("cafe");
  await form.getByRole("option", { name: "cafe" }).tap(SOON);
  await form.getByRole("button", { name: "Guardar", exact: true }).tap();
  await expect(page.locator(".toast")).toContainText("Sin conexión", SOON);
  await phone.reopen();
  await expect(tab(page, "Páginas")).toBeVisible();
  expect(await phone.saidSlow()).toBe(false);
  await phone.network("up");
  const all = async () => (await phone.rows(TYPE)).length;
  await expect.poll(all, { timeout: 15_000 }).toBe(1201);
  // Sent once more by whatever else sends what waits, it is still the same one.
  await phone.reopen();
  await expect.poll(() => phone.waiting("queue.json")).toBe(0);
  expect(await all()).toBe(1201);
});

for (const net of ["airplane", "silent"] as const)
  test(`I-51 · without the copy, ${net === "airplane" ? "in airplane mode" : "with no signal"}, it is said plainly, and nothing is left halfway: no collection, no row`, async ({
    page,
  }) => {
    phone.keep("offline.json", JSON.stringify({ on: false, out: [] }));
    await phone.open(page);
    await openTable(page);
    await expect(item(page, "Gasto 7")).toBeVisible();
    await phone.network(net);
    await plus(page).tap();
    await expect(page.locator(".toast")).toContainText("Sin conexión: no se ha hecho nada", {
      timeout: 15_000,
    });
    await expect(name(page)).toHaveCount(0);

    await phone.reopen();
    await tab(page, "Páginas").tap();
    await expect(page.locator(".load-failed").first()).toContainText("Sin conexión", SOON);
    expect(await phone.saidSlow()).toBe(false);
    await phone.network("up");
    await item(page, "Movimiento").tap(SOON);
    await expect(item(page, "Gasto 7")).toBeVisible(SOON);
    expect(await phone.rows(TYPE)).toHaveLength(1200);
  });

test("I-51 · with the copy half made, the collection says that it is not on this device, and a row made in it is not lost", async ({
  page,
}) => {
  // Its second part does not come.
  phone.holds = (path) => path.includes(`whole=${TYPE}`) && path.includes("after=");
  await phone.open(page);
  await expect.poll(() => phone.asked.some((a) => a.includes("&after="))).toBe(true);
  await phone.network("airplane");
  phone.holds = null;
  await phone.reopen();
  await openTable(page);
  await expect(page.locator(".load-failed")).toContainText("No está en este equipo", SOON);
  await plus(page).tap();
  await expect(name(page)).toBeVisible({ timeout: 3_000 });
  await name(page).fill("Taxi de ejemplo");
  await expect(waits(page)).toHaveAccessibleName("Sin conexión. 1 cambio por enviar", SOON);
  await phone.reopen();
  expect(await phone.saidSlow()).toBe(false);
  await phone.network("up");
  await expect.poll(() => named("Taxi de ejemplo"), { timeout: 15_000 }).toBe(1);
  expect(await phone.rows(TYPE)).toHaveLength(1201);
});
