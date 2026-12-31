import { expect, type Page, test } from "@playwright/test";
import { ACCURACY, EXTENSIONS, MODELS, MODELS_LIST, VISIBILITY } from "./agent-scenarios.ts";
import { step } from "./automation-data.ts";
import { BEFORE, card, lastDraft, openCanvas, openStep, param, view } from "./automations-kit.ts";
import { elsewhere, fault, grown, openApp, recorded } from "./fixtures.ts";

/**
 * What leans on his situations (docs/situaciones.md §4.2, D-180): the line of «Hoy» with «No es así», what Boni proposes in
 * the Bandeja by how he takes its calls, the switch that lets the chat know what he is doing, and the step «Empezar o acabar
 * una situación». What each does: apps/server/src/situationHabits.test.ts, agent.test.ts and automations/situationPort.test.ts.
 */
const AGENT = {
  "GET api/agent/models": [MODELS],
  "GET api/agent/models/list": [MODELS_LIST],
  "GET api/agent/visibility": [VISIBILITY],
  "GET api/agent/decisions": [ACCURACY],
  "GET api/agent/extensions": [EXTENSIONS],
  "GET api/mail": [{ mail: null }],
};
const situation = (n: number, name: string, more: object = {}) => ({
  id: `s_${n}`,
  name,
  on: false,
  since: null,
  by: null,
  until: null,
  waits: false,
  restless: false,
  every: false,
  starts: [],
  calls: null,
  signs: [],
  ...more,
});
const HOUR = 60 * 60_000;
const SIGN = [{ id: "g_1", kind: "hours", on: true, days: ["monday"], from: "09:00", to: "14:00" }];
const car = (more: object = {}) =>
  situation(1, "En el coche", {
    on: true,
    by: "sign",
    since: Date.now() - HOUR,
    signs: SIGN,
    ...more,
  });
const modal = (page: Page) => page.locator(".modal");
const going = (page: Page) => page.getByRole("list", { name: "Qué estás haciendo" });
const goToday = (page: Page) =>
  page.locator(".sidebar-places").getByRole("button", { name: "Hoy", exact: true }).click();
const comesBack = (page: Page) =>
  page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

test("D-180 · «Hoy» says what goes on and since when, and he corrects it there: «No es así», or «Acabar» for what he began; what does not get there is said, and stays", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    agent: AGENT,
    situations: [
      car(),
      situation(2, "Estudiando", { on: true, by: "hand", since: Date.now() - HOUR }),
      situation(3, "En el gimnasio"),
    ] as never,
  });
  await goToday(page);
  const lines = going(page).getByRole("listitem");
  await expect(lines).toHaveCount(2);
  await expect(lines.nth(0)).toContainText("Ahora: En el coche");
  await expect(lines.nth(0)).toContainText("Desde: ");
  await page.screenshot({ path: "e2e-boni/screenshots/today-going-on.png" });
  const notSo = lines.nth(0).getByRole("button", { name: "No es así" });
  await fault(page, { on: "PUT api/data/situations/s_1", status: 500 });
  await notSo.click();
  await expect(page.locator(".toast")).toBeVisible();
  await expect(lines).toHaveCount(2);
  await fault(page, null);
  await notSo.press("Enter");
  await expect(lines).toHaveCount(1);
  // The focus does not fall out of the screen with the button that went.
  await expect(page.locator(".today-page")).toBeFocused();
  await lines.getByRole("button", { name: "Acabar" }).click();
  await expect(going(page)).toHaveCount(0);
  // Begun meanwhile from another device, it is there on coming back.
  await elsewhere(page, "PUT", "api/data/situations/s_3", { now: { on: true } });
  await comesBack(page);
  await expect(lines).toContainText(["Ahora: En el gimnasio"]);
});

