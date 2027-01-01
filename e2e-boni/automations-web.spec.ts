/**
 * «Consultar una web» on the screen (docs/internet.md §4.2, F20a): its address with the day put in it, his permission for
 * that address and no other, the button that says it really asks, what the site answered, «Publicar» and the switch of
 * Ajustes. Who may ask and when is apps/server/src/automations/web.test.ts's, and the request packages/net's; here, what is
 * seen and what is sent. No site is asked: the stand-in server answers what each test gives it.
 */
import { expect, type Page, test } from "@playwright/test";
import { type WebPart, webPrint } from "../packages/automations/src/web.ts";
import { arrow, step, testOf } from "./automation-data.ts";
import {
  BEFORE,
  card,
  choose,
  head,
  lastDraft,
  openCanvas,
  openStep,
  optionsIn,
  panel,
  param,
  pick,
  press,
  SHOTS,
  saved,
  view,
} from "./automations-kit.ts";
import { fault, type Options, openApp } from "./fixtures.ts";

const ID = "a_01jx9webprecios7n9q2r4t6v8";
const NAME = "Mirar los precios";
const PARTS: WebPart[] = ["https://api.example.org/precios?dia=", { day: "today", as: "iso" }];
const ALLOWED = { address: PARTS, allowed: webPrint(PARTS) };
const made = (params: Record<string, unknown>, over: Record<string, unknown> = {}) => ({
  id: ID,
  name: NAME,
  updated: 1761990000000,
  steps: [
    step("s_inicio", "Disparado por el usuario", "manual"),
    step("s_01jweb", "Consultar una web", "web", params),
    step("s_01jfiltrar", "Filtrar", "filter"),
  ],
  arrows: [arrow("s_inicio", "s_01jweb"), arrow("s_01jweb", "s_01jfiltrar")],
  places: [
    { step: "s_inicio", x: 0, y: 0 },
    { step: "s_01jweb", x: 300, y: 0 },
    { step: "s_01jfiltrar", x: 600, y: 0 },
  ],
  ...over,
});
/** What the site answered, as the server keeps it (IN-12): two lists, and 24 rows of the chosen one. */
const ANSWERED = {
  s_01jweb: {
    state: "done",
    out: { main: 24 },
    web: {
      tries: 1,
      asked: "https://api.example.org/precios?dia=2026-12-30",
      host: "api.example.org",
      status: 200,
      bytes: 2140,
      rows: 1,
      lists: [
        { path: "$/precios", n: 24, fields: ["hora", "precio"] },
        { path: "$/avisos", n: 2, fields: ["texto"] },
      ],
    },
  },
};
const open = (page: Page, automations: Options["automations"], more: Partial<Options> = {}) =>
  openApp(page, "/?still", { automations, agent: BEFORE(), ...more });
const params = async (page: Page) => (await lastDraft(page, ID))?.steps[1]?.params;
const address = (page: Page) => param(page, "address").getByRole("textbox").first();
const allow = (page: Page) => view(page).getByLabel("Puede consultar esta dirección");
/** What of the step's view goes out of it by a side, and the lists whose chosen words are cut. */
const outside = (page: Page) =>
  view(page).evaluate((el) => {
    const v = el.getBoundingClientRect();
    const out = [...el.querySelectorAll("button, input, select, p")].filter((x) => {
      const r = x.getBoundingClientRect();
      return r.width > 0 && (r.right > v.right + 0.5 || r.left < v.left - 0.5);
    });
    const cut = [...el.querySelectorAll<HTMLSelectElement>(".auto-web-day select")].filter((x) => {
      const free = x.cloneNode(true) as HTMLSelectElement;
      free.style.cssText = "position: absolute; flex: none; width: auto";
      x.after(free);
      const wants = free.getBoundingClientRect().width;
      free.remove();
      return x.getBoundingClientRect().width < wants - 1;
    });
    return [...out, ...cut].map((x) => x.textContent || x.tagName);
  });

