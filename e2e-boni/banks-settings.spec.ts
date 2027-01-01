import { mkdirSync } from "node:fs";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { LABEL_MAX } from "../apps/server/src/bankLimits.ts";
import { fault, inBrowser, openApp, recorded } from "./fixtures.ts";

/**
 * Ajustes › Bancos (D-123, docs/bancos.md §7): the steps to let Boni read a bank, the banks with their consents, and
 * the movements that wait. Every bank, person and figure here is invented.
 */
const SHOTS = "e2e-boni/screenshots";
mkdirSync(SHOTS, { recursive: true });
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const BACK = "https://boni.example.com/api/agent/banks/callback";
const APP = "00000000-1111-2222-3333-444444444444";
const mark = (w: string) => `${"-".repeat(5)}${w} PRIVATE KEY${"-".repeat(5)}\n`;
const PEM = `${mark("BEGIN")}clave-de-ejemplo\n${mark("END")}`;

const line = (id: string, text: string, amount: number, candidates: string[] = []) => ({
  id,
  date: "2026-12-10",
  amount,
  currency: "EUR",
  text,
  account: "banco azul",
  candidates: candidates.map((title, i) => ({ id: `e_m${i}`, title })),
});
const EMPTY = {
  join: [],
  create: [],
  doubtful: [],
  repeated: [],
  count: { join: 0, create: 0, doubtful: 0, repeated: 0 },
};
const WAITING = {
  join: [line("l1", "PAGO CON TARJETA PANADERIA EL HORNO", -4.2, ["Pan"])],
  create: [
    line("l2", "RECIBO COMPANIA DE LA LUZ DE EJEMPLO SA REF 0001-2222-3333-44445555", -61.35),
    line("l3", "<b>TRANSFERENCIA</b> DE ANA EJEMPLO", 1250),
  ],
  doubtful: [line("l4", "CAFETERIA LA PLAZA", -2.5, ["Café", "Café con Ana"])],
  repeated: [],
  count: { join: 1, create: 2, doubtful: 1, repeated: 0 },
};
const account = (more: Record<string, unknown> = {}) => ({
  key: "cuenta1",
  name: "Cuenta corriente",
  iban4: "4321",
  label: "banco azul",
  on: true,
  from: "2026-10-01",
  lastCheck: Date.now() - HOUR,
  error: null,
  retryAt: 0,
  lost: 0,
  ...more,
});
const bank = (days: number, accounts = [account()], id = "c1", name = "Banco Azul de Ejemplo") => ({
  id,
  bank: { name, country: "ES" },
  validUntil: Date.now() + days * DAY - HOUR,
  expired: days < 0,
  accounts,
});
const banks = (more: Record<string, unknown> = {}) => ({
  banks: {
    configured: true,
    redirect: BACK,
    type: null,
    money: true,
    alone: false,
    reading: false,
    connections: [],
    waiting: EMPTY,
    ...more,
  },
});
const NONE = banks({ configured: false, redirect: null });
const LIST = { list: [{ name: "Banco Azul de Ejemplo" }, { name: "Caja de Prueba", beta: true }] };
const G = "GET api/agent/banks";

const modal = (page: Page) => page.locator(".modal");
async function open(
  page: Page,
  agent: Record<string, unknown[]>,
  more: { language?: "en"; phone?: true } = {},
): Promise<Locator> {
  await openApp(page, "/?still", {
    agent: { "GET api/agent/banks/list": [LIST], ...agent },
    ...(more.language ? { language: more.language } : {}),
  });
  // On a phone «Ajustes» opens from its home; elsewhere, with its keys.
  if (more.phone)
    await page
      .getByRole("button", { name: /^(Ajustes|Settings)$/ })
      .first()
      .tap();
  else {
    await page.locator(".topbar").waitFor();
    await page.keyboard.press("Control+,");
  }
  await modal(page)
    .getByRole("tab", { name: /^(Bancos|Banks)$/ })
    .click();
  return modal(page);
}
const sent = async (page: Page, start: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(start));
const pem = (name: string) => ({
  name,
  mimeType: "application/x-pem-file",
  buffer: Buffer.from(PEM),
});
const inside = async (page: Page) =>
  expect(
    await modal(page).evaluate((m) =>
      [m, ...m.querySelectorAll("*")].every(
        (e) => e.scrollWidth <= e.clientWidth + 1 || getComputedStyle(e).overflowX !== "auto",
      ),
    ),
  ).toBe(true);

