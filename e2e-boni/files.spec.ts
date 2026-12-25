import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { elsewhere, fault, inBrowser, openApp, openInTree, recorded } from "./fixtures.ts";

/**
 * Adding files to the collection whose rows are files (task 213): its «Nuevo» is the system's chooser and its table
 * takes files dropped on it, each a row already filled; one that does not go in says why and the rest go on; and what
 * a page says of a file too big for it leads there.
 */
const SHOTS = "e2e-boni/screenshots";
mkdirSync(SHOTS, { recursive: true });

const uploads = async (page: Page) =>
  (await recorded(page)).calls.filter((c) => c.startsWith("upload "));
const made = async (page: Page) =>
  (await recorded(page)).requests.filter((r) => /^POST api\/data\/(types|files)/.test(r));
const titles = (page: Page) => page.locator(".db-table tbody tr[data-row] td.is-title");
const file = (name: string, text = "contenido inventado") => ({
  name,
  mimeType: "application/octet-stream",
  buffer: Buffer.from(text),
});

/** Files over an element and let go there, as the system's file manager does; `mb`: of that many megabytes. */
async function drag(page: Page, selector: string, files: { name: string; mb?: number }[]) {
  const dataTransfer = await page.evaluateHandle((files) => {
    const d = new DataTransfer();
    // One megabyte many times (a Blob of references): no gigabyte in memory.
    const mb = new Blob([new Uint8Array(1024 * 1024)]);
    for (const f of files)
      d.items.add(new File(f.mb ? Array.from({ length: f.mb }, () => mb) : ["x"], f.name));
    return d;
  }, files);
  const target = page.locator(selector);
  await target.dispatchEvent("dragover", { dataTransfer });
  return () => target.dispatchEvent("drop", { dataTransfer });
}

test("«Nuevo» in a collection of files opens the chooser: closed, it makes nothing; each file chosen is a row already filled, one that did not arrive or that the server refused says so in its line, and the others go in", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    archive: true,
    uploadMs: 900,
    uploadAnswers: {
      "acta sin red.pdf": { error: "offline" },
      "acta rechazada.pdf": { status: 400, body: '{"error":"bad-values"}' },
    },
  });
  await openInTree(page, "Archivos");
  await expect(titles(page)).toHaveCount(3);
  const button = page.locator(".db-head").getByRole("button", { name: "Nuevo" });
  const closed = page.waitForEvent("filechooser");
  await button.click();
  expect((await closed).isMultiple()).toBe(true);
  // Closed without choosing (no answer comes) and asked again, from the foot of the table.
  const chooser = page.waitForEvent("filechooser");
  await page.locator(".db-table-wrap > .db-add-row").click();
  await (await chooser).setFiles([
    file("acta sin red.pdf"),
    file("vacío.txt", ""),
    file("acta rechazada.pdf"),
    file("acta de octubre.pdf"),
  ]);
  const lines = page.locator(".db-upload");
  const line = (name: string) => lines.filter({ hasText: name }).locator(".db-upload-word");
  await expect(lines).toHaveCount(4);
  await expect(line("vacío.txt")).toHaveText("Está vacío");
  await expect(line("acta de octubre.pdf")).toHaveText(/^\d{1,2} %$/);
  await expect(line("acta sin red.pdf")).toHaveText("Sin conexión: añádelo otra vez");
  await page.screenshot({ path: `${SHOTS}/files-adding.png` });
  await expect(line("acta rechazada.pdf")).toHaveText("El servidor lo rechazó: añádelo otra vez");
  await expect(titles(page)).toHaveCount(4);
  await expect(titles(page).first()).toContainText("acta de octubre.pdf");
  await expect(
    page.getByRole("button", { name: "Archivo: Abrir archivo, acta de octubre.pdf" }),
  ).toBeVisible();
  await expect(lines).toHaveCount(3);
  // The empty one was never sent, the rest once each, to this collection; and no empty row was ever asked for.
  expect(await uploads(page)).toEqual([
    "upload acta sin red.pdf 19 &into=t_archivo",
    "upload acta rechazada.pdf 19 &into=t_archivo",
    "upload acta de octubre.pdf 19 &into=t_archivo",
  ]);
  expect(await made(page)).toEqual([]);
  await page.getByRole("button", { name: "Quitar: vacío.txt" }).click();
  await expect(lines).toHaveCount(2);
});

