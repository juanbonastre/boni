import { expect, type Page, test } from "@playwright/test";
import { ACCURACY, EXTENSIONS, MODELS, MODELS_LIST, VISIBILITY } from "./agent-scenarios.ts";
import { arrow, step } from "./automation-data.ts";
import {
  BEFORE,
  card,
  lastDraft,
  openCanvas,
  openStep,
  param,
  saved,
  serverDown,
  view,
} from "./automations-kit.ts";
import { elsewhere, fault, grown, openApp, recorded } from "./fixtures.ts";

/**
 * Boni's calls (D-127, docs/llamadas.md) from a computer: Ajustes › Avisos, where they are seen, changed and turned off,
 * and «Llamada» in «Por dónde» of a «Preguntar». On the phone, android.spec.ts; when it calls, apps/server/src/calls.test.ts.
 */
const AGENT = {
  "GET api/agent/models": [MODELS],
  "GET api/agent/models/list": [MODELS_LIST],
  "GET api/agent/visibility": [VISIBILITY],
  "GET api/agent/decisions": [ACCURACY],
  "GET api/agent/extensions": [EXTENSIONS],
  "GET api/mail": [{ mail: null }],
};
const ON = { on: true, device: "pixel", reached: true, could: false };
const modal = (page: Page) => page.locator(".modal");
const NAME = "Que Boni me llame para preguntarme";
const onOff = (page: Page, name = NAME) => modal(page).getByRole("checkbox", { name });
const picks = (page: Page, name: string) => modal(page).getByRole("combobox", { name });
const PER_DAY = "Llamadas al día, como mucho";
const puts = async (page: Page) =>
  (await recorded(page)).requests.filter((r) => r.startsWith("PUT api/data/calls"));

async function openNotices(page: Page, name = "Avisos") {
  await page.locator(".topbar").waitFor();
  await page.keyboard.press("Control+,");
  await modal(page).getByRole("tab", { name, exact: true }).click();
}

test("D-127 · from a computer the calls cannot be turned on, only seen, changed and turned off", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: AGENT, calls: ON });
  await openNotices(page);
  await expect(onOff(page)).toBeChecked();
  await expect(modal(page)).toContainText("Llama a pixel");
  await expect(modal(page).getByRole("button", { name: "Probar" })).toHaveCount(0);
  const from = modal(page).getByRole("combobox", { name: "Desde" });
  // No hour that would leave none to call in.
  await expect(from.locator("option").last()).toHaveText("20:00");
  await from.selectOption("16:00");
  await expect(from).toHaveValue("16:00");
  await grown(modal(page));
  await page.screenshot({ path: "e2e-boni/screenshots/calls.png" });
  // One that does not get there goes back to what the server has, and is said.
  await fault(page, { on: "PUT api/data/calls", status: 500 });
  await modal(page)
    .getByRole("combobox", { name: "Llamadas al día, como mucho" })
    .selectOption("5");
  await expect(page.locator(".toast")).toBeVisible();
  await expect(
    modal(page).getByRole("combobox", { name: "Llamadas al día, como mucho" }),
  ).toHaveValue("3");
  await fault(page, null);
  await onOff(page).click();
  await expect(onOff(page)).not.toBeChecked();
  await expect(onOff(page)).toBeDisabled();
  await expect(modal(page)).toContainText("Se activa en el móvil");
  expect(await puts(page)).toHaveLength(3);
});

test("D-127 · a phone that no longer hears of the calls is said, and a server from before has none", async ({
  page,
  browser,
}) => {
  await openApp(page, "/?still", { agent: AGENT, calls: { ...ON, reached: false } });
  await openNotices(page);
  await expect(modal(page)).toContainText("pixel ya no recibe los avisos de Boni");
  const old = await browser.newPage();
  await openApp(old, "/?still", { agent: AGENT, calls: null });
  await openNotices(old);
  await expect(
    modal(old).getByRole("checkbox", { name: "Avisarme de lo que quedó sin hacer" }),
  ).toBeVisible();
  await expect(onOff(old)).toHaveCount(0);
  await old.close();
});

