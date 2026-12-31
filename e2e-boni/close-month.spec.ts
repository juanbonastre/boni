import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { fault, openApp, recorded } from "./fixtures.ts";

/**
 * Closing a month with the bank by talking (D-152, docs/bancos.md §5): the button of «Ajustes → Bancos», found with
 * «Buscar» too, asks for it in a conversation of its own, and his answers are given there, on the computer and on the
 * phone. What the server says is as `apps/server/src/money/monthActions.test.ts` leaves it. Everything is invented.
 */
const SHOTS = "e2e-boni/screenshots";
mkdirSync(SHOTS, { recursive: true });
const BANKS = {
  banks: {
    configured: true,
    redirect: "https://boni.example.com/api/agent/banks/callback",
    type: null,
    money: true,
    closes: true,
    alone: false,
    reading: false,
    connections: [],
    waiting: {
      join: [],
      create: [],
      doubtful: [],
      repeated: [],
      count: { join: 0, create: 0, doubtful: 0, repeated: 0 },
    },
  },
};
const v = (value: string, integrity = "own") => ({
  t: "v",
  value,
  integrity,
  sensitivity: "sensitive",
});
const option = (id: string, title: string) => ({
  t: "rec",
  fields: { id: v(id), title: v(title, "imported") },
  integrity: "own",
});
const result = (more: object) => ({
  run: "run-mes",
  status: "waiting",
  replies: [],
  pending: null,
  proposals: [],
  notices: [],
  error: null,
  ...more,
});
const CARD = result({
  pending: {
    kind: "confirm",
    id: "p1",
    view: {
      tool: "money.bring",
      title: "Apuntar lo del banco",
      rows: [
        {
          arg: "lines",
          role: "value",
          value: "5",
          integrity: "own",
          sources: ["code"],
          marks: [],
          detail: "4 nuevos y 1 que ya tenías apuntado",
        },
      ],
    },
  },
});
const QUESTION =
  "El banco trae esto y no sé cuál es. ¿Es alguno de estos?\n8 nov · −1,50 € · CAFETERIA <b>EJEMPLO</b> · banco azul";
const ASKED = result({
  pending: {
    kind: "ask",
    id: "p2",
    control: "choice",
    prompt: v(QUESTION, "external"),
    options: [
      option("m1", "8 nov · −1,50 € · Café uno · banco azul"),
      option("m2", "8 nov · −1,50 € · Café dos con un nombre bastante largo · banco azul"),
      option("new", "Es otro: apúntalo nuevo"),
      option("skip", "No lo apuntes"),
    ],
  },
});
const SUMMARY =
  "He cerrado 6 movimientos de noviembre de 2026.\nQueda 1 por cerrar: le falta algo.\nTe deben: Ana Ejemplo 20,00 €.";
const CLOSED = result({
  status: "done",
  replies: [
    {
      component: "asked",
      data: {
        prompt: v(QUESTION, "external"),
        answer: option("m1", "8 nov · −1,50 € · Café uno · banco azul"),
        control: v("choice"),
      },
    },
    { component: "text", data: { template: v("{a}", "model"), a: v(SUMMARY) } },
  ],
});
const agent = {
  "GET api/agent/banks": [BANKS],
  "GET api/agent/banks/list": [{ list: [] }],
  "POST api/agent/turn": [CARD],
  "POST api/agent/confirm": [ASKED],
  "POST api/agent/answer": [CLOSED],
};
const asked = async (page: Page) =>
  (await recorded(page)).requests.filter((r) => r.startsWith("POST api/agent/turn "));

/** The words of each language on the way. */
const ES = {
  title: "Cerrar un mes",
  button: "Cerrar noviembre",
  asks: "Cierra noviembre de 2026 con el banco",
  yes: /^Sí/,
};
const EN = {
  title: "Close a month",
  button: "Close November",
  asks: "Close November 2026 with the bank",
  yes: /^Yes/,
};
/** From the button to the month closed, in the conversation that opened. */
async function close(page: Page, w: typeof ES, shot: string) {
  const modal = page.locator(".modal");
  await expect(modal.getByText(w.title, { exact: true })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/month-button-${shot}.png` });
  await modal.getByRole("button", { name: w.button }).click();
  await expect(modal).toHaveCount(0);
  await expect(page.getByText(w.asks).first()).toBeVisible();
  const card = page.locator(".confirm-card");
  await expect(card).toContainText("4 nuevos y 1 que ya tenías apuntado");
  await page.screenshot({ path: `${SHOTS}/month-card-${shot}.png` });
  await card.getByRole("button", { name: w.yes }).click();
  const ask = page.locator(".ask");
  // What the bank wrote is text, whatever it carries.
  await expect(ask).toContainText("CAFETERIA <b>EJEMPLO</b>");
  await page.screenshot({ path: `${SHOTS}/month-ask-${shot}.png` });
  await ask.getByText("8 nov · −1,50 € · Café uno · banco azul").click();
  await expect(page.getByText("He cerrado 6 movimientos de noviembre de 2026.")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/month-closed-${shot}.png` });
  expect(await asked(page)).toHaveLength(1);
}
const banks = async (page: Page) => {
  await page.locator(".topbar").waitFor();
  await page.keyboard.press("Control+,");
  await page.locator(".modal").getByRole("tab", { name: "Bancos" }).click();
};