test("D-180 · with a server that has no situations «Hoy» is as before and does not ask for them; with none going on it draws nothing", async ({
  page,
  browser,
}) => {
  await openApp(page, "/?still", { agent: AGENT });
  await goToday(page);
  await expect(page.locator(".today-day")).toBeVisible();
  await comesBack(page);
  const asked = async (p: Page) =>
    (await recorded(p)).requests.filter((r) => r.includes("api/data/situations")).length;
  await expect(going(page)).toHaveCount(0);
  expect(await asked(page)).toBe(0);
  const none = await browser.newPage();
  await openApp(none, "/?still", { agent: AGENT, situations: [car({ on: false })] as never });
  await goToday(none);
  await expect.poll(() => asked(none)).toBeGreaterThan(0);
  await expect(going(none)).toHaveCount(0);
  await none.close();
});

test("D-180 · in English on the phone, Inicio says it whole at 360 px, with a long name", async ({
  browser,
}) => {
  const page = await browser.newPage({
    viewport: { width: 360, height: 740 },
    hasTouch: true,
    isMobile: true,
  });
  await openApp(page, "/?still", {
    agent: AGENT,
    language: "en",
    situations: [
      car(),
      car({ id: "s_2", name: "A long afternoon at the community garden with the others" }),
    ] as never,
  });
  const lines = page.getByRole("list", { name: "What you are doing" }).getByRole("listitem");
  await expect(lines).toHaveCount(2);
  await expect(lines.nth(0)).toContainText("Now: En el coche");
  expect(await page.locator("main").evaluate((m) => m.scrollWidth - m.clientWidth)).toBe(0);
  await page.screenshot({ path: "e2e-boni/screenshots/phone-going-on.png" });
  const button = lines.nth(1).getByRole("button", { name: "That's not so" });
  expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await button.tap();
  await expect(lines).toHaveCount(1);
  await page.close();
});

