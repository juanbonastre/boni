import { expect, type Page, test } from "@playwright/test";
import { elsewhere, fault, type Options, openApp, recorded } from "./fixtures.ts";

/**
 * «Papelera» (task 211, problems 9 and 15): a row, a note, a file and a conversation deleted wait in it, with where
 * they were and when they went, and «Restaurar» puts each back; a file pages show is asked about before it goes; a
 * deleted conversation has its Undo, and what was being written to it comes back with it. «Borrar para siempre» and
 * «Vaciar» (task 238, D-73) are pressed twice and have no Undo; what the server makes of them: `trash.test.ts`.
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
  await letNoticeGo(page, "Borrado: Ficciones");
  await restoreOnly(page, "Ficciones", "Libros", "Elemento restaurado");
  await expect(tableRow(page, "Ficciones")).toContainText("Leído");
});

test("problem 9 · a note of the sidebar sent to the trash is in «Papelera» and comes back to its collection", async ({
  page,
}) => {
  await open(page, {});
  await side(page).getByRole("button", { name: "Mostrar subpáginas: Documentos" }).click();
  await treeRow(page, "Contrato de ejemplo").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Mover a la papelera" }).click();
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
/** A question an automation waits on in «Viaje a Lisboa», as the Bandeja gets it once it is deleted. */
const asks = (id: string, control: string, prompt: string) => {
  const own = { t: "v", integrity: "own", sensitivity: "personal" };
  return {
    id,
    run: "r_1",
    created: Date.now(),
    expires: Date.now() + 5 * 86_400_000,
    view: { kind: "ask", id, control, prompt: { ...own, value: prompt }, options: [] },
    automation: { id: "a_01jcierre", name: "Cerrar el mes" },
    mayAnswer: true,
  };
};
const waitingChat = {
  agent: {
    "GET api/agent/conversations": [{ conversations: CHATS }],
    "GET api/agent/conversations/k_1": [{ conversation: CHATS[1], turns: turns("ciérralo") }],
    "GET api/agent/proposals": [{ proposals: [] }],
    "POST api/agent/requests/:id/answer": [{ status: "answered", run: null, error: null }],
  },
  chatAsks: { k_1: [asks("q_1", "yesno", "¿Lo cierro?"), asks("q_2", "file", "¿Y el extracto?")] },
};

test("AU-222 · deleting a conversation where an automation waits says that its question is in the Bandeja, and there it is answered", async ({
  page,
}) => {
  await open(page, waitingChat);
  await side(page)
    .getByRole("button", { name: /^Conversación/ })
    .click();
  const item = page.locator(".chat-item").filter({ hasText: "Viaje a Lisboa" });
  await item.hover();
  await item.getByRole("button", { name: "Eliminar" }).click();
  await expect(page.locator(".toast")).toContainText(
    "Conversación en la papelera · Lo que pregunta su automatización está en la Bandeja",
  );
  await expect(page.locator(".toast").getByRole("button", { name: "Deshacer" })).toBeVisible();
  const cards = page.locator(".inbox-panel .request-card");
  if (!(await cards.first().isVisible()))
    await page
      .locator(".topbar")
      .getByRole("button", { name: /^Bandeja/ })
      .click();
  await expect(cards).toHaveCount(2);
  // A file is only given in its conversation: the card says so, and offers nothing to write.
  await expect(cards.nth(1)).toContainText("Se contesta en su conversación, subiendo el archivo");
  await expect(cards.nth(1).getByRole("textbox")).toHaveCount(0);
  await cards.first().getByRole("button", { name: "Sí", exact: true }).click();
  await expect(cards).toHaveCount(1);
});

test.describe("on the phone", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 360, height: 740 } });
  test("AU-222 · in English, the notice of a deleted conversation whose automation waits fits", async ({
    page,
  }) => {
    await openApp(page, "/?still", { ...waitingChat, language: "en" });
    await page.getByRole("button", { name: "Boni" }).tap();
    await page.locator(".m-top").getByRole("button", { name: "Conversations" }).tap();
    const item = page.locator(".chat-item").filter({ hasText: "Viaje a Lisboa" });
    // Its buttons are on the one that is open.
    await item.getByRole("button", { name: "Viaje a Lisboa", exact: true }).tap();
    await page.locator(".m-top").getByRole("button", { name: "Conversations" }).tap();
    await item.getByRole("button", { name: "Delete" }).tap();
    const toast = page.locator(".toast");
    await expect(toast).toContainText("What its automation asks is in the Inbox");
    await expect(toast.getByRole("button", { name: "Undo" })).toBeInViewport({ ratio: 1 });
  });
});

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

