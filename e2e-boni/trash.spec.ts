import { expect, type Page, test } from "@playwright/test";
import { type Options, openApp, recorded } from "./fixtures.ts";

/**
 * «Papelera» (task 211, problems 9 and 15): a row, a note, a file and a conversation deleted wait in it, with where
 * they were and when they went, and «Restaurar» puts each back; a file pages show is asked about before it goes; a
 * deleted conversation has its Undo, and what was being written to it comes back with it.
 */
const side = (page: Page) => page.locator(".sidebar");
const treeRow = (page: Page, name: string) =>
  side(page).getByRole("list", { name: "Páginas" }).getByRole("button", { name, exact: true });
const boxOf = (page: Page, name: string) =>
  page.locator(".db-table").getByRole("checkbox", { name: `Seleccionar: ${name}`, exact: true });
/** A table's row by its box, never by a relation of another row that names it. */
const tableRow = (page: Page, name: string) =>
  page.locator(".db-table tbody tr").filter({
    has: page.getByRole("checkbox", { name: `Seleccionar: ${name}`, exact: true }),
  });
const bin = (page: Page) => page.getByRole("dialog", { name: "Papelera" });

/** With its notice gone: what is left to get it back is «Papelera». */
async function letNoticeGo(page: Page, text: string) {
  await expect(page.locator(".toast")).toContainText(text);
  await expect(page.locator(".toast")).toHaveCount(0, { timeout: 15_000 });
}
async function restoreOnly(page: Page, title: string, where: string, said: string) {
  await side(page).getByRole("button", { name: "Papelera" }).click();
  const rows = bin(page).locator(".find-row");
  await expect(rows).toHaveCount(1);
  await expect(rows.locator(".find-name")).toHaveText(title);
  await expect(rows.locator(".trash-where")).toHaveText(
    new RegExp(`^${where} · hoy, \\d\\d:\\d\\d$`),
  );
  await rows.getByRole("button", { name: "Restaurar" }).click();
  await expect(page.locator(".toast")).toHaveText(said);
  await expect(bin(page)).toContainText("La papelera está vacía.");
  await page.keyboard.press("Escape");
  await expect(bin(page)).toHaveCount(0);
}
async function open(page: Page, opts: Options, collection?: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", opts);
  if (collection) await treeRow(page, collection).click();
}

test("problem 9 · a row deleted with Supr waits in «Papelera» with its collection once its notice is gone, and «Restaurar» puts it back", async ({
  page,
}) => {
  await open(page, {}, "Libros");
  await boxOf(page, "Ficciones").check({ force: true });
  await page.keyboard.press("Delete");
  await expect(page.locator(".db-table tbody tr")).toHaveCount(2);
  await expect(tableRow(page, "Ficciones")).toHaveCount(0);
  await letNoticeGo(page, "Elemento borrado");
  await restoreOnly(page, "Ficciones", "Libros", "Elemento restaurado");
  await expect(tableRow(page, "Ficciones")).toContainText("Leído");
});

test("problem 9 · a note of the sidebar sent to the trash is in «Papelera» and comes back to its collection", async ({
  page,
}) => {
  await open(page, {});
  await side(page).getByRole("button", { name: "Mostrar subpáginas: Documentos" }).click();
  await treeRow(page, "Contrato de ejemplo").click({ button: "right" });
  await page.getByRole("menuitemradio", { name: "Mover a la papelera" }).click();
  await expect(treeRow(page, "Contrato de ejemplo")).toHaveCount(0);
  await restoreOnly(page, "Contrato de ejemplo", "Documentos", "Elemento restaurado");
  await expect(treeRow(page, "Contrato de ejemplo")).toBeVisible();
});

