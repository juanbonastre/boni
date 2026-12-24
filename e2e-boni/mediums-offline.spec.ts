import { expect, type Page, test } from "@playwright/test";
import { ACCESS } from "./agent-scenarios.ts";
import {
  elsewhere,
  type FakePage,
  fault,
  inBrowser,
  type Options,
  openApp,
  openInTree,
  recorded,
} from "./fixtures.ts";

/**
 * Without a connection (task 220; the numbers are the test campaign's problems): the top bar says it in the browser
 * too, what could not load says why and loads by itself when the server is back, and nothing that exists is said gone,
 * empty or off meanwhile. A server that is slow or fails is not «Sin conexión» (I-44).
 */
const TEXT = (id: string, text: string) => ({ id, type: "text", text });
const PAGES = (more: Record<string, unknown>[] = []): Options => ({
  pages: [
    { id: "p1", title: "Notas", spec: { version: 1, blocks: [TEXT("b1", "Acta de hoy")] } },
    { id: "p2", title: "Ideas", spec: { version: 1, blocks: [TEXT("b2", "Una idea"), ...more] } },
  ] as FakePage[],
});
/** The network goes or comes back, as the device says it and for the app's requests. */
async function network(page: Page, on: boolean) {
  await page.evaluate((off) => {
    (window as unknown as { __offline: boolean }).__offline = off;
  }, !on);
  await page.context().setOffline(!on);
}
/** Boni in a plain browser, where nothing but its requests says whether the server is there. */
async function browser(page: Page, opts: Options = {}, language: "es" | "en" = "es") {
  await inBrowser(page, language);
  await openApp(page, "/?still", { ...PAGES(), ...opts });
}
const bar = (page: Page) => page.locator(".topbar .status", { hasText: "Sin conexión" });
const failed = (page: Page) => page.locator(".load-failed");
const again = (page: Page) => failed(page).getByRole("button", { name: "Reintentar" });
const rows = (page: Page) => page.locator(".db-table tbody tr");
const toast = (page: Page) => page.locator(".toast");
const asked = async (page: Page, what: RegExp) =>
  (await recorded(page)).requests.filter((r) => what.test(r)).length;

// ---------- 235: the top bar ----------
test("problem 235 · in the browser the top bar says «Sin conexión» while the server cannot be reached, and only then", async ({
  page,
}) => {
  await browser(page);
  await openInTree(page, "Libros");
  await expect(rows(page)).toHaveCount(3);
  await expect(bar(page)).toHaveCount(0);
  await network(page, false);
  await expect(bar(page)).toBeVisible();
  await network(page, true);
  await expect(bar(page)).toHaveCount(0);
  // The device still has a network, but the server is not there: a request that fails finds it out; it comes back with
  // no event at all.
  await page.evaluate(() => {
    (window as unknown as { __offline: boolean }).__offline = true;
  });
  await openInTree(page, "Notas");
  await expect(bar(page)).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as { __offline: boolean }).__offline = false;
  });
  await expect(bar(page)).toHaveCount(0);
  // A server that answers with an error, or one address that fails alone, is not «Sin conexión».
  await fault(page, { on: "GET api/pages/", status: 500, error: "disk" });
  await openInTree(page, "Ideas");
  await fault(page, { on: "GET api/data/types/t_libro/rows" });
  await openInTree(page, "Libros");
  await expect.poll(() => asked(page, /GET api\/v1\/me/)).toBeGreaterThan(2);
  await expect(bar(page)).toHaveCount(0);
});