test("D-123 · the steps, the key's file and the way back: what is wrong is said and what was chosen stays", async ({
  page,
}) => {
  const m = await open(page, {
    [G]: [NONE],
    "PUT api/agent/banks/app": [{ __status: 400, error: "setup" }, banks()],
  });
  await expect(m.getByRole("listitem")).toHaveCount(4);
  // The names of its form, as it has them.
  for (const name of ["Generate in the browser", "Allowed redirect URLs", "Terms URL", "Register"])
    await expect(m.getByRole("listitem").nth(1)).toContainText(name);
  const save = m.getByRole("button", { name: "Guardar" });
  await expect(save).toBeDisabled();
  // A key whose file has another name: its id is asked.
  const file = m.getByLabel(/archivo «.pem»/);
  await file.setInputFiles(pem("clave.pem"));
  await m.getByLabel("Id de la aplicación").fill("otra cosa");
  await save.click();
  await expect(page.locator(".toast")).toContainText("Ese id de aplicación no es válido.");
  await expect(m.getByLabel("Id de la aplicación")).toHaveValue("otra cosa");
  await file.setInputFiles(pem(`${APP}.pem`));
  await expect(m.getByLabel("Id de la aplicación")).toHaveCount(0);
  await fault(page, { on: "PUT api/agent/banks/app" });
  await save.click();
  await expect(page.locator(".toast")).toContainText("Sin conexión con el servidor.");
  await fault(page, null);
  await save.click();
  await expect(page.locator(".toast").last()).toContainText("Mira que esté activada");
  await save.click();
  await expect(m.getByLabel("Banco", { exact: true })).toBeVisible();
  // The key goes once and is never shown.
  expect(await m.textContent()).not.toContain("clave-de-ejemplo");
});

test("D-123 · a bank is chosen, its site opens, and the screen sees by itself that he said yes there", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-12-14T10:00:00+01:00") });
  const at = Date.parse("2026-12-14T10:00:00+01:00");
  const c = { ...bank(0), validUntil: at + 180 * DAY - HOUR, expired: false };
  const m = await open(page, {
    [G]: [banks(), banks(), banks({ connections: [c] })],
    "POST api/agent/banks/link": [{ url: "https://bank.example.com/consent" }],
  });
  const which = m.getByLabel("Banco", { exact: true });
  await which.selectOption("Banco Azul de Ejemplo");
  await expect(which.locator("option", { hasText: "Caja de Prueba (en pruebas)" })).toHaveCount(1);
  await m.getByRole("button", { name: "Conectar" }).click();
  await expect(m.getByText("Esperando a que digas que sí en Banco Azul de Ejemplo")).toBeVisible();
  await page.clock.runFor(4100);
  await expect(m.getByText("Esperando a que digas")).toBeVisible();
  await page.clock.runFor(4100);
  await expect(page.locator(".toast")).toContainText("Banco Azul de Ejemplo conectado");
  await expect(m.getByText("Esperando a que digas")).toHaveCount(0);
  await expect(m.getByText(/quedan 180 días/)).toBeVisible();
});