test("IN-02 · IN-03 · IN-07 · he pastes the site's own example, puts the day in place of the one it brings, and allows that address; another address has no permission", async ({
  page,
}) => {
  await open(page, [made({})]);
  await openCanvas(page, NAME, 3);
  await openStep(page, "s_01jweb");
  await expect(allow(page)).toBeDisabled();
  await address(page).fill("https://api.example.org/precios?dia=2026-12-30");
  await view(page).getByRole("button", { name: "Poner el día" }).click();
  await expect(address(page)).toHaveValue("https://api.example.org/precios?dia=");
  await expect(view(page).getByLabel("Día", { exact: true })).toHaveValue("today");
  await expect(param(page, "address")).toContainText(
    /Hoy: https:\/\/api\.example\.org\/precios\?dia=\d{4}-\d\d-\d\d/,
  );
  await expect.poll(() => params(page)).toEqual({ address: PARTS });
  // Before he allows it the button asks nothing, and says so.
  await expect(view(page).getByRole("button", { name: "Consultar y probar paso" })).toHaveCount(0);
  await allow(page).check();
  await expect.poll(() => params(page)).toEqual(ALLOWED);
  await expect(
    view(page).getByRole("button", { name: "Consultar y probar paso" }).first(),
  ).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/automations-web-step.png` });

  await view(page).getByLabel("Día", { exact: true }).selectOption({ label: "Mañana" });
  await expect(allow(page)).not.toBeChecked();
  await expect.poll(async () => Object.keys((await params(page)) ?? {})).toEqual(["address"]);
  // Written wrong, it is said once he leaves it, and it cannot be allowed.
  await address(page).fill("http://api.example.org/precios?dia=");
  await expect(view(page)).not.toContainText("tiene que empezar por https://");
  await address(page).blur();
  await expect(view(page)).toContainText("La dirección tiene que empezar por https://");
  await expect(allow(page)).toBeDisabled();
});

test("IN-07 · Esc leaves the address with what was typed, and «Deshacer» gives back the address he had allowed, with its permission", async ({
  page,
}) => {
  await open(page, [made(ALLOWED)]);
  await openCanvas(page, NAME, 3);
  await openStep(page, "s_01jweb");
  await expect(allow(page)).toBeChecked();
  await address(page).fill("https://otra.example.org/?dia=");
  await expect(allow(page)).not.toBeChecked();
  await press(page, "Escape");
  await expect(address(page)).not.toBeFocused();
  await expect(address(page)).toHaveValue("https://otra.example.org/?dia=");
  await press(page, "Escape");
  await expect(view(page)).toHaveCount(0);
  await expect.poll(async () => Object.keys((await params(page)) ?? {})).toEqual(["address"]);
  await press(page, "Control+z");
  await expect.poll(() => params(page)).toEqual(ALLOWED);
});

test("IN-09 · IN-12 · what the site answered is said, its rows are taken from one of its lists, and each row's needed fields are chosen", async ({
  page,
}) => {
  const tested = testOf(ANSWERED, { kept: 60_000 }, { id: ID, name: NAME });
  await open(page, [{ ...tested, ...made(ALLOWED) }]);
  await openCanvas(page, NAME, 3);
  await openStep(page, "s_01jweb");
  const said = view(page).getByRole("region", { name: "Lo que consultó" });
  await expect(said).toContainText("https://api.example.org/precios?dia=2026-12-30");
  await expect(said).toContainText("Contestó 200");
  // What a site writes is never a link.
  await expect(said.getByRole("link")).toHaveCount(0);
  const list = param(page, "list").locator("select");
  expect(await optionsIn(list)).toEqual([
    "Una sola fila",
    "precios: 24 filas (hora, precio)",
    "avisos: 2 filas (texto)",
  ]);
  await list.selectOption({ index: 1 });
  await view(page).getByRole("button", { name: "Añadir opción" }).click();
  await page.getByRole("menuitem", { name: "Campos necesarios" }).click();
  await param(page, "required").getByLabel("precio", { exact: true }).check();
  await expect
    .poll(() => params(page))
    .toEqual({ ...ALLOWED, list: "$/precios", required: [{ field: "precio" }] });
  expect(await outside(page)).toEqual([]);
  await page.screenshot({ path: `${SHOTS}/automations-web-answer.png` });
});

/** «Qué trae» of the step, and the words of what its last test read. */
const brings = (page: Page) => param(page, "read").locator("select");
const paged = (web: object, params: object = { read: "page" }) => {
  const steps = {
    s_01jweb: {
      state: "done",
      out: { main: 1 },
      web: {
        tries: 1,
        asked: "https://www.example.org/bases",
        host: "www.example.org",
        status: 200,
        bytes: 48_200,
        rows: 1,
        ...web,
      },
    },
  };
  const tested = testOf(steps, { kept: 60_000 }, { id: ID, name: NAME });
  return { ...tested, ...made({ ...ALLOWED, ...params }) };
};

test("IN-33 · D-165 · he chooses that it brings the text of a page: no list nor fields to choose, and the address keeps its permission", async ({
  page,
}) => {
  await open(page, [made({ ...ALLOWED, required: [{ field: "precio" }] })]);
  await openCanvas(page, NAME, 3);
  await openStep(page, "s_01jweb");
  await expect(brings(page)).toBeVisible();
  expect(await optionsIn(brings(page))).toEqual([
    "Datos (JSON, CSV o texto)",
    "El texto de una página",
  ]);
  await expect(brings(page)).toHaveValue("data");
  await expect(param(page, "required")).toBeVisible();
  await brings(page).selectOption("page");
  await expect(param(page, "required")).toHaveCount(0);
  await expect.poll(async () => (await params(page))?.read).toBe("page");
  await expect(view(page).getByRole("status")).toContainText("Se quitó: Campos necesarios");
  // The address is the one he allowed: what it brings is no other place.
  await expect(allow(page)).toBeChecked();
  expect(await outside(page)).toEqual([]);
  await brings(page).selectOption("data");
  await expect.poll(() => params(page)).toEqual(ALLOWED);
});

test("IN-33 · D-165 · what it read is said: the whole page, or only its start", async ({
  page,
}) => {
  await open(page, [paged({ page: "start" })]);
  await openCanvas(page, NAME, 3);
  await openStep(page, "s_01jweb");
  const said = view(page).getByRole("region", { name: "Lo que consultó" });
  await expect(said).toContainText("solo el principio: la página es muy larga");
  await expect(param(page, "list")).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/automations-web-page.png` });
});

