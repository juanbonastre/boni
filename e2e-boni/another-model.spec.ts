// When a provider refuses the account, another model its owner admitted answers (A-54, task 133): where the app says
// which one and why. The chat's turn, the run in the «Registro» and the row of Ajustes → Modelos, on the computer, on
// the phone and in English; and an answer of a server that says nothing of it. «Lo que hizo» of an automation's step
// is in automations-ai.spec.ts.
import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { MODELS, MODELS_LIST, RUN_2, RUNS, TEXT_REPLY } from "./agent-scenarios.ts";
import { fault, openApp } from "./fixtures.ts";

const SHOTS = "e2e-boni/screenshots";
mkdirSync(SHOTS, { recursive: true });
const WHY = "la cuenta del proveedor no tiene saldo";
const REPLY = {
  ...TEXT_REPLY,
  notices: [],
  instead: [{ model: "deepseek/deepseek-v4.1-flash", of: "claude-opus-5-5", why: "no-credit" }],
};
/** «Agente» is refused, and his first model answers meanwhile. */
const REFUSED = {
  ...MODELS_LIST,
  account: MODELS_LIST.account.map((r) =>
    r.kind === "agent"
      ? {
          ...r,
          instead: { id: MODELS_LIST.models[0]?.id, connection: "anthropic", why: "no-credit" },
        }
      : r,
  ),
};
const [CALL] = RUN_2.models;
/** A run with two calls: the first by the chosen model, the second by another in its place. */
const RUN_INSTEAD = {
  ...RUN_2,
  models: [
    CALL,
    { ...CALL, model: "m-suplente", instead: { of: "m-ejemplo", why: "spend-limit" } },
  ],
};
const LISTED = (list: unknown) => ({
  "GET api/agent/models": [MODELS],
  "GET api/agent/models/list": [list],
});
async function openModels(page: Page) {
  await page
    .getByRole("button", { name: /^(Ajustes|Settings)$/ })
    .first()
    .click();
  await page
    .locator(".modal")
    .getByRole("tab", { name: /^(Modelos|Models)$/ })
    .click();
  await page.locator(".models-items .models-item").first().waitFor();
}
/** Nothing wider than the window, and the text whole inside its box. */
async function fits(page: Page, selector: string) {
  const wide = await page.locator(selector).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.left < 0 || r.right > window.innerWidth || el.scrollWidth > el.clientWidth + 1;
  });
  expect(wide).toBe(false);
}

test("A-54 · a turn another model answered says which one, in place of which and why, as text under the answer; the next one, by the chosen model, says nothing", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: { "POST api/agent/turn": [REPLY, { ...TEXT_REPLY, notices: [] }] },
  });
  await page.getByRole("button", { name: /^Conversación/ }).click();
  const box = page.getByRole("textbox", { name: "Escribe a Boni…" });
  await box.fill("resume el correo");
  await box.press("Enter");
  const notices = page.locator(".turn-notices li");
  await expect(notices).toHaveText([
    `Ha respondido deepseek-v4.1-flash en lugar de Claude Opus 5.5: ${WHY}.`,
  ]);
  await expect(box).toHaveValue("");
  await box.fill("otra vez");
  await box.press("Enter");
  await expect(page.locator(".turn-answer")).toHaveCount(2);
  await expect(notices).toHaveCount(1);
});

test("A-54 · the run in the «Registro» says beside the model that answered which one was chosen and why, and «Copiar» takes it", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: { "GET api/agent/runs": [RUNS], "GET api/agent/runs/:id": [RUN_INSTEAD] },
  });
  await page.getByRole("button", { name: /^Conversación/ }).click();
  await page.getByRole("button", { name: "Registro", exact: true }).last().click();
  await page.locator(".log-list li").nth(1).locator(".log-head").click();
  const models = page.locator(".log-detail .trace-block", { hasText: "Modelos" }).locator("li");
  await expect(models).toHaveCount(2);
  await expect(models.nth(0)).not.toContainText("en lugar de");
  await expect(models.nth(1)).toContainText("m-suplente");
  await expect(models.nth(1)).toContainText(/ · en lugar de m-ejemplo: .+/);
  await expect(models.nth(1)).not.toContainText("spend-limit");
});