test("D-123 · what waits is entered whole and undone, a doubtful one is said, and one settled elsewhere is shown as it is", async ({
  page,
}) => {
  const full = banks({ type: "t_banco", connections: [bank(120)], waiting: WAITING });
  const none = banks({ type: "t_banco", connections: [bank(120)] });
  const m = await open(page, {
    [G]: [full, none],
    "POST api/agent/banks/enter": [{ ...none, done: { joined: 1, created: 2, run: "bancos-1" } }],
    "POST api/agent/banks/undo": [full],
    "POST api/agent/banks/lines/:id": [{ __status: 409, error: "settled" }],
  });
  await expect(m.getByText("3 movimientos por apuntar")).toBeVisible();
  await m.getByRole("button", { name: "Ver cuáles" }).click();
  // The bank's words are text, whatever they carry.
  await expect(m.getByText("<b>TRANSFERENCIA</b> DE ANA EJEMPLO")).toBeVisible();
  await expect(m.getByText("Se une a «Pan»")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/banks-waiting.png` });
  await m.getByRole("button", { name: "Apuntar 3" }).click();
  await expect(m.getByText("Nada por apuntar")).toBeVisible();
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(m.getByText("3 movimientos por apuntar")).toBeVisible();
  expect(await sent(page, "POST api/agent/banks/undo")).toHaveLength(1);
  // Another tab said it before.
  await m.getByRole("button", { name: "Es «Café con Ana»" }).click();
  await expect(page.locator(".toast").last()).toContainText("Eso ya ha cambiado");
  await expect(m.getByText("Dudosos: 1")).toHaveCount(0);
});

test("D-123 · no network, a server that refuses and one that never answers: said, and nothing on screen changes", async ({
  page,
}) => {
  const full = banks({ connections: [bank(120)], waiting: WAITING });
  const m = await open(page, { [G]: [full] });
  const enter = m.getByRole("button", { name: "Apuntar 3" });
  await fault(page, { on: "POST api/agent/banks" });
  await enter.click();
  await expect(page.locator(".toast").last()).toContainText("Sin conexión con el servidor.");
  await fault(page, { on: "POST api/agent/banks", status: 500, error: "internal" });
  await enter.click();
  await expect(page.locator(".toast").last()).toContainText("No se pudo hacer.");
  await fault(page, { on: "POST api/agent/banks", cutAfter: 300 });
  await enter.click();
  await expect(enter).toBeDisabled();
  await expect(enter).toBeEnabled();
  await expect(m.getByText("3 movimientos por apuntar")).toBeVisible();
});

const PLACES = [
  { id: "t_viajes", name: "Viajes" },
  { id: "t_casa", name: "Gastos de casa" },
];
test("D-169 · with two collections of money he says where it goes; refused, it stays as it was", async ({
  page,
}) => {
  const at = (place: string) =>
    banks({ connections: [bank(120)], waiting: WAITING, places: PLACES, place });
  const m = await open(page, {
    [G]: [at("t_viajes")],
    "PUT api/agent/banks/money": [at("t_casa")],
  });
  const place = m.getByLabel("Dónde va tu dinero");
  await expect(place).toHaveValue("t_viajes");
  for (const [f, said] of [
    [{}, "Sin conexión con el servidor."],
    [{ status: 500, error: "internal" }, "No se pudo hacer."],
  ] as const) {
    await fault(page, { on: "PUT api/agent/banks", ...f });
    await place.selectOption("t_casa");
    await expect(page.locator(".toast").last()).toContainText(said);
    await expect(place).toHaveValue("t_viajes");
  }
  await fault(page, null);
  await place.selectOption("t_casa");
  await expect(place).toHaveValue("t_casa");
  await page.screenshot({ path: `${SHOTS}/banks-place.png` });
});

test("D-169 · one that another tab took «Dinero» from is not chosen, and the screen shows what is left", async ({
  page,
}) => {
  const at = (places: typeof PLACES) =>
    banks({ connections: [bank(120)], places, place: "t_viajes" });
  const m = await open(page, {
    [G]: [at(PLACES), at(PLACES.slice(0, 1))],
    "PUT api/agent/banks/money": [{ __status: 404, error: "not-found" }],
  });
  const place = m.getByLabel("Dónde va tu dinero");
  await place.selectOption("t_casa");
  await expect(page.locator(".toast").last()).toContainText("No se pudo hacer.");
  await expect(place).toHaveCount(0);
});

test("D-169 · with no collection of money it says how to have one, naming none", async ({
  page,
}) => {
  const m = await open(page, {
    [G]: [banks({ connections: [bank(120)], money: false, places: [], place: null })],
  });
  await expect(m.getByText("Ninguna colección tuya guarda dinero.")).toBeVisible();
  await expect(m.getByLabel("Dónde va tu dinero")).toHaveCount(0);
});

test("D-123 · an account's name stops at the longest the server takes, and one refused stays to be mended", async ({
  page,
}) => {
  const m = await open(page, {
    [G]: [banks({ connections: [bank(120)] })],
    "PUT api/agent/banks/accounts/:id": [
      banks({ connections: [bank(120, [account({ label: "nómina" })])] }),
    ],
  });
  await m.getByRole("button", { name: /Cómo se apunta/ }).click();
  const label = m.getByLabel("Nombre de la cuenta en tus movimientos");
  const from = m.getByLabel("Apuntar desde el día");
  await label.fill("");
  await label.pressSequentially("x".repeat(LABEL_MAX + 5));
  await expect(label).toHaveValue("x".repeat(LABEL_MAX));
  await label.fill("nómina");
  await from.fill("2999-01-01");
  await m.getByRole("button", { name: "Guardar" }).click();
  await expect(page.locator(".toast").last()).toContainText("Ese día no vale");
  await expect(label).toHaveValue("nómina");
  await from.fill("2026-10-01");
  await m.getByRole("button", { name: "Guardar" }).click();
  await expect(page.locator(".toast").last()).toContainText("Guardado");
  await expect(m.getByText(/^nómina, desde/)).toBeVisible();
});

test("D-123 · two accounts of one IBAN are told apart by their currency", async ({ page }) => {
  const two = [
    account({ currency: "EUR" }),
    account({ key: "cuenta2", currency: "USD", called: "azul viaje" }),
  ];
  const m = await open(page, { [G]: [banks({ connections: [bank(90, two)] })] });
  const named = (name: string) => m.getByRole("checkbox", { name, exact: false });
  await expect(named("Cuenta corriente ···· 4321 · USD")).toHaveCount(1);
  await expect(named("Cuenta corriente ···· 4321")).toHaveCount(2);
  await expect(m.getByText("«Cuenta corriente ···· 4321 · USD»")).toBeVisible();
});

test("D-123 · the name his movements give the account is offered, and saying yes to it gives it", async ({
  page,
}) => {
  const m = await open(page, {
    [G]: [banks({ connections: [bank(120, [account({ called: "caja" })])], waiting: WAITING })],
    "PUT api/agent/banks/accounts/:id": [
      banks({ connections: [bank(120, [account({ label: "caja" })])] }),
    ],
  });
  await expect(
    m.getByText("¿«Cuenta corriente ···· 4321» es la que en tus movimientos llamas «caja»?"),
  ).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/banks-called.png` });
  await m.getByRole("button", { name: "Sí, es esa" }).click();
  await expect(m.getByText(/^caja, desde/)).toBeVisible();
  await expect(m.getByRole("button", { name: "Sí, es esa" })).toHaveCount(0);
  expect(await sent(page, "PUT api/agent/banks/accounts/cuenta1")).toHaveLength(1);
});

