import { expect, type Page, test } from "@playwright/test";
import { type FakePage, openApp, recorded } from "./fixtures.ts";

/**
 * A page or a collection in a window of its own (task 170, I-47), as its page is on the screen: where it is asked for,
 * what that window has, and how the answer of a page's chat gets to the main one. The real windows, and what is typed
 * in two of them, are in the desktop suite.
 */
const FLOW = "chat-gastos-3fa9c1";
const viaje: FakePage = {
  id: "p_viaje",
  title: "Viaje de ejemplo",
  spec: {
    version: 1,
    blocks: [
      { id: "b1", type: "text", text: "Reservar el tren." },
      { id: "b_chat", type: "chat", flow: FLOW },
    ],
  },
};
const NAME =
  "Viaje de ejemplo por el norte con paradas, reservas y una lista de lo que hay que llevar";
const conversation = { id: "k_chat", title: "", model: "", last: 1762900000000, flow: FLOW };
const agent = {
  "GET api/agent/chats/:id": [
    {
      chat: {
        flow: FLOW,
        version: 1,
        name: "Chat · Viaje",
        page: "p_viaje",
        welcome: "Pregúntame por el viaje.",
        buttons: [{ label: "El tren", text: "¿a qué hora sale el tren?" }],
        instructions: "x",
        actions: ["entities.query"],
        defaults: { instructions: "x", actions: ["entities.query"] },
        enabled: true,
      },
    },
  ],
  "POST api/agent/conversations": [{ conversation }],
  "GET api/agent/conversations": [{ conversations: [conversation] }],
};
const calls = async (page: Page) => (await recorded(page)).calls;
const bar = (page: Page) => page.locator(".topbar");

test("«Abrir en una ventana» is in the top bar and in the sidebar's menus of a page and a collection, in English too", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await openApp(page, "/", { pages: [viaje], windows: true, language: "en" });
  const button = bar(page).getByRole("button", { name: "Open in a window" });
  await button.click();
  await expect.poll(() => calls(page)).toContain("openWindow page:p_viaje");
  await page.screenshot({ path: "e2e-boni/screenshots/own-window-button.png" });
  const tree = page.locator(".sidebar").getByRole("list", { name: "Pages" });
  await tree.getByRole("button", { name: "Libros", exact: true }).click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Open in a window" })).toBeVisible();
  await page.screenshot({ path: "e2e-boni/screenshots/own-window-menu.png" });
  await page.getByRole("menuitem", { name: "Open in a window" }).click();
  await expect.poll(() => calls(page)).toContain("openWindow collection:t_libro");
  await tree.getByRole("button", { name: "Viaje de ejemplo" }).first().click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Open in a window" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menuitem")).toHaveCount(0);
  // With the keys, as any button.
  await button.focus();
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => (await calls(page)).filter((c) => c === "openWindow page:p_viaje").length)
    .toBe(2);
});

test("where there are no windows to open (an older shell, a browser, the phone) nothing offers one", async ({
  page,
}) => {
  await openApp(page, "/", { pages: [viaje] });
  await expect(page.locator(".doc-title")).toHaveValue("Viaje de ejemplo");
  await expect(page.getByRole("button", { name: "Abrir en una ventana" })).toHaveCount(0);
  await page.locator(".sidebar").getByRole("button", { name: "Libros", exact: true }).last().click({
    button: "right",
  });
  await expect(page.getByRole("menuitem", { name: "Ver en el mapa" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Abrir en una ventana" })).toHaveCount(0);
  await page.keyboard.press("Escape");
});

test("on a phone-sized screen nothing offers one, and a page not on the server yet is not taken to one: said", async ({
  page,
}) => {
  await openApp(page, "/", { pages: [viaje], windows: true, language: "en" });
  await page.evaluate(() => {
    (window as unknown as { __offline: boolean }).__offline = true;
  });
  await page.locator(".sidebar").getByRole("button", { name: "New page" }).first().click();
  await page.keyboard.type("Sin red");
  await bar(page).getByRole("button", { name: "Open in a window" }).click();
  await expect(page.locator(".toast")).toContainText("This page is not on the server yet");
  expect((await calls(page)).filter((c) => c.startsWith("openWindow"))).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".m-app")).toBeVisible();
  await expect(page.getByRole("button", { name: "Open in a window" })).toHaveCount(0);
});

test("in its window, at its least size: the page whole, and a page's chat answered in the main one; failed, it stays with «Reintentar»", async ({
  page,
}) => {
  await page.setViewportSize({ width: 640, height: 400 });
  await openApp(page, "/?window=1", {
    // A name longer than the bar: it gives way, never the button.
    pages: [{ ...viaje, title: NAME }],
    windows: true,
    launch: "page:p_viaje",
    agent: {
      ...agent,
      "POST api/agent/turn": [
        {
          run: "run-1",
          status: "done",
          replies: [{ component: "text", data: { text: "A las nueve." } }],
          pending: null,
          proposals: [],
          notices: [],
          error: null,
        },
        { __status: 500, error: "disk" },
      ],
    },
  });
  await expect(page.locator(".doc-title")).toHaveValue(NAME);
  await expect(page.locator(".sidebar, .sidebar-show, .boni-circle")).toHaveCount(0);
  await expect(bar(page).getByRole("button", { name: "Bandeja" })).toHaveCount(0);
  const back = bar(page).getByRole("button", { name: "Abrir en Boni" });
  expect(await back.evaluate((b) => b.scrollWidth - b.clientWidth)).toBeLessThanOrEqual(0);
  const over = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(over).toBeLessThanOrEqual(0);
  await page.screenshot({ path: "e2e-boni/screenshots/own-window-least.png" });
  const ask = page.locator(".pchat").getByRole("button", { name: "El tren" });
  await ask.click();
  await expect.poll(() => calls(page)).toContain("openMain conversation:k_chat");
  await expect(page.getByRole("dialog", { name: "Boni" })).toHaveCount(0);
  await expect(page.locator(".doc-title")).toHaveValue(NAME);
  await ask.click();
  await expect(page.getByRole("button", { name: "Reintentar" })).toBeVisible();
  await expect(page.locator(".chat-layout")).toContainText("¿a qué hora sale el tren?");
  // What failed is nowhere else: the window does not go, and Esc is the way back to its page.
  await back.click();
  await expect(page.locator(".toast")).toContainText("no está guardado en ningún otro sitio");
  expect(await calls(page)).not.toContain("closeWindow");
  await page.keyboard.press("Escape");
  await expect(page.locator(".doc-title")).toHaveValue(NAME);
  await back.click();
  await expect.poll(() => calls(page)).toContain("closeWindow");
});