test("A-54 · Ajustes → Modelos says under the row of the account who answers meanwhile and why; the row keeps the chosen one, and nothing new is there to press", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: LISTED(REFUSED) });
  await openModels(page);
  const row = page.locator(".models-account > li").first();
  await expect(row.locator(".models-account-value")).toContainText("Claude Opus 5.5");
  await expect(row.locator(".models-account-instead")).toHaveText(
    `Contesta deepseek-v4.1-flash hasta que Anthropic (directa) vuelva a aceptar la cuenta: ${WHY}.`,
  );
  await expect(row.getByRole("button")).toHaveCount(1);
  await expect(page.locator(".models-account-instead")).toHaveCount(1);
  await fits(page, ".models-account-instead");
  await page.screenshot({ path: `${SHOTS}/models-instead.png` });
});

test("A-54 · a conversation opened again still says it, as the server keeps it", async ({
  page,
}) => {
  const talk = { id: "k_1", title: "El correo", model: "", last: 1761900000000 };
  const turn = { ...REPLY, id: "t_1", request: "resume el correo", at: 1761900000000, pointed: [] };
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/conversations": [{ conversations: [talk] }],
      "GET api/agent/conversations/k_1": [{ conversation: talk, turns: [turn] }],
    },
  });
  await page.getByRole("button", { name: /^Conversación/ }).click();
  await page.locator(".chat-item").getByText("El correo").click();
  await expect(page.locator(".turn-notices li")).toContainText("en lugar de Claude Opus 5.5");
});

test("A-54 · with the list refused, Ajustes → Modelos says so and promises no model", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: LISTED(REFUSED) });
  await fault(page, { on: "GET api/agent/models/list", status: 500, error: "disk" });
  await page.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  await page.locator(".modal").getByRole("tab", { name: "Modelos" }).click();
  await expect(page.locator(".settings-pane .form-error")).toBeVisible();
  await expect(page.locator(".models-account-instead")).toHaveCount(0);
});

test("A-54 · in English, the row, the chat and the run say the same", async ({ page }) => {
  await openApp(page, "/?still", {
    language: "en",
    agent: {
      ...LISTED(REFUSED),
      "POST api/agent/turn": [REPLY],
      "GET api/agent/runs": [RUNS],
      "GET api/agent/runs/:id": [RUN_INSTEAD],
    },
  });
  await openModels(page);
  await expect(page.locator(".models-account-instead")).toHaveText(
    /^deepseek-v4\.1-flash answers until Anthropic \(direct\) accepts the account again: .+\.$/,
  );
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Conversation/ }).click();
  const box = page.getByRole("textbox", { name: "Write to Boni…" });
  await box.fill("sum up the mail");
  await box.press("Enter");
  await expect(page.locator(".turn-notices li")).toHaveText(
    "deepseek-v4.1-flash answered in place of Claude Opus 5.5: the provider's account has no credit.",
  );
  await page.getByRole("button", { name: "Activity log", exact: true }).last().click();
  await page.locator(".log-list li").nth(1).locator(".log-head").click();
  await expect(page.locator(".log-detail")).toContainText(
    "in place of m-ejemplo: the provider's account reached its spend limit",
  );
});

test.describe("on the phone", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 360, height: 740 } });
  test("A-54 · the row and the chat's line are read whole at a phone's width", async ({ page }) => {
    await openApp(page, "/?still", {
      agent: { ...LISTED(REFUSED), "POST api/agent/turn": [REPLY] },
    });
    await openModels(page);
    await expect(page.locator(".models-account-instead")).toBeVisible();
    await fits(page, ".models-account-instead");
    await page.screenshot({ path: `${SHOTS}/models-instead-phone.png` });
    await page.keyboard.press("Escape");
    await page.locator(".m-tab", { hasText: "Boni" }).tap();
    const box = page.getByRole("textbox", { name: "Escribe a Boni…" });
    await box.fill("resume el correo");
    await box.press("Enter");
    await expect(page.locator(".turn-notices li")).toContainText("en lugar de Claude Opus 5.5");
    await fits(page, ".turn-notices li");
    await page.screenshot({ path: `${SHOTS}/turn-instead-phone.png` });
  });
  test("A-54 · the run's line is read whole at a phone's width", async ({ page }) => {
    await openApp(page, "/?still", {
      agent: { "GET api/agent/runs": [RUNS], "GET api/agent/runs/:id": [RUN_INSTEAD] },
    });
    await page.locator(".m-tab", { hasText: "Boni" }).tap();
    await page.getByRole("button", { name: "Conversaciones" }).first().tap();
    await page.getByRole("button", { name: "Registro", exact: true }).last().tap();
    await page.locator(".log-list li").nth(1).locator(".log-head").tap();
    const line = ".log-detail .trace-block li:has-text('en lugar de')";
    await expect(page.locator(line)).toBeVisible();
    await fits(page, line);
  });
});