const PAGES = ["Obra", "Viaje", "Cocina"].map((title) => ({
  id: title.toLowerCase(),
  title,
  spec: { version: 1, blocks: [] },
}));
/** Three pages and a book in «Papelera», the last deleted first: Ficciones, Cocina, Viaje and Obra. */
async function filled(page: Page, opts: Options = {}, size = { width: 1440, height: 900 }) {
  await page.setViewportSize(size);
  await openApp(page, "/?still", { pages: PAGES, ...opts });
  for (const p of PAGES) await elsewhere(page, "DELETE", `api/pages/${p.id}`);
  await elsewhere(page, "DELETE", "api/data/rows/r2");
}
const names = (page: Page) => bin(page).locator(".find-row .find-name");
const inBin = (page: Page, name: string) =>
  bin(page)
    .locator(".find-row")
    .filter({ has: page.getByText(name, { exact: true }) });
const forever = (page: Page, name: string) =>
  inBin(page, name).getByRole("button", { name: "Borrar para siempre" });
const sure = (page: Page) =>
  bin(page).getByRole("button", { name: "¿Para siempre? Pulsa otra vez" });
const purges = async (page: Page) =>
  (await recorded(page)).requests.filter((r) => r.startsWith("DELETE api/pages-trash"));
async function openBin(page: Page) {
  await side(page).getByRole("button", { name: "Papelera" }).click();
  await expect(names(page)).toHaveText(["Ficciones", "Cocina", "Viaje", "Obra"]);
}

test("D-73 · «Borrar para siempre» asks for a second press, and then the thing is gone with no «Deshacer»", async ({
  page,
}) => {
  await filled(page);
  await openBin(page);
  await page.screenshot({ path: "e2e-boni/screenshots/trash.png" });
  await forever(page, "Viaje").click();
  await expect(sure(page)).toBeFocused();
  // Nothing beside the question can be pressed by mistake, and a double click is one press.
  await expect(inBin(page, "Viaje").getByRole("button")).toHaveCount(1);
  await expect(sure(page)).toBeInViewport({ ratio: 1 });
  // A press elsewhere takes it back.
  await bin(page).getByRole("heading").click();
  await expect(sure(page)).toHaveCount(0);
  await forever(page, "Viaje").dblclick();
  await expect(sure(page)).toBeVisible();
  expect(await purges(page)).toEqual([]);
  await sure(page).click();
  await expect(names(page)).toHaveText(["Ficciones", "Cocina", "Obra"]);
  await expect(page.locator(".toast")).toHaveText("Borrado para siempre");
  expect(await purges(page)).toEqual(["DELETE api/pages-trash/viaje"]);
  // What still had a «Restaurar» on another screen is told why it cannot.
  expect(await elsewhere(page, "POST", "api/pages/viaje/restore")).toMatchObject({ status: 404 });
});

