// The owner's own Claude plan (docs/suscripciones.md, D-126): its switch in Ajustes → Modelos and its models in the
// chat, on a stand-in of the server. What the server allows is apps/server/src/subscription.test.ts's.
import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import {
  CHOICES_AGENT,
  CHOICES_READING,
  MODELS,
  MODELS_LIST,
  MODELS_LIST_SHARED,
} from "./agent-scenarios.ts";
import { fault, openApp, recorded } from "./fixtures.ts";

const SHOTS = "e2e-boni/screenshots";
mkdirSync(SHOTS, { recursive: true });

const OFF = { on: false, state: "ready", version: "2.1.358" };
const ON = { ...OFF, on: true };
const CHAT = ["opus-5-6", "sonnet-5-6", "haiku-5-5"].map((m) => ({
  id: `claude-code:claude-${m}`,
  model: `claude-${m}`,
}));
/** Another model the chat offers, to go on with when the plan does not answer. */
const OTHER = CHOICES_AGENT.models[0]?.id ?? "";
const WITH = { ...CHOICES_AGENT, chat: CHAT };
const TURN = { run: "run-1", replies: [], proposals: [], notices: [], pending: null };
/** A new conversation that is given one of the plan's models. */
const CHAT_ID = "k_1";
const made = {
  id: CHAT_ID,
  title: "",
  model: "",
  archived: false,
  pinned: false,
  created: 1,
  updated: 1,
  lastAt: 1,
};
const talk = (...models: string[]) => ({
  "GET api/agent/conversations": [{ conversations: [] }],
  "POST api/agent/conversations": [{ conversation: made }],
  [`PUT api/agent/conversations/${CHAT_ID}`]: models.map((model) => ({
    conversation: { ...made, model },
  })),
});
const agent = (plan: unknown[] = [OFF], choices: unknown[] = [CHOICES_AGENT]) => ({
  "GET api/agent/models": [{ ...MODELS, plan: true }],
  "GET api/agent/models/list": [MODELS_LIST],
  "GET api/agent/models/choices": choices,
  "GET api/agent/models/choices?kind=reading": [CHOICES_READING],
  "GET api/agent/models/plan": plan,
});
const sent = async (page: Page, start: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(start));
async function openModels(page: Page) {
  await page
    .getByRole("button", { name: /^(Ajustes|Settings)$/ })
    .first()
    .click();
  await page
    .locator(".modal")
    .getByRole("tab", { name: /^(Modelos|Models)$/ })
    .click();
  await page.locator(".models-settings").waitFor();
}
const openChat = (page: Page) =>
  page
    .locator(".sidebar")
    .getByRole("button", { name: /^(Conversación|Conversation)/ })
    .click();
const plan = (page: Page) =>
  page.getByRole("region", { name: /^(Tu plan de Claude|Your Claude plan)$/ });

