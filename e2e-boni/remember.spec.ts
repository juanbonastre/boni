import { expect, type Locator, type Page, test } from "@playwright/test";
import { DONE } from "./agent-scenarios.ts";
import { elsewhere, fault, inBrowser, openApp, recorded } from "./fixtures.ts";

/**
 * «¿Lo recuerdo?» (task 157): what the model wants to remember asks the owner, in the turn it comes from and in the
 * Bandeja: «Sí», «No» or «Cambiarlo…» in his own words, and what happens when each of them cannot be.
 */

const SAID = "Los martes no está disponible";
const HIS = "Los martes por la tarde no puedo, por la mañana sí";
const MEMORY = {
  id: "m1",
  tool: "memory.save",
  run: "run-m1",
  created: 1762900000000,
  sources: ["model:plan"],
  view: {
    tool: "memory.save",
    title: "Recordar",
    rows: [
      {
        arg: "text",
        role: "content",
        value: SAID,
        integrity: "model",
        sources: ["model"],
        marks: [],
      },
    ],
  },
  card: { title: SAID, why: { text: "Lo ha dicho al buscar una hora", verbatim: false } },
};
const ACCEPT = "POST api/agent/proposals/m1/accept";
const TURN = {
  ...DONE,
  run: "run-m1",
  replies: [
    {
      component: "text",
      data: {
        template: {
          t: "v",
          value: "Te pregunto si lo recuerdo.",
          integrity: "model",
          sensitivity: "public",
        },
      },
    },
  ],
  proposals: ["m1"],
  notices: [{ code: "proposals", n: 1 }],
};
const agent = {
  "GET api/agent/proposals": [{ proposals: [MEMORY] }],
  "POST api/agent/proposals/:id/accept": [DONE],
  "POST api/agent/proposals/:id/reject": [{}],
  "POST api/agent/proposals/:id/restore": [{}],
  "POST api/agent/turn": [TURN],
};
const asked = async (page: Page, what: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(what));
const bandeja = async (page: Page) => {
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  return page.locator(".inbox-panel").getByRole("region", { name: "¿Lo recuerdo?" });
};
/** The two places the question is in: the Bandeja, and under its turn in the conversation. */
const PLACES = ["Bandeja", "conversation"] as const;
const inPlace = async (page: Page, where: (typeof PLACES)[number]) => {
  if (where === "Bandeja") return bandeja(page);
  await page.getByRole("button", { name: /^Conversación/ }).click();
  const bar = page.getByRole("textbox", { name: "Escribe a Boni…" });
  await bar.fill("los martes por la tarde no puedo");
  await bar.press("Enter");
  const card = page.locator(".turn-answer").getByRole("region", { name: "¿Lo recuerdo?" });
  await expect(card).toBeVisible();
  return card;
};
const button = (card: Locator, name: string) => card.getByRole("button", { name, exact: true });

test("in the turn it comes from, the card says what it would remember; «Sí» keeps it as it is, once, and «Deshacer» asks again", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent });
  const card = await inPlace(page, "conversation");
  await expect(card.getByRole("heading", { level: 3 })).toHaveText(SAID);
  await expect(card).toContainText("Lo ha dicho al buscar una hora");
  await expect(card.getByRole("button")).toHaveText(["Sí", "No", "Cambiarlo…"]);
  await button(card, "Sí").click();
  await expect(card).toHaveCount(0);
  const toast = page.locator(".toast");
  await expect(toast).toContainText("Recordado");
  // Nothing of his own goes with it: the words are the ones the card showed.
  expect(await asked(page, ACCEPT)).toEqual([ACCEPT]);
  await toast.getByRole("button", { name: "Deshacer" }).click();
  await expect(card).toBeVisible();
});