test.describe("on the phone", () => {
  test.use({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });
  test("problems 235 and 100 · on the phone, in English: the bar says «Offline», and a collection that could not load says so with its name and loads by itself", async ({
    page,
  }) => {
    await browser(page, {}, "en");
    await page.getByRole("button", { name: "Pages", exact: true }).tap();
    const books = page.locator(".m-item-main", { hasText: "Libros" });
    await expect(books).toBeVisible();
    await network(page, false);
    await books.tap();
    await expect(page.locator(".m-status", { hasText: "Offline" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Libros" }).last()).toBeVisible();
    await expect(failed(page)).toContainText("Offline");
    const button = failed(page).getByRole("button", { name: "Try again" });
    expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await network(page, true);
    await expect(page.locator(".m-item-title", { hasText: "Rayuela" })).toBeVisible();
    await expect(failed(page)).toHaveCount(0);
    await expect(page.locator(".m-status", { hasText: "Offline" })).toHaveCount(0);
  });
});

// ---------- 100: a page or a collection opened without a connection ----------
test("problem 100 · a page and a collection opened without a connection say so and load by themselves when it is back; a page already seen opens", async ({
  page,
}) => {
  await browser(page);
  await openInTree(page, "Notas");
  const first = page.locator(".doc-blocks .blk-input").first();
  await expect(first).toHaveText("Acta de hoy");
  await network(page, false);
  await openInTree(page, "Libros");
  await expect(failed(page)).toContainText("Sin conexión");
  await network(page, true);
  await expect(rows(page)).toHaveCount(3);
  await expect(failed(page)).toHaveCount(0);

  await network(page, false);
  // Never seen: its name, and why it is not here.
  await openInTree(page, "Ideas");
  await expect(page.getByRole("heading", { name: "Ideas" }).last()).toBeVisible();
  await expect(failed(page)).toContainText("Sin conexión");
  // «Reintentar» by the keyboard, still without a connection: it stays, with the focus.
  await again(page).focus();
  await page.keyboard.press("Enter");
  await expect(again(page)).toBeFocused();
  // Seen before: as this device has it.
  await openInTree(page, "Notas");
  await expect(first).toHaveText("Acta de hoy");
  await openInTree(page, "Ideas");
  await expect(failed(page)).toBeVisible();
  await network(page, true);
  await expect(first).toHaveText("Una idea");
  await expect(failed(page)).toHaveCount(0);
});

test("problem 100 · what is written on a page opened from the device's copy goes when the connection is back, over what changed elsewhere", async ({
  page,
}) => {
  await browser(page);
  await openInTree(page, "Ideas");
  await expect(page.locator(".doc-blocks .blk-input").first()).toHaveText("Una idea");
  await openInTree(page, "Notas");
  await elsewhere(page, "PUT", "api/pages/p2", { icon: "📚" });
  await network(page, false);
  await openInTree(page, "Ideas");
  const first = page.locator(".doc-blocks .blk-input").first();
  await first.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" nueva");
  await expect(toast(page)).toContainText("Sin conexión: lo escrito queda en este equipo");
  await network(page, true);
  const there = async () => (await elsewhere(page, "GET", "api/pages/p2")).body.page;
  await expect.poll(async () => (await there()).spec.blocks[0].text).toBe("Una idea nueva");
  expect((await there()).icon).toBe("📚");
});

test("problem 100 · a page opened from the device's copy, written in and loaded again halfway: what was written is there and goes", async ({
  page,
}) => {
  await browser(page, { sharedPages: true });
  await openInTree(page, "Ideas");
  const first = page.locator(".doc-blocks .blk-input").first();
  await expect(first).toHaveText("Una idea");
  await openInTree(page, "Notas");
  await network(page, false);
  await openInTree(page, "Ideas");
  await first.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" a medias");
  await expect(toast(page)).toContainText("Sin conexión: lo escrito queda en este equipo");
  // Loaded again before the app has seen the network back.
  await page.context().setOffline(false);
  await page.reload();
  await openInTree(page, "Ideas");
  await expect(first).toHaveText("Una idea a medias");
  await expect
    .poll(
      async () =>
        (await elsewhere(page, "GET", "api/pages/p2")).body.page.spec.blocks[0].text as string,
    )
    .toBe("Una idea a medias");
});

for (const phone of [false, true])
  test(`task 267 · offline in a browser with no room left, what is written is not said to be kept${phone ? " (phone, in English)" : ""}`, async ({
    page,
  }) => {
    if (phone) await page.setViewportSize({ width: 390, height: 844 });
    await browser(page, {}, phone ? "en" : "es");
    if (phone) {
      await page.locator(".m-tabs").getByRole("button", { name: "Pages" }).click();
      await page.locator(".m-item-main", { hasText: "Ideas" }).click();
    } else await openInTree(page, "Ideas");
    const first = page.locator(".doc-blocks .blk-input").first();
    await expect(first).toHaveText("Una idea");
    await page.evaluate(() => {
      const { setItem } = Storage.prototype;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key.startsWith("boni:unsent:")) throw new DOMException("full", "QuotaExceededError");
        setItem.call(this, key, value);
      };
    });
    await network(page, false);
    await first.click();
    await page.keyboard.press("End");
    await page.keyboard.type(" nueva");
    await expect(toast(page)).toContainText(
      phone
        ? "What you write does not fit in this browser: keep this tab open until it is saved"
        : "Lo escrito no cabe en este navegador: no cierres esta pestaña hasta que se guarde",
    );
    await expect(first).toHaveText("Una idea nueva");
    await network(page, true);
    await expect
      .poll(
        async () =>
          (await elsewhere(page, "GET", "api/pages/p2")).body.page.spec.blocks[0].text as string,
      )
      .toBe("Una idea nueva");
  });

