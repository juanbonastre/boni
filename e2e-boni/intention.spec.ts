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
 * Whether Boni may interrupt him (docs/situaciones.md §5, D-171), as he sees and says it: his word for now and «Lo que no
 * sonó» in Ajustes › Avisos, «Mientras dura» in Ajustes › Situaciones, and «Llamar también durante» of a «Preguntar».
 * What sounds and what waits: apps/server/src/intention.test.ts and calls.test.ts.
 */
const AGENT = {
  "GET api/agent/models": [MODELS],
  "GET api/agent/models/list": [MODELS_LIST],
  "GET api/agent/visibility": [VISIBILITY],
  "GET api/agent/decisions": [ACCURACY],
  "GET api/agent/extensions": [EXTENSIONS],
  "GET api/mail": [{ mail: null }],
};
const situation = (n: number, name: string) => ({
  id: `s_${n}`,
  name,
  on: false,
  since: null,
  by: null,
  until: null,
  waits: false,
  starts: [],
  calls: null,
  signs: [],
});
const STUDY = [situation(1, "Estudiando"), situation(2, "En el gimnasio")];
const HOUR = 60 * 60_000;
const missed = (n: number, more: object = {}) => ({
  id: `n_${n}`,
  at: Date.now() - HOUR * n,
  what: "notice" as const,
  text: `Aviso de ejemplo ${n}`,
  how: "silent",
  why: { by: "situation", name: "Estudiando" },
  about: null,
  until: null,
  ...more,
});
const ROUTE = "api/data/intention";
const modal = (page: Page) => page.locator(".modal");
const its = (page: Page, name: string) => modal(page).getByRole("region", { name });
const button = (page: Page, name: string) => modal(page).getByRole("button", { name, exact: true });
const pick = (page: Page, name: string) => modal(page).getByRole("combobox", { name });
const wide = (page: Page) => modal(page).evaluate((m) => m.scrollWidth - m.clientWidth);
const puts = async (page: Page) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(`PUT ${ROUTE}`));

async function openAjustes(page: Page, name: string) {
  await page.locator(".topbar").waitFor();
  await page.keyboard.press("Control+,");
  await modal(page).getByRole("tab", { name, exact: true }).click();
}

test("D-171 · «No me interrumpas» until an hour, by the keyboard; one that does not get there is said and nothing changes; said from another device, it is seen on coming back", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: AGENT, situations: STUDY });
  await openAjustes(page, "Avisos");
  const until = pick(page, "No interrumpirme hasta cuándo");
  const quiet = button(page, "No me interrumpas");
  await quiet.press("Enter");
  await expect(until).toBeFocused();
  // Esc leaves the form, back to its button; again, Ajustes.
  await until.press("Escape");
  await expect(until).toHaveCount(0);
  await expect(quiet).toBeFocused();
  // Half chosen and reloaded, nothing was said.
  await quiet.click();
  await until.selectOption({ label: "Hasta una hora concreta" });
  await page.reload();
  await openAjustes(page, "Avisos");
  await expect(modal(page)).toContainText("según lo que dice cada situación");
  expect(await puts(page)).toHaveLength(0);
  await quiet.click();
  await until.selectOption({ label: "Hasta una hora concreta" });
  await page.keyboard.press("Tab");
  await expect(modal(page).getByLabel("Hora a la que acaba")).toBeFocused();
  await expect(modal(page).locator("form button[type=submit]")).toBeDisabled();
  await button(page, "Cancelar").click();
  for (const status of [500, undefined]) {
    await fault(page, { on: "PUT api/data/intention", ...(status ? { status } : {}) });
    await quiet.click();
    await page.keyboard.press("Enter");
    await modal(page).locator("form button[type=submit]").click();
    await expect(page.locator(".toast").last()).toBeVisible();
    await expect(modal(page)).toContainText("según lo que dice cada situación");
    await expect(quiet).toBeFocused();
  }
  await fault(page, null);
  await quiet.click();
  await until.selectOption({ label: "Hasta una hora concreta" });
  await modal(page).getByLabel("Hora a la que acaba").fill("21:30");
  await modal(page).getByLabel("Hora a la que acaba").press("Enter");
  await expect(modal(page)).toContainText(/No te interrumpe. Lo que surja espera hasta: .*21:30/);
  await expect(button(page, "Quitarlo")).toBeFocused();
  // Taken back on his phone meanwhile, and «Ahora sí» said there.
  await elsewhere(page, "PUT", ROUTE, { now: { mode: "open", until: Date.now() + HOUR } });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(modal(page)).toContainText("Avisa y llama, aunque una situación o un evento");
  await button(page, "Quitarlo").click();
  await expect(button(page, "Ahora sí")).toBeFocused();
  await button(page, "Ahora sí").press("Escape");
  await expect(modal(page)).toHaveCount(0);
});

