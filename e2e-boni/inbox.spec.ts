import { expect, type Page, test } from "@playwright/test";
import { CARD_EVENT, DONE, REQUESTS } from "./agent-scenarios.ts";
import { openApp, recorded } from "./fixtures.ts";

/**
 * The Bandeja as a panel and its cards while they are corrected (task 222): Esc and the focus, the kinds of the
 * collections, the card that follows the correction and «Aceptar» at the phone's edge.
 */

const ACCEPT = "POST api/agent/proposals/c7/accept";
const accepted = async (page: Page) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(ACCEPT));

/** One event of 2026-10-29, 17:00 to 18:00, that day with «Clase de la tarde» from 16:00 to 17:00. */
const EVENT = {
  ...CARD_EVENT,
  card: { ...CARD_EVENT.card, calendar: { already: null, overlaps: [] } },
};
const open = (page: Page, more: Record<string, unknown> = {}, answer: unknown = DONE) =>
  openApp(page, "/?still", {
    agenda: true,
    agent: {
      "GET api/agent/proposals": [{ proposals: [EVENT] }],
      "POST api/agent/proposals/:id/accept": [answer],
    },
    ...more,
  } as Parameters<typeof openApp>[2]);
const button = (page: Page) => page.locator(".topbar").getByRole("button", { name: /^Bandeja/ });
const panel = (page: Page) => page.locator(".inbox-panel");

test("problem 121 · Esc closes the Bandeja wherever the focus is, gives it back to its button and leaves the page behind as it was", async ({
  page,
}) => {
  await open(page);
  await page.locator(".sidebar").getByRole("button", { name: "Mis datos" }).click();
  await expect(page.locator(".topbar")).toContainText("Mis datos");
  // With the focus on the button that opened it, and nowhere at all.
  for (const nowhere of [false, true]) {
    await button(page).click();
    await expect(panel(page)).toBeVisible();
    if (nowhere)
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    await expect(button(page)).toBeFocused();
    await expect(page.locator(".topbar")).toContainText("Mis datos");
  }
  // From inside the panel, the same. Over the conversation it does not leave it either.
  await page.getByRole("button", { name: /^Conversación/ }).click();
  await button(page).click();
  await panel(page).getByRole("button", { name: "Corregir" }).focus();
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(button(page)).toBeFocused();
  await expect(page.getByRole("textbox", { name: "Escribe a Boni…" })).toBeVisible();
});

test("problem 240 · in «Corregir», a collection of amounts is among the others, not among the events", async ({
  page,
}) => {
  await open(page, { travel: true });
  await button(page).click();
  await panel(page).getByRole("button", { name: "Corregir" }).click();
  const form = panel(page).locator(".inbox-correct");
  await form.getByLabel("Colección").click();
  // The list as it is read: each group's title and what is under it.
  const lines = await form.locator(".option-group, [role=option]").allTextContents();
  const group = (name: string) =>
    lines
      .slice(0, lines.indexOf(name))
      .reverse()
      .find((x) => ["Tareas", "Eventos", "Otras"].includes(x));
  expect(group("Gastos de viaje")).toBe("Otras");
  expect(lines.slice(0, 4)).toEqual(["Tareas", "Tareas", "Eventos", "Eventos"]);
});

test("problem 301 · the card follows the correction while it is typed: its title, its hours, what it overlaps and the day drawn", async ({
  page,
}) => {
  await open(page);
  await button(page).click();
  const card = panel(page).locator(".inbox-card").first();
  const what = card.locator(".inbox-what");
  await expect(what).toContainText("17:00–18:00");
  await expect(card).not.toContainText("Se solapa");
  await card.getByRole("button", { name: "Corregir" }).click();
  await card.getByRole("textbox", { name: "Título" }).fill("Reunión de dirección");
  await expect(card.getByRole("heading", { level: 3 })).toHaveText("Reunión de dirección");
  const start = card.locator(".inbox-when .inbox-prop").filter({ hasText: "Hora de inicio" });
  await start.getByRole("button").click();
  await start.locator("input").fill("16:30");
  await start.locator("input").press("Enter");
  await expect(what).toContainText("16:30–17:30");
  await expect(card).toContainText("Se solapa con Clase de la tarde");
  // Left without accepting, it is again what was proposed.
  await card.getByRole("button", { name: "Corregir" }).click();
  await expect(what).toContainText("17:00–18:00");
  await expect(card.getByRole("heading", { level: 3 })).toHaveText("Reunión de reconocimiento");
  expect(await accepted(page)).toEqual([]);
});

test("a correction the server refuses stays on the card, with why and what was typed", async ({
  page,
}) => {
  await open(page, {}, { __status: 500, error: "internal" });
  await button(page).click();
  const card = panel(page).locator(".inbox-card").first();
  await card.getByRole("button", { name: "Corregir" }).click();
  await card.getByRole("textbox", { name: "Título" }).fill("Reunión de dirección");
  await card.getByRole("button", { name: "Aceptar" }).click();
  await expect(card.locator(".decide-error")).toBeVisible();
  await expect(card.getByRole("textbox", { name: "Título" })).toHaveValue("Reunión de dirección");
  await expect(card.getByRole("heading", { level: 3 })).toHaveText("Reunión de dirección");
});

test("what an answer sets going is seen as it is proposed, not a minute later (task 253)", async ({
  page,
}) => {
  await open(page, {
    agent: {
      "GET api/agent/proposals": [{ proposals: [] }],
      "GET api/agent/requests": [REQUESTS],
      "POST api/agent/requests/:id/answer": [
        { ...DONE, __proposes: { after: 700, proposal: EVENT } },
      ],
    },
  });
  await button(page).click();
  const cards = panel(page).locator(".request-card");
  const before = await cards.count();
  await cards.first().getByRole("button", { name: "Gestiones" }).click();
  await expect(cards).toHaveCount(before - 1);
  await expect(panel(page).getByRole("button", { name: "Aceptar" })).toBeVisible();
});

test.describe("on the phone", () => {
  test.use({ viewport: { width: 412, height: 700 }, hasTouch: true, isMobile: true });

  test("problem 255 · «Aceptar» at the bottom edge takes the first press after typing: nothing comes back under the finger", async ({
    page,
  }) => {
    await open(page);
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Bandeja/ })
      .tap();
    const card = page.locator(".inbox-card").first();
    await card.getByRole("button", { name: "Corregir" }).tap();
    const title = card.getByRole("textbox", { name: "Título" });
    await title.tap();
    await title.fill("Reunión de dirección");
    await expect(page.locator("body")).toHaveClass(/m-typing/);
    const accept = card.getByRole("button", { name: "Aceptar" });
    // The button at the very bottom, where the tab bar comes back.
    await accept.evaluate((el) => el.scrollIntoView({ block: "end" }));
    const box = await accept.boundingBox();
    if (!box) throw new Error("«Aceptar» is not on screen");
    // A press that lasts what a finger's does: it leaves the field, and the bar waits for it to be up.
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await expect(title).not.toBeFocused();
    await page.waitForTimeout(200);
    await expect(page.locator("body")).toHaveClass(/m-typing/);
    await page.mouse.up();
    await expect
      .poll(() => accepted(page))
      .toEqual([`${ACCEPT} {"edits":{"title":"Reunión de dirección"}}`]);
    await expect(page.locator("body")).not.toHaveClass(/m-typing/);
  });
});