test("D-126 · off until it is turned on: the switch says what it spends and where, and then the chat offers its models beside the account's", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      ...agent([OFF], [CHOICES_AGENT, WITH]),
      ...talk("claude-code:claude-opus-5-6", OTHER),
      "PUT api/agent/models/plan": [ON],
      "POST api/agent/turn": [
        { ...TURN, status: "stopped", error: "model-plan-limit", changed: false },
        { ...TURN, run: "run-2", status: "done", error: null, changed: false },
      ],
    },
  });
  await openChat(page);
  const chip = page.locator(".chat-model-btn");
  await chip.click();
  await expect(page.locator(".chat-model-menu")).not.toContainText("de tu plan");
  await page.keyboard.press("Escape");
  await openModels(page);
  const it = plan(page);
  await expect(it).toContainText("Gasta los límites de tu plan, los mismos que usas en Claude");
  await expect(it).toContainText("Solo cuando escribes en el chat");
  await expect(it).toContainText("Anthropic lo guarda 30 días, o 5 años");
  await expect(it.getByRole("status")).toHaveText(
    "Listo: Claude Code 2.1.358, con la sesión iniciada",
  );
  const box = it.getByRole("checkbox", { name: "Contestar en el chat con mi plan de Claude" });
  await expect(box).not.toBeChecked();
  // By the keyboard, and it keeps the focus.
  await box.focus();
  await page.keyboard.press("Space");
  await expect(box).toBeChecked();
  await expect(box).toBeFocused();
  expect(await sent(page, "PUT api/agent/models/plan")).toEqual([
    'PUT api/agent/models/plan {"on":true}',
  ]);
  await it.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/plan.png` });
  await page.keyboard.press("Escape");
  // The chat left open offers them now, each said as his plan's, and no step's «Modelo» would (they are the chat's).
  await chip.click();
  const menu = page.locator(".chat-model-menu");
  await expect(menu.getByRole("menuitemradio")).toHaveText([
    /^Claude Opus 5\.5\s*el de tu cuenta/,
    "deepseek-v4.1-flash",
    "Claude Opus 5.5",
    /^Claude Opus 5\.6\s*de tu plan$/,
    /^Claude Sonnet 5\.6\s*de tu plan$/,
    /^Claude Haiku 5\.5\s*de tu plan$/,
  ]);
  await page.screenshot({ path: `${SHOTS}/plan-chat.png` });
  await menu.getByRole("menuitemradio", { name: /Claude Opus 5\.6/ }).click();
  await expect(chip).toHaveText("Claude Opus 5.6 · tu plan");
  expect(await sent(page, "PUT api/agent/conversations")).toEqual([
    `PUT api/agent/conversations/${CHAT_ID} {"model":"claude-code:claude-opus-5-6"}`,
  ]);
  // At its limit it says so, and «Reintentar» sends the same words with whatever model is chosen by then.
  const text = page.locator(".chat-composer textarea").first();
  await text.fill("qué tengo hoy");
  await text.press("Enter");
  await expect(page.locator(".turn-error")).toHaveText(
    "No ha contestado: tu plan de Claude llegó a su límite; espera a que se renueve o elige otro modelo.",
  );
  await chip.click();
  await menu.getByRole("menuitemradio", { name: "deepseek-v4.1-flash" }).click();
  await expect
    .poll(async () => (await sent(page, "PUT api/agent/conversations")).at(-1))
    .toBe(`PUT api/agent/conversations/${CHAT_ID} {"model":"${OTHER}"}`);
  await page.locator(".turn").getByRole("button", { name: "Reintentar" }).click();
  await expect(page.locator(".turn-error")).toHaveCount(0);
  expect((await sent(page, "POST api/agent/turn")).at(-1)).toContain('"text":"qué tengo hoy"');
});

test("D-126 · with nobody signed in it cannot be turned on and says what is missing; looked at again, it can; refused, it stays off and says why", async ({
  page,
}) => {
  const out = { on: false, state: "signed-out", version: "" };
  await openApp(page, "/?still", {
    agent: {
      ...agent([out, OFF, out]),
      "PUT api/agent/models/plan": [{ __status: 409, error: "plan-signed-out" }],
    },
  });
  await openModels(page);
  const it = plan(page);
  const box = it.getByRole("checkbox");
  await expect(it.getByRole("status")).toContainText("Falta iniciar sesión");
  await expect(box).toBeDisabled();
  await it.getByRole("button", { name: "Mirar otra vez" }).click();
  await expect(it.getByRole("status")).toContainText("Listo");
  await box.click();
  await expect(page.getByText("No se enciende: falta iniciar sesión en Claude Code")).toBeVisible();
  await expect(box).not.toBeChecked();
  await expect(it.getByRole("status")).toContainText("Falta iniciar sesión");
});

test("D-126 · a change of the switch the server refuses, or that never reaches it, leaves it as the server has it", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: { ...agent([ON]), "PUT api/agent/models/plan": [OFF] },
  });
  await openModels(page);
  const it = plan(page);
  const box = it.getByRole("checkbox");
  await expect(box).toBeChecked();
  // Refused, no network, and a server that never answers: it goes on as the server has it, and can be tried again.
  let n = 0;
  for (const way of [{ status: 500 }, {}, { cutAfter: 300 }] as const) {
    await fault(page, { on: "PUT api/agent/models/plan", ...way });
    await box.click();
    await expect
      .poll(() => sent(page, "PUT api/agent/models/plan").then((l) => l.length))
      .toBe(++n);
    await expect(page.locator(".toast")).toBeVisible();
    await expect(it).toHaveAttribute("aria-busy", "false");
    await expect(box).toBeChecked();
    await fault(page, null);
  }
  await box.click();
  await expect(box).not.toBeChecked();
});

test("D-191 · with the plan on, looking before it answers is its own switch, off at first; refused or never answered, it stays as the server has it", async ({
  page,
}) => {
  const off = { ...ON, looks: false };
  await openApp(page, "/?still", {
    agent: {
      ...agent([off]),
      "PUT api/agent/models/plan": [{ ...off, looks: true }],
    },
  });
  await openModels(page);
  const it = plan(page);
  const looks = it.getByRole("checkbox", { name: /^Mirar tus datos antes de contestar/ });
  await expect(looks).not.toBeChecked();
  await expect(it).toContainText("Apagado, contesta como hasta ahora");
  let n = 0;
  for (const way of [{ status: 500 }, {}, { cutAfter: 300 }] as const) {
    await fault(page, { on: "PUT api/agent/models/plan", ...way });
    await looks.click();
    await expect
      .poll(() => sent(page, "PUT api/agent/models/plan").then((l) => l.length))
      .toBe(++n);
    await expect(page.locator(".toast")).toBeVisible();
    await expect(it).toHaveAttribute("aria-busy", "false");
    await expect(looks).not.toBeChecked();
    await fault(page, null);
  }
  // By the keyboard, from the plan's own switch, and it keeps the focus.
  await it.getByRole("checkbox", { name: "Contestar en el chat con mi plan de Claude" }).focus();
  await page.keyboard.press("Tab");
  await expect(looks).toBeFocused();
  await page.keyboard.press("Space");
  await expect(looks).toBeChecked();
  await expect(looks).toBeFocused();
  expect((await sent(page, "PUT api/agent/models/plan")).at(-1)).toBe(
    'PUT api/agent/models/plan {"looks":true}',
  );
  await it.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/plan-looks.png` });
});