test("problem 9 · a file pages show is asked about before it is deleted, with how many; deleted, it is in «Papelera»; one no page shows goes at once", async ({
  page,
}) => {
  await open(
    page,
    {
      images: { count: 2 },
      filesInTree: true,
      rayuelaBody: "![foto-01.png](boni:i1)\n",
      pages: [
        {
          id: "obra",
          title: "Obra",
          spec: {
            version: 1,
            blocks: [{ id: "b1", type: "file", file: "i1", name: "foto-01.png" }],
          },
        },
      ],
    },
    "Archivos",
  );
  const pick = (name: string) => boxOf(page, name).check({ force: true });
  const ask = page.getByRole("dialog", { name: "Fichero en uso" });
  const deleted = async () =>
    (await recorded(page)).requests.filter((r) => r.startsWith("DELETE api/data/rows/"));

  await pick("foto-01.png");
  await page.keyboard.press("Delete");
  await expect(ask).toContainText("En 2 páginas");
  // Kept: nothing was deleted, and it is still chosen.
  await page.keyboard.press("Escape");
  await expect(ask).toHaveCount(0);
  expect(await deleted()).toEqual([]);
  await expect(page.locator(".db-selinfo-count")).toHaveText("1 seleccionada");
  await page.keyboard.press("Delete");
  await ask.getByRole("button", { name: "Borrar" }).click();
  await expect(tableRow(page, "foto-01.png")).toHaveCount(0);
  await restoreOnly(page, "foto-01.png", "Archivos", "Elemento restaurado");
  await expect(tableRow(page, "foto-01.png")).toHaveCount(1);

  await pick("foto-02.png");
  await page.keyboard.press("Delete");
  await expect(tableRow(page, "foto-02.png")).toHaveCount(0);
  await expect(ask).toHaveCount(0);
});

const CHATS = [
  { id: "k_2", title: "Recetas de otoño", model: "", last: 1762900000000 },
  { id: "k_1", title: "Viaje a Lisboa", model: "", last: 1761900000000 },
];
const turns = (request: string) => [
  {
    id: "u_1",
    request,
    run: "r_1",
    status: "done",
    replies: [],
    pending: null,
    proposals: [],
    notices: [],
    error: null,
    at: 1761900000000,
    pointed: [],
  },
];
/** «Viaje a Lisboa» open in the conversation, with a message half written, then deleted. */
async function deleteChat(page: Page) {
  await open(page, {
    agent: {
      "GET api/agent/conversations": [{ conversations: CHATS }],
      "GET api/agent/conversations/k_1": [{ conversation: CHATS[1], turns: turns("¿qué llevo?") }],
    },
  });
  await side(page)
    .getByRole("button", { name: /^Conversación/ })
    .click();
  const list = page.getByRole("navigation", { name: "Conversaciones" });
  const item = list.locator(".chat-item").filter({ hasText: "Viaje a Lisboa" });
  const box = page.getByRole("textbox", { name: "Escribe a Boni…" });
  await item.getByRole("button", { name: "Viaje a Lisboa" }).click();
  await expect(page.locator(".turn-request")).toContainText("¿qué llevo?");
  await box.fill("y si llueve");
  await item.hover();
  await item.getByRole("button", { name: "Eliminar" }).click();
  await expect(item).toHaveCount(0);
  await expect(page.locator(".turn-request")).toHaveCount(0);
  await expect(box).toHaveValue("");
  await expect(page.locator(".toast")).toContainText("Conversación en la papelera");
  return { item, box };
}

test("problem 15 · a deleted conversation's notice has «Deshacer», which opens it again with the message half written", async ({
  page,
}) => {
  const { item, box } = await deleteChat(page);
  // By the keyboard: Tab, from where the conversation was, comes to the notice while it is up.
  const undo = page.locator(".toast").getByRole("button", { name: "Deshacer" });
  const reached = () => undo.evaluate((b) => b === document.activeElement);
  let tabs = 0;
  while (!(await reached()) && tabs++ < 40) await page.keyboard.press("Tab");
  await expect(undo).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(item).toHaveCount(1);
  await expect(page.locator(".turn-request")).toContainText("¿qué llevo?");
  await expect(box).toHaveValue("y si llueve");
});

test("problem 15 · a deleted conversation is in «Papelera» and «Restaurar» brings it back with its message half written", async ({
  page,
}) => {
  const { item, box } = await deleteChat(page);
  await restoreOnly(page, "Viaje a Lisboa", "Conversación", "Conversación restaurada");
  await item.getByRole("button", { name: "Viaje a Lisboa" }).click();
  await expect(page.locator(".turn-request")).toContainText("¿qué llevo?");
  await expect(box).toHaveValue("y si llueve");
});
