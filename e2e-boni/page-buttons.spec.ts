import { expect, type Page, test } from "@playwright/test";
import { confirmTurn } from "./agent-scenarios.ts";
import { step } from "./automation-data.ts";
import { type FakePage, fault, openApp, recorded } from "./fixtures.ts";
import { CATS, F, MOV } from "./money-records.ts";

/**
 * A page's buttons (docs/sistema.md §4.6 points 4 and 5, F11; D-60), as the owner uses them: a page of his spending with a
 * «Control» of the category and its buttons. Two run an action of the one list (a record made, its Undo; a record
 * deleted, confirmed first), one opens another page carrying the value; the one that starts an automation is pressed in
 * page-automations.spec.ts, and here only its panel is looked at.
 * The server reads what a button runs and passes from the saved page (apps/server/src/buttons.test.ts): the app only
 * saves the page and says which button was pressed. Data shaped like his (money-records.ts).
 */

const turn = (run: string, o: Record<string, unknown> = {}) => ({
  run,
  status: "done",
  replies: [],
  pending: null,
  proposals: [],
  notices: [],
  error: null,
  ...o,
});
const control = (id: string) => ({
  id,
  type: "control",
  name: "Categoría",
  kind: "option",
  collection: MOV,
  field: F.category,
});
const FLOW = "resumen-del-mes-3fa9c1";
const gastos: FakePage = {
  id: "p_gastos",
  title: "Gastos del mes",
  spec: {
    version: 1,
    blocks: [
      control("b_cat"),
      {
        id: "b_resumen",
        type: "action",
        label: "Resumir",
        does: "flow",
        flow: FLOW,
        inputs: { categoria: "$b_cat", nota: "desde la página" },
      },
      {
        id: "b_cafe",
        type: "action",
        label: "Café",
        does: "action",
        action: "entities.create",
        collection: MOV,
        set: { [F.amount]: -1.6, [F.category]: "$b_cat" },
      },
      {
        id: "b_quitar",
        type: "action",
        label: "Quitar categoría",
        does: "action",
        action: "entities.delete",
        collection: MOV,
        record: "$b_cat",
      },
      {
        id: "b_ir",
        type: "action",
        label: "Ver el detalle",
        does: "page",
        to: "p_detalle",
        pass: { b_c2: "$b_cat" },
      },
    ],
  },
};
const detalle: FakePage = {
  id: "p_detalle",
  title: "Detalle",
  spec: { version: 1, blocks: [control("b_c2")] },
};
/** The automation its button starts, with the values it asks of a page (F17). */
const resumen = {
  id: FLOW,
  name: "Resumen del mes",
  updated: 1761990000000,
  steps: [
    step("s_inicio", "Disparado por el usuario", "manual", {
      startFrom: ["page"],
      fields: [
        { key: "categoria", name: "categoria", type: "text" },
        { key: "nota", name: "nota", type: "text" },
      ],
    }),
  ],
  arrows: [],
  published: { versions: 1, enabled: true },
};

const sent = async (page: Page, prefix: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(prefix));
const bodyOf = (r: string) => JSON.parse(r.split(" ").slice(2).join(" "));