test("D-126 · another account or a shared device is shown no plan", async ({ page }) => {
  await openApp(page, "/?still", {
    agent: {
      ...agent(),
      "GET api/agent/models": [{ ...MODELS, plan: false }],
      "GET api/agent/models/list": [MODELS_LIST_SHARED],
    },
  });
  await openModels(page);
  await expect(page.locator(".models-spend")).toBeVisible();
  await expect(plan(page)).toHaveCount(0);
  expect(await sent(page, "GET api/agent/models/plan")).toEqual([]);
});

test.describe("on the phone, in English", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("D-126 · the chat's menu names the plan's models and fits, and the plan is only read in Settings", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      language: "en",
      agent: {
        ...agent([{ ...ON, looks: true }], [WITH]),
        ...talk("claude-code:claude-haiku-5-5"),
      },
    });
    await page.locator(".m-tabs").getByRole("button", { name: /^Boni/ }).tap();
    const chip = page.locator(".chat-model-btn");
    await chip.tap();
    const menu = page.locator(".chat-model-menu");
    await expect(menu.getByRole("menuitemradio")).toHaveCount(6);
    await expect(menu).toContainText("from your plan");
    const at = await menu.boundingBox();
    expect(at && at.x >= 0 && at.x + at.width <= 390 && at.y >= 0).toBe(true);
    await page.screenshot({ path: `${SHOTS}/plan-phone-en.png` });
    await menu.getByRole("menuitemradio", { name: /Claude Haiku 5\.5/ }).tap();
    await expect(chip).toHaveText("Claude Haiku 5.5 · your plan");
    // Settings → Models only reads on the phone (AU-243): what the switch says, and no way to move it.
    await page.locator(".m-tabs").getByRole("button", { name: /^Home/ }).tap();
    await page
      .getByRole("button", { name: /^Settings$/ })
      .first()
      .tap();
    await page.locator(".modal").getByRole("tab", { name: "Models" }).tap();
    const it = plan(page);
    await expect(it).toContainText("It spends your plan's limits");
    await expect(it).toContainText("usage credits are on in Claude");
    await expect(it.getByRole("link", { name: "See it in Claude" })).toHaveAttribute(
      "href",
      "https://claude.ai/settings/data-privacy-controls",
    );
    for (const name of ["Answer in the chat with my Claude plan", /^Look at your data before/]) {
      await expect(it.getByRole("checkbox", { name })).toBeChecked();
      await expect(it.getByRole("checkbox", { name })).toBeDisabled();
    }
    await expect(it).toContainText("Off, it answers as it has until now.");
    await it.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOTS}/plan-phone-settings-en.png` });
  });
});