test.describe("what Boni proposes (D-180)", () => {
  const habit = (n: number, name: string, is: string) => ({ situation: `s_${n}`, name, habit: is });
  const open = async (page: Page) => {
    await openApp(page, "/?still", {
      agent: {
        ...AGENT,
        "GET api/agent/proposals": [{ proposals: [] }],
        "GET api/agent/requests": [
          {
            requests: [],
            learning: [],
            habits: [
              habit(1, "En el coche", "later"),
              habit(2, "Estudiando", "notice"),
              habit(3, "En casa", "signs"),
            ],
          },
        ],
      },
      situations: [
        car({ calls: { taken: 3, later: 4, passed: 1 } }),
        situation(2, "Estudiando"),
        situation(3, "En casa"),
      ] as never,
    });
    const button = page.locator(".topbar").getByRole("button", { name: /^Bandeja/ });
    await expect(button).toContainText("3");
    await button.click();
  };
  const cards = (page: Page) => page.locator(".inbox-panel .habit-card");
  const says = async (page: Page) =>
    (await recorded(page)).requests.filter((r) => r.startsWith("PUT api/data/intention"));

  test("D-180 · each is a card of the Bandeja that says why; «Sí» is seen as a rule of that situation, «No» takes it away, and what does not get there stays", async ({
    page,
  }) => {
    await open(page);
    await expect(cards(page)).toHaveCount(3);
    await expect(cards(page).nth(0)).toContainText(
      "Has aplazado las cuatro últimas llamadas durante «En el coche». ¿Espero a que acabe para llamarte?",
    );
    await page.screenshot({ path: "e2e-boni/screenshots/inbox-habits.png" });
    const yes = cards(page).nth(0).getByRole("button", { name: "Sí" });
    await fault(page, { on: "PUT api/data/intention" });
    await yes.click();
    await expect(page.locator(".toast")).toBeVisible();
    await expect(cards(page)).toHaveCount(3);
    await fault(page, null);
    await yes.click();
    await expect(cards(page)).toHaveCount(2);
    await cards(page).nth(0).getByRole("button", { name: "No", exact: true }).click();
    await expect(cards(page)).toHaveCount(1);
    expect(await says(page)).toEqual([
      expect.anything(),
      'PUT api/data/intention {"situation":"s_1","habit":"later","yes":true}',
      'PUT api/data/intention {"situation":"s_2","habit":"notice","yes":false}',
    ]);
    // The third is to look at its signs: it goes there, where the first is a rule in sight, with what it came from.
    await cards(page).getByRole("button", { name: "Revisar" }).click();
    await expect(modal(page).getByRole("tab", { name: "Situaciones" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const its = modal(page).getByRole("region", { name: "En el coche" });
    await expect(its).toContainText("Últimas llamadas: 3 cogidas, 4 aplazadas, 1 sin coger");
    await expect(its.getByRole("combobox", { name: /^Llamadas/ })).toHaveValue("later");
    await expect(page.locator(".topbar .inbox-btn")).not.toContainText(/\d/);
  });

  test("D-180 · answered meanwhile elsewhere, it is said and the card goes", async ({ page }) => {
    await open(page);
    await fault(page, { on: "PUT api/data/intention", status: 404 });
    await cards(page).nth(0).getByRole("button", { name: "Sí" }).click();
    await expect(page.locator(".toast")).toContainText("Esta sugerencia ya no hace falta");
  });
});

test("D-180 · in Privacidad the chat does not know what he is doing until he opens it; closed again, it does not", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: AGENT, situations: [car()] as never });
  await page.locator(".topbar").waitFor();
  await page.keyboard.press("Control+,");
  await modal(page).getByRole("tab", { name: "Privacidad" }).click();
  const knows = modal(page).getByRole("checkbox", { name: "El chat sabe qué estás haciendo" });
  await expect(knows).not.toBeChecked();
  await knows.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "e2e-boni/screenshots/situations-chat.png" });
  await fault(page, { on: "PUT api/data/intention", status: 500 });
  await knows.click();
  await expect(page.locator(".toast")).toBeVisible();
  await expect(knows).not.toBeChecked();
  await fault(page, null);
  await knows.press("Space");
  await expect(knows).toBeChecked();
  await modal(page).getByRole("tab", { name: "Avisos" }).click();
  await modal(page).getByRole("tab", { name: "Privacidad" }).click();
  await expect(knows).toBeChecked();
  await knows.click();
  await expect(knows).not.toBeChecked();
});

test("D-180 · the step «Empezar o acabar una situación» takes one of his, begins it for some hours or until something ends it, or ends it", async ({
  page,
}) => {
  const FLOW = {
    id: "a_01jx8x0t2v4x6z8b0d2f4h6cb7",
    name: "Ponerse a estudiar",
    updated: 1761960000000,
    steps: [step("s_pone", "Empezar o acabar una situación", "situationSet", {})],
    arrows: [],
    places: [{ step: "s_pone", x: 0, y: 0 }],
  };
  await openApp(page, "/?still", {
    automations: [FLOW as never],
    agent: BEFORE(),
    situations: [car(), situation(2, "Estudiando")] as never,
  });
  await openCanvas(page, FLOW.name, 1);
  await openStep(page, "s_pone");
  const params = async () => (await lastDraft(page, FLOW.id))?.steps[0]?.params;
  await param(page, "situation").getByRole("combobox").selectOption({ label: "Estudiando" });
  await param(page, "lasts").getByRole("combobox").selectOption("2");
  await expect.poll(params).toMatchObject({ situation: "s_2", lasts: "2" });
  await grown(view(page));
  await page.screenshot({ path: "e2e-boni/screenshots/situations-set.png" });
  await param(page, "when").getByRole("combobox").selectOption({ label: "Acabarla" });
  // How long it lasts is nothing of one that ends.
  await expect(param(page, "lasts")).toHaveCount(0);
  await expect(card(page, "s_pone")).toContainText("Estudiando");
});
