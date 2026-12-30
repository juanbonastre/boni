import { expect, type Page, test } from "@playwright/test";
import { TEXT_REPLY } from "./agent-scenarios.ts";
import { openApp, recorded } from "./fixtures.ts";

/**
 * One conversation that goes with what the owner was looking at (task 351, D-113): over a table with a search, widened
 * to the whole screen, and on the phone, where the conversation always covers it; and written without it when he says so.
 */
const SHOTS = "e2e-boni/screenshots";

/** The screen a message went with, once it is recorded (by its text, never by its place in the list). */
const screenOf = async (page: Page, text: string) => {
  const find = async () =>
    (await recorded(page)).requests.find(
      (r) => r.startsWith("POST api/agent/turn ") && r.includes(text),
    ) ?? "";
  await expect.poll(find).not.toBe("");
  return JSON.parse((await find()).split(" ").slice(2).join(" ")).screen;
};
const write = async (page: Page, text: string) => {
  const box = page.getByRole("textbox", { name: "Escribe a Boni…" });
  await box.fill(text);
  await box.press("Enter");
};
const agent = { "POST api/agent/turn": [TEXT_REPLY] };

test("D-113 · a table's search goes with the message, and «Ampliar» keeps what he was looking at until he takes it off", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { agent });
  await page.locator(".sidebar").getByRole("button", { name: "Libros" }).first().click();
  const rows = page.locator(".main tbody tr[data-boni-ref]");
  await expect(rows.first()).toBeVisible();
  await page.locator(".main").getByRole("button", { name: "Buscar", exact: true }).click();
  await page.locator(".main .db-search").fill("rayuela");
  await expect(rows).toHaveCount(1);
  await page.keyboard.press("Control+e");
  await write(page, "¿cuántos hay aquí?");
  const over = await screenOf(page, "¿cuántos hay aquí?");
  expect(over.open).toMatchObject({ kind: "collection", search: "rayuela" });
  expect(over.open).not.toHaveProperty("before");
  // Over the table, what he is looking at is in sight: the window does not repeat it.
  const win = page.getByRole("dialog", { name: "Boni" });
  await expect(win.locator(".chat-about")).toHaveCount(0);

  await win.getByRole("button", { name: "Ampliar" }).click();
  const about = page.locator(".chat-about");
  await expect(about).toHaveText("Sobre «Libros»");
  await page.screenshot({ path: `${SHOTS}/boni-chat-about.png` });
  await write(page, "¿y el primero?");
  const wide = await screenOf(page, "¿y el primero?");
  expect(wide.open).toEqual({ ...over.open, before: true });
  expect(wide.visible).toEqual(over.visible);
  expect(wide.controls).toEqual([]);

  // Taken off by the keyboard: what he writes next is about nothing on a screen.
  await about.getByRole("button", { name: "Escribir sin esto" }).press("Enter");
  await expect(about).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Escribe a Boni…" })).toBeFocused();
  await write(page, "otra cosa");
  expect((await screenOf(page, "otra cosa")).open).toEqual({ kind: "chat", id: null });
});

test("D-113 · on the phone «Boni» goes with the list he comes from, with what it leaves out; from Inicio, with nothing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page, "/?still", { agent });
  const tab = (name: RegExp) => page.locator(".m-tabs").getByRole("button", { name });
  const about = page.locator(".chat-about");
  await tab(/^Boni/).click();
  await expect(page.getByRole("textbox", { name: "Escribe a Boni…" })).toBeVisible();
  await expect(about).toHaveCount(0);

  await tab(/^Páginas/).click();
  await page.locator(".m-item-main", { hasText: "Libros" }).click();
  const search = page.getByRole("searchbox", { name: "Buscar" });
  await search.fill("ficciones");
  // «Buscar» of the keyboard puts it away, and the places are back at the bottom.
  await search.press("Enter");
  await expect(page.locator(".m-item", { hasText: "Ficciones" })).toBeVisible();
  await tab(/^Boni/).click();
  await expect(about).toHaveText("Sobre «Libros»");
  await page.screenshot({ path: `${SHOTS}/boni-chat-about-phone.png` });
  await write(page, "¿lo he leído?");
  expect((await screenOf(page, "¿lo he leído?")).open).toMatchObject({
    kind: "collection",
    search: "ficciones",
    before: true,
  });
  // Opened again it starts with nothing: what was on the screen is of that time, not kept.
  await page.reload();
  await tab(/^Boni/).click();
  await expect(page.getByRole("textbox", { name: "Escribe a Boni…" })).toBeVisible();
  await expect(about).toHaveCount(0);
});

test("D-113 · in English it says so too, over «Hoy» the day is named", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { language: "en", agent });
  await page.locator(".sidebar").getByRole("button", { name: "Libros" }).first().click();
  await expect(page.locator(".main tbody tr[data-boni-ref]").first()).toBeVisible();
  await page.keyboard.press("Control+e");
  await page.getByRole("dialog", { name: "Boni" }).getByRole("button", { name: "Widen" }).click();
  await expect(page.locator(".chat-about")).toHaveText("About “Libros”");
  await page.locator(".sidebar").getByRole("button", { name: "Today" }).click();
  await page.keyboard.press("Control+e");
  const box = page.getByRole("textbox", { name: "Write to Boni…" });
  await box.fill("what is left?");
  await box.press("Enter");
  expect((await screenOf(page, "what is left?")).open).toEqual({
    kind: "home",
    id: null,
    screen: "today",
  });
});