test("files with a dot before, a slash or a very long name go into a table and a conversation under one the server takes, as in a page (task 238)", async ({
  page,
}) => {
  await openApp(page, "/?still", { archive: true, uploadMs: 60 });
  await openInTree(page, "Archivos");
  await expect(titles(page)).toHaveCount(3);
  const long = `${"n".repeat(210)}.pdf`;
  await (await drag(page, ".db", [{ name: ".oculto.pdf" }, { name: "a/b.pdf" }, { name: long }]))();
  await expect(titles(page)).toHaveCount(6);
  await expect(page.locator(".db-upload")).toHaveCount(0);
  await expect(titles(page).nth(2)).toContainText("oculto.pdf");
  const short = `${"n".repeat(176)}.pdf`;
  // A File's own name already has «:» for «/» in a browser: it goes as it is.
  expect((await uploads(page)).map((c) => c.replace(/ 1 &into=t_archivo$/, ""))).toEqual([
    "upload oculto.pdf",
    expect.stringMatching(/^upload a[-:]b\.pdf$/),
    `upload ${short}`,
  ]);
  // The conversation, in its window over the same table.
  await page.keyboard.press("Control+e");
  const win = page.getByRole("dialog", { name: "Boni" });
  await expect(win.getByRole("textbox", { name: "Escribe a Boni…" })).toBeFocused();
  const chooser = page.waitForEvent("filechooser");
  await win.getByRole("button", { name: "Adjuntar" }).click();
  await (await chooser).setFiles([file(".factura.pdf")]);
  await expect(win.locator('.chat-chip:has([data-boni-action="files.read"])')).toHaveText(
    "factura.pdf",
  );
  expect((await uploads(page)).at(-1)).toMatch(/^upload factura\.pdf \d+$/);
});

test("a file still going up is asked about before a browser loads the page again, and no more once it ended (task 274)", async ({
  page,
}) => {
  await inBrowser(page);
  await openApp(page, "/?still", { archive: true });
  let end = () => {};
  const held = new Promise<void>((r) => {
    end = r;
  });
  await page.route("**/api/data/files/upload**", async (route) => {
    await held;
    await route.abort("connectionreset");
  });
  await openInTree(page, "Archivos");
  await expect(titles(page)).toHaveCount(3);
  await (await drag(page, ".db", [{ name: "acta.pdf" }]))();
  const line = page.locator(".db-upload").filter({ hasText: "acta.pdf" });
  await expect(line).toBeVisible();
  const question = page.waitForEvent("dialog", { timeout: 5000 });
  void page.evaluate(() => location.reload()).catch(() => undefined);
  const asked = await question;
  expect(asked.type()).toBe("beforeunload");
  await asked.dismiss();
  // It stays, and the connection cut half way says so; there is nothing left to ask about.
  end();
  await expect(line).toContainText("Sin conexión: añádelo otra vez");
  let again = 0;
  page.on("dialog", (d) => {
    again += 1;
    void d.accept();
  });
  await page.reload();
  await expect(titles(page)).toHaveCount(3);
  expect(again).toBe(0);
});

test("A-24 · a file kept whose answer was lost, sent again: once in its page by «Reintentar», once in its table added again (task 315)", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    archive: true,
    uploadMs: 60,
    uploadAnswers: { "acta.pdf": { lost: true } },
    pages: [
      {
        id: "p1",
        title: "Notas",
        spec: { version: 1, blocks: [{ id: "b1", type: "text", text: "Del viaje" }] },
      },
    ],
  });
  await openInTree(page, "Notas");
  await page.locator(".doc-blocks .blk-input").first().click();
  await fault(page, { on: "POST api/data/files", lost: true });
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.items.add(new File(["la foto"], "foto.jpg"));
    document.activeElement?.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
    );
  });
  const toast = page.locator(".toast");
  await expect(toast).toContainText("foto.jpg");
  await fault(page, null);
  await toast.getByRole("button", { name: "Reintentar" }).click();
  const files = async () =>
    (await elsewhere(page, "GET", "api/pages/p1")).body.page.spec.blocks.filter(
      (b: { type: string }) => b.type === "file",
    );
  await expect.poll(files).toHaveLength(1);
  // The two times it went, it went with one id.
  const ids = (await made(page)).map((r) => JSON.parse(r.slice(r.indexOf("{"))).id);
  expect(ids).toEqual([expect.stringMatching(/^e_[0-9a-z]{26}$/), ids[0]]);

  await openInTree(page, "Archivos");
  await expect(titles(page)).toHaveCount(3);
  await (await drag(page, ".db", [{ name: "acta.pdf" }]))();
  const line = page.locator(".db-upload").filter({ hasText: "acta.pdf" });
  await expect(line).toContainText("Sin conexión: añádelo otra vez");
  await (await drag(page, ".db", [{ name: "acta.pdf" }]))();
  await expect(line).toHaveCount(0);
  await expect(titles(page).filter({ hasText: "acta.pdf" })).toHaveCount(1);
  // Once it is in, the same one added again is another.
  await (await drag(page, ".db", [{ name: "acta.pdf" }]))();
  await expect(titles(page).filter({ hasText: "acta.pdf" })).toHaveCount(2);
});

test("a file of the conversation the app could not even start says it failed, and the message goes without it (task 274)", async ({
  page,
}) => {
  await openApp(page, "/?still", { archive: true });
  await page.evaluate(() => {
    const shell = (window as unknown as { boniDesktop: { uploadFile: unknown } }).boniDesktop;
    shell.uploadFile = () => Promise.reject(new Error("inventado"));
  });
  await page.keyboard.press("Control+e");
  const win = page.getByRole("dialog", { name: "Boni" });
  const box = win.getByRole("textbox", { name: "Escribe a Boni…" });
  await expect(box).toBeFocused();
  const chooser = page.waitForEvent("filechooser");
  await win.getByRole("button", { name: "Adjuntar" }).click();
  await (await chooser).setFiles([file("factura.pdf")]);
  await expect(win.locator(".chat-chip").filter({ hasText: "factura.pdf" })).not.toContainText("%");
  await box.fill("Hola");
  await box.press("Enter");
  await expect(box).toHaveText("");
});