test("D-127 · refused, or with no connection, it goes back to what the server has and says why; what another device changed meanwhile is shown, also opened again", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: AGENT, calls: ON });
  await openNotices(page);
  for (const [f, why] of [
    [{ status: 400 }, "No se pudo cambiar"],
    [{}, /conexión|conectar/i],
  ] as const) {
    await fault(page, { on: "PUT api/data/calls", ...f });
    await picks(page, PER_DAY).selectOption("5");
    await expect(page.locator(".toast")).toContainText(why);
    await expect(picks(page, PER_DAY)).toHaveValue("3");
    await onOff(page).click();
    await expect(onOff(page)).toBeChecked();
  }
  await fault(page, null);
  // From another device, behind this one's back.
  await elsewhere(page, "PUT", "api/data/calls", { perDay: 1, from: "11:00" });
  await picks(page, "Tiempo entre dos llamadas").selectOption({ label: "2 horas" });
  await expect(picks(page, PER_DAY)).toHaveValue("1");
  await expect(picks(page, "Desde")).toHaveValue("11:00");
  // Closed and opened again, it is the server's.
  await page.keyboard.press("Escape");
  await expect(modal(page)).toHaveCount(0);
  await openNotices(page);
  await expect(picks(page, "Tiempo entre dos llamadas")).toHaveValue("120");
});