test("IN-33 · D-165 · a server that does not read pages does not offer it", async ({ page }) => {
  await open(page, [made(ALLOWED)], { beforeWebPages: true });
  await openCanvas(page, NAME, 3);
  await openStep(page, "s_01jweb");
  await expect(address(page)).toBeVisible();
  await expect(brings(page)).toHaveCount(0);
});

test("IN-30 · IN-35 · «Clave» offers the ones of the address's site, by their name; choosing one turns the permission off, and the step keeps which", async ({
  page,
}) => {
  const key = { header: "Authorization", bearer: true };
  const mine = { ...key, id: "k_01jprecios000000000001", name: "Precios", site: "api.example.org" };
  const other = { ...key, id: "k_01jajena0000000000001", name: "Ajena", site: "otra.example.org" };
  await open(page, [made(ALLOWED)], { webs: { keys: [mine, other] } });
  await openCanvas(page, NAME, 3);
  await openStep(page, "s_01jweb");
  const choice = param(page, "key").getByLabel("Clave", { exact: true });
  await expect(choice.locator("option")).toHaveText(["Sin clave", "Precios"]);
  await expect(allow(page)).toBeChecked();
  await choice.selectOption({ label: "Precios" });
  await expect(allow(page)).not.toBeChecked();
  await expect.poll(async () => (await params(page))?.key).toBe(mine.id);
  await allow(page).check();
  await expect.poll(async () => (await params(page))?.allowed).toBe(webPrint(PARTS, mine.id));
  await choice.selectOption({ label: "Sin clave" });
  await expect(allow(page)).not.toBeChecked();
  await expect.poll(async () => "key" in ((await params(page)) ?? {})).toBe(false);
});

test("IN-35 · a step whose key is gone says so, and says where keys are added", async ({
  page,
}) => {
  const lost = { ...ALLOWED, key: "k_01jborrada000000000001" };
  await open(page, [made(lost)], { webs: { keys: [] } });
  await openCanvas(page, NAME, 3);
  await openStep(page, "s_01jweb");
  const choice = param(page, "key").getByLabel("Clave", { exact: true });
  await expect(choice.locator("option:checked")).toHaveText("Una clave que ya no está");
  await choice.selectOption({ label: "Sin clave" });
  await expect(param(page, "key")).toContainText("Las claves se añaden en Ajustes → Conexiones");
});