test("D-171 · his word for now is seen to end at its hour", async ({ page }) => {
  await openApp(page, "/?still", {
    agent: AGENT,
    situations: STUDY,
    intention: { now: { mode: "quiet", until: Date.now() + 6000 } },
  });
  await openAjustes(page, "Avisos");
  await expect(button(page, "Quitarlo")).toBeVisible();
  await expect(button(page, "No me interrumpas")).toBeVisible({ timeout: 15_000 });
});

test("D-171 · «Lo que no sonó» says why and how each was left, ten first, and opens its run", async ({
  page,
}) => {
  const list = [
    missed(1, { how: "later", until: Date.now() + HOUR, text: "<b>Regar</b> las plantas" }),
    missed(2, { how: "came", why: { by: "now" } }),
    missed(3, { what: "call", text: "Clases", how: "later" }),
    missed(4, { what: "call", text: "", how: "notice", why: { by: "event" } }),
    missed(5, { how: "no", why: null, about: { automation: ASKING.id, run: "r_1" } }),
    // Of a server that knows more than this app: what it can say, and never a code.
    missed(6, { why: { by: "otra-cosa" } }),
    missed(7, { what: "call", text: "Clase", how: "notice", until: Date.now() + HOUR }),
    missed(8, { what: "call", text: "Repaso", how: "moot" }),
    ...Array.from({ length: 4 }, (_, i) => missed(i + 9)),
  ];
  await openApp(page, "/?still", {
    agent: BEFORE(),
    automations: [ASKING as never],
    situations: STUDY,
    intention: { missed: list },
  });
  await openAjustes(page, "Avisos");
  const it = its(page, "Lo que no sonó");
  const row = (text: string) => it.locator(".setting", { hasText: text });
  await expect(row("<b>Regar</b> las plantas")).toContainText(
    /Estaba en curso «Estudiando». Espera a que acabe, como mucho hasta: /,
  );
  await expect(row("ejemplo 2")).toContainText(
    "Habías pedido que no te interrumpiera. Te llegó después.",
  );
  await expect(row("Llamada: Clases")).toContainText("Te llamará cuando acabe.");
  await expect(row("Una llamada")).toContainText(
    "Había un evento en tu calendario, o no se pudo leer. Te dejó un aviso.",
  );
  await expect(row("Llamada: Clase").last()).toContainText(
    "Su aviso espera a que acabe, como mucho",
  );
  await expect(row("Llamada: Repaso")).toContainText("Cuando acabó, ya no hacía falta contestar.");
  await expect(row("ejemplo 5")).toContainText("una situación que ya no existe. Solo está aquí.");
  await expect(row("ejemplo 6")).toContainText("Llegó sin sonido.");
  await expect(it).not.toContainText("otra-cosa");
  await expect(it.locator(".setting")).toHaveCount(10);
  await grown(modal(page));
  await page.screenshot({ path: "e2e-boni/screenshots/intention.png" });
  await it.getByRole("button", { name: "Ver los 12" }).click();
  await expect(it.locator(".setting")).toHaveCount(12);
  await row("ejemplo 5").getByRole("button", { name: "Ver" }).click();
  await expect(modal(page)).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Ejecuciones" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("D-171 · what each situation lets sound: chosen, refused, and one changed on another device meanwhile stays", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: AGENT, situations: STUDY });
  await openAjustes(page, "Situaciones");
  const calls = pick(page, "Llamadas mientras dura «Estudiando»");
  const notices = pick(page, "Avisos mientras dura «Estudiando»");
  await expect(calls).toHaveValue("");
  await calls.selectOption({ label: "Esperan a que acabe" });
  await expect(calls).toHaveValue("later");
  await grown(modal(page));
  await page.screenshot({ path: "e2e-boni/screenshots/intention-while.png" });
  await fault(page, { on: "PUT api/data/intention", status: 500 });
  await notices.selectOption({ label: "Llegan sin sonido" });
  await expect(page.locator(".toast")).toBeVisible();
  await expect(notices).toHaveValue("");
  await fault(page, { on: "PUT api/data/intention" });
  await notices.selectOption({ label: "Llegan sin sonido" });
  await expect(page.locator(".toast").last()).toContainText(/conexión|conectar/i);
  await expect(notices).toHaveValue("");
  await fault(page, null);
  // Another device changes the calls: his change here says only the notices, and both stay.
  const other = { situation: "s_1", rule: { calls: "no" } };
  await elsewhere(page, "PUT", ROUTE, other);
  await notices.selectOption({ label: "Llegan sin sonido" });
  await expect(calls).toHaveValue("no");
  // Seen on coming back to Boni, without changing anything here.
  await elsewhere(page, "PUT", ROUTE, { situation: "s_1", rule: { calls: "notice" } });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(calls).toHaveValue("notice");
  await expect(notices).toHaveValue("silent");
  await calls.selectOption({ label: "Como siempre" });
  await expect(calls).toHaveValue("");
  await expect(pick(page, "Avisos mientras dura «En el gimnasio»")).toHaveValue("");
  await its(page, "Estudiando").getByRole("button", { name: "Ver lo que no sonó" }).click();
  await expect(modal(page).getByRole("heading", { name: "Lo que no sonó" })).toBeVisible();
});