test("problem 100 · a row and a server that fails: it is not «Sin conexión», and «Reintentar» opens it", async ({
  page,
}) => {
  await browser(page);
  await openInTree(page, "Libros");
  await fault(page, { on: "GET api/data/rows/r1", status: 500, error: "disk" });
  await rows(page).first().locator(".db-title-open").click();
  await expect(failed(page)).toHaveText(/^No se pudo cargar/);
  await fault(page, null);
  await again(page).click();
  await expect(page.locator(".doc-title")).toHaveValue("Rayuela");
  await expect(failed(page)).toHaveCount(0);
});

// ---------- 164 and 165: images ----------
const IMAGES = (count: number): Options => ({
  ...PAGES(
    Array.from({ length: count }, (_, i) => ({
      id: `f${i + 1}`,
      type: "file",
      file: `i${i + 1}`,
      name: `foto-${String(i + 1).padStart(2, "0")}.png`,
    })),
  ),
  images: { count },
});
const drawn = (page: Page) => page.locator(".doc-file-image img");

test("problem 164 · images that could not be read without a connection wait, never «Este fichero ya no está», and show when it is back", async ({
  page,
}) => {
  await browser(page, IMAGES(2));
  await openInTree(page, "Notas");
  // The page itself is read and then the network goes: only the images fail.
  await page.evaluate(() => {
    const w = window as unknown as { __offline: boolean; __fault: unknown };
    w.__fault = { on: "GET api/data/rows/i" };
  });
  await openInTree(page, "Ideas");
  await expect(page.locator(".doc-img-wait")).toHaveCount(2);
  await network(page, false);
  await expect(bar(page)).toBeVisible();
  await expect(page.locator(".doc-img-wait")).toHaveCount(2);
  await expect(page.locator(".doc-gone")).toHaveCount(0);
  await fault(page, null);
  await network(page, true);
  await expect(drawn(page)).toHaveCount(2);
});

test("problem 164 · an image the server failed to give says so with «Reintentar»; one that is gone says it is gone", async ({
  page,
}) => {
  await browser(page, IMAGES(1));
  await openInTree(page, "Notas");
  await fault(page, { on: "GET api/data/rows/i1", status: 404, error: "not-found" });
  await openInTree(page, "Ideas");
  await expect(page.locator(".doc-gone")).toHaveText("Este fichero ya no está");
  await openInTree(page, "Notas");
  await fault(page, { on: "GET api/data/files/", status: 500, error: "disk" });
  await openInTree(page, "Ideas");
  await expect(failed(page)).toContainText("No se pudo cargar");
  await fault(page, null);
  await again(page).click();
  await expect(drawn(page)).toHaveCount(1);
});