test("IN-07 · on a shared device the address is there and cannot be allowed", async ({ page }) => {
  await open(page, [made({ address: PARTS })], { sharedDevice: true });
  await openCanvas(page, NAME, 3);
  await openStep(page, "s_01jweb");
  await expect(address(page)).toHaveValue("https://api.example.org/precios?dia=");
  await expect(allow(page)).toBeDisabled();
  await expect(view(page)).toContainText("Solo desde un dispositivo personal.");
});

test("IN-01 · the step is chosen from the panel", async ({ page }) => {
  await open(page, [{ id: ID, name: "Vacía", updated: 1 }]);
  await openCanvas(page, "Vacía", 0);
  await choose(page, "Disparado por el usuario");
  await page.getByRole("button", { name: "Añadir un paso" }).first().click();
  await pick(page, "Consultar una web");
  await expect(address(page)).toHaveValue("");
});

test("IN-01 · a server that does not know the step does not offer it", async ({ page }) => {
  await open(page, [{ id: ID, name: "Vacía", updated: 1 }], { beforeWebs: true });
  await openCanvas(page, "Vacía", 0);
  await choose(page, "Disparado por el usuario");
  await page.getByRole("button", { name: "Añadir un paso" }).first().click();
  await expect(panel(page).getByRole("button", { name: "Fecha", exact: true })).toBeVisible();
  await expect(
    panel(page).getByRole("button", { name: "Consultar una web", exact: true }),
  ).toHaveCount(0);
});

test("IN-08 · «Publicar» says which site it asks, when, and what the site gets to know", async ({
  page,
}) => {
  await open(page, [
    made(ALLOWED, {
      publish: { webs: [{ host: "api.example.org", steps: ["s_01jweb"], triggers: ["s_inicio"] }] },
    }),
  ]);
  await openCanvas(page, NAME, 3);
  await expect(saved(page)).toBeVisible();
  await head(page).getByRole("button", { name: "Publicar" }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "Consulta api.example.org, cuando la ejecutes. Ese sitio verá la dirección de internet de tu casa, y nada de tus datos",
  );
  await page.screenshot({ path: `${SHOTS}/automations-web-publish.png` });
});

test("IN-08 · in English, «Publish» says the site too", async ({ page }) => {
  await open(
    page,
    [
      made(ALLOWED, {
        publish: {
          webs: [{ host: "api.example.org", steps: ["s_01jweb"], triggers: ["s_inicio"] }],
        },
      }),
    ],
    { language: "en" },
  );
  await page.locator(".sidebar").getByRole("button", { name: "Automations", exact: true }).click();
  await page.locator(".db-table tbody tr").getByText(NAME, { exact: true }).click();
  await head(page).getByRole("button", { name: "Publish" }).click();
  await expect(page.getByRole("dialog")).toContainText("Asks api.example.org, when you run it.");
});

test("IN-13 · Ajustes › Privacidad: the switch, and under it the automations that ask a web, each with its sites", async ({
  page,
}) => {
  const askers = [{ id: ID, name: NAME, hosts: ["api.example.org", "datos.example.net"] }];
  await open(page, [made(ALLOWED)], {
    agent: {
      ...BEFORE(),
      "GET api/agent/webs": [{ on: true, askers }],
      "PUT api/agent/webs": [{ on: false, askers }],
    },
  });
  await page.getByRole("button", { name: "Ajustes", exact: true }).click();
  const modal = page.locator(".modal");
  await modal.getByRole("tab", { name: "Privacidad" }).click();
  const on = modal.getByLabel("Las automatizaciones pueden consultar webs");
  await expect(on).toBeChecked();
  await expect(modal.getByRole("list", { name: "Las que consultan webs" })).toContainText(
    "api.example.org, datos.example.net",
  );
  await on.click();
  await expect(on).not.toBeChecked();
  await page.screenshot({ path: `${SHOTS}/settings-webs.png` });
  await modal.getByRole("button", { name: NAME }).click();
  await expect(modal).toHaveCount(0);
  await expect(head(page)).toBeVisible();
});

