// The owner's own ChatGPT plan (docs/suscripciones.md, D-185): signing in from Ajustes → Modelos, its switch, signing out and
// its models in the chat, on a stand-in of the server. What the server allows and how it signs in is
// apps/server/src/chatgpt.test.ts's.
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

const WHO = "ejemplo.titular@example.org";
const NONE = { on: false, state: "signed-out", who: "" };
const ON = { on: true, state: "ready", who: WHO };
const OFF = { ...ON, on: false };
const URL_ = "https://auth.openai.com/api/accounts/authorize?state=inventado";
const BACK = "http://127.0.0.1:43117/auth/callback?code=inventado&state=inventado";
const ID = "chatgpt:gpt-inventado";
const WITH = {
  ...CHOICES_AGENT,
  chat: [
    { id: "claude-code:claude-opus-5-6", model: "claude-opus-5-6" },
    { id: ID, model: "gpt-inventado", name: "GPT Inventado" },
  ],
};
const TURN = { run: "run-1", replies: [], proposals: [], notices: [], pending: null };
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
const agent = (plan: unknown[] = [NONE], choices: unknown[] = [CHOICES_AGENT]) => ({
  "GET api/agent/models": [{ ...MODELS, chatgpt: true }],
  "GET api/agent/models/list": [MODELS_LIST],
  "GET api/agent/models/choices": choices,
  "GET api/agent/models/choices?kind=reading": [CHOICES_READING],
  "GET api/agent/models/chatgpt": plan,
  "POST api/agent/models/chatgpt/begin": [{ url: URL_ }],
});
const no = (error: string) => ({ __status: 409, error });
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
/** What the app opens outside, recorded instead of opened. */
const opened = (page: Page) =>
  page.evaluate(() => (window as unknown as { __opened: string[] }).__opened);
const plan = (page: Page) =>
  page.getByRole("region", { name: /^(Tu plan de ChatGPT|Your ChatGPT plan)$/ });
const begin = (page: Page) =>
  plan(page).getByRole("button", { name: "Continuar con ChatGPT" }).click();
const address = (page: Page) =>
  plan(page).getByRole("textbox", { name: "Dirección de la página que no carga" });

test("D-185 · he signs in with the address the browser was left at, and then the chat offers what his plan has, said as his ChatGPT plan's", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const at = window as unknown as { __opened: string[] };
    at.__opened = [];
    window.open = ((u: string) => void at.__opened.push(u)) as unknown as typeof window.open;
  });
  await openApp(page, "/?still", {
    agent: {
      ...agent([NONE], [CHOICES_AGENT, WITH]),
      "POST api/agent/models/chatgpt/finish": [no("chatgpt-address"), ON],
      "GET api/agent/conversations": [{ conversations: [] }],
      "POST api/agent/conversations": [{ conversation: made }],
      [`PUT api/agent/conversations/${CHAT_ID}`]: [{ conversation: { ...made, model: ID } }],
      "POST api/agent/turn": [
        { ...TURN, status: "stopped", error: "model-plan-gpt-limit", changed: false },
        { ...TURN, status: "stopped", error: "model-plan-gpt-network", changed: false },
        { ...TURN, status: "stopped", error: "model-plan-gpt-signed-out", changed: false },
      ],
    },
  });
  // The chat is left open behind: what it offers changes as he signs in.
  await page
    .locator(".sidebar")
    .getByRole("button", { name: /^Conversación/ })
    .click();
  const chip = page.locator(".chat-model-btn");
  await expect(chip).toBeVisible();
  await openModels(page);
  const it = plan(page);
  await expect(it.getByRole("status")).toHaveText("Sin sesión iniciada");
  await expect(it).toContainText("Gasta los límites de tu plan, los mismos que usas en ChatGPT");
  await expect(it).toContainText("no hemos encontrado cuánto guarda");
  await expect(it).toContainText("sirven Go, Plus y Pro. El gratuito no");
  await expect(it.getByRole("link", { name: "Ver el uso en ChatGPT" })).toHaveAttribute(
    "href",
    "https://chatgpt.com/settings/usage",
  );
  // Nothing to turn on until he signs in, and nothing was begun by looking.
  await expect(it.getByRole("checkbox")).toHaveCount(0);
  expect(await sent(page, "POST api/agent/models/chatgpt")).toEqual([]);
  await begin(page);
  // It opens by the host, as every page outside (D-35).
  await it.getByRole("link", { name: "Abrir ChatGPT" }).click();
  expect(await opened(page)).toEqual([URL_]);
  const finish = it.getByRole("button", { name: "Terminar" });
  await expect(finish).toBeDisabled();
  await address(page).fill("https://chatgpt.com/");
  await it.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/chatgpt-steps.png` });
  // Not that one: it says so beside it, and what he wrote and the sign-in begun stay.
  await finish.click();
  await expect(it.getByRole("alert")).toContainText("No es la dirección de este intento");
  await expect(address(page)).toBeFocused();
  await expect(address(page)).toHaveValue("https://chatgpt.com/");
  await address(page).fill(` ${BACK} `);
  await expect(it.getByRole("alert")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(it.getByRole("status")).toHaveText(`Sesión iniciada: ${WHO}`);
  await expect(it.getByRole("checkbox")).toBeChecked();
  await expect(address(page)).toHaveCount(0);
  expect((await sent(page, "POST api/agent/models/chatgpt/finish")).at(-1)).toBe(
    `POST api/agent/models/chatgpt/finish ${JSON.stringify({ address: BACK })}`,
  );
  await it.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/chatgpt.png` });
  await page.keyboard.press("Escape");
  await chip.click();
  const menu = page.locator(".chat-model-menu");
  await expect(menu).toContainText(/Claude Opus 5\.6\s*de tu plan/);
  await menu
    .getByRole("menuitemradio", { name: /^GPT Inventado\s*de tu plan de ChatGPT$/ })
    .click();
  await expect(chip).toHaveText("GPT Inventado · tu plan");
  const text = page.locator(".chat-composer textarea").first();
  await text.fill("qué tengo hoy");
  await text.press("Enter");
  await expect(page.locator(".turn-error")).toHaveText(
    "No ha contestado: tu plan de ChatGPT llegó a su límite; espera a que se renueve o elige otro modelo.",
  );
  for (const words of ["tu servidor no llega a ChatGPT", "ChatGPT cerró la sesión; iníciala en"]) {
    await text.fill("qué tengo hoy");
    await text.press("Enter");
    await expect(page.locator(".turn-error").last()).toContainText(words);
  }
});