test("D-127 · in English and by the keyboard", async ({ page }) => {
  await openApp(page, "/?still", { agent: AGENT, language: "en", calls: ON });
  await openNotices(page, "Notifications");
  await onOff(page, "Let Boni call me to ask").focus();
  await page.keyboard.press("Tab");
  await expect(picks(page, "From")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(picks(page, "From")).toHaveValue("10:00");
  for (const name of ["To", "Calls a day, at most", "Time between two calls"]) {
    await page.keyboard.press("Tab");
    await expect(picks(page, name)).toBeFocused();
  }
  await page.keyboard.press("Escape");
  await expect(modal(page)).toHaveCount(0);
});

/** Another tab gives the automation another name behind this one's back. */
async function renamedElsewhere(page: Page, id: string) {
  const path = `api/agent/automations/${id}`;
  const { rev, automation } = (await elsewhere(page, "GET", path)).body;
  const renamed = { ...automation, name: "Preguntar otra cosa" };
  await elsewhere(page, "PUT", `${path}/draft`, { automation: renamed, rev });
}

const ASKING = {
  id: "a_01jx8x0t2v4x6z8b0d2f4h6ca1",
  name: "Preguntar por las clases",
  updated: 1761960000000,
  steps: [
    step("s_inicio", "Disparado por el usuario", "manual"),
    step("s_01jpreguntar", "Preguntar", "ask", {
      question: "¿Qué ha quedado pendiente?",
      answer: "text",
    }),
  ],
  arrows: [arrow("s_inicio", "s_01jpreguntar")],
  places: [
    { step: "s_inicio", x: 0, y: 0 },
    { step: "s_01jpreguntar", x: 300, y: 0 },
  ],
};

test("D-127 · «Preguntar» may go by «Llamada», with its name, and says when the calls are off", async ({
  page,
  browser,
}) => {
  await openApp(page, "/?still", { automations: [ASKING as never], agent: BEFORE() });
  await openCanvas(page, ASKING.name, 2);
  await openStep(page, "s_01jpreguntar");
  await expect(param(page, "callName")).toHaveCount(0);
  await param(page, "via").getByRole("checkbox", { name: "Llamada" }).check();
  await expect(view(page)).toContainText("Las llamadas están apagadas");
  await view(page).getByRole("button", { name: "Añadir opción" }).click();
  await page.getByRole("menuitem", { name: "Nombre de la llamada" }).click();
  const name = param(page, "callName").getByRole("textbox");
  await name.fill("Clases");
  await expect
    .poll(async () => (await lastDraft(page, ASKING.id))?.steps[1]?.params)
    .toMatchObject({ via: ["notification", "inbox", "call"], callName: "Clases" });
  // What a call cannot ask is said where it is.
  await param(page, "answer").getByRole("combobox").selectOption({ label: "Una fecha" });
  await expect(param(page, "answer")).toContainText("En una llamada solo se contesta sí o no");
  await grown(view(page));
  await page.screenshot({ path: "e2e-boni/screenshots/calls-step.png" });

  const old = await browser.newPage();
  await openApp(old, "/?still", {
    automations: [ASKING as never],
    agent: BEFORE(),
    calls: null,
  });
  await openCanvas(old, ASKING.name, 2);
  await openStep(old, "s_01jpreguntar");
  await expect(param(old, "via").getByRole("checkbox", { name: "Bandeja" })).toBeVisible();
  await expect(param(old, "via").getByRole("checkbox", { name: "Llamada" })).toHaveCount(0);
  await old.close();
});

test("D-127 · «Llamada» ticked with the server down stays and is saved after; changed in another tab, it is his to decide; Esc closes the step with it, and Ctrl+Z takes it away", async ({
  page,
}) => {
  await openApp(page, "/?still", { automations: [ASKING as never], agent: BEFORE() });
  await openCanvas(page, ASKING.name, 2);
  await openStep(page, "s_01jpreguntar");
  const box = param(page, "via").getByRole("checkbox", { name: "Llamada" });
  const via = async () => (await lastDraft(page, ASKING.id))?.steps[1]?.params.via ?? [];
  await serverDown(page, true);
  await box.check();
  await expect(saved(page)).toContainText("Sin guardar");
  await serverDown(page, false);
  // The first leaves the box, the second the step.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(view(page)).toHaveCount(0);
  await saved(page).getByRole("button", { name: "Reintentar" }).click();
  await expect(saved(page)).toHaveText("Guardado");
  expect(await via()).toEqual(["notification", "inbox", "call"]);
  await page.keyboard.press("Control+z");
  await expect.poll(via).not.toContain("call");
  await expect(saved(page)).toHaveText("Guardado");
  await openStep(page, "s_01jpreguntar");
  await expect(box).not.toBeChecked();
  // Another tab renames the automation meanwhile: this one's change is refused and kept.
  await renamedElsewhere(page, ASKING.id);
  await box.check();
  await expect(saved(page)).toContainText("Cambiada en otro sitio");
  await expect(box).toBeChecked();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await saved(page).getByRole("button", { name: "Sobrescribir" }).click();
  await expect(saved(page)).toHaveText("Guardado");
  expect(await via()).toEqual(["notification", "inbox", "call"]);
});

test.describe("on a phone", () => {
  test.use({ hasTouch: true, isMobile: true });
  test("D-127 · in English at a phone's width, «Llamada» and its name are read whole in the step, and the calls being off too", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    const [start, ask] = ASKING.steps;
    const params = { ...ask?.params, via: ["inbox", "call"], callName: "Clases" };
    const calling = { ...ASKING, steps: [start, { ...ask, params }] };
    await openApp(page, "/?still", {
      automations: [calling as never],
      agent: BEFORE(),
      language: "en",
    });
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Pages/ })
      .tap();
    await page.locator(".m-item-main", { hasText: "Automations" }).tap();
    await page.getByText(ASKING.name, { exact: true }).first().tap();
    await card(page, "s_01jpreguntar").tap();
    const box = param(page, "via").getByRole("checkbox", { name: "Phone call" });
    await expect(box).toBeChecked();
    const off = view(page).getByText("Calls are off.");
    await off.evaluate((el) => el.scrollIntoView({ block: "center" }));
    for (const el of [box, off]) await expect(el).toBeInViewport({ ratio: 1 });
    await expect(param(page, "callName")).toContainText("Name of the call");
    expect(await view(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    await page.screenshot({ path: "e2e-boni/screenshots/calls-step-phone.png" });
  });
});