test("files dropped on the table of a collection of files: it says where they go, over 1 GB is refused with its limit and the rest are its rows; on a page, the table takes them and the page does not", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    archive: true,
    pages: [
      {
        id: "papeles",
        title: "Papeles",
        spec: {
          version: 1,
          blocks: [
            { id: "db1", type: "database", source: "t_archivo", view: { layout: "table" } },
            { id: "b2", type: "text", text: "Lo de este curso" },
          ],
        },
      },
    ],
  });
  await openInTree(page, "Papeles");
  await expect(titles(page)).toHaveCount(3);
  const drop = await drag(page, ".db", [
    { name: "vídeo del curso.mp4", mb: 954 },
    { name: "horario.pdf" },
    { name: "lista.csv", mb: 7 },
  ]);
  await expect(page.locator(".db > .chat-drop")).toHaveText("Soltar");
  await page.screenshot({ path: `${SHOTS}/files-drop-over.png` });
  await drop();
  await expect(page.locator(".db > .chat-drop")).toHaveCount(0);
  await expect(titles(page)).toHaveCount(5);
  await expect(titles(page).nth(0)).toContainText("lista.csv");
  await expect(titles(page).nth(1)).toContainText("horario.pdf");
  await expect(page.locator(".db-upload")).toHaveCount(1);
  await expect(page.locator(".db-upload")).toContainText("vídeo del curso.mp4");
  await expect(page.locator(".db-upload-word")).toHaveText("Pasa de 1 GB");
  expect(await uploads(page)).toHaveLength(2);
  // The page kept none of them as blocks of its own.
  expect(await made(page)).toEqual([]);
  await expect(page.locator(".doc-file")).toHaveCount(0);
});

test("a file too big for a page is told where it does go, and that place takes it, in English too", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    archive: true,
    language: "en",
    pages: [
      {
        id: "papeles",
        title: "Papeles",
        spec: { version: 1, blocks: [{ id: "b1", type: "text", text: "Lo de este curso" }] },
      },
    ],
  });
  await openInTree(page, "Papeles");
  await expect(page.locator(".doc-blocks")).toContainText("Lo de este curso");
  const toast = page.locator(".toast");
  await (await drag(page, ".doc-blocks", [{ name: "vídeo.mp4", mb: 954 }]))();
  await expect(toast).toContainText("“vídeo.mp4” is over 1 GB, the most a file may be.");
  await (await drag(page, ".doc-blocks", [{ name: "foto.png", mb: 7 }]))();
  await expect(toast).toContainText(
    "“foto.png” is over 5 MB: add it in “Archivos”, which takes up to 1 GB.",
  );
  await toast.getByRole("button", { name: "Open" }).click();
  await expect(titles(page)).toHaveCount(3);
  await (await drag(page, ".db", [{ name: "foto.png", mb: 7 }]))();
  await expect(titles(page).first()).toContainText("foto.png");
  expect(await uploads(page)).toEqual([`upload foto.png ${7 * 1024 * 1024} &into=t_archivo`]);
});

/** «Subir un archivo» of a phone's «Crear», with a file bigger than a page takes. */
const big = { ...file("vídeo.mp4"), buffer: Buffer.alloc(6 * 1024 * 1024, 7) };
async function sendBig(page: Page) {
  await page.locator(".m-fab").click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Subir un archivo" }).click();
  await (await chooser).setFiles([big]);
}

test("on a phone, a file over 5 MB is told the collection whose «+» takes it, and it goes in there", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page, "/?still", { archive: true });
  await sendBig(page);
  const toast = page.locator(".toast");
  await expect(toast).toContainText(
    "«vídeo.mp4» pasa de 5 MB: añádelo en «Archivos», que admite hasta 1 GB.",
  );
  await toast.getByRole("button", { name: "Abrir" }).click();
  await expect(page.locator(".m-large h1")).toHaveText("Archivos");
  const chooser = page.waitForEvent("filechooser");
  await page.locator(".m-fab").click();
  await (await chooser).setFiles([big]);
  // By title, as a collection without a day (task 221, 139).
  await expect(page.locator(".m-screen .m-item-title", { hasText: "vídeo.mp4" })).toBeVisible();
  await expect(page.locator(".db-upload")).toHaveCount(0);
  expect(await uploads(page)).toEqual([`upload vídeo.mp4 ${big.buffer.length} &into=t_archivo`]);
});

test("on a phone, a collection with notes beside its files, whose «+» makes a note, is not named to a file over 5 MB", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page, "/?still", { archive: "notes" });
  await sendBig(page);
  await expect(page.locator(".toast")).toContainText(
    "«vídeo.mp4» pasa de 5 MB, lo máximo en una página.",
  );
});