test("D-185 · with the steps open: Tab goes through them in order, the field takes 8,000 characters, and Esc or a reload leaves them with nothing sent", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: agent() });
  await openModels(page);
  const it = plan(page);
  await begin(page);
  await it.getByRole("link", { name: "Abrir ChatGPT" }).focus();
  await page.keyboard.press("Tab");
  await expect(address(page)).toBeFocused();
  await page.keyboard.insertText("x".repeat(8001));
  await expect(address(page)).toHaveValue("x".repeat(8000));
  await address(page).fill(BACK);
  for (const name of ["Cancelar", "Terminar"]) {
    await page.keyboard.press("Tab");
    await expect(it.getByRole("button", { name })).toBeFocused();
  }
  await address(page).focus();
  await page.keyboard.press("Escape");
  await expect(page.locator(".modal")).toHaveCount(0);
  await openModels(page);
  await begin(page);
  await address(page).fill(BACK);
  await page.reload();
  await openModels(page);
  await expect(it.getByRole("button", { name: "Continuar con ChatGPT" })).toBeVisible();
  await expect(address(page)).toHaveCount(0);
  expect(await sent(page, "POST api/agent/models/chatgpt/finish")).toEqual([]);
});

test("D-185 · a sign-in that is over closes and says to begin again; one that never reached the server can be sent again; «Cancelar» gives the button back", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      ...agent(),
      "POST api/agent/models/chatgpt/finish": [
        no("chatgpt-late"),
        { ...no("chatgpt-refused"), code: "invalid_grant (400)" },
        ON,
      ],
    },
  });
  await openModels(page);
  const it = plan(page);
  await begin(page);
  await it.getByRole("button", { name: "Cancelar" }).click();
  await expect(it.getByRole("button", { name: "Continuar con ChatGPT" })).toBeFocused();
  await begin(page);
  await address(page).fill(BACK);
  await it.getByRole("button", { name: "Terminar" }).click();
  await expect(it.getByRole("alert")).toContainText("Ese intento ya no vale");
  await expect(address(page)).toHaveCount(0);
  // Refused by OpenAI: its own code is there to be looked up, until another is begun.
  await begin(page);
  await expect(it.getByRole("alert")).toHaveCount(0);
  await address(page).fill(BACK);
  await it.getByRole("button", { name: "Terminar" }).click();
  await expect(it.getByRole("alert")).toHaveText(
    "OpenAI no aceptó la sesión: empieza otra vez. Código: invalid_grant (400)",
  );
  await page.screenshot({ path: `${SHOTS}/chatgpt-refused.png` });
  await begin(page);
  await address(page).fill(BACK);
  // No network, and a server that never answers: what he pasted is kept, and goes the next time.
  for (const way of [{}, { cutAfter: 300 }] as const) {
    await fault(page, { on: "POST api/agent/models/chatgpt/finish", ...way });
    await it.getByRole("button", { name: "Terminar" }).click();
    await expect(it.getByRole("alert")).toBeVisible();
    await expect(it).toHaveAttribute("aria-busy", "false");
    await expect(address(page)).toHaveValue(BACK);
    await fault(page, null);
  }
  await it.getByRole("button", { name: "Terminar" }).click();
  await expect(it.getByRole("status")).toContainText("Sesión iniciada");
});

