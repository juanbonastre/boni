import { expect, type Page, test } from "@playwright/test";
import { DONE } from "./agent-scenarios.ts";
import { openApp } from "./fixtures.ts";

/** D-195 as he sees it, on the phone: what code says under an answer, a card asked again, and an amount with its currency. */
const send = async (page: Page, name: string, text: string) => {
  const box = page.getByRole("textbox", { name });
  await box.fill(text);
  await box.press("Enter");
};
const open = async (page: Page, turns: unknown[], o: Record<string, unknown> = {}) => {
  await openApp(page, "/?still", { ...o, agent: { "POST api/agent/turn": turns } });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".m-tabs").getByRole("button", { name: /^Boni/ }).click();
};
const card = (run: string, more = {}) => ({
  ...DONE,
  run,
  status: "waiting",
  replies: [],
  pending: {
    kind: "confirm",
    id: `card-${run}`,
    view: {
      tool: "entities.delete",
      title: "Borrar",
      rows: [
        {
          arg: "id",
          role: "target",
          value: "e_inventado1",
          integrity: "model",
          sources: ["model"],
          marks: [],
          detail: "Leche",
          of: "Compra",
        },
      ],
    },
  },
  ...more,
});

test("D-195 · what was there already and the appointment that stayed are said under the answer; a card asked again leaves one", async ({
  page,
}) => {
  await open(page, [
    { ...DONE, run: "r1", notices: [{ code: "twice", n: 1, in: ["Leche"] }] },
    { ...DONE, run: "r2", notices: [{ code: "left-appointment", n: 1, in: ["Dentista"] }] },
    card("r3"),
    card("r4", { asksAgain: ["r3"] }),
  ]);
  await send(page, "Escribe a Boni…", "apunta leche");
  await expect(page.locator(".turn-notices").last()).toHaveText(
    "Ya estaba apuntado, sin hacer: «Leche». Ahora está dos veces.",
  );
  await send(page, "Escribe a Boni…", "pasa lo de hoy al lunes");
  await expect(page.locator(".turn-notices").last()).toHaveText(
    "Sin mover, por ser una cita: «Dentista». Si también quieres moverla, dímelo.",
  );
  await send(page, "Escribe a Boni…", "quita la leche");
  await expect(page.locator(".confirm-card")).toHaveCount(1);
  await send(page, "Escribe a Boni…", "sí, bórrala");
  await expect(page.locator(".turn-error")).toHaveText("Te lo he vuelto a preguntar más abajo.");
  await expect(page.locator(".confirm-card")).toHaveCount(1);
  await page.screenshot({ path: "e2e-boni/screenshots/say-or-ask.png" });
});

test("D-195 · the same in English", async ({ page }) => {
  await open(
    page,
    [
      {
        ...DONE,
        run: "r1",
        notices: [
          { code: "twice", n: 1, in: ["Milk"] },
          { code: "left-appointment", n: 1, in: ["Dentist"] },
        ],
      },
      card("r3"),
      card("r4", { asksAgain: ["r3"] }),
    ],
    { language: "en" },
  );
  await send(page, "Write to Boni…", "milk, and move today to Monday");
  await expect(page.locator(".turn-notices li")).toHaveText([
    "Already on your list, not done: “Milk”. Now it is there twice.",
    "Not moved, as it is an appointment: “Dentist”. If you want it moved too, tell me.",
  ]);
  await send(page, "Write to Boni…", "remove the milk");
  await expect(page.locator(".confirm-card")).toHaveCount(1);
  await send(page, "Write to Boni…", "yes, do it");
  await expect(page.locator(".turn-error")).toHaveText("I asked you again further down.");
});

/** An answer with a table and a list of two expenses. */
const expenses = async (page: Page, travel: true | { hiddenKeys: string[] }) => {
  const v = (value: unknown) => ({ t: "v", value, integrity: "own", sensitivity: "personal" });
  const spent = (concepto: string, importe: number) => ({
    t: "rec",
    integrity: "own",
    fields: {
      id: v(`e_${concepto}`),
      type: v("gastos_viaje"),
      concepto: v(concepto),
      importe: v(importe),
    },
  });
  const items = {
    t: "list",
    integrity: "own",
    items: [spent("Alquiler", -642.3), spent("Cena", -1980)],
  };
  const fields = v("concepto, importe");
  await open(
    page,
    [
      {
        ...DONE,
        run: "r1",
        replies: [
          { component: "table", data: { rows: items, fields } },
          { component: "list", data: { items, fields } },
        ],
      },
    ],
    { travel },
  );
  await send(page, "Escribe a Boni…", "los gastos más gordos, en tabla");
};

test("D-195 · the amount of a record is money in a table and in a list of the answer, as on its own page", async ({
  page,
}) => {
  await expenses(page, true);
  await expect(page.locator(".reply-table th")).toHaveText(["Concepto", "Importe"]);
  await expect(page.locator(".reply-table td:last-child")).toHaveText(["-642,30 €", "-1.980,00 €"]);
  await expect(page.locator(".reply-list")).toContainText("-642,30 €");
});

test("D-195 · an amount whose currency is in a hidden column is a number, never euros by mistake", async ({
  page,
}) => {
  await expenses(page, { hiddenKeys: ["currency"] });
  await expect(page.locator(".reply-table th")).toHaveText(["Concepto", "Importe"]);
  await expect(page.locator(".reply-table")).not.toContainText("€");
  await expect(page.locator(".reply-list")).not.toContainText("€");
});