test("a page's buttons run an action with a confirmation or with Undo, with the page saved first, and open a page with a value", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await openApp(page, "/?still", {
    money: true,
    pages: [gastos, detalle],
    slow: { path: "api/agent/press", ms: 800 },
    agent: {
      "POST api/agent/press": [confirmTurn("c-b3"), turn("run-b2", { changed: true })],
      "POST api/agent/runs/:id/undo": [{ undone: 1 }],
    },
  });
  const [cafe] = CATS.map(([id]) => id) as [string];
  await page.getByLabel("Categoría", { exact: true }).selectOption({ label: "bebida/cafe" });

  // The page is saved with the value first, then the press names only the page and the button.
  await page.getByRole("button", { name: "Quitar categoría" }).click();
  // Waiting is shown on the button itself (I-15). A busy button is out of the roles' tree, so it is found by its class.
  const busy = page.locator(".blk-action .decide-btn.busy");
  await expect(busy).toHaveText("Quitar categoría");
  await expect(busy).toHaveAttribute("aria-busy", "true");
  // Deleting waits for the owner's yes, in Boni's window, as the action always does.
  await expect(page.getByRole("dialog", { name: "Boni" }).locator(".confirm-card")).toBeVisible();
  await expect(busy).toHaveCount(0);
  const all = (await recorded(page)).requests;
  const pressed = all.findIndex((r) => r.startsWith("POST api/agent/press "));
  const savedBefore = all
    .slice(0, pressed)
    .filter((r) => r.startsWith("PUT api/pages/p_gastos "))
    .at(-1);
  expect(savedBefore && bodyOf(savedBefore).spec.blocks[0].value).toBe(cafe);
  expect(bodyOf(all[pressed] ?? "")).toMatchObject({ page: "p_gastos", block: "b_quitar" });
  expect(Object.keys(bodyOf(all[pressed] ?? ""))).not.toContain("record");
  await page.getByRole("dialog", { name: "Boni" }).getByRole("button", { name: "Cerrar" }).click();

  // The action's button: done at once, said where the owner is, with «Deshacer».
  await page.getByRole("button", { name: "Café", exact: true }).click();
  const toast = page.locator(".toast");
  await expect(toast).toContainText("«Café» hecho");
  await toast.getByRole("button", { name: "Deshacer" }).click();
  await expect.poll(() => sent(page, "POST api/agent/runs/run-b2/undo")).toHaveLength(1);

  const presses = (await sent(page, "POST api/agent/press ")).map(bodyOf);
  expect(presses.map((b) => b.block)).toEqual(["b_quitar", "b_cafe"]);

  // The page's button opens the other page with the value, as a link does; nothing goes to the agent.
  await page.getByRole("button", { name: "Ver el detalle" }).click();
  await expect(page.getByLabel("Categoría", { exact: true })).toHaveValue(cafe);
  expect(await sent(page, "POST api/agent/press ")).toHaveLength(2);
});

test("problem 120 · another conversation opened while a button's turn runs stays open; its answer is said there", async ({
  page,
}) => {
  const lisbon = { id: "k_1", title: "Viaje a Lisboa", model: "", last: 1762900000000 };
  const pressed = { id: "k_2", title: "", model: "", last: 1762900000001 };
  await openApp(page, "/?still", {
    money: true,
    pages: [gastos, detalle],
    slow: { path: "api/agent/press", ms: 2500 },
    agent: {
      "GET api/agent/conversations": [{ conversations: [lisbon] }],
      "GET api/agent/conversations/k_1": [{ conversation: lisbon, turns: [] }],
      "POST api/agent/conversations": [{ conversation: pressed }],
      "POST api/agent/press": [confirmTurn("c-b3")],
    },
  });
  await page.getByRole("button", { name: "Quitar categoría" }).click();
  await page
    .locator(".sidebar")
    .getByRole("button", { name: /^Conversación/ })
    .click();
  await page
    .locator(".chat-item")
    .filter({ hasText: "Viaje a Lisboa" })
    .getByRole("button")
    .first()
    .click();
  await expect(page.locator(".chat-item.on")).toContainText("Viaje a Lisboa");
  // On another screen when it answers: said there, and Boni's window does not come out on the wrong conversation.
  await page
    .locator(".sidebar")
    .getByRole("button", { name: /^Mis datos/ })
    .click();
  await expect(page.locator(".toast")).toContainText("Boni ha contestado en");
  await expect(page.getByRole("dialog", { name: "Boni" })).toHaveCount(0);
});

