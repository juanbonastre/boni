import { expect, type Page, test } from "@playwright/test";
import { elsewhere, type FakePage, fault, type Options, openApp, openInTree } from "./fixtures.ts";

/**
 * A page rearranged by talking to Boni (docs/sistema.md §4.6 point 8, D-170; task 418), as the owner sees it: the card
 * that says in words what changes of a block and where it goes, the open page showing it after the turn and after
 * «Deshacer», and what is said when it cannot be done. What the server does with it: pageEditActions.test.ts.
 */
type Blk = Record<string, unknown> & { id: string };
const BEFORE: Blk[] = [
  { id: "b_h", type: "heading", text: "Mis libros", level: 2 },
  { id: "b_uno", type: "text", text: "Pendientes" },
  { id: "b_dos", type: "text", text: "Acabados" },
];
const AFTER = [BEFORE[2], BEFORE[1]] as Blk[];
const page1 = (blocks: Blk[]): FakePage => ({
  id: "p1",
  title: "Lecturas",
  spec: { version: 1, blocks },
});
const v = (value: string) => ({ t: "v", value, integrity: "model", sensitivity: "personal" });
const turn = (more: object) => ({
  run: "run-pagina",
  status: "done",
  replies: [{ component: "text", data: { template: v("Hecho.") } }],
  pending: null,
  proposals: [],
  notices: [],
  error: null,
  changed: false,
  ...more,
});
const row = (arg: string, value: string, detail?: string) => ({
  arg,
  role: arg === "page" ? "page" : arg.startsWith("block.") ? "definition" : "option",
  value,
  integrity: "model",
  sources: ["turn"],
  marks: [],
  ...(detail ? { detail } : {}),
});
const card = (tool: string, title: string, rows: object[]) =>
  turn({
    status: "waiting",
    replies: [],
    pending: { kind: "confirm", id: "c_1", view: { tool, title, rows } },
  });
const MOVE = card("pages.move_block", "Mover bloque", [
  row("page", "p1", "Lecturas"),
  row("block", "b_dos", "Acabados"),
  row("where", "above"),
  row("by", "b_uno", "Pendientes"),
]);
const words = (page: Page) =>
  page.locator(".doc-blocks .blk-input").evaluateAll((els) => els.map((e) => e.textContent ?? ""));
const saved = async (page: Page) =>
  (await elsewhere(page, "GET", "api/pages/p1")).body.page.spec.blocks.map((b: Blk) => b.text);
/** What the server did in the turn: the page as it leaves it. */
const left = (page: Page, blocks: Blk[]) =>
  elsewhere(page, "PUT", "api/pages/p1", { spec: { version: 1, blocks } });

async function ask(page: Page, text: string) {
  await page.keyboard.press("Control+e");
  const win = page.getByRole("dialog", { name: "Boni" });
  await win.getByRole("textbox", { name: "Escribe a Boni…" }).fill(text);
  await page.keyboard.press("Enter");
  return win;
}

test.describe("on a computer", () => {
  test.use({ viewport: { width: 1280, height: 860 } });
  const open = async (page: Page, agent: Options["agent"]) => {
    await openApp(page, "/?still", { pages: [page1(BEFORE)], agent });
    await openInTree(page, "Lecturas");
    await expect.poll(() => words(page)).toEqual(["Mis libros", "Pendientes", "Acabados"]);
  };

  test("D-170 · the card says which block goes where in words, and with «Sí» the open page shows it, and shows it back after «Deshacer»", async ({
    page,
  }) => {
    await open(page, {
      "POST api/agent/turn": [MOVE],
      "POST api/agent/confirm": [turn({ changed: true })],
      "POST api/agent/runs/:id/undo": [{ undone: 2 }],
    });
    const win = await ask(page, "pon los acabados arriba y quita el título");
    const asked = win.locator(".confirm-card");
    await expect(asked.getByRole("heading")).toHaveText("¿Mover bloque?");
    for (const [label, value] of [
      ["Página", "Lecturas"],
      ["Bloque", "Acabados"],
      ["Dónde", "Encima"],
      ["De", "Pendientes"],
    ] as const)
      await expect(
        asked.locator(".confirm-row").filter({ has: page.getByText(label, { exact: true }) }),
      ).toContainText(value);
    await page.screenshot({ path: "e2e-boni/screenshots/page-by-chat-card.png" });
    // Nothing moves before his yes.
    expect(await words(page)).toEqual(["Mis libros", "Pendientes", "Acabados"]);
    await left(page, AFTER);
    await asked.getByRole("button", { name: "Sí, mover bloque" }).click();
    await expect(win).toContainText("Hecho.");
    await expect.poll(() => words(page)).toEqual(["Acabados", "Pendientes"]);
    await left(page, BEFORE);
    await win.getByRole("button", { name: /^Deshacer/ }).click();
    await expect.poll(() => words(page)).toEqual(["Mis libros", "Pendientes", "Acabados"]);
  });

  test("D-170 · what does not fit, or no network, is said in the conversation; the page and what he is writing in it stay", async ({
    page,
  }) => {
    await open(page, {
      "POST api/agent/turn": [
        turn({ status: "failed", replies: [], error: "tool-ambiguous-block" }),
      ],
    });
    await page.locator('[data-block="b_dos"] .blk-input').click();
    await page.keyboard.press("End");
    await page.keyboard.type(" este año");
    const win = await ask(page, "quita el bloque Leídos");
    await expect(win.locator(".turn-error")).toHaveText(
      "Varios bloques de la página se llaman así. Señálalo en la página o di algo más de él.",
    );
    await fault(page, { on: "POST api/agent/turn", cutAfter: 50 });
    await win.getByRole("textbox", { name: "Escribe a Boni…" }).fill("quita el título");
    await page.keyboard.press("Enter");
    await expect(win.getByRole("button", { name: "Reintentar" }).last()).toBeVisible();
    await fault(page, null);
    const whole = ["Mis libros", "Pendientes", "Acabados este año"];
    expect(await words(page)).toEqual(whole);
    await expect.poll(() => saved(page)).toEqual(whole);
  });
});

test.describe("on the phone, in English", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("D-170 · the card of a change says each setting by its name, and fits", async ({ page }) => {
    await openApp(page, "/?still", {
      language: "en",
      pages: [page1(BEFORE)],
      agent: {
        "POST api/agent/turn": [
          card("pages.change_block", "Change block", [
            row("page", "p1", "Lecturas"),
            row("block", "b_h", "Mis libros"),
            row("block.type", "number"),
            row("block.width", "6"),
            row("block.level", "1"),
          ]),
        ],
      },
    });
    await page.locator(".m-tabs").getByRole("button", { name: /^Boni/ }).tap();
    await page.getByRole("textbox", { name: "Write to Boni…" }).fill("make it wider");
    await page.keyboard.press("Enter");
    const asked = page.locator(".confirm-card");
    for (const [label, value] of [
      ["Width", "6"],
      ["Heading size", "1"],
    ] as const)
      await expect(
        asked.locator(".confirm-row").filter({ has: page.getByText(label, { exact: true }) }),
      ).toContainText(value);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    await page.screenshot({ path: "e2e-boni/screenshots/page-by-chat-phone.png" });
  });
});