test("D-171 · what did not sound cannot be read: it says so, and is read again", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: AGENT,
    situations: STUDY,
    intention: { missed: [missed(1)] },
  });
  await page.locator(".topbar").waitFor();
  for (const status of [500, undefined]) {
    await fault(page, { on: `GET ${ROUTE}`, ...(status ? { status } : {}) });
    await openAjustes(page, "Avisos");
    const again = button(page, "Reintentar");
    await expect(again.first()).toBeVisible();
    await fault(page, null);
    await again.first().click();
    await expect(its(page, "Lo que no sonó")).toContainText("Aviso de ejemplo 1");
    await page.keyboard.press("Escape");
  }
});

test("D-171 · one deleted on another device is said as gone, and its rule is not kept", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: AGENT, situations: STUDY });
  await openAjustes(page, "Situaciones");
  await elsewhere(page, "DELETE", "api/data/situations/s_2");
  await pick(page, "Avisos mientras dura «En el gimnasio»").selectOption({ label: "No llegan" });
  await expect(page.locator(".toast")).toContainText("Ya no existe");
});

test("D-171 · nothing of it with the situations turned off, nor on a device that is not his alone", async ({
  page,
  browser,
}) => {
  await openApp(page, "/?still", { agent: AGENT });
  await openAjustes(page, "Avisos");
  await expect(modal(page)).not.toContainText("Lo que no sonó");
  expect((await recorded(page)).requests.filter((r) => r.includes(ROUTE))).toHaveLength(0);
  const shared = await browser.newPage();
  await openApp(shared, "/?still", { agent: AGENT, situations: STUDY, intention: null });
  await openAjustes(shared, "Avisos");
  await expect
    .poll(async () => (await recorded(shared)).requests.filter((r) => r.includes(ROUTE)).length)
    .toBeGreaterThan(0);
  await expect(modal(shared)).not.toContainText("Lo que no sonó");
  await expect(modal(shared)).not.toContainText("Reintentar");
  await shared.close();
});

test.describe("on a phone", () => {
  test("D-171 · in English at a phone's width, his word for now, what stayed silent and what each situation lets sound are read whole", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      agent: AGENT,
      language: "en",
      situations: STUDY,
      intention: {
        missed: [
          missed(1, { how: "later", until: Date.now() + HOUR }),
          missed(2, { what: "call", text: "Classes", how: "notice", why: { by: "day" } }),
        ],
      },
    });
    await openAjustes(page, "Notifications");
    await page.setViewportSize({ width: 360, height: 740 });
    await modal(page).getByRole("tab", { name: "Notifications" }).click();
    await expect(its(page, "What stayed silent")).toContainText(
      "“Estudiando” was going on. It waits for that to end. At the latest:",
    );
    await expect(its(page, "What stayed silent")).toContainText("Call: Classes");
    await button(page, "Do not interrupt me").click();
    await pick(page, "Do not interrupt me until").selectOption({ label: "Until a set time" });
    expect(await wide(page)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: "e2e-boni/screenshots/intention-phone.png" });
    await pick(page, "Do not interrupt me until").selectOption("hour");
    await modal(page).locator("form button[type=submit]").click();
    await expect(modal(page)).toContainText("It does not interrupt you.");
    await modal(page).getByRole("tab", { name: "Situations" }).click();
    await pick(page, "Notifications during “Estudiando”").selectOption({
      label: "Arrive without sound",
    });
    expect(await wide(page)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: "e2e-boni/screenshots/intention-while-phone.png" });
  });
});