test("D-123 · the consent about to end and the one over are said; disconnecting asks first, Esc closes without doing it", async ({
  page,
}) => {
  const two = banks({
    connections: [
      bank(3, [account({ error: "rate-limit", retryAt: Date.now() + 5 * HOUR })]),
      bank(-1, [account({ key: "k2", label: "caja", error: "expired" })], "c2", "Caja de Prueba"),
    ],
  });
  const m = await open(page, {
    [G]: [two],
    "DELETE api/agent/banks/:id": [{ ...two, revoked: false }],
  });
  const blue = m.getByRole("region", { name: "Banco Azul de Ejemplo" });
  await expect(blue.getByText(/quedan 3 días/)).toHaveClass(/bank-ends/);
  await expect(blue.getByText(/no da más lecturas por hoy/)).toBeVisible();
  await expect(
    m.getByRole("region", { name: "Caja de Prueba" }).getByText(/^El permiso ha acabado/),
  ).toHaveCount(2);
  await blue.getByRole("button", { name: "Desconectar" }).focus();
  await page.keyboard.press("Enter");
  const yes = blue.getByRole("button", { name: "Sí, desconectar" });
  await expect(yes).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(blue.getByRole("button", { name: "Cancelar" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(blue.getByRole("button", { name: "Desconectar" })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(m).toHaveCount(0);
  expect(await sent(page, "DELETE")).toEqual([]);
  await page.keyboard.press("Control+,");
  await m.getByRole("tab", { name: "Bancos" }).click();
  await blue.getByRole("button", { name: "Desconectar" }).click();
  await yes.click();
  await expect(page.locator(".toast").last()).toContainText("el banco no ha contestado");
});

test("D-123 · reloaded halfway to the bank, the screen shows what the server has: the consent given meanwhile", async ({
  page,
}) => {
  await inBrowser(page);
  await open(page, {
    [G]: [banks()],
    "POST api/agent/banks/link": [{ url: "https://bank.example.com/consent" }],
  });
  const m = modal(page);
  await m.getByLabel("Banco", { exact: true }).selectOption("Banco Azul de Ejemplo");
  await m.getByRole("button", { name: "Conectar" }).click();
  await expect(m.getByText(/^Esperando/)).toBeVisible();
  const after = await open(page, { [G]: [banks({ connections: [bank(180)] })] });
  await expect(after.getByRole("region", { name: "Banco Azul de Ejemplo" })).toBeVisible();
  await expect(after.getByText(/^Esperando/)).toHaveCount(0);
});

test("D-123 · another key is given without disconnecting anything, and what the bank gave and was not understood is said", async ({
  page,
}) => {
  const one = banks({ connections: [bank(100, [account({ lost: 2 })])] });
  const m = await open(page, {
    [G]: [one],
    "PUT api/agent/banks/app": [{ __status: 400, error: "setup" }, one],
  });
  await expect(m.getByText(/2 movimientos no se entendieron/)).toBeVisible();
  await m.getByRole("button", { name: "Aplicación y clave" }).click();
  const change = m.getByRole("button", { name: "Cambiar la clave" });
  await change.click();
  const file = m.getByLabel(/archivo «.pem»/);
  await expect(file).toBeFocused();
  await m.getByRole("button", { name: "Cancelar" }).click();
  await expect(change).toBeFocused();
  await page.keyboard.press("Enter");
  await file.setInputFiles(pem(`${APP}.pem`));
  const save = m.getByRole("button", { name: "Guardar" });
  await save.click();
  await expect(page.locator(".toast")).toContainText("Mira que esté activada");
  await page.screenshot({ path: `${SHOTS}/banks-key.png` });
  await save.click();
  await expect(change).toBeFocused();
  await expect(m.getByRole("region", { name: "Banco Azul de Ejemplo" })).toBeVisible();
  expect(await sent(page, "DELETE")).toEqual([]);
});

test("D-123 · a country with no banks says so", async ({ page }) => {
  const m = await open(page, { [G]: [banks()], "GET api/agent/banks/list": [{ list: [] }] });
  await expect(m.getByText("No hay bancos en ese país")).toBeAttached();
  await expect(m.getByRole("button", { name: "Conectar" })).toBeDisabled();
});

test("D-123 · a server from before says so", async ({ page }) => {
  const m = await open(page, { [G]: [{ __status: 404, error: "not-found" }] });
  await expect(m.getByText("El servidor todavía no sabe leer bancos.")).toBeVisible();
});

test.describe("on a phone, in English", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("D-169 · where the money goes is there with no bank yet, and fits", async ({ page }) => {
    const none = { configured: false, redirect: null };
    const m = await open(
      page,
      { [G]: [banks({ ...none, places: PLACES, place: "t_casa" })] },
      { language: "en", phone: true },
    );
    const place = m.getByLabel("Where your money goes");
    await place.scrollIntoViewIfNeeded();
    await expect(place).toHaveValue("t_casa");
    await inside(page);
    await page.screenshot({ path: `${SHOTS}/banks-place-phone.png` });
    const no = { connections: [bank(120)], money: false, places: [], place: null };
    const b = await open(page, { [G]: [banks(no)] }, { language: "en", phone: true });
    await expect(b.getByText("None of your collections keeps money.")).toBeVisible();
    await inside(page);
  });
  test("D-123 · the steps and the banks fit, and say everything in English", async ({ page }) => {
    const m = await open(page, { [G]: [NONE] }, { language: "en", phone: true });
    await expect(m.getByText("Redirect address")).toBeVisible();
    await inside(page);
    await page.screenshot({ path: `${SHOTS}/banks-steps-phone.png` });
    const b = await open(
      page,
      { [G]: [banks({ type: "t_banco", connections: [bank(3)], waiting: WAITING })] },
      { language: "en", phone: true },
    );
    await expect(b.getByText("3 movements to enter")).toBeVisible();
    await b.getByRole("button", { name: "See which" }).click();
    await expect(b.getByText(/3 days left/)).toBeVisible();
    await inside(page);
    await page.screenshot({ path: `${SHOTS}/banks-phone.png` });
    await b.getByText(/3 days left/).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOTS}/banks-phone-2.png` });
    expect(await b.textContent()).not.toMatch(/Apuntar|Permiso|Cuenta en|Leer |banks\./);
  });
});