test("«No» keeps nothing, and «Deshacer» asks again", async ({ page }) => {
  await openApp(page, "/?still", { agent });
  const card = await bandeja(page);
  await button(card, "No").click();
  await expect(card).toHaveCount(0);
  await expect(page.locator(".toast")).toContainText("No se recuerda");
  expect(await asked(page, "POST api/agent/proposals/m1/reject")).toHaveLength(1);
  expect(await asked(page, ACCEPT)).toEqual([]);
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(card).toBeVisible();
});

test("the same words wanted again while they wait are the same question, under the new turn too", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: { ...agent, "POST api/agent/turn": [{ ...TURN, run: "run-m2" }] },
  });
  const card = await inPlace(page, "conversation");
  await button(card, "Sí").click();
  await expect(card).toHaveCount(0);
  expect(await asked(page, ACCEPT)).toHaveLength(1);
});

for (const answer of ["Sí", "No"])
  test(`«Deshacer» after «${answer}» brings back what he had written with the question`, async ({
    page,
  }) => {
    await openApp(page, "/?still", { agent });
    const card = await bandeja(page);
    await button(card, "Cambiarlo…").click();
    const words = card.getByRole("textbox", { name: "Qué recordar" });
    await words.fill(HIS);
    await button(card, answer).click();
    await expect(card).toHaveCount(0);
    await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
    await expect(words).toHaveValue(HIS);
  });

test("words he refused before are not asked again, and the turn says how to have them remembered", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      ...agent,
      "GET api/agent/proposals": [{ proposals: [] }],
      "POST api/agent/turn": [{ ...TURN, proposals: [], notices: [{ code: "memory-refused" }] }],
    },
  });
  await page.getByRole("button", { name: /^Conversación/ }).click();
  const bar = page.getByRole("textbox", { name: "Escribe a Boni…" });
  await bar.fill("los martes por la tarde no puedo");
  await bar.press("Enter");
  await expect(page.locator(".turn-answer")).toContainText("Ya dijiste que no a recordar esto.");
  await expect(page.getByRole("region", { name: "¿Lo recuerdo?" })).toHaveCount(0);
});

for (const where of PLACES)
  test(`${where} · «Cambiarlo…» opens the words to write them his way: Esc keeps them, Tab goes to «Sí», and «Sí» sends his`, async ({
    page,
  }) => {
    await openApp(page, "/?still", { agent });
    const card = await inPlace(page, where);
    await button(card, "Cambiarlo…").click();
    const words = card.getByRole("textbox", { name: "Qué recordar" });
    await expect(words).toBeFocused();
    await expect(words).toHaveValue(SAID);
    await words.fill(HIS);
    await page.keyboard.press("Escape");
    await expect(words).not.toBeFocused();
    await expect(words).toHaveValue(HIS);
    await words.focus();
    await page.keyboard.press("Tab");
    await expect(button(card, "Sí")).toBeFocused();
    // Put away, it is the model's again; opened again, it starts from it.
    await button(card, "Deshacer cambios").click();
    await expect(card.getByRole("heading", { level: 3 })).toHaveText(SAID);
    await button(card, "Cambiarlo…").click();
    // With nothing written there is nothing to remember: the field asks for it.
    await words.fill("  ");
    await button(card, "Sí").click();
    await expect(words).toBeFocused();
    // Over the limit it says so and is not sent, nor cut.
    await words.fill("a".repeat(2001));
    await expect(card).toContainText("2001 de 2000 caracteres");
    await button(card, "Sí").click();
    expect(await asked(page, ACCEPT)).toEqual([]);
    await words.fill(HIS);
    await button(card, "Sí").click();
    await expect(card).toHaveCount(0);
    expect(await asked(page, ACCEPT)).toEqual([
      `${ACCEPT} ${JSON.stringify({ edits: { title: HIS } })}`,
    ]);
  });