test("D-185 · its switch and its sign-out: refused, it stays as the server has it and says why; signed out from ChatGPT, it asks to sign in again", async ({
  page,
}) => {
  const over = { on: true, state: "expired", who: WHO };
  await openApp(page, "/?still", {
    agent: {
      ...agent([ON, ON, ON, over]),
      "PUT api/agent/models/chatgpt": [OFF, no("chatgpt-expired")],
      "POST api/agent/models/chatgpt/leave": [{ ...NONE, closed: false }],
    },
  });
  await openModels(page);
  const it = plan(page);
  const box = it.getByRole("checkbox", { name: "Contestar en el chat con mi plan de ChatGPT" });
  await expect(box).toBeChecked();
  // Cut on the way, or never answered: it says so and stays on.
  let n = 0;
  for (const way of [{}, { cutAfter: 300 }] as const) {
    await fault(page, { on: "PUT api/agent/models/chatgpt", ...way });
    await box.click();
    await expect
      .poll(() => sent(page, "PUT api/agent/models/chatgpt").then((l) => l.length))
      .toBe(++n);
    await expect(page.locator(".toast")).toBeVisible();
    await expect(it).toHaveAttribute("aria-busy", "false");
    await expect(box).toBeChecked();
    await fault(page, null);
  }
  await box.focus();
  await page.keyboard.press("Space");
  await expect(box).not.toBeChecked();
  await expect(box).toBeFocused();
  await box.click();
  await expect(page.getByText("No se enciende: ChatGPT cerró la sesión")).toBeVisible();
  await expect(it.getByRole("status")).toContainText(`ChatGPT cerró la sesión de ${WHO}`);
  await expect(box).toHaveCount(0);
  await expect(it.getByRole("button", { name: "Continuar con ChatGPT" })).toBeVisible();
  // Out of it, so as to come in with another account: what OpenAI did not confirm is told.
  await it.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.getByText("quita Boni también en los ajustes de ChatGPT")).toBeVisible();
  await expect(it.getByRole("status")).toHaveText("Sin sesión iniciada");
  await expect(it.getByRole("button", { name: "Cerrar sesión" })).toHaveCount(0);
});

test("D-185 · signed in from another window meanwhile, it says so and shows it", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      ...agent([NONE, ON]),
      "POST api/agent/models/chatgpt/begin": [no("chatgpt-already")],
    },
  });
  await openModels(page);
  await begin(page);
  await expect(page.getByText("Ya hay una sesión iniciada")).toBeVisible();
  await expect(plan(page).getByRole("status")).toHaveText(`Sesión iniciada: ${WHO}`);
});

test("D-185 · an address to open that is not OpenAI's is not offered", async ({ page }) => {
  await openApp(page, "/?still", {
    agent: {
      ...agent(),
      "POST api/agent/models/chatgpt/begin": [{ url: "https://ejemplo.example/authorize" }],
    },
  });
  await openModels(page);
  await begin(page);
  await expect(page.locator(".toast")).toBeVisible();
  await expect(plan(page).getByRole("link", { name: "Abrir ChatGPT" })).toHaveCount(0);
});

test("D-185 · an account that does not keep the server, or a shared device, is shown none", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      ...agent(),
      "GET api/agent/models": [{ ...MODELS, chatgpt: false }],
      "GET api/agent/models/list": [MODELS_LIST_SHARED],
    },
  });
  await openModels(page);
  await expect(page.locator(".models-spend")).toBeVisible();
  await expect(plan(page)).toHaveCount(0);
  expect(await sent(page, "GET api/agent/models/chatgpt")).toEqual([]);
});

test.describe("on the phone, in English", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("D-185 · the plan is only read there, and the chat's menu names its models and fits", async ({
    page,
  }) => {
    await openApp(page, "/?still", { language: "en", agent: agent([ON], [WITH]) });
    await page.locator(".m-tabs").getByRole("button", { name: /^Boni/ }).tap();
    await page.locator(".chat-model-btn").tap();
    const menu = page.locator(".chat-model-menu");
    await expect(menu).toContainText(/GPT Inventado\s*from your ChatGPT plan/);
    const at = await menu.boundingBox();
    expect(at && at.x >= 0 && at.x + at.width <= 390 && at.y >= 0).toBe(true);
    await page.keyboard.press("Escape");
    await page.locator(".m-tabs").getByRole("button", { name: /^Home/ }).tap();
    await page
      .getByRole("button", { name: /^Settings$/ })
      .first()
      .tap();
    await page.locator(".modal").getByRole("tab", { name: "Models" }).tap();
    const it = plan(page);
    await expect(it.getByRole("status")).toHaveText(`Signed in: ${WHO}`);
    await expect(it).toContainText("We have not found in its pages");
    await expect(it.getByRole("checkbox")).toBeDisabled();
    await expect(it.getByRole("button")).toHaveCount(0);
    await it.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOTS}/chatgpt-phone-en.png` });
    // A page outside that the phone cannot open says so (D-35).
    await page.evaluate(() => {
      window.open = () => {
        throw new Error("invented");
      };
    });
    await it.getByRole("link", { name: "Manage usage in ChatGPT" }).tap();
    await expect(page.locator(".toast")).toContainText("Could not be opened");
  });
});