test("IN-13 · the switch says what the server left: refused or with no connection it goes back, and what could not be read is asked again", async ({
  page,
}) => {
  await open(page, [made(ALLOWED)], {
    agent: { ...BEFORE(), "GET api/agent/webs": [{ on: true, askers: [] }] },
  });
  await fault(page, { on: "GET api/agent/webs", status: 500 });
  await page.getByRole("button", { name: "Ajustes", exact: true }).click();
  const modal = page.locator(".modal");
  await modal.getByRole("tab", { name: "Privacidad" }).click();
  const on = modal.getByLabel("Las automatizaciones pueden consultar webs");
  await expect(modal.getByRole("button", { name: "Reintentar" }).first()).toBeVisible();
  await expect(on).toHaveCount(0);
  await fault(page, null);
  await modal.getByRole("button", { name: "Reintentar" }).first().click();
  await expect(on).toBeChecked();
  for (const [f, says] of [
    [{ status: 403, error: "personal-device-only" }, "Solo se puede cambiar desde un dispositivo"],
    [{}, "No se pudo guardar"],
  ] as const) {
    await fault(page, { on: "PUT api/agent/webs", ...f });
    await on.click();
    await expect(page.locator(".toast")).toContainText(says);
    await expect(on).toBeEnabled();
    await expect(on).toBeChecked();
  }
});

test("IN-13 · the switch and its sites in English, within a narrow screen", async ({ page }) => {
  const askers = [{ id: ID, name: NAME, hosts: ["api.example.org", "datos.example.net"] }];
  await open(page, [made(ALLOWED)], {
    language: "en",
    agent: { ...BEFORE(), "GET api/agent/webs": [{ on: true, askers }] },
  });
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const modal = page.locator(".modal");
  // The phone's layout draws Settings anew, at its first tab.
  await page.setViewportSize({ width: 390, height: 740 });
  await expect(page.locator(".m-tabs")).toHaveCount(1);
  await modal.getByRole("tab", { name: "Privacy" }).click();
  await expect(modal.getByLabel("Automations may ask websites")).toBeVisible();
  const list = modal.getByRole("list", { name: "Those that ask websites" });
  await expect(list).toContainText("api.example.org, datos.example.net");
  const over = await modal
    .locator(".webs-setting")
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `${SHOTS}/settings-webs-narrow.png` });
});

const two: WebPart[] = [
  ...PARTS,
  "&hasta=",
  { day: "tomorrow", as: "digits" },
  "&formato=json&moneda=eur&zona=peninsula",
];
const long = () => ({
  ...testOf(ANSWERED, { kept: 60_000 }, { id: ID, name: NAME }),
  ...made({ address: two, allowed: webPrint(two), list: "$/precios" }),
});

test("IN-02 · in a narrow window the step stays within the screen, with two days in its address", async ({
  page,
}) => {
  await open(page, [long()]);
  await openCanvas(page, NAME, 3);
  await openStep(page, "s_01jweb");
  await page.setViewportSize({ width: 900, height: 800 });
  await expect(allow(page)).toBeChecked();
  await expect.poll(() => outside(page)).toEqual([]);
  await page.screenshot({ path: `${SHOTS}/automations-web-narrow.png` });
});

test.describe("on the phone", () => {
  test.use({ hasTouch: true, isMobile: true });
  test("IN-07 · AU-74 · the address, its permission and what the site answered are read whole within the screen", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await open(page, [long()]);
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Páginas/ })
      .tap();
    await page.locator(".m-item-main", { hasText: "Automatizaciones" }).tap();
    await page.getByText(NAME, { exact: true }).first().tap();
    await page.getByRole("button", { name: "Encajar" }).tap();
    await card(page, "s_01jweb").tap();
    await expect(param(page, "address")).toContainText("&formato=json&moneda=eur&zona=peninsula");
    expect(await outside(page)).toEqual([]);
    await page.screenshot({ path: `${SHOTS}/automations-web-phone.png` });
  });

  test("IN-07 · in English, the step within the screen", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await open(page, [long()], {
      language: "en",
    });
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Pages/ })
      .tap();
    await page.locator(".m-item-main", { hasText: "Automations" }).tap();
    await page.getByText(NAME, { exact: true }).first().tap();
    await page.getByRole("button", { name: "Fit" }).tap();
    await card(page, "s_01jweb").tap();
    await expect(view(page)).toContainText("Address");
    await expect(view(page)).toContainText("It may ask this address");
    await expect(view(page)).not.toContainText(/Dirección|Permiso|Mañana/);
    expect(await outside(page)).toEqual([]);
  });
});