test("a button's panel: what it does, the automation it starts and where each input comes from", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    money: true,
    pages: [gastos, detalle],
    automations: [resumen],
  });
  const button = page.locator(".blk").filter({ hasText: "Resumir" });
  await button.hover();
  await button.getByRole("button", { name: /^Mover o modificar/ }).click();
  await page.getByRole("menuitem", { name: "Modificar…" }).click();
  const panel = page.locator(".side-panel");
  await expect(panel.locator("h2")).toHaveText("Botón");
  await expect(panel.getByRole("combobox", { name: "Hace" })).toHaveValue("flow");
  await expect(panel.getByRole("combobox", { name: "Automatización" })).toHaveValue(FLOW);
  // One row per value it asks for: a control of the page, or a value saved with the page.
  await expect(panel.getByRole("combobox", { name: "categoria" })).toHaveValue("$b_cat");
  await expect(panel.getByRole("combobox", { name: "nota" })).toHaveValue("=");
  await expect(panel.getByRole("textbox", { name: "Valor" })).toHaveValue("desde la página");
  await panel.getByRole("combobox", { name: "nota" }).selectOption({ label: "Categoría" });
  await expect
    .poll(async () => {
      const last = (await sent(page, "PUT api/pages/p_gastos ")).at(-1);
      return last && bodyOf(last).spec.blocks.find((b: { id: string }) => b.id === "b_resumen");
    })
    .toMatchObject({ inputs: { categoria: "$b_cat", nota: "$b_cat" } });
  // Made an action instead: its collection and values; the form's settings are not there.
  await panel.getByRole("combobox", { name: "Hace" }).selectOption({ label: "Acción" });
  await expect(panel.getByRole("combobox", { name: "Acción" })).toHaveValue("entities.create");
  await expect(panel.getByRole("combobox", { name: "Al pulsarlo" })).toHaveCount(0);
});

test.describe("on the phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const boni = (page: Page) => page.locator(".m-tabs").getByRole("button", { name: /^Boni/ });
  const tab = (page: Page, name: string) => page.locator(".m-tabs").getByRole("button", { name });
  const openPage = async (page: Page, pages = "Páginas") => {
    await tab(page, pages).tap();
    await page.locator(".m-item-main").filter({ hasText: "Gastos del mes" }).first().tap();
  };
  test("a button that waits for a «Sí» opens its conversation in «Boni», and Back returns to the page (task 301)", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      money: true,
      pages: [gastos, detalle],
      agent: {
        "POST api/agent/press": [confirmTurn("c-b3"), turn("run-b2", { changed: true })],
      },
    });
    await openPage(page);
    await page.getByLabel("Categoría", { exact: true }).selectOption({ label: "bebida/cafe" });
    const quitar = page.getByRole("button", { name: "Quitar categoría" });
    await quitar.tap();
    const card = page.locator(".confirm-card");
    await expect(card).toBeVisible();
    await expect(boni(page)).toHaveAttribute("aria-current", "page");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    await page.screenshot({ path: "e2e-boni/screenshots/page-button-phone.png" });
    // Android's Back is Esc.
    await page.keyboard.press("Escape");
    // Done at once, it is said where he is, as on the computer.
    await page.getByRole("button", { name: "Café", exact: true }).tap();
    await expect(page.locator(".toast")).toContainText("«Café» hecho");
    await expect(quitar).toBeVisible();
  });

  test("somewhere else by the time a button answers, nothing is put before him: a notice says it and opens it (task 301)", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      money: true,
      pages: [gastos, detalle],
      slow: { path: "api/agent/press", ms: 2500 },
      agent: { "POST api/agent/press": [confirmTurn("c-b3")] },
    });
    await openPage(page);
    await page.getByRole("button", { name: "Quitar categoría" }).tap();
    await expect(page.locator(".blk-action .decide-btn.busy")).toHaveText("Quitar categoría");
    await tab(page, "Inicio").tap();
    const toast = page.locator(".toast");
    await expect(toast).toContainText("Boni ha contestado en «Quitar categoría»");
    await expect(tab(page, "Inicio")).toHaveAttribute("aria-current", "page");
    await toast.getByRole("button", { name: "Abrir" }).tap();
    await expect(boni(page)).toHaveAttribute("aria-current", "page");
    await expect(page.locator(".confirm-card")).toBeVisible();
  });

  for (const [what, way, why] of [
    ["the server refuses it", { status: 500, error: "disk" }, "the Boni server failed"],
    ["no connection", {}, "Offline"],
  ] as const)
    test(`${what}: a button that fails says why in «Boni», in English (task 301)`, async ({
      page,
    }) => {
      await openApp(page, "/?still", {
        language: "en",
        money: true,
        pages: [gastos, detalle],
      });
      await openPage(page, "Pages");
      await fault(page, { on: "POST api/agent/press", ...way });
      await page.getByRole("button", { name: "Café", exact: true }).tap();
      await expect(boni(page)).toHaveAttribute("aria-current", "page");
      await expect(page.locator(".turn-error")).toContainText(why);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("button", { name: "Café", exact: true })).toBeVisible();
    });
});