test("D-152 · «Buscar» takes him to the button, the button asks for the month in a new conversation, and it is closed there with his answers", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-12-14T10:00:00+01:00") });
  await openApp(page, "/?still", { agent });
  await page.locator(".topbar").waitFor();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("cerrar un mes");
  await page.getByText("Cerrar un mes con el banco (Bancos)").click();
  await close(page, ES, "desk");
});

test("D-152 · with no movements in Boni, or the money kept from the models, there is no button", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: { ...agent, "GET api/agent/banks": [{ banks: { ...BANKS.banks, closes: false } }] },
  });
  await banks(page);
  await expect(page.locator(".modal").getByText("Aplicación y clave")).toBeVisible();
  await expect(page.locator(".modal").getByText("Cerrar un mes")).toHaveCount(0);
});

test("D-152 · by the keyboard and with no network: what he asked stays and goes again, and what changed or was settled meanwhile is said", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-12-14T10:00:00+01:00") });
  const more = JSON.parse(JSON.stringify(CARD).replace("4 nuevos", "5 nuevos"));
  await openApp(page, "/?still", {
    agent: {
      ...agent,
      // Another statement came in before his «Sí»; and a line somebody settled on another device.
      "POST api/agent/confirm": [{ ...more, error: "changed" }, ASKED],
      "POST api/agent/answer": [result({ status: "stopped", error: "tool-money-settled" })],
    },
  });
  await banks(page);
  const button = page.locator(".modal").getByRole("button", { name: ES.button });
  await fault(page, { on: "POST api/agent/turn" });
  // Esc leaves «Ajustes» and asks for nothing.
  await page.keyboard.press("Escape");
  await expect(page.locator(".modal")).toHaveCount(0);
  expect(await asked(page)).toEqual([]);
  await banks(page);
  await expect(button).toBeVisible();
  for (let i = 0; i < 25 && !(await button.evaluate((b) => b === document.activeElement)); i++)
    await page.keyboard.press("Tab");
  await expect(button).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".modal")).toHaveCount(0);
  await expect(page.getByText(ES.asks).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Reintentar" })).toBeVisible();
  await fault(page, null);
  await page.getByRole("button", { name: "Reintentar" }).click();
  const card = page.locator(".confirm-card");
  await expect(card).toContainText("4 nuevos");
  // Its button in words, never the number it goes by.
  await expect(card.locator(".confirm-value")).toHaveText("4 nuevos y 1 que ya tenías apuntado");
  await expect(card.locator("dt")).toHaveText("Lo del banco");
  const yes = card.getByRole("button", { name: ES.yes });
  await yes.click();
  await expect(card).toContainText("5 nuevos");
  await expect(card.locator(".ask-state")).toHaveText("Modificada");
  await yes.click();
  await page.locator(".ask").getByText("Es otro: apúntalo nuevo").click();
  await expect(page.locator(".turn-error")).toHaveText(
    "Eso ya estaba resuelto. Pídeme otra vez que cierre el mes.",
  );
});

test("D-152 · reloaded with a question waiting, it is still there and closes the month", async ({
  page,
}) => {
  const talk = { id: "k_1", title: "Noviembre", updated: Date.now(), pinned: false, model: null };
  await openApp(page, "/?still", {
    files: {
      "boni-window.json": JSON.stringify({ mode: "float", conversation: "k_1", drafts: {} }),
    },
    agent: {
      ...agent,
      "GET api/agent/conversations": [{ conversations: [talk] }],
      "GET api/agent/conversations/k_1": [
        {
          conversation: talk,
          turns: [{ id: "u_1", at: Date.now(), request: ES.asks, steps: [], ...ASKED }],
        },
      ],
    },
  });
  await page.locator(".topbar").waitFor();
  const ask = page.locator(".ask");
  await expect(ask).toContainText("CAFETERIA");
  await page.reload();
  await ask.getByText("8 nov · −1,50 € · Café uno · banco azul").click();
  await expect(page.getByText("He cerrado 6 movimientos de noviembre de 2026.")).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("D-152 · the same on the phone, in English: the conversation opens over it and the answers fit", async ({
    page,
  }) => {
    await page.clock.install({ time: new Date("2026-12-14T10:00:00+01:00") });
    await openApp(page, "/?still", { agent, language: "en" });
    await page.getByRole("button", { name: "Settings" }).first().tap();
    await page.locator(".modal").getByRole("tab", { name: "Banks" }).click();
    await close(page, EN, "phone");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
  });
});