test("problem 165 · a page with 30 images asks only for those near the screen, and none twice when it is opened again", async ({
  page,
}) => {
  const inline = /GET api\/data\/files\/.*\/inline/;
  await browser(page, IMAGES(30));
  await openInTree(page, "Ideas");
  await expect(drawn(page).first()).toBeVisible();
  // A placeholder is 160 px tall: some nine fit in two screens of 838.
  await expect(page.locator(".wait-line")).toHaveCount(0);
  const first = await asked(page, inline);
  expect(first).toBeGreaterThan(0);
  expect(first).toBeLessThan(15);
  // Down to the end, a screen at a time: every one, once.
  const content = page.locator(".content");
  for (let i = 0; i < 30; i++) {
    const end = await content.evaluate((el) => {
      el.scrollBy(0, el.clientHeight);
      return new Promise<boolean>((ok) =>
        // Two frames: what comes near is noticed in the first.
        requestAnimationFrame(() =>
          requestAnimationFrame(() => ok(el.scrollTop + el.clientHeight >= el.scrollHeight - 2)),
        ),
      );
    });
    if (end) break;
  }
  await expect(page.locator(".doc-file-image").last().locator("img")).toHaveCount(1);
  await expect.poll(() => asked(page, inline)).toBe(30);
  await openInTree(page, "Notas");
  await openInTree(page, "Ideas");
  await expect(drawn(page)).toHaveCount(30);
  expect(await asked(page, inline)).toBe(30);
});

// ---------- 236: Ajustes ----------
/** Who reaches Libros: one connected assistant (invented). */
const ACCESS_OF_BOOKS = {
  types: ACCESS.types.slice(0, 1).map((x) => ({ ...x, id: "t_libro" })),
};
test("problem 236 · without a connection every section of «Ajustes» says so, as «Modelos», and loads by itself when it is back", async ({
  page,
}) => {
  await browser(page, {
    agent: {
      "GET api/agent/visibility": [
        { types: [{ id: "t_libro", name: "Libros", level: "visible", count: 3 }] },
      ],
      "GET api/agent/access": [ACCESS_OF_BOOKS],
      "GET api/agent/decisions": [{ areas: [], learning: true }],
      "GET api/mail": [{ mail: null }],
    },
  });
  await expect(page.locator(".doc-blocks .blk-input").first()).toBeVisible();
  await network(page, false);
  await page.keyboard.press("Control+,");
  const pane = page.locator(".settings-pane");
  const tab = (name: string) => page.locator(".modal").getByRole("tab", { name }).click();
  for (const name of ["Modelos", "Privacidad", "Decisiones", "Correo"]) {
    await tab(name);
    await expect(pane.locator(".load-failed")).toContainText("Sin conexión");
    await expect(pane).not.toContainText("El agente está apagado");
    await expect(pane).not.toContainText("Sin decisiones");
  }
  await tab("Privacidad");
  await expect(pane.locator(".load-failed")).toBeVisible();
  await network(page, true);
  await expect(pane.getByRole("combobox", { name: "Libros" })).toHaveValue("visible");
  await expect(pane.getByRole("button", { name: "Quién llega: Libros" })).toBeVisible();
  await expect(pane.locator(".load-failed")).toHaveCount(0);
  await tab("Correo");
  await expect(pane.getByRole("textbox").first()).toBeVisible();
});

// ---------- 294: rows ----------
test("problem 294 · without a connection a row is neither made nor deleted, and the notice says it", async ({
  page,
}) => {
  await browser(page);
  await openInTree(page, "Libros");
  await expect(rows(page)).toHaveCount(3);
  await network(page, false);
  await page.locator(".db-head").getByRole("button", { name: "Nuevo" }).click();
  await expect(toast(page)).toHaveText("Sin conexión: no se ha hecho nada");
  await toast(page).waitFor({ state: "detached", timeout: 15_000 });
  await rows(page).first().hover();
  await rows(page).first().getByRole("checkbox").first().click();
  await page.keyboard.press("Delete");
  await expect(toast(page)).toHaveText("Sin conexión: no se ha hecho nada");
  await network(page, true);
  await expect(bar(page)).toHaveCount(0);
  await expect(rows(page)).toHaveCount(3);
  expect((await elsewhere(page, "GET", "api/data/types/t_libro/rows")).body.rows).toHaveLength(3);
});