for (const where of PLACES)
  test(`${where} · refused by the server, or with no connection, the card stays with what he wrote and says why`, async ({
    page,
  }) => {
    await openApp(page, "/?still", { agent });
    const card = await inPlace(page, where);
    await button(card, "Cambiarlo…").click();
    const words = card.getByRole("textbox", { name: "Qué recordar" });
    await words.fill(HIS);
    for (const f of [{ status: 500, error: "disk" }, { cutAfter: 0 }, { cutAfter: 500 }]) {
      await fault(page, { on: ACCEPT, ...f } as Parameters<typeof fault>[1]);
      await button(card, "Sí").click();
      await expect(card.getByRole("alert")).toBeVisible();
      await expect(words).toHaveValue(HIS);
      await expect(button(card, "Sí")).toBeEnabled();
    }
    await fault(page, null);
    await button(card, "Sí").click();
    await expect(card).toHaveCount(0);
  });

for (const where of PLACES)
  for (const answer of ["Sí", "No"])
    test(`${where} · accepted on another device meanwhile, «${answer}» does not say it worked, and the card can be taken away`, async ({
      page,
    }) => {
      await openApp(page, "/?still", {
        agent: {
          ...agent,
          "POST api/agent/proposals/:id/accept": [
            DONE,
            { ...DONE, status: "stopped", error: "no-such-proposal" },
          ],
          "POST api/agent/proposals/:id/reject": [{ __status: 409, error: "no-such-proposal" }],
        },
      });
      const card = await inPlace(page, where);
      await elsewhere(page, "POST", "api/agent/proposals/m1/accept");
      await button(card, answer).click();
      await expect(card.getByRole("alert")).toContainText("Decidida");
      // Never said to be remembered, and nothing left to press but «Quitar».
      await expect(page.locator(".toast")).toHaveCount(0);
      await expect(button(card, "Sí")).toBeDisabled();
      await button(card, "Quitar").click();
      await expect(card).toHaveCount(0);
    });

for (const where of PLACES)
  test(`${where} · in a browser, a reload asks first while his words are not sent`, async ({
    page,
  }) => {
    await inBrowser(page);
    await openApp(page, "/?still", { agent, sharedPages: true });
    const card = await inPlace(page, where);
    await button(card, "Cambiarlo…").click();
    await card.getByRole("textbox", { name: "Qué recordar" }).fill(HIS);
    const held = () =>
      page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
    expect(await held()).toBe(true);
    await button(card, "Deshacer cambios").click();
    expect(await held()).toBe(false);
  });

test.describe("on the phone, in English", () => {
  test.use({ viewport: { width: 412, height: 700 }, hasTouch: true, isMobile: true });
  test("the question and its three answers fit in one row, and his words are sent", async ({
    page,
  }) => {
    await openApp(page, "/?still", { agent, language: "en" } as Parameters<typeof openApp>[2]);
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Inbox/ })
      .tap();
    const card = page.getByRole("region", { name: "Shall I remember it?" });
    const buttons = card.getByRole("button");
    await expect(buttons).toHaveText(["Yes", "No", "Change it…"]);
    const rows = async () => {
      const boxes = await Promise.all((await buttons.all()).map((b) => b.boundingBox()));
      return new Set(boxes.map((b) => Math.round(b?.y ?? -1))).size;
    };
    await expect.poll(rows).toBe(1);
    // The same in the conversation, under its turn.
    await page.locator(".m-tabs").getByRole("button", { name: /^Boni/ }).tap();
    const bar = page.getByRole("textbox", { name: "Write to Boni…" });
    await bar.fill("I am busy on Tuesday afternoons");
    await page.getByRole("button", { name: "Send", exact: true }).tap();
    await expect(page.locator(".turn-answer").getByRole("region")).toHaveCount(1);
    await expect(buttons).toHaveText(["Yes", "No", "Change it…"]);
    await expect.poll(rows).toBe(1);
    await button(card, "Change it…").tap();
    await card.getByRole("textbox", { name: "What to remember" }).fill(HIS);
    await button(card, "Yes").tap();
    await expect(card).toHaveCount(0);
    expect((await asked(page, ACCEPT))[0]).toContain(HIS);
  });
});
