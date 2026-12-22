import { expect, type Page, test } from "@playwright/test";
import { CARD_EVENT, DONE } from "./agent-scenarios.ts";
import { openApp, recorded } from "./fixtures.ts";

/** The hours of a proposal corrected on its card of the Bandeja (problem 26): 17:00–18:00 on 2026-10-29. */
const ACCEPT = "POST api/agent/proposals/c7/accept";
const accepted = async (page: Page) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(ACCEPT));

/** Opens the Bandeja with one proposal, on «Corregir»; its when's cells, by their field's name. */
async function correct(page: Page, proposal: unknown = CARD_EVENT, answer: unknown = DONE) {
  await openApp(page, "/?still", {
    agenda: true,
    agent: {
      "GET api/agent/proposals": [{ proposals: [proposal] }],
      "POST api/agent/proposals/:id/accept": [answer],
    },
  } as Parameters<typeof openApp>[2]);
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  const card = page.locator(".inbox-panel .inbox-card").first();
  await card.getByRole("button", { name: "Corregir" }).click();
  const cell = (name: string) =>
    card
      .locator(".inbox-when .inbox-prop")
      .filter({ has: page.locator(".inbox-prop-name", { hasText: name }) });
  const type = async (name: string, value: string) => {
    await cell(name).getByRole("button").click();
    await cell(name).locator("input").fill(value);
    await cell(name).locator("input").press("Enter");
  };
  return { card, cell, type };
}

test("problem 26 · a start corrected on the card takes the end with it, seen at once and sent", async ({
  page,
}) => {
  const { card, cell, type } = await correct(page);
  await type("Hora de inicio", "19:30");
  await expect(cell("Hora de inicio")).toContainText("19:30");
  await expect(cell("Hora de fin")).toContainText("20:30");
  await card.getByRole("button", { name: "Aceptar" }).click();
  await expect
    .poll(() => accepted(page))
    .toEqual([`${ACCEPT} {"edits":{"values":{"hora":"19:30","hora_fin":"20:30"}}}`]);
});

test("problem 26 · an end put back where it was after moving the start is sent as his", async ({
  page,
}) => {
  const { card, cell, type } = await correct(page);
  await type("Hora de inicio", "17:30");
  await expect(cell("Hora de fin")).toContainText("18:30");
  await type("Hora de fin", "18:00");
  await expect(cell("Hora de fin")).toContainText("18:00");
  await card.getByRole("button", { name: "Aceptar" }).click();
  await expect
    .poll(() => accepted(page))
    .toEqual([`${ACCEPT} {"edits":{"values":{"hora":"17:30","hora_fin":"18:00"}}}`]);
});

test("problem 26 · an end before the start keeps the previous value and says so", async ({
  page,
}) => {
  const { cell, type } = await correct(page);
  await type("Hora de fin", "16:00");
  await expect(cell("Hora de fin").getByRole("alert")).toHaveText("Fin anterior al inicio");
  await expect(cell("Hora de fin").getByRole("button")).toHaveText("18:00");
  // A good value takes the words away.
  await type("Hora de fin", "19:00");
  await expect(cell("Hora de fin")).toContainText("19:00");
  await expect(cell("Hora de fin").getByRole("alert")).toHaveCount(0);
});

test("problem 26 · one proposed with its end before its start says so and is not accepted", async ({
  page,
}) => {
  const rows = CARD_EVENT.view.rows.map((r) =>
    r.arg === "values.hora_fin" ? { ...r, value: "16:00" } : r,
  );
  const { card, cell, type } = await correct(
    page,
    { ...CARD_EVENT, view: { ...CARD_EVENT.view, rows } },
    { ...DONE, status: "stopped", error: "end-before-start" },
  );
  await expect(cell("Hora de fin").getByRole("alert")).toHaveText("Fin anterior al inicio");
  await card.getByRole("button", { name: "Aceptar" }).click();
  await expect(card.locator(".decide-error")).toContainText("Fin anterior al inicio");
  await type("Hora de inicio", "15:00");
  await expect(cell("Hora de fin").getByRole("alert")).toHaveCount(0);
  await expect(cell("Hora de fin")).toContainText("16:00");
});
