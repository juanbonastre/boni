import { expect, type Page, test } from "@playwright/test";
import { DONE } from "./agent-scenarios.ts";
import { openApp, recorded } from "./fixtures.ts";

/**
 * Where what he says goes (task 374, D-128), as he sees it: a new collection whole on a card, with its columns, before
 * anything is made; and one line that says where it was put when the answer does not.
 */
const SHOTS = "e2e-boni/screenshots";

const row = (arg: string, value: string, extra: Record<string, unknown> = {}) => ({
  arg,
  role: "content",
  value,
  integrity: "model",
  sources: ["model"],
  marks: [],
  ...extra,
});
const WINE = {
  ...DONE,
  run: "run-w1",
  status: "waiting",
  replies: [],
  pending: {
    kind: "confirm",
    id: "w1",
    view: {
      tool: "schema.create_type",
      title: "Crear colección",
      rows: [
        row("name", "Vinos"),
        row("about", "Los vinos que pruebo y qué me parecieron"),
        row("columns", "Bodega: text; Color: select (Tinto, Blanco, Rosado); Nota: number", {
          columns: [
            { name: "Bodega", type: "text" },
            { name: "Color", type: "select", options: ["Tinto", "Blanco", "Rosado"] },
            { name: "Nota", type: "number" },
          ],
        }),
      ],
    },
  },
};
const SAVED = { ...DONE, run: "run-w1", notices: [{ code: "saved-in", n: 1, in: ["Vinos"] }] };
const send = async (page: Page, name: string, text: string) => {
  const box = page.getByRole("textbox", { name });
  await box.fill(text);
  await box.press("Enter");
};

test("D-128 · a new collection is shown whole on its card, columns and lists included, and made only with his «Sí»; then it says where it was put", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: { "POST api/agent/turn": [WINE], "POST api/agent/confirm": [SAVED] },
  });
  await page.getByRole("button", { name: /^Conversación/ }).click();
  await send(page, "Escribe a Boni…", "el Viña Ejemplo del 2019 me encantó");
  const card = page.locator(".confirm-card");
  await expect(card.getByRole("heading")).toHaveText("¿Crear colección?");
  await expect(card).toContainText("Los vinos que pruebo");
  await expect(card.locator(".confirm-columns li")).toHaveText([
    "Bodega · Texto",
    "Color · Lista: Tinto, Blanco, Rosado",
    "Nota · Número",
  ]);
  await page.screenshot({ path: `${SHOTS}/where-new-collection.png` });
  const said = async () =>
    (await recorded(page)).requests.filter((r) => r.startsWith("POST api/agent/confirm ")).length;
  expect(await said()).toBe(0);
  await card.getByRole("button", { name: "Sí, crear colección" }).click();
  await expect(page.locator(".turn-answer").last()).toContainText("Guardado en «Vinos».");
  expect(await said()).toBe(1);
  await page.screenshot({ path: `${SHOTS}/where-saved.png` });
});

test("D-128 · in English, on the phone: the card fits, and the line says what text was added to", async ({
  page,
}) => {
  const added = {
    ...DONE,
    run: "run-w2",
    notices: [{ code: "added-to", n: 4, in: ["Prepare the trip", "Garden", "Car"] }],
  };
  await openApp(page, "/?still", {
    language: "en",
    agent: { "POST api/agent/turn": [added, WINE], "POST api/agent/decline": [{ ...DONE }] },
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".m-tabs").getByRole("button", { name: /^Boni/ }).click();
  await send(page, "Write to Boni…", "for the trip, take the adapter");
  await expect(page.locator(".turn-answer").last()).toContainText(
    "Added to “Prepare the trip”, “Garden”, “Car” and 1 more.",
  );
  await send(page, "Write to Boni…", "I loved the Viña Ejemplo");
  const card = page.locator(".confirm-card");
  await expect(card.locator(".confirm-columns li").nth(1)).toHaveText(
    "Color · Select: Tinto, Blanco, Rosado",
  );
  const over = await card.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `${SHOTS}/where-phone.png` });
  await card.getByRole("button", { name: "No", exact: true }).click();
  await expect(card).toHaveCount(0);
});

test("D-128 · one made with that name while the card waited: his «Sí» makes none, and he reads why", async ({
  page,
}) => {
  const refused = (error: string) => ({ ...DONE, status: "stopped", replies: [], error });
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/turn": [WINE, { ...WINE, run: "run-w3" }, { ...WINE, run: "run-w5" }],
      "POST api/agent/confirm": [
        refused("tool-type-exists"),
        refused("tool-column-taken"),
        refused("tool-not-found"),
      ],
    },
  });
  await page.getByRole("button", { name: /^Conversación/ }).click();
  for (const why of [
    "Ya hay una colección con ese nombre.",
    "Dos de sus propiedades se llaman igual.",
    // What it was to change went before it got to it (D-163).
    "No he encontrado eso. Puede que ya no esté.",
  ]) {
    await send(page, "Escribe a Boni…", "el Viña Ejemplo del 2019 me encantó");
    await page.getByRole("button", { name: "Sí, crear colección" }).click();
    await expect(page.locator(".turn-error").last()).toHaveText(why);
  }
});