test("D-73 · by the keyboard: Tab takes the question back, Enter held down is one press, and Esc closes the trash with nothing gone", async ({
  page,
}) => {
  await filled(page);
  await openBin(page);
  await forever(page, "Ficciones").focus();
  await page.keyboard.press("Enter");
  await expect(sure(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(sure(page)).toHaveCount(0);
  await forever(page, "Ficciones").focus();
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await expect(sure(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(bin(page)).toHaveCount(0);
  expect(await purges(page)).toEqual([]);
  // Gone by the keyboard, the trash keeps the focus: Esc still closes it.
  await openBin(page);
  await forever(page, "Ficciones").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(names(page)).toHaveText(["Cocina", "Viaje", "Obra"]);
  await page.keyboard.press("Escape");
  await expect(bin(page)).toHaveCount(0);
});

test("D-73 · «Vaciar» asks too, and takes what the list showed: what another tab deletes meanwhile stays", async ({
  page,
}) => {
  await filled(page);
  await openBin(page);
  const empty = bin(page).getByRole("button", { name: "Vaciar", exact: true });
  await empty.click();
  expect(await purges(page)).toEqual([]);
  await elsewhere(page, "DELETE", "api/data/rows/r1");
  await bin(page).getByRole("button", { name: "¿Vaciar para siempre? Pulsa otra vez" }).click();
  await expect(page.locator(".toast")).toHaveText("Papelera vaciada");
  await expect(names(page)).toHaveText(["Rayuela"]);
  await empty.click();
  await bin(page).getByRole("button", { name: "¿Vaciar para siempre? Pulsa otra vez" }).click();
  await expect(bin(page)).toContainText("La papelera está vacía.");
  await expect(empty).toHaveCount(0);
});

test("D-73 · refused or with no connection, what was going to be deleted for good stays and it says why", async ({
  page,
}) => {
  await filled(page);
  await openBin(page);
  const press = async () => {
    await forever(page, "Viaje").click();
    await sure(page).click();
  };
  await fault(page, { on: "DELETE api/pages-trash", status: 500 });
  await press();
  await expect(page.locator(".toast")).toHaveText("No se pudo borrar. Inténtalo de nuevo.");
  await expect(names(page)).toHaveCount(4);
  await expect(page.locator(".toast")).toHaveCount(0, { timeout: 15_000 });
  await fault(page, { on: "DELETE api/pages-trash" });
  await press();
  await expect(page.locator(".toast")).toHaveText("No se pudo borrar. Inténtalo de nuevo.");
  await expect(sure(page)).toHaveCount(0);
  await expect(names(page)).toHaveCount(4);
  await fault(page, null);
  await press();
  await expect(names(page)).toHaveText(["Ficciones", "Cocina", "Obra"]);
});

test("D-73 · restored or deleted for good in another tab: the first is told and stays, the second counts as done, and «Restaurar» says it is gone", async ({
  page,
}) => {
  await filled(page);
  await openBin(page);
  await elsewhere(page, "POST", "api/pages/viaje/restore");
  await elsewhere(page, "DELETE", "api/pages-trash/cocina");
  await elsewhere(page, "DELETE", "api/pages-trash/obra");
  await forever(page, "Cocina").click();
  await sure(page).click();
  await expect(page.locator(".toast")).toHaveText("Borrado para siempre");
  await inBin(page, "Obra").getByRole("button", { name: "Restaurar" }).click();
  await expect(page.locator(".toast")).toHaveText("Se borró para siempre: no se puede recuperar");
  await forever(page, "Viaje").click();
  await sure(page).click();
  await expect(page.locator(".toast")).toHaveText("Ya no está en la papelera");
  await expect(names(page)).toHaveText(["Ficciones"]);
});

test("D-73 · with a server of before, or on a shared device, the trash is as it was: only «Restaurar»", async ({
  page,
}) => {
  await filled(page, { noPurge: true });
  await openBin(page);
  await expect(forever(page, "Viaje")).toHaveCount(0);
  await expect(bin(page).getByRole("button", { name: "Vaciar" })).toHaveCount(0);
  await inBin(page, "Viaje").getByRole("button", { name: "Restaurar" }).click();
  await expect(page.locator(".toast")).toHaveText("Página restaurada");
  await expect(names(page)).toHaveText(["Ficciones", "Cocina", "Obra"]);
});

test.describe("on a phone, in English", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("D-73 · «Delete forever» and «Empty» fit beside «Restore», big enough for a finger", async ({
    page,
  }) => {
    await filled(page, { language: "en" }, { width: 390, height: 844 });
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Pages/ })
      .tap();
    await page.locator(".m-item-main", { hasText: "Trash" }).tap();
    const box = page.getByRole("dialog", { name: "Trash" });
    const row = box.locator(".find-row", { hasText: "Viaje" });
    const one = row.getByRole("button", { name: "Delete forever" });
    const [restore, gone] = [
      await row.getByRole("button", { name: "Restore" }).boundingBox(),
      await one.boundingBox(),
    ];
    expect(gone!.height).toBeGreaterThanOrEqual(44);
    expect(gone!.width).toBeGreaterThanOrEqual(44);
    expect(gone!.x).toBeGreaterThanOrEqual(restore!.x + restore!.width);
    expect(gone!.x + gone!.width).toBeLessThanOrEqual(390);
    await page.screenshot({ path: "e2e-boni/screenshots/trash-phone.png" });
    await one.tap();
    const ask = box.getByRole("button", { name: "Forever? Press again" });
    await expect(ask).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: "e2e-boni/screenshots/trash-phone-sure.png" });
    await ask.tap();
    await expect(page.locator(".toast")).toHaveText("Deleted forever");
    await box.getByRole("button", { name: "Empty", exact: true }).tap();
    await box.getByRole("button", { name: "Empty forever? Press again" }).tap();
    await expect(page.locator(".toast")).toHaveText("Trash emptied");
    await expect(box.locator(".find-row")).toHaveCount(0);
  });
});