// ---------- 296: «Buscar» ----------
test("problem 296 · without a connection «Buscar» says so instead of «Sin resultados», and looks again by itself", async ({
  page,
}) => {
  await browser(page);
  await expect(page.locator(".doc-blocks .blk-input").first()).toBeVisible();
  await network(page, false);
  await page.keyboard.press("Control+k");
  const box = page.locator(".find-box");
  await box.getByRole("combobox").fill("Rayuela");
  await expect(failed(page)).toContainText("Sin conexión");
  await expect(box).not.toContainText("Sin resultados");
  await expect(box.locator(".find-loading")).toHaveCount(0);
  // Tab reaches «Reintentar», and Esc closes the search from it.
  await page.keyboard.press("Tab");
  await expect(again(page)).toBeFocused();
  await box.getByRole("combobox").focus();
  await network(page, true);
  await expect(box.locator(".find-row", { hasText: "Rayuela" })).toBeVisible();
  await expect(failed(page)).toHaveCount(0);
  await box.getByRole("combobox").fill("zzzz");
  await expect(box).toContainText("Sin resultados");
  await fault(page, { on: "GET api/data/search", status: 500, error: "disk" });
  await box.getByRole("combobox").fill("zzz");
  await expect(failed(page)).toContainText("No se pudo cargar");
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
});

// ---------- 273: «Reintentar» ----------
test("problem 273 · a page the server does not save offers «Reintentar» in the notice and under its name, and it saves it", async ({
  page,
}) => {
  await browser(page);
  await openInTree(page, "Notas");
  const first = page.locator(".doc-blocks .blk-input").first();
  await first.click();
  await page.keyboard.press("End");
  const kept = async () =>
    (await elsewhere(page, "GET", "api/pages/p1")).body.page.spec.blocks[0].text;
  await fault(page, { on: "PUT api/pages/p1", status: 400, error: "bad-spec" });
  await page.keyboard.type(" uno");
  const retry = toast(page).getByRole("button", { name: "Reintentar" });
  await expect(retry).toBeVisible();
  // Refused again: said again, nothing typed goes.
  await retry.click();
  await expect(retry).toBeVisible();
  await expect(first).toHaveText("Acta de hoy uno");
  const line = page.locator(".doc-unsaved");
  await fault(page, null);
  await line.getByRole("button", { name: "Reintentar" }).click();
  await expect(line).toHaveCount(0);
  expect(await kept()).toBe("Acta de hoy uno");
  // A server that fails: the same button.
  await first.click();
  await page.keyboard.press("End");
  await fault(page, { on: "PUT api/pages/p1", status: 500, error: "disk" });
  await page.keyboard.type(" dos");
  await expect(toast(page)).toContainText("lo escrito queda en este equipo");
  await fault(page, null);
  await retry.click();
  await expect.poll(kept).toBe("Acta de hoy uno dos");
});

const TURN = { run: "run-1", replies: [], proposals: [], notices: [], pending: null };
test("problem 273 · a message the model did not answer offers «Reintentar», which sends it again in its place; a key with no credit does not", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/turn": [
        { ...TURN, status: "stopped", error: "model-timeout", changed: false },
        { ...TURN, run: "run-2", status: "done", error: null, changed: false },
        { ...TURN, run: "run-3", status: "stopped", error: "model-no-credit", changed: false },
      ],
    },
  });
  await page
    .locator(".sidebar")
    .getByRole("button", { name: /^Conversación/ })
    .click();
  const box = page.locator(".chat-composer textarea").first();
  await box.fill("qué tengo hoy");
  await box.press("Enter");
  await expect(page.locator(".turn-error")).toContainText("El modelo no ha respondido");
  await page.locator(".turn").getByRole("button", { name: "Reintentar" }).click();
  // Only the last try stays on the screen (task 222).
  await expect(page.locator(".turn-error")).toHaveCount(0);
  await expect(page.locator(".turn")).toHaveCount(1);
  await expect(page.locator(".turn").getByRole("button", { name: "Reintentar" })).toHaveCount(0);
  const turns = async () =>
    (await recorded(page)).requests.filter((r) => r.startsWith("POST api/agent/turn"));
  await expect.poll(async () => (await turns()).length).toBe(2);
  const sent = await turns();
  expect(sent[1]).toContain('"text":"qué tengo hoy"');
  expect(sent[1]).toContain('"corrects":"run-1"');
  await box.fill("y mañana");
  await box.press("Enter");
  await expect(page.locator(".turn")).toHaveCount(2);
  await expect(page.locator(".turn-error").last()).toBeVisible();
  await expect(page.locator(".turn").getByRole("button", { name: "Reintentar" })).toHaveCount(0);
});