test("D-161 · a turn that found nothing says so, never «Hecho» nor an error, on the phone too", async ({
  page,
}) => {
  const nothing = {
    ...DONE,
    run: "run-w4",
    replies: [],
    notices: [{ code: "nothing-found" }],
    changed: false,
  };
  await openApp(page, "/?still", { agent: { "POST api/agent/turn": [nothing] } });
  await page.getByRole("button", { name: /^Conversación/ }).click();
  await send(page, "Escribe a Boni…", "apunta lo que pide el último correo del banco");
  const answer = page.locator(".turn-answer").last();
  const line = answer.locator(".reply-text");
  await expect(line).toHaveText(["No he encontrado nada de eso, así que no he hecho nada."]);
  await expect(answer.locator(".turn-notices")).toHaveCount(0);
  await expect(answer).not.toContainText("Hecho.");
  await expect(answer.locator(".turn-error")).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(line).toBeVisible();
  expect(await line.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `${SHOTS}/nothing-found-phone.png` });
});

test("D-161 · D-163 · in English, on a phone: what it did not find, beside what it did say, nothing to do, and where it stopped", async ({
  page,
}) => {
  const none = (code: string, replies: object[] = []) => ({
    ...DONE,
    run: `run-${code}`,
    replies,
    notices: [{ code }],
    changed: false,
  });
  const template = {
    t: "v",
    value: "You have two orders.",
    integrity: "model",
    sensitivity: "public",
  };
  const said = { component: "text", data: { template } };
  await openApp(page, "/?still", {
    language: "en",
    agent: {
      "POST api/agent/turn": [
        none("nothing-found"),
        none("part-not-found", [said]),
        none("nothing-to-do"),
        none("stopped-there"),
      ],
    },
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".m-tabs").getByRole("button", { name: /^Boni/ }).click();
  const write = page.getByRole("textbox", { name: "Write to Boni…" });
  for (const lines of [
    ["I found nothing of that, so I did nothing."],
    ["You have two orders.", "Some of what you asked for, I did not find."],
    ["There was nothing to do, or to tell you."],
    ["Some of what you asked for, I did not find, and I stopped there."],
  ]) {
    await write.fill("what does the last mail ask for?");
    await write.press("Enter");
    const line = page.locator(".turn-answer").last().locator(".reply-text");
    await expect(line).toHaveText(lines);
    expect(await line.last().evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(
      0,
    );
  }
});

test("D-193 · what the chat could not look in is said by name, a record on a card by its title and where it is, and a table with the names he knows", async ({
  page,
}) => {
  const cell = (value: unknown) => ({ t: "v", value });
  const answer = (template: string) => ({ component: "text", data: { template: cell(template) } });
  const shut = {
    ...DONE,
    run: "run-c1",
    replies: [answer("No, esa palabra no aparece.")],
    notices: [{ code: "not-looked", n: 1, in: ["Diario inventado"] }],
  };
  const table = {
    ...DONE,
    run: "run-c2",
    replies: [
      {
        component: "table",
        data: {
          rows: {
            t: "list",
            items: [{ t: "rec", fields: { mes: cell("Septiembre"), total: cell(120) } }],
          },
          fields: cell("mes, total"),
          headers: { t: "list", items: [cell("Mes"), cell("Total gastado")] },
        },
      },
    ],
  };
  const gone = {
    ...DONE,
    run: "run-c3",
    status: "waiting",
    replies: [],
    pending: {
      kind: "confirm",
      id: "c3",
      view: {
        tool: "entities.delete",
        title: "Borrar",
        rows: [row("id", "e_inventado1", { role: "target", detail: "Leche", of: "Compra" })],
      },
    },
  };
  await openApp(page, "/?still", { agent: { "POST api/agent/turn": [shut, table, gone] } });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".m-tabs").getByRole("button", { name: /^Boni/ }).click();
  await send(page, "Escribe a Boni…", "¿sale esa palabra en mi diario?");
  await expect(page.locator(".turn-notices").last()).toHaveText(
    "No he mirado en lo que tienes cerrado a los modelos: «Diario inventado».",
  );
  await send(page, "Escribe a Boni…", "lo que gasté, por meses");
  await expect(page.locator(".reply-table th")).toHaveText(["Mes", "Total gastado"]);
  await send(page, "Escribe a Boni…", "quita la leche");
  const card = page.locator(".confirm-card");
  await expect(card).toContainText("Leche · Compra");
  await expect(card).not.toContainText("e_inventado1");
  await page.screenshot({ path: `${SHOTS}/where-told-true.png` });
});

test("D-193 · in English, on the phone: what it did not look in, several and the rest by their number", async ({
  page,
}) => {
  const shut = {
    ...DONE,
    run: "run-c4",
    notices: [{ code: "not-looked", n: 4, in: ["Diary", "Health", "Letters"] }],
  };
  await openApp(page, "/?still", { language: "en", agent: { "POST api/agent/turn": [shut] } });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".m-tabs").getByRole("button", { name: /^Boni/ }).click();
  await send(page, "Write to Boni…", "is that word in my diary?");
  await expect(page.locator(".turn-notices").last()).toHaveText(
    "I did not look in what you keep closed to the models: “Diary”, “Health”, “Letters” and 1 more.",
  );
});