const ASKING = {
  id: "a_01jx8x0t2v4x6z8b0d2f4h6cb1",
  name: "Preguntar por las clases",
  updated: 1761960000000,
  steps: [
    step("s_inicio", "Disparado por el usuario", "manual"),
    step("s_01jpreguntar", "Preguntar", "ask", {
      question: "¿Qué ha quedado pendiente?",
      answer: "text",
      via: ["inbox", "call"],
    }),
  ],
  arrows: [arrow("s_inicio", "s_01jpreguntar")],
  places: [
    { step: "s_inicio", x: 0, y: 0 },
    { step: "s_01jpreguntar", x: 300, y: 0 },
  ],
};

test("D-171 · «Llamar también durante» chooses among his situations; with the server down it is kept and saved after, Ctrl+Z takes it away, and with no situations it is not offered", async ({
  page,
  browser,
}) => {
  await openApp(page, "/?still", {
    automations: [ASKING as never],
    agent: BEFORE(),
    situations: STUDY,
  });
  await openCanvas(page, ASKING.name, 2);
  await openStep(page, "s_01jpreguntar");
  const during = async () => (await lastDraft(page, ASKING.id))?.steps[1]?.params.callDuring;
  await view(page).getByRole("button", { name: "Añadir opción" }).click();
  await page.getByRole("menuitem", { name: "Llamar también durante" }).click();
  const its = param(page, "callDuring");
  await expect(its).toContainText("los límites por día se respetan siempre");
  await its.getByRole("checkbox", { name: "Estudiando" }).check();
  await expect.poll(during).toEqual(["s_1"]);
  await expect(saved(page)).toHaveText("Guardado");
  await serverDown(page, true);
  await its.getByRole("checkbox", { name: "En el gimnasio" }).check();
  await expect(saved(page)).toContainText("Sin guardar");
  await serverDown(page, false);
  await grown(view(page));
  await page.screenshot({ path: "e2e-boni/screenshots/intention-step.png" });
  // The first leaves the box, the second the step.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(view(page)).toHaveCount(0);
  await saved(page).getByRole("button", { name: "Reintentar" }).click();
  await expect.poll(during).toEqual(["s_1", "s_2"]);
  await page.keyboard.press("Control+z");
  await expect.poll(during).toEqual(["s_1"]);

  const old = await browser.newPage();
  await openApp(old, "/?still", { automations: [ASKING as never], agent: BEFORE() });
  await openCanvas(old, ASKING.name, 2);
  await openStep(old, "s_01jpreguntar");
  await view(old).getByRole("button", { name: "Añadir opción" }).click();
  await expect(old.getByRole("menuitem", { name: "Nombre de la llamada" })).toBeVisible();
  await expect(old.getByRole("menuitem", { name: "Llamar también durante" })).toHaveCount(0);
  await old.close();
});

test.describe("the step on a phone", () => {
  test.use({ hasTouch: true, isMobile: true });
  test("D-171 · in English at a phone's width, «Llamar también durante» is read whole", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    const [start, ask] = ASKING.steps;
    const params = { ...ask?.params, callDuring: ["s_1"] };
    await openApp(page, "/?still", {
      automations: [{ ...ASKING, steps: [start, { ...ask, params }] } as never],
      agent: BEFORE(),
      situations: STUDY,
      language: "en",
    });
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Pages/ })
      .tap();
    await page.locator(".m-item-main", { hasText: "Automations" }).tap();
    await page.getByText(ASKING.name, { exact: true }).first().tap();
    await card(page, "s_01jpreguntar").tap();
    const during = param(page, "callDuring");
    await expect(during).toContainText("Also call during");
    await expect(during).toContainText("the daily limits always hold");
    await expect(during.getByRole("checkbox", { name: "Estudiando" })).toBeChecked();
    expect(await view(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    await during.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: "e2e-boni/screenshots/intention-step-phone.png" });
  });
});

test("D-171 · a situation of «Llamar también durante» that was deleted is seen, and can be taken out", async ({
  page,
}) => {
  const [start, ask] = ASKING.steps;
  const params = { ...ask?.params, callDuring: ["s_1", "s_9"] };
  await openApp(page, "/?still", {
    automations: [{ ...ASKING, steps: [start, { ...ask, params }] } as never],
    agent: BEFORE(),
    situations: STUDY,
  });
  await openCanvas(page, ASKING.name, 2);
  await openStep(page, "s_01jpreguntar");
  const gone = param(page, "callDuring").getByRole("checkbox", { name: "Ya no existe" });
  await expect(gone).toBeChecked();
  await gone.click();
  await expect(gone).toHaveCount(0);
  await expect
    .poll(async () => (await lastDraft(page, ASKING.id))?.steps[1]?.params.callDuring)
    .toEqual(["s_1"]);
});
