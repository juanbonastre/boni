import { mkdirSync } from "node:fs";
import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  ACCESS,
  ACCURACY,
  ANSWER_GONE,
  ASK_TURN,
  answered,
  BOOK_ASK,
  BOOK_ASK_SEEN,
  BOOK_CHANGED,
  BOOK_IN_WORDS,
  BOOK_NEW,
  CARD_BOOK,
  CARD_COMPACT,
  CARD_DETAILED,
  CARD_DONE,
  CARD_EVENT,
  CARD_FUNCTION,
  CARD_LINKED,
  CARD_MAIL,
  CARD_PAST,
  CARD_TIME,
  CARD_TODAY,
  CHART_REPLY,
  CHAT_CHOICE_ASK,
  CHAT_NUMBER_ASK,
  confirmTurn,
  DATE_ASK,
  DONE,
  EXTENSION_PROPOSALS,
  EXTENSIONS,
  FILE_ASK,
  FILTER_REPLY,
  GUIDE,
  LIGHT_REPLY,
  LIT_AND_WROTE,
  LIVE_STEPS,
  LONG_SENDER,
  litTurn,
  MAIL,
  MAIL_SUGGESTED,
  MAP,
  NOT_SAVED,
  NUMBER_ASK,
  OPEN_CONFIRMED,
  OPEN_REPLY,
  OPEN_THEN_CONFIRM,
  PRESS_REPLY,
  PROPOSALS,
  REHEARSAL_ASK,
  REQUESTS,
  REWROTE,
  RTL,
  RUN_2,
  RUN_STOPPED,
  RUN_STOPPED_REPLY,
  RUNS,
  RUNS_EXPLAINED,
  SEVERAL_ASK,
  STATE_ASK,
  STOPPED,
  TEXT_REPLY,
  TOP_CARD_REPLY,
  UNDO_TURN_CARD,
  UNDONE_TURN,
  VISIBILITY,
  WROTE,
  WROTE_THEN_CONFIRM,
  wroteTurn,
  YESNO_ASK,
} from "./agent-scenarios.ts";
import {
  elsewhere,
  emit,
  fault,
  iconsWhole,
  openApp,
  openInboxPage,
  recorded,
} from "./fixtures.ts";

/** A request as sent, without the live id the device made for it (a new one every time). */
const withoutLive = (r: string) => r.replace(/,"live":"[0-9a-f-]+"/, "");

/**
 * The conversation with the agent (docs/nucleo.md, 7.14): painted by the code, text from outside only as text,
 * confirmations with the real values and their warnings, the inbox one proposal at a time, the log with Undo.
 */
const SHOTS = "e2e-boni/screenshots";
mkdirSync(SHOTS, { recursive: true });

const requests = async (page: Page, prefix: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(prefix));

async function ask(page: Page, text: string) {
  await page.getByRole("button", { name: /^Conversación/ }).click();
  const box = page.getByRole("textbox", { name: "Escribe a Boni…" });
  await box.fill(text);
  await box.press("Enter");
}
/** The same on a phone's width: the conversation is the «Boni» tab. */
async function askOnPhone(page: Page, text: string) {
  await page.locator(".m-tabs").getByRole("button", { name: /^Boni/ }).click();
  const box = page.getByRole("textbox", { name: "Escribe a Boni…" });
  await box.fill(text);
  await box.press("Enter");
}

test("Boni over the screen (F9, task 85): Ctrl+E and the circle open the conversation over what is open, Esc closes it, it docks to the right and widens; what is on screen goes with each message, the Bandeja's cards in its order", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/turn": [TOP_CARD_REPLY],
      "GET api/agent/proposals": [{ proposals: [CARD_FUNCTION, CARD_DETAILED] }],
    },
  });
  // The circle at the bottom right of any screen but the conversation's; Ctrl+E opens it over what is open.
  const circle = page.getByRole("button", { name: "Boni · Ctrl+E" });
  await expect(circle).toBeVisible();
  await page.keyboard.press("Control+e");
  const win = page.getByRole("dialog", { name: "Boni" });
  const box = win.getByRole("textbox", { name: "Escribe a Boni…" });
  await expect(box).toBeFocused();
  await expect(circle).toHaveCount(0);
  // Esc is the window's with the focus in it; with the focus elsewhere it is that place's.
  await page.locator(".doc-title, h1").first().click();
  await page.keyboard.press("Escape");
  await expect(win).toBeVisible();
  await box.click();
  await page.keyboard.press("Escape");
  await expect(win).toHaveCount(0);
  // Ajustes keeps the keyboard: Ctrl+E opens nothing under it.
  await page.keyboard.press("Control+,");
  await page.keyboard.press("Control+e");
  await expect(win).toHaveCount(0);
  await page.keyboard.press("Escape");
  // Again from the circle; docked to the right it takes the Bandeja's place, what was being written kept.
  await circle.click();
  await box.fill("un borrador");
  await box.press("Escape");
  await expect(win).toHaveCount(0);
  await circle.click();
  await expect(box).toHaveValue("un borrador");
  await win.getByRole("button", { name: "Llevar a la derecha" }).click();
  const docked = page.getByRole("complementary", { name: "Boni" });
  await expect(docked).toBeVisible();
  await expect(win).toHaveCount(0);
  await expect(docked.getByRole("textbox", { name: "Escribe a Boni…" })).toHaveValue("un borrador");
  // The Bandeja back on the right: the window floats beside it, the draft still there.
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  await expect(page.locator(".inbox-panel .inbox-card")).toHaveCount(2);
  await expect(win).toBeVisible();
  await expect(box).toHaveValue("un borrador");
  // With the Bandeja open the message goes with what is on screen: its cards as it shows them, the oldest first.
  await box.fill("¿qué me pide el de arriba?");
  await box.press("Enter");
  await expect(win.locator(".turn-answer")).toContainText("Te pide: Revisar actas");
  const sent = await requests(page, "POST api/agent/turn ");
  expect(JSON.parse(sent[0]?.split(" ").slice(2).join(" ") ?? "{}")).toMatchObject({
    text: "¿qué me pide el de arriba?",
    screen: {
      // What is open: the page the app started on.
      open: { kind: "page", id: "gastos" },
      inbox: [
        { kind: "proposal", id: "c1" },
        { kind: "proposal", id: "c9" },
      ],
      chosen: [],
    },
  });
  await page.screenshot({ path: `${SHOTS}/boni-window.png` });
  // «Ampliar»: the conversation on its own screen, where there is no circle.
  await win.getByRole("button", { name: "Ampliar" }).click();
  await expect(win).toHaveCount(0);
  await expect(page.locator(".content .chat-layout")).toBeVisible();
  await expect(circle).toHaveCount(0);
  // The Bandeja's own screen puts its cards on the screen too.
  await openInboxPage(page);
  await page.keyboard.press("Control+e");
  await box.fill("¿y la segunda?");
  await box.press("Enter");
  // The same conversation as always: its first answer, and this one.
  await expect(win.locator(".turn-answer")).toHaveCount(2);
  // The second message's body, once it is recorded (by its text, never by its place in the list).
  const second = async () =>
    (await requests(page, "POST api/agent/turn ")).find((r) => r.includes("¿y la segunda?")) ?? "";
  await expect.poll(second).not.toBe("");
  expect(JSON.parse((await second()).split(" ").slice(2).join(" ")).screen).toMatchObject({
    open: { kind: "inbox" },
    inbox: [{ id: "c1" }, { id: "c9" }],
  });
});

/** Where Boni's floating window is on the page, to the pixel, once grown out of the circle (200 ms, 400 px wide). */
const placeOf = async (page: Page) => {
  const win = page.getByRole("dialog", { name: "Boni" });
  await expect.poll(async () => Math.round((await win.boundingBox())?.width ?? 0)).toBe(400);
  const b = await win.boundingBox();
  if (!b) throw new Error("no window");
  return { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width) };
};
/** Drags Boni's window by its bar, from its title, at a person's pace. */
async function dragWindow(page: Page, dx: number, dy: number) {
  const title = page.getByRole("dialog", { name: "Boni" }).locator(".boni-window-head h2");
  const t = await title.boundingBox();
  if (!t) throw new Error("no bar");
  await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2);
  await page.mouse.down();
  await page.mouse.move(t.x + t.width / 2 + dx, t.y + t.height / 2 + dy, { steps: 12 });
  await page.mouse.up();
}

test("Boni's window moved by its bar (F9, task 85, I-35): it stays where it is let go, inside the app's window, on every screen and when it closes, docks or the app starts again with the same conversation and draft", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still");
  await expect(page.getByRole("button", { name: "Boni · Ctrl+E" })).toBeVisible();
  await page.keyboard.press("Control+e");
  const win = page.getByRole("dialog", { name: "Boni" });
  const box = win.getByRole("textbox", { name: "Escribe a Boni…" });
  await expect(box).toBeFocused();
  const corner = await placeOf(page);
  // Away from what is under it: to the left and up, where it is let go.
  await dragWindow(page, -600, -200);
  const moved = await placeOf(page);
  expect(moved.x).toBe(corner.x - 600);
  expect(moved.y).toBe(corner.y - 200);
  // A drag never selects the bar's words.
  expect(await page.evaluate(() => String(window.getSelection()))).toBe("");
  // Another screen: it is where it was.
  await page
    .locator(".sidebar")
    .getByRole("button", { name: "Automatizaciones", exact: true })
    .click();
  await expect(
    page.locator(".sidebar").getByRole("button", { name: "Automatizaciones", exact: true }),
  ).toBeVisible();
  expect(await placeOf(page)).toEqual(moved);
  // Closed with Esc and opened again; docked and floated again: the same place.
  await box.click();
  await page.keyboard.press("Escape");
  await expect(win).toHaveCount(0);
  await page.keyboard.press("Control+e");
  expect(await placeOf(page)).toEqual(moved);
  await win.getByRole("button", { name: "Llevar a la derecha" }).click();
  const docked = page.getByRole("complementary", { name: "Boni" });
  await expect(docked).toBeVisible();
  await docked.getByRole("button", { name: "Que flote sobre la pantalla" }).click();
  expect(await placeOf(page)).toEqual(moved);
  // Never out of the app's window, however far it is dragged: 8 px from its edges.
  await dragWindow(page, -3000, -3000);
  expect(await placeOf(page)).toMatchObject({ x: 8, y: 8 });
  await dragWindow(page, 4000, 4000);
  const last = await placeOf(page);
  expect(last.x + last.width).toBe(1440 - 8);
  // The app's window made smaller: it comes inside with it.
  await page.setViewportSize({ width: 1000, height: 700 });
  const small = await placeOf(page);
  expect(small.x + small.width).toBeLessThanOrEqual(1000 - 8);
  // …and back to its place when it grows again.
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(() => placeOf(page)).toEqual(last);
  // A panel on the right (the Bandeja): it keeps beside it, never over its cards, and goes back when it closes.
  const bandeja = page.locator(".topbar").getByRole("button", { name: /^Bandeja/ });
  await bandeja.click();
  await expect(page.locator(".inbox-panel")).toBeVisible();
  await expect.poll(async () => (await placeOf(page)).x + 400).toBeLessThanOrEqual(1440 - 352 - 20);
  await bandeja.click();
  await expect(page.locator(".inbox-panel")).toHaveCount(0);
  await expect.poll(() => placeOf(page)).toEqual(last);
  await dragWindow(page, -500, -100);
  const here = await placeOf(page);
  await box.fill("a medio escribir");
  // The device keeps it (a preference of this device, never the account's): where, how, and the draft.
  const kept = async () =>
    page.evaluate(() =>
      (
        window as unknown as { boniDesktop: { storeRead: (n: string) => Promise<string | null> } }
      ).boniDesktop.storeRead("boni-window.json"),
    );
  await expect
    .poll(async () => JSON.parse((await kept()) ?? "{}").drafts?.new?.text)
    .toBe("a medio escribir");
  const file = JSON.parse((await kept()) as string);
  expect(file).toMatchObject({ mode: "float", conversation: null });
  expect(file.place.right).toBe(1440 - here.x - here.width);
  expect(
    (await recorded(page)).requests.filter((r) =>
      /window|place|draft/i.test(r.split(" ")[1] ?? ""),
    ),
  ).toEqual([]);

  // The app started again with what this device kept, the last conversation in it: as it was left.
  const again = await context.newPage();
  await again.setViewportSize({ width: 1440, height: 900 });
  const turn = {
    ...TEXT_REPLY,
    id: "u_1",
    request: "¿qué hay hoy?",
    at: 1761900000000,
    pointed: [],
  };
  await openApp(again, "/?still", {
    files: {
      "boni-window.json": JSON.stringify({
        ...file,
        conversation: "k_1",
        drafts: { k_1: { text: "y lo de mañana", pointed: [] } },
      }),
    },
    agent: {
      "GET api/agent/conversations": [
        { conversations: [{ id: "k_1", title: "Hoy", model: "", last: 1761900000000 }] },
      ],
      "GET api/agent/conversations/k_1": [
        {
          conversation: { id: "k_1", title: "Hoy", model: "", last: 1761900000000 },
          turns: [turn],
        },
      ],
    },
  });
  const win2 = again.getByRole("dialog", { name: "Boni" });
  await expect(win2).toBeVisible();
  expect(await placeOf(again)).toEqual(here);
  await expect(win2.getByRole("textbox", { name: "Escribe a Boni…" })).toHaveValue(
    "y lo de mañana",
  );
  await expect(win2.locator(".turn-request").first()).toContainText("¿qué hay hoy?");
  await again.close();

  // Docked when it closed: docked again. A conversation deleted meanwhile: a new one, with nothing said.
  const docked2 = await context.newPage();
  await docked2.setViewportSize({ width: 1440, height: 900 });
  await openApp(docked2, "/?still", {
    files: {
      "boni-window.json": JSON.stringify({
        ...file,
        mode: "right",
        conversation: "k_gone",
        drafts: { k_gone: { text: "lo que escribía", pointed: [] } },
      }),
    },
    agent: { "GET api/agent/conversations/k_gone": [{ __status: 404, error: "not-found" }] },
  });
  const side2 = docked2.getByRole("complementary", { name: "Boni" });
  await expect(side2).toBeVisible();
  // What was being written is not lost: it goes to the new conversation.
  await expect(side2.getByRole("textbox", { name: "Escribe a Boni…" })).toHaveValue(
    "lo que escribía",
  );
  await expect(side2.locator(".turn-request")).toHaveCount(0);
  await expect(docked2.locator(".toast")).toHaveCount(0);
  await docked2.close();
});

/** The message a turn was sent with (its body), found by its text. */
const turnWith = async (page: Page, text: string) => {
  const find = async () =>
    (await requests(page, "POST api/agent/turn ")).find((r) => r.includes(text)) ?? "";
  await expect.poll(find).not.toBe("");
  return JSON.parse((await find()).split(" ").slice(2).join(" "));
};

test("Señalar (F9, task 85): Ctrl+Shift+E lights what the pointer is over, a click or a drag adds it to the bar as chips, and it goes with the message by reference; nothing under the pointer is clicked, and Esc leaves it and does nothing else", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    agent: { "POST api/agent/turn": [TOP_CARD_REPLY, TEXT_REPLY] },
  });
  const html = page.locator("html");
  const chart = page.locator('[data-block="b3"]');
  await expect(chart).toBeVisible();
  // The pointer marks: what it is over is lit, a chart of the page.
  await page.keyboard.press("Control+Shift+e");
  await expect(html).toHaveAttribute("data-boni-pointing", "");
  await chart.hover();
  await expect(chart).toHaveAttribute("data-boni-pointed", "");
  await page.screenshot({ path: `${SHOTS}/boni-pointing.png` });
  // A click takes it: a chip in the bar, the conversation over the page to write about it. The chart's own click
  // (it opens its screen) did nothing: the page is still there.
  await chart.click();
  const win = page.getByRole("dialog", { name: "Boni" });
  const chips = win.locator(".chat-pointed:not(.turn-pointed) .chat-chip");
  await expect(chips).toHaveText(["Gráfica: Gasto del mes"]);
  await expect(html).not.toHaveAttribute("data-boni-pointing", "");
  await expect(page.locator("[data-boni-pointed]")).toHaveCount(0);
  await expect(page.locator(".doc-title")).toHaveValue("Gastos");
  const box = win.getByRole("textbox", { name: "Escribe a Boni…" });
  await expect(box).toBeFocused();
  // «Señalar», in the bar: dragging a rectangle over two more charts takes both.
  const pointBtn = win.getByRole("button", { name: "Señalar · Ctrl+Shift+E" });
  await expect(pointBtn).toHaveAttribute("aria-pressed", "false");
  await pointBtn.click();
  await expect(pointBtn).toHaveAttribute("aria-pressed", "true");
  const b4 = await page.locator('[data-block="b4"]').boundingBox();
  const b5 = await page.locator('[data-block="b5"]').boundingBox();
  if (!b4 || !b5) throw new Error("the charts are not on screen");
  const from = { x: Math.min(b4.x, b5.x) + 30, y: Math.min(b4.y, b5.y) + 30 };
  const to = {
    x: Math.max(b4.x + b4.width, b5.x + b5.width) - 30,
    y: Math.max(b4.y, b5.y) + 60,
  };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await expect(page.locator(".boni-point-band")).toBeVisible();
  await expect(page.locator("[data-boni-pointed]")).toHaveCount(2);
  await page.screenshot({ path: `${SHOTS}/boni-pointing-drag.png` });
  await page.mouse.up();
  await expect(page.locator(".boni-point-band")).toHaveCount(0);
  await expect(chips).toHaveText([
    "Gráfica: Gasto del mes",
    "Gráfica: Gasto por mes",
    "Gráfica: Comida fuera",
  ]);
  // A chip is taken off with its «×».
  await win.getByRole("button", { name: "Quitar: Gráfica: Gasto por mes" }).click();
  await expect(chips).toHaveCount(2);
  // A button pointed at is not pressed: the click that takes it ends pointing, and still is not the button's own.
  await page.keyboard.press("Control+Shift+e");
  await page.locator('[data-block="b1"]').getByRole("button", { name: "Apuntar gasto" }).click();
  await expect(chips).toHaveText([
    "Gráfica: Gasto del mes",
    "Gráfica: Comida fuera",
    "Botón: Apuntar gasto",
  ]);
  await expect(page.locator(".doc-title")).toHaveValue("Gastos");
  await expect(page.locator(".modal, .side-panel:not(.boni-docked), .capture-form")).toHaveCount(0);
  await win.getByRole("button", { name: "Quitar: Botón: Apuntar gasto" }).click();
  await expect(chips).toHaveCount(2);
  // Nor does a double click press it: its second click comes with pointing already over, and reaches nothing.
  await page.keyboard.press("Control+Shift+e");
  await page.locator('[data-block="b1"]').getByRole("button", { name: "Apuntar gasto" }).dblclick();
  await expect(chips).toHaveCount(3);
  await expect(page.locator(".modal, .side-panel:not(.boni-docked), .capture-form")).toHaveCount(0);
  await expect(page.locator(".doc-title")).toHaveValue("Gastos");
  // A click anywhere else is a click at once: the chip's «×».
  await win.getByRole("button", { name: "Quitar: Botón: Apuntar gasto" }).click();
  await expect(chips).toHaveCount(2);
  // `Esc` in the middle of a drag ends pointing; letting the button go over the same button does not press it.
  const cafe = await page
    .locator('[data-block="b2"]')
    .getByRole("button", { name: "Café" })
    .boundingBox();
  if (!cafe) throw new Error("the button is not on screen");
  await page.keyboard.press("Control+Shift+e");
  await page.mouse.move(cafe.x + 6, cafe.y + cafe.height / 2);
  await page.mouse.down();
  await page.mouse.move(cafe.x + cafe.width - 6, cafe.y + cafe.height / 2, { steps: 4 });
  await expect(page.locator(".boni-point-band")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(html).not.toHaveAttribute("data-boni-pointing", "");
  await expect(page.locator(".boni-point-band")).toHaveCount(0);
  await page.mouse.up();
  await expect(chips).toHaveCount(2);
  await expect(page.locator(".modal, .side-panel:not(.boni-docked), .capture-form")).toHaveCount(0);
  await expect(page.locator(".toast")).toHaveCount(0);
  // Esc leaves pointing and nothing else: the window stays, with what was written and pointed at.
  await box.fill("¿por qué sube?");
  await page.keyboard.press("Control+Shift+e");
  await expect(html).toHaveAttribute("data-boni-pointing", "");
  await page.keyboard.press("Escape");
  await expect(html).not.toHaveAttribute("data-boni-pointing", "");
  await expect(win).toBeVisible();
  // Closed and opened again, the message is as it was left: its text and its chips.
  await page.keyboard.press("Escape");
  await expect(win).toHaveCount(0);
  await page.keyboard.press("Control+e");
  await expect(box).toHaveValue("¿por qué sube?");
  await expect(chips).toHaveCount(2);
  await page.screenshot({ path: `${SHOTS}/boni-pointed-chips.png` });
  // Sent: the chips go with the message, by reference and in their order, and the bar is clean again.
  await box.press("Enter");
  await expect(chips).toHaveCount(0);
  expect((await turnWith(page, "¿por qué sube?")).screen.pointed).toEqual([
    { kind: "block", page: "gastos", block: "b3" },
    { kind: "block", page: "gastos", block: "b5" },
  ]);
  // The next message points at nothing.
  await expect(win.locator(".turn-answer")).toHaveCount(1);
  await box.fill("¿y ahora?");
  await box.press("Enter");
  expect((await turnWith(page, "¿y ahora?")).screen.pointed).toBeUndefined();
  // The sidebar can be pointed at too (A-22): a collection there is a chip, and it is not opened.
  await page.keyboard.press("Control+Shift+e");
  await page.locator(".sidebar").getByRole("button", { name: "Libros", exact: true }).click();
  await expect(chips).toHaveText(["Colección: Libros"]);
  await expect(page.locator(".doc-title")).toHaveValue("Gastos");
  await win.getByRole("button", { name: "Quitar: Colección: Libros" }).click();
  // A click where there is nothing to take leaves the pointer on, and clicks nothing.
  await page.keyboard.press("Control+Shift+e");
  await page.locator(".doc-title").click();
  await expect(html).toHaveAttribute("data-boni-pointing", "");
  await expect(chips).toHaveCount(0);
  await expect(page.locator(".doc-title")).toHaveValue("Gastos");
  // The conversation's own screen has nothing to point at: `Ctrl+Shift+E` does nothing there.
  await page.keyboard.press("Escape");
  await win.getByRole("button", { name: "Ampliar" }).click();
  await page.keyboard.press("Control+Shift+e");
  await expect(html).not.toHaveAttribute("data-boni-pointing", "");
});

test("Señalar (F9, task 85): the rows a drag crosses in a table and a card of the Bandeja, each by reference", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/turn": [TOP_CARD_REPLY, TEXT_REPLY],
      "GET api/agent/proposals": [{ proposals: [CARD_FUNCTION, CARD_DETAILED] }],
    },
  });
  await page
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name: "Libros", exact: true })
    .click();
  const rows = page.locator(".db-table tbody tr[data-row]");
  await expect(rows).toHaveCount(3);
  const ids = await rows.evaluateAll((els) => els.map((el) => el.getAttribute("data-row")));
  const titles = await rows.evaluateAll((els) =>
    els.map((el) => el.getAttribute("data-boni-title")),
  );
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  const cards = page.locator(".inbox-panel .inbox-card");
  await expect(cards).toHaveCount(2);
  // A drag across the first two rows takes them, not the table they are in, nor the third.
  await page.keyboard.press("Control+Shift+e");
  const first = await rows.nth(0).boundingBox();
  const second = await rows.nth(1).boundingBox();
  if (!first || !second) throw new Error("the rows are not on screen");
  await page.mouse.move(first.x + 80, first.y + first.height / 2);
  await page.mouse.down();
  await page.mouse.move(first.x + 160, second.y + second.height / 2, { steps: 6 });
  await expect(rows.nth(0)).toHaveAttribute("data-boni-pointed", "");
  await expect(rows.nth(1)).toHaveAttribute("data-boni-pointed", "");
  await expect(page.locator("[data-boni-pointed]")).toHaveCount(2);
  await page.mouse.up();
  const win = page.getByRole("dialog", { name: "Boni" });
  const chips = win.locator(".chat-pointed:not(.turn-pointed) .chat-chip");
  await expect(chips).toHaveText([titles[0] ?? "", titles[1] ?? ""]);
  expect(titles[0]).toMatch(/^Libros: ./);
  // No row was chosen nor opened by the drag: the table is as it was.
  await expect(page.locator(".db-table tbody tr.selected")).toHaveCount(0);
  await expect(rows).toHaveCount(3);
  // A card of the Bandeja, lit under the pointer and taken with a click on its «Aceptar»: it is not accepted (nor
  // opened, nor rejected), and nothing is asked of the server.
  const decided = async () =>
    (await recorded(page)).requests.filter((r) =>
      /^(POST|PUT|DELETE) api\/agent\/proposals/.test(r),
    );
  const before = (await decided()).length;
  await page.keyboard.press("Control+Shift+e");
  await cards.first().hover();
  await expect(cards.first()).toHaveAttribute("data-boni-pointed", "");
  await cards.first().getByRole("button", { name: "Aceptar", exact: true }).click();
  await expect(chips).toHaveCount(3);
  await expect(chips.nth(2)).toHaveText(/^Propuesta: ./);
  await expect(cards).toHaveCount(2);
  await expect(page.locator(".db-table")).toBeVisible();
  expect((await decided()).length).toBe(before);
  // Docked to the right the window gives way to the Bandeja; pointing at a card leaves both as they are.
  await win.getByRole("button", { name: "Llevar a la derecha" }).click();
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  await expect(cards).toHaveCount(2);
  await page.keyboard.press("Control+Shift+e");
  await cards.nth(1).locator("h3").click();
  await expect(chips).toHaveCount(4);
  await expect(cards).toHaveCount(2);
  const box = win.getByRole("textbox", { name: "Escribe a Boni…" });
  await expect(box).toBeFocused();
  await box.fill("¿qué tienen que ver?");
  await box.press("Enter");
  const sent = (await turnWith(page, "¿qué tienen que ver?")).screen;
  expect(sent.pointed).toEqual([
    { kind: "row", id: ids[0] },
    { kind: "row", id: ids[1] },
    { kind: "proposal", id: "c1" },
    { kind: "proposal", id: "c9" },
  ]);
  // The Bandeja was still open: its cards went with the message, in its order.
  expect(sent.inbox).toEqual([
    { kind: "proposal", id: "c1" },
    { kind: "proposal", id: "c9" },
  ]);
  // A row chosen in the table (its checkbox) goes with the next message as chosen, by its id; nothing is pointed at.
  await expect(win.locator(".turn-answer")).toHaveCount(1);
  await rows.nth(2).hover();
  await rows.nth(2).locator(".sel-col .db-check").check();
  await box.fill("¿y la elegida?");
  await box.press("Enter");
  const next = (await turnWith(page, "¿y la elegida?")).screen;
  expect(next.chosen).toEqual([ids[2]]);
  expect(next.pointed).toBeUndefined();
});

test("Señalar (F9, task 85, A-22, I-33): an automation and a node of the map, a paragraph of a note; the sent message keeps its chips, after reopening too; nothing pointed, the open view goes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const pointedTurn = {
    ...TEXT_REPLY,
    id: "u_1",
    request: "¿qué hace esto?",
    at: 1761900000000,
    pointed: [
      {
        ref: { kind: "flow", id: "leer-correo", automation: true },
        title: "Automatización: Leer correo",
      },
      { ref: { kind: "node", id: "conn:mail" }, title: "Nodo: Correo" },
    ],
  };
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/map": [MAP],
      "POST api/agent/turn": [TEXT_REPLY],
      "GET api/agent/conversations": [
        { conversations: [{ id: "k_1", title: "Lo del mapa", model: "", last: 1761900000000 }] },
      ],
      "GET api/agent/conversations/k_1": [
        {
          conversation: { id: "k_1", title: "Lo del mapa", model: "", last: 1761900000000 },
          turns: [pointedTurn],
        },
      ],
    },
  });
  await page
    .locator(".sidebar")
    .getByRole("button", { name: "Automatizaciones", exact: true })
    .click();
  await page.getByRole("tab", { name: "Mapa" }).click();
  const map = page.locator(".mp-stage");
  const card = (name: string) =>
    map.locator(".mp-card", {
      has: page.locator(".mp-name", { hasText: new RegExp(`^${name}$`) }),
    });
  await expect(card("Leer correo")).toBeVisible();
  // An automation of the map, then the mail coming in: each a chip, by the id the map gives it; neither is opened.
  await page.keyboard.press("Control+Shift+e");
  await card("Leer correo").click();
  const win = page.getByRole("dialog", { name: "Boni" });
  const chips = win.locator(".chat-pointed:not(.turn-pointed) .chat-chip");
  await expect(chips).toHaveText(["Automatización: Leer correo"]);
  await page.keyboard.press("Control+Shift+e");
  await card("Correo").click();
  await expect(chips).toHaveText(["Automatización: Leer correo", "Nodo: Correo"]);
  await expect(map).toBeVisible();
  const box = win.getByRole("textbox", { name: "Escribe a Boni…" });
  await box.fill("¿qué hace esto?");
  await box.press("Enter");
  const sent = await turnWith(page, "¿qué hace esto?");
  expect(sent.screen.pointed).toEqual([
    { kind: "flow", id: "leer-correo", automation: true },
    { kind: "node", id: "conn:mail" },
  ]);
  // The chips go with the message as it was written (I-33): the bar is clean, the message shows them.
  expect(sent.chips).toEqual([
    {
      ref: { kind: "flow", id: "leer-correo", automation: true },
      title: "Automatización: Leer correo",
    },
    { ref: { kind: "node", id: "conn:mail" }, title: "Nodo: Correo" },
  ]);
  await expect(win.locator(".turn-answer")).toHaveCount(1);
  await expect(chips).toHaveCount(0);
  const sentChips = win.locator(".turn-pointed .chat-chip");
  await expect(sentChips).toHaveText(["Automatización: Leer correo", "Nodo: Correo"]);
  await page.screenshot({ path: `${SHOTS}/boni-pointed-sent.png` });
  // Opened again from the list, the conversation shows each message with what was pointed at in it.
  await win.getByRole("button", { name: "Ampliar" }).click();
  await page.locator(".chat-item-open", { hasText: "Lo del mapa" }).click();
  await expect(page.locator(".turn-pointed .chat-chip")).toHaveText([
    "Automatización: Leer correo",
    "Nodo: Correo",
  ]);
  // A paragraph of a note: by its row, its words' key and which of the same it is.
  await page
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name: "Libros", exact: true })
    .click();
  await page
    .locator(".db-table")
    .getByRole("button", { name: "Título: Rayuela", exact: true })
    .click();
  await expect(page.locator(".row-doc .doc-title")).toHaveValue("Rayuela");
  const para = page.locator('.row-doc [data-boni-title^="Párrafo: Propuesta del correo"]');
  await expect(para).toHaveCount(1);
  await page.keyboard.press("Control+Shift+e");
  await para.click();
  await expect(chips).toHaveText(["Párrafo: Propuesta del correo: revisar el presupuesto."]);
  await box.fill("¿y este párrafo?");
  await box.press("Enter");
  expect((await turnWith(page, "¿y este párrafo?")).screen.pointed).toEqual([
    { kind: "part", id: "r1", part: expect.stringMatching(/^[0-9a-f]{8}$/), n: 0 },
  ]);
  // Nothing pointed at: the open collection with its view, and the rows on screen, go with the message.
  await page.keyboard.press("Escape");
  await page
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name: "Libros", exact: true })
    .click();
  await expect(page.locator(".db-table tbody tr[data-row]")).toHaveCount(3);
  await page.keyboard.press("Control+e");
  // The turn before must have ended: Enter while one runs sends nothing (Chat's send), and under a full suite's
  // load its answer can come after the clicks above (task 85, part five).
  await expect(win.getByRole("button", { name: "Enviar" })).toBeVisible();
  await box.fill("¿qué estoy viendo?");
  await box.press("Enter");
  const seen = (await turnWith(page, "¿qué estoy viendo?")).screen;
  expect(seen.pointed).toBeUndefined();
  // No view chosen: the collection goes by its id, and the server reads its first view with its filters
  // (apps/server/src/screen.test.ts); a chosen one goes by its id.
  expect(seen.open).toEqual({ kind: "collection", id: expect.any(String) });
  expect(seen.visible).toEqual(
    expect.arrayContaining([
      { kind: "row", id: "r1" },
      { kind: "row", id: "r2" },
    ]),
  );
});

test("«ábreme Libros» (F9, task 85): Boni opens it on the screen, lit, once; the conversation goes on in the window", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { agent: { "POST api/agent/turn": [OPEN_REPLY] } });
  await ask(page, "ábreme Libros");
  // The collection on the screen, lit for a moment, and the conversation over it in the window.
  await expect(page.locator(".topbar")).toContainText("Libros");
  await expect(page.locator(".main .boni-lit")).toHaveCount(1);
  const win = page.getByRole("dialog", { name: "Boni" });
  await expect(win.locator(".reply-opened")).toHaveText("Abierto: Libros");
  await page.screenshot({ path: `${SHOTS}/boni-open.png` });
  // Read again, the conversation says what it opened and opens nothing.
  await win.getByRole("button", { name: "Ampliar" }).click();
  await expect(page.locator(".content .reply-opened")).toHaveText("Abierto: Libros");
  await expect(page.locator(".content .chat-layout")).toBeVisible();
});

test("«enséñame los leídos» (F9, §4.7): Libros filtered by Boni, said in the turn; × takes it off, «Guardar en la vista» keeps it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    agent: { "POST api/agent/turn": [FILTER_REPLY, FILTER_REPLY] },
  });
  await ask(page, "enséñame los leídos");
  const rows = page.locator(".main tbody tr[data-boni-ref]");
  const bar = page.locator(".main .boni-filter");
  // Temporary, never in the view (a screen act touches no data): the bar says it, with the view's own words.
  await expect(bar).toContainText("Filtrado por Boni");
  await expect(bar).toContainText("Leído");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Ficciones");
  const win = page.getByRole("dialog", { name: "Boni" });
  await expect(win.locator(".reply-opened")).toContainText("Libros");
  const kept = (await requests(page, "PUT api/")).filter((r) => !r.includes("data/language"));
  expect(kept).toEqual([]);
  // The window closed (Esc), the bar under it is his.
  await page.keyboard.press("Escape");
  await expect(win).toHaveCount(0);
  await bar.getByRole("button", { name: "Quitar el filtro de Boni" }).click();
  await expect(bar).toHaveCount(0);
  await expect(rows).toHaveCount(3);
  // Kept: his own action puts it into the view, and the bar goes.
  await ask(page, "enséñame los leídos");
  await expect(bar).toBeVisible();
  await page.keyboard.press("Escape");
  await bar.getByRole("button", { name: "Guardar en la vista" }).click();
  await expect(bar).toHaveCount(0);
  await expect(rows).toHaveCount(1);
});

test("«ábreme Libros, lo pendiente» (F9, §4.7): the row lit for a moment, never in the way of a click, «Ver» lights it again", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { agent: { "POST api/agent/turn": [LIGHT_REPLY] } });
  await ask(page, "ábreme Libros, lo pendiente");
  const lit = page.locator(".main [data-boni-lit]");
  await expect(lit).toHaveCount(1);
  await expect(lit).toContainText("Pedro Páramo");
  // What it names is lit, not the whole area.
  await expect(page.locator(".main .boni-lit")).toHaveCount(0);
  // A light, not a layer: the row under it takes the click (Playwright refuses one another element would catch).
  await lit.locator("td").nth(1).click({ timeout: 1000 });
  // It goes on its own.
  await expect(lit).toHaveCount(0, { timeout: 8000 });
  const win = page.getByRole("dialog", { name: "Boni" });
  await expect(win.locator(".reply-opened").last()).toContainText("Pedro Páramo");
  await win.getByRole("button", { name: "Ver", exact: true }).click();
  await expect(lit).toHaveCount(1);
});

test("«¿por qué paró el flujo de ayer?» (F9 with F8, §4.7): a run of before over the map, its automation in the centre and folded, with what was said of it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/turn": [RUN_STOPPED_REPLY],
      "GET api/agent/runs/:id": [RUN_STOPPED],
      "GET api/agent/map": [MAP],
    },
  });
  await ask(page, "¿por qué paró el flujo de ayer?");
  await expect(page.locator(".mp-run-chip")).toContainText("Ejecución");
  const centre = page.locator(".mp-stage .mp-card.centre");
  await expect(centre).toContainText("Leer correo");
  await expect(centre).toHaveClass(/way/);
  await expect(page.locator(".mp-stage .mp-step")).toHaveCount(0);
  const win = page.getByRole("dialog", { name: "Boni" });
  await expect(win.locator(".reply-opened")).toContainText("en el mapa");
});

test("what Boni opened is not opened again when its run goes on: a confirmation repeats its replies, never its opening (F9)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/turn": [OPEN_THEN_CONFIRM],
      "POST api/agent/confirm": [OPEN_CONFIRMED],
    },
  });
  await ask(page, "ábreme Libros y borra el primero");
  await expect(page.locator(".topbar")).toContainText("Libros");
  // The owner goes elsewhere before confirming; confirmed, the screen stays where he is.
  await page.locator(".sidebar").getByRole("button", { name: "Gastos" }).first().click();
  await expect(page.locator(".topbar")).toContainText("Gastos");
  const win = page.getByRole("dialog", { name: "Boni" });
  const accept = win.locator(".confirm-card").getByRole("button", { name: /^Sí,/ });
  await expect(accept).toBeEnabled();
  await accept.click();
  await expect(win.locator(".turn-answer").last()).toContainText("Hecho.");
  await expect(page.locator(".topbar")).toContainText("Gastos");
});

/** Libros open, and Boni asked from its window over it. */
async function askOver(page: Page, text: string) {
  const win = page.getByRole("dialog", { name: "Boni" });
  if (!(await win.isVisible())) await page.keyboard.press("Control+e");
  const box = win.getByRole("textbox", { name: "Escribe a Boni…" });
  await box.fill(text);
  await box.press("Enter");
  return win;
}
const openLibros = async (page: Page) => {
  await page.locator(".sidebar").getByRole("button", { name: "Libros" }).first().click();
  await expect(page.locator(".main tbody tr[data-boni-ref]").first()).toBeVisible();
};

test("I-46 · what a turn wrote lights by itself where it is on the screen, opens nothing, and goes on its own (task 104)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/turn": [
        // With a page that is not open: nothing goes to it.
        wroteTurn("r44", "row:r3", "block:otra/b1"),
        // A server from before says only that something changed.
        { ...wroteTurn("r45"), touched: undefined },
      ],
    },
  });
  await openLibros(page);
  const lit = page.locator(".main [data-boni-lit]");
  const win = await askOver(page, "pon Pedro Páramo como leído");
  await expect(lit).toHaveCount(1);
  await expect(lit).toContainText("Pedro Páramo");
  await page.screenshot({ path: `${SHOTS}/boni-wrote.png` });
  await expect(win.locator(".turn-answer")).toContainText("Hecho.");
  // The plan lit nothing, so the turn does not say that it did, and what is open is what was.
  await expect(win.locator(".reply-opened")).toHaveCount(0);
  await expect(page.locator(".topbar")).toContainText("Libros");
  // Nor does it take the focus from where he writes.
  await expect(win.getByRole("textbox", { name: "Escribe a Boni…" })).toBeFocused();
  await expect(lit).toHaveCount(0, { timeout: 8000 });
  await askOver(page, "y otra vez");
  await expect(win.locator(".turn-answer")).toHaveCount(2);
  await expect(lit).toHaveCount(0);
});

test("I-46 · a run that goes on after a «Sí» lights only what it wrote since (task 104)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/turn": [WROTE_THEN_CONFIRM],
      // The server names what it wrote since; its plan lights another thing.
      "POST api/agent/confirm": [LIT_AND_WROTE],
    },
  });
  await openLibros(page);
  const lit = page.locator(".main [data-boni-lit]");
  const win = await askOver(page, "apúntalo y avisa");
  await expect(lit).toHaveCount(1);
  await expect(lit).toContainText("Pedro Páramo");
  const accept = win.locator(".confirm-card").getByRole("button", { name: /^Sí,/ });
  await expect(accept).toBeEnabled();
  await accept.click();
  // Together, and nothing of before.
  await expect(page.locator('.main tr[data-row="r1"]')).toHaveAttribute("data-boni-lit", "");
  await expect(page.locator('.main tr[data-row="r2"]')).toHaveAttribute("data-boni-lit", "");
  await expect(lit).toHaveCount(2);
});

test("I-46 · the page moves to what a turn wrote only when none of it is in view (task 104)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  await openApp(page, "/?still", {
    books: 40,
    agent: {
      "POST api/agent/turn": [
        wroteTurn("r46", "row:b43", "row:b5"),
        wroteTurn("r52", "row:b43"),
        wroteTurn("r47", "row:b43"),
        // What the plan lights, the first of it out of view.
        litTurn("r54", "row:r1", "row:b43"),
      ],
      turnMs: 800,
    },
  });
  await openLibros(page);
  const far = page.locator('.main tr[data-row="b43"]');
  await expect(far).not.toBeInViewport();
  // One of the two is in view: both are lit and the page stays.
  const win = await askOver(page, "cambia los dos");
  await expect(page.locator('.main tr[data-row="b5"]')).toHaveAttribute("data-boni-lit", "");
  await expect(far).toHaveAttribute("data-boni-lit", "");
  await expect(far).not.toHaveAttribute("data-boni-lit", "", { timeout: 8000 });
  await expect(far).not.toBeInViewport();
  // Only the far one, as he writes in the page: nothing moves under him.
  await askOver(page, "cambia el último");
  await page.locator(".main .db").getByRole("button", { name: "Buscar" }).click();
  await expect(page.locator(".main .db").getByRole("textbox", { name: "Buscar" })).toBeFocused();
  await expect(far).toHaveAttribute("data-boni-lit", "");
  await expect(far).not.toHaveAttribute("data-boni-lit", "", { timeout: 8000 });
  await expect(far).not.toBeInViewport();
  // And with his hands off it: it is brought.
  await askOver(page, "otra vez");
  await expect(win.locator(".turn-answer")).toHaveCount(3);
  await expect(far).toBeInViewport();
  // What the plan lights is not left for the first of it either, when he already sees another.
  const first = page.locator('.main tr[data-row="r1"]');
  await expect(first).not.toBeInViewport();
  await askOver(page, "señálalos");
  await expect(first).toHaveAttribute("data-boni-lit", "");
  await expect(first).not.toHaveAttribute("data-boni-lit", "", { timeout: 8000 });
  await expect(far).toBeInViewport();
});

test("I-46 · what the plan lights does not move the page under what he is writing either: it is brought once he stops (task 258)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  await openApp(page, "/?still", {
    books: 40,
    turnMs: 800,
    agent: { "POST api/agent/turn": [litTurn("r55", "row:b43"), litTurn("r56", "row:b43")] },
  });
  await openLibros(page);
  const far = page.locator('.main tr[data-row="b43"]');
  const find = page.locator(".main .db").getByRole("textbox", { name: "Buscar" });
  await askOver(page, "señálalo");
  await page.locator(".main .db").getByRole("button", { name: "Buscar" }).click();
  await expect(find).toBeFocused();
  await expect(far).toHaveAttribute("data-boni-lit", "");
  await expect(far).not.toHaveAttribute("data-boni-lit", "", { timeout: 8000 });
  await expect(far).not.toBeInViewport();
  // He stops while it is still lit: then it comes.
  await askOver(page, "otra vez");
  await page.locator(".main .db").getByRole("button", { name: "Buscar" }).click();
  await expect(far).toHaveAttribute("data-boni-lit", "");
  await expect(far).not.toBeInViewport();
  await find.blur();
  await expect(far).toBeInViewport();
});

test("I-46 · a record the turn made is lit once the open table brings it; one deleted elsewhere meanwhile lights nothing (task 104)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    changes: true,
    turnMs: 1500,
    agent: {
      "POST api/agent/turn": [wroteTurn("r48", "row:r2", "row:n1"), wroteTurn("r49", "row:r2")],
    },
  });
  await openLibros(page);
  await askOver(page, "apunta El Aleph");
  // What the turn does on the server while the app waits, behind its back.
  const made = await elsewhere(page, "POST", "api/data/types/t_libro/rows", {
    values: { f_titulo: "El Aleph" },
  });
  expect(made.body.row.id).toBe("n1");
  await elsewhere(page, "DELETE", "api/data/rows/r2");
  const row = page.locator('.main tr[data-row="n1"]');
  await expect(row).toHaveAttribute("data-boni-lit", "");
  await expect(row).toContainText("El Aleph");
  await expect(page.locator('.main tr[data-row="r2"]')).toHaveCount(0);
  await expect(page.locator(".main [data-boni-lit]")).toHaveCount(0, { timeout: 8000 });
  const win = await askOver(page, "y Ficciones");
  await expect(win.locator(".turn-answer")).toHaveCount(2);
  await expect(page.locator(".main [data-boni-lit]")).toHaveCount(0);
});

test("I-46 · a turn the server refuses, or with no network, lights nothing and keeps the message (task 104)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { agent: { "POST api/agent/turn": [wroteTurn("r50")] } });
  await openLibros(page);
  for (const broken of [
    { on: "POST api/agent/turn", status: 400, error: "bad-request" },
    { on: "POST api/agent/turn" },
  ]) {
    await fault(page, broken);
    const win = await askOver(page, "status" in broken ? "pon uno" : "pon otro");
    await expect(win.getByRole("button", { name: "Reintentar" }).last()).toBeVisible();
    await expect(win).toContainText("status" in broken ? "pon uno" : "pon otro");
    await expect(page.locator("[data-boni-lit]")).toHaveCount(0);
    await expect(page.locator(".topbar")).toContainText("Libros");
  }
});

test("I-46 A-57 · in English: what the turn wrote and the control it names are lit, whatever their words", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    language: "en",
    agent: { "POST api/agent/turn": [wroteTurn("r51", "row:r3"), PRESS_REPLY] },
  });
  await openLibros(page);
  await page.keyboard.press("Control+e");
  const box = page.getByRole("textbox", { name: "Write to Boni…" });
  await box.fill("mark it as read");
  await box.press("Enter");
  await expect(page.locator('.main tr[data-row="r3"]')).toHaveAttribute("data-boni-lit", "");
  await box.fill("press New");
  await box.press("Enter");
  const button = page.locator('.main button[data-boni-action="entities.create"]');
  await expect(button).toHaveText("New");
  await expect(button).toHaveAttribute("data-boni-lit", "");
  await expect(page.locator(".reply-opened").last()).toContainText("Lit: ");
});

test("I-46 A-57 · on the phone the conversation is the screen: no control is in view, nothing is lit, and it answers as always", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page, "/?still", {
    changes: true,
    agent: { "POST api/agent/turn": [wroteTurn("r53", "row:r3")] },
  });
  await askOnPhone(page, "pon Pedro Páramo como leído");
  await expect(page.locator(".turn-answer")).toContainText("Hecho.");
  await expect(page.locator("[data-boni-lit]")).toHaveCount(0);
  const [sent] = await requests(page, "POST api/agent/turn ");
  expect(JSON.parse(sent?.split(" ").slice(2).join(" ") ?? "{}").screen.controls).toEqual([]);
});

test("A-57 · a control that is gone when the answer comes is named and lights nothing; «Ver» lights it once it is back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    turnMs: 1000,
    agent: { "POST api/agent/turn": [PRESS_REPLY] },
  });
  await openLibros(page);
  const win = await askOver(page, "pulsa Nuevo");
  // He goes to a page with no «Nuevo» while Boni thinks.
  await page.locator(".sidebar").getByRole("button", { name: "Gastos" }).first().click();
  await expect(win.locator(".reply-opened")).toContainText("Resaltado: Nuevo");
  await expect(page.locator("[data-boni-lit]")).toHaveCount(0);
  await expect(page.locator(".topbar")).toContainText("Gastos");
  await openLibros(page);
  await win.getByRole("button", { name: "Ver", exact: true }).click();
  await expect(page.locator('.main button[data-boni-action="entities.create"]')).toHaveAttribute(
    "data-boni-lit",
    "",
  );
});

test("A-57 · «pulsa Nuevo»: the message says which controls are in view, by reference; the one Boni names is lit, never pressed (task 167)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { agent: { "POST api/agent/turn": [PRESS_REPLY] } });
  await openLibros(page);
  const win = await askOver(page, "pulsa Nuevo");
  const nuevo = page.locator('.main button[data-boni-action="entities.create"]');
  await expect(nuevo).toHaveAttribute("data-boni-lit", "");
  await expect(nuevo).toHaveText("Nuevo");
  await expect(page.locator("[data-boni-lit]")).toHaveCount(1);
  await page.screenshot({ path: `${SHOTS}/boni-control.png` });
  await expect(win.locator(".reply-opened").last()).toContainText("Nuevo");
  await expect(win).toContainText("¿Qué título le pongo?");
  // Nothing was pressed: no record was asked for.
  expect(await requests(page, "POST api/data")).toEqual([]);
  const [sent] = await requests(page, "POST api/agent/turn ");
  const { screen } = JSON.parse(sent?.split(" ").slice(2).join(" ") ?? "{}") as {
    screen: { controls: { action: string }[] };
  };
  // The page's before the sidebar's; only which action, never what a button says.
  const actions = screen.controls.map((c) => c.action);
  expect(actions).toEqual(expect.arrayContaining(["screen.filter", "entities.create"]));
  expect(actions.indexOf("entities.create")).toBeLessThan(actions.indexOf("pages.create"));
  expect(JSON.stringify(screen.controls)).not.toContain("Nuev");
});

test("a reply is painted by the code, and what came from outside is only text", async ({
  page,
}) => {
  const outside: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("evil.example") || r.url().endsWith("/x")) outside.push(r.url());
  });
  await openApp(page, "/?still", {
    agent: { "POST api/agent/turn": [TEXT_REPLY], "GET api/agent/proposals": [PROPOSALS] },
    mail: true,
  });
  await ask(page, "resume el último correo");
  const answer = page.locator(".turn-answer").first();
  await expect(answer).toContainText("Resumen del correo:");
  // The e-mail's HTML is shown as the text it is: no script ran, no image, no link, nothing loaded.
  await expect(answer.locator(".val-ext")).toContainText("<script>window.__pwned = 1</script>");
  await expect(answer.locator(".val-ext")).toContainText("![x](https://evil.example/p.png?q=1)");
  // A list of outside values carries the mark once, on the block, in sections by kind (decided 2026-11-02).
  const list = answer.locator(".reply-list.reply-ext");
  await expect(list).toContainText("Una tienda anuncia rebajas");
  await expect(list.locator(".val-ext")).toHaveCount(0);
  await expect(list.locator(".reply-group")).toHaveText([
    "Te piden algo · 1",
    "Avisos y publicidad · 1",
  ]);
  expect(
    await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned),
  ).toBeUndefined();
  await expect(page.locator(".chat img, .chat a, .chat script")).toHaveCount(0);
  expect(outside).toEqual([]);
  await expect(answer.locator(".reply-figure")).toContainText("42,5");
  // The proposal it made waits in the inbox, and the sidebar counts it.
  await expect(answer.getByRole("button", { name: "1 propuesta en la bandeja" })).toBeVisible();
  await expect(
    page.locator(".nav-row", { hasText: "Conversación" }).locator(".nav-count"),
  ).toHaveText("2");
  const sent = await requests(page, "POST api/agent/turn ");
  expect(JSON.parse(sent[0]?.split(" ").slice(2).join(" ") ?? "{}")).toMatchObject({
    text: "resume el último correo",
  });
  await page.screenshot({ path: `${SHOTS}/agent-reply.png` });
  // Last, since it leaves the conversation: a line with its mail's id and type (the code's) opens the mail in the
  // side panel; one whose id came from outside is only text; «Agrandar» takes the mail to its page.
  await expect(list.getByRole("button", { name: "Abrir" })).toHaveCount(1);
  // The text itself is not a button: only the small ↗ after it, and «Proponer tarea» for a mail (task 30).
  await expect(list.locator("li").first().locator("button")).toHaveCount(2);
  await list.getByRole("button", { name: "Abrir" }).click();
  const panel = page.locator(".side-panel");
  await expect(panel.locator(".mail-subject")).toBeVisible();
  await panel.getByRole("button", { name: "Agrandar" }).click();
  await expect(page.locator(".side-panel")).toHaveCount(0);
  await expect(page.locator(".mail-subject")).toBeVisible();
});

test("a mail of a reply opens in a window of its own in the desktop app, and proposes its tasks to the inbox (task 30)", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/turn": [TEXT_REPLY],
      "GET api/agent/proposals": [PROPOSALS],
      "POST api/mail/propose": [
        { proposals: 2 },
        { proposals: 0, already: 2 },
        { proposals: 1 },
        { proposals: 0, already: 0, decided: 0, asks: 1 },
      ],
    },
    mail: true,
    peek: true,
  });
  await ask(page, "resume el último correo");
  const list = page.locator(".turn-answer").first().locator(".reply-list.reply-ext");
  await list.getByRole("button", { name: "Abrir" }).click();
  await expect.poll(async () => (await recorded(page)).calls).toContain("openPeek note:m1");
  await expect(page.locator(".side-panel")).toHaveCount(0);
  // «Proponer tarea»: the mail read now by its plan; what went to the inbox is said, and nothing too.
  await list.getByRole("button", { name: "Proponer tarea" }).click();
  await expect(page.locator(".toast")).toContainText("2 propuestas en la Bandeja");
  expect(await requests(page, "POST api/mail/propose ")).toEqual([
    'POST api/mail/propose {"id":"m1"}',
  ]);
  // Already waiting in the inbox: the toast says so and offers to read it again (task 54), which asks again.
  await list.getByRole("button", { name: "Proponer tarea" }).click();
  await expect(page.locator(".toast")).toContainText("En la Bandeja");
  await page.locator(".toast").getByRole("button", { name: "Otra vez" }).click();
  await expect(page.locator(".toast")).toContainText("Propuesta en la Bandeja");
  expect(await requests(page, "POST api/mail/propose ")).toEqual([
    'POST api/mail/propose {"id":"m1"}',
    'POST api/mail/propose {"id":"m1"}',
    'POST api/mail/propose {"id":"m1","again":true}',
  ]);
  // A doubt about where it goes is a question of the inbox: never said as nothing found (task 253).
  await list.getByRole("button", { name: "Proponer tarea" }).click();
  await expect(page.locator(".toast")).toContainText("Una pregunta en la Bandeja");
});

test("a turn in the owner's words: each step says what it does, on what and what it found; numbers to compare are a chart", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    turnMs: 1500,
    agent: {
      "POST api/agent/turn": [CHART_REPLY],
      "GET api/agent/live/:id": [
        { events: LIVE_STEPS, done: false },
        { events: [], done: false },
      ],
    },
  });
  await ask(page, "¿cuántas tareas tengo por prioridad?");
  // While it runs: each step by the names the owner gave things, and what it found once done.
  const going = page.locator(".turn-steps:not(.folded)");
  await expect(going).toContainText("Mirando tus colecciones");
  await expect(going.locator("li").nth(1)).toHaveText("Contando en Tareas · Prioridad: Alta · 3");
  await expect(going.locator("li").nth(2)).toHaveText(
    "Buscando «azulejos» en Tareas · 1 resultado",
  );
  // A checkbox's value in words, not as the code writes it.
  await expect(going.locator("li").nth(3)).toHaveText("Contando en Tareas · Hecha: no · 6");
  // Its answer: a sentence first, then a bar for each number, with its label and its value.
  const answer = page.locator(".turn-answer").first();
  await expect(answer.locator(".reply-text")).toHaveText(
    "Tienes 6 tareas sin hacer; la mayoría, de prioridad alta.",
  );
  await expect(answer.locator(".reply-caption")).toHaveText("Tareas por prioridad");
  await expect(answer.locator(".reply-bars li")).toHaveText(["Alta3", "Media2", "Baja1"]);
  // It only counted: no «Deshacer lo que hizo».
  await expect(answer.getByRole("button", { name: "Deshacer lo que hizo" })).toHaveCount(0);
  // The steps fold once it answered, and keep what each found.
  await answer.getByRole("button", { name: "Pasos (4)" }).click();
  await expect(answer.locator(".turn-steps li").nth(1)).toHaveText(
    "Contando en Tareas · Prioridad: Alta · 3",
  );
  await page.screenshot({ path: `${SHOTS}/agent-words-chart.png` });
});

test("D-176 · the answer is seen as it is written, as plain text under its steps, and the whole one takes its place", async ({
  page,
}) => {
  const step = (id: string, state: string) => ({
    type: "step",
    id,
    op: "call",
    what: "Consultar",
    state,
    words: { tool: "entities.query", args: { type: "Tareas" } },
  });
  const looked = [
    { type: "start", run: "r-chart" },
    { type: "planning" },
    step("c1", "start"),
    step("c1", "done"),
  ];
  await openApp(page, "/?still", {
    turnMs: 4000,
    agent: {
      "POST api/agent/turn": [CHART_REPLY],
      "GET api/agent/live/:id": [
        { events: [...looked, { type: "planning" }], done: false },
        // A few looks with nothing new: it is still thinking.
        ...Array.from({ length: 4 }, () => ({ events: [], done: false })),
        { events: [], done: false, text: "Tienes **seis** <b>tareas</b>" },
      ],
    },
  });
  await ask(page, "¿cuántas tareas tengo por prioridad?");
  const going = page.locator(".turn-live");
  // It thinks again over what it saw: said after the steps, not before them.
  await expect(going.locator(".turn-steps li").nth(1)).toHaveText("Pensando…");
  await expect(going.locator(".reply-text")).toHaveText("Tienes **seis** <b>tareas</b>");
  await expect(going.locator(".turn-steps li")).toHaveCount(1);
  await expect(page.locator(".turn-answer .reply-text").first()).toHaveText(
    "Tienes 6 tareas sin hacer; la mayoría, de prioridad alta.",
  );
  await expect(going).toHaveCount(0);
});

test("D-176 · on the phone, in English: the answer half written fits, and goes with the turn when it fails or the network does", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const half = { events: [], done: false, text: `You have six ${"very ".repeat(60)}urgent tasks` };
  await openApp(page, "/?still", {
    language: "en",
    turnMs: 2500,
    agent: {
      "POST api/agent/turn": [{ __status: 500, error: "server-error" }, CHART_REPLY],
      "GET api/agent/live/:id": [
        { events: [{ type: "start", run: "r-chart" }], done: false },
        half,
      ],
    },
  });
  await page.locator(".m-tabs").getByRole("button", { name: /^Boni/ }).click();
  const box = page.getByRole("textbox", { name: "Write to Boni…" });
  await box.fill("what do I have?");
  await box.press("Enter");
  const words = page.locator(".turn-live .reply-text");
  await expect(words).toContainText("urgent tasks");
  expect(await words.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  // It failed: what was half said is no answer, and he can ask again with his words as they were.
  await expect(page.locator(".turn-live")).toHaveCount(0);
  await expect(page.getByText("urgent tasks")).toHaveCount(0);
  const again = page.getByRole("button", { name: "Try again" });
  await expect(again).toBeVisible();
  await page.evaluate(() => Object.assign(window, { __offline: true }));
  await again.click();
  await expect(page.locator(".turn-live")).toHaveCount(0);
  await expect(page.getByText("urgent tasks")).toHaveCount(0);
  await expect(again).toBeVisible();
});

/** A page chat's answer drawn as a chart of two years, its label a number (AU-222). */
const YEARS_REPLY = () => {
  const own = (value: unknown) => ({ t: "v", value, integrity: "own" });
  const list = (values: number[]) => ({ t: "list", integrity: "own", items: values.map(own) });
  const data = {
    caption: own("Gasto por año"),
    labels: list([2024, 2025]),
    values: list([12000, 9000.5]),
  };
  return { ...CHART_REPLY, replies: [{ component: "chart", data }] };
};
test("AU-222 · a chart whose label is a number writes the year as it is and its amounts as amounts", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: { "POST api/agent/turn": [YEARS_REPLY()] } });
  await ask(page, "¿cuánto gasté cada año?");
  await expect(page.locator(".turn-answer .reply-bars li")).toHaveText([
    "202412.000",
    "20259.000,5",
  ]);
});
test("AU-222 · the same on the phone and in English: the amounts as English writes them, the bars within the screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page, "/?still", {
    agent: { "POST api/agent/turn": [YEARS_REPLY()] },
    language: "en",
  });
  await page.locator(".m-tabs").getByRole("button", { name: /^Boni/ }).click();
  const box = page.getByRole("textbox", { name: "Write to Boni…" });
  await box.fill("how much did I spend each year?");
  await box.press("Enter");
  const bars = page.locator(".turn-answer .reply-bars li");
  await expect(bars).toHaveText(["202412,000", "20259,000.5"]);
  const at = await bars.first().boundingBox();
  expect(at?.x ?? -1).toBeGreaterThanOrEqual(0);
  expect((at?.x ?? 0) + (at?.width ?? 999)).toBeLessThanOrEqual(390);
});

test("a slow look at a turn still going never shows its steps twice", async ({ page }) => {
  // The turn answers while a look is on its way: the last look starts after it, from where it ended.
  await openApp(page, "/?still", {
    turnMs: 500,
    live: { events: LIVE_STEPS, ms: 300 },
    agent: { "POST api/agent/turn": [CHART_REPLY] },
  });
  await ask(page, "¿cuántas tareas tengo por prioridad?");
  const answer = page.locator(".turn-answer").first();
  await answer.getByRole("button", { name: "Pasos (4)" }).click();
  await expect(answer.locator(".turn-steps li")).toHaveCount(4);
});

test("a confirmation shows the real values with their origin and warnings; its button changes side", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/turn": [confirmTurn("c1"), confirmTurn("c2")],
      "POST api/agent/confirm": [DONE],
      "POST api/agent/decline": [{ ...DONE, status: "stopped", replies: [], error: "declined" }],
    },
  });
  await ask(page, "escribe a Ana: factura");
  const card = page.locator(".confirm-card").first();
  await expect(card.getByRole("heading")).toHaveText("¿Enviar correo?");
  await expect(card).toContainText("Para");
  // The hidden characters are made visible and named; the international domain is shown for what it is.
  await expect(card).toContainText(`pago⟦U+202E⟧gnp.exe y⟦U+200B⟧más`);
  await expect(card).not.toContainText(`pago${RTL}`);
  await expect(card).toContainText("Mezcla alfabetos");
  await expect(card).toContainText("Dominio internacional: en realidad es xn--exmple-qta.com");
  await expect(card).toContainText("cambian la dirección del texto");
  await expect(card).toContainText("Viene de fuera · un correo");
  await page.screenshot({ path: `${SHOTS}/agent-confirm.png` });
  // Not accepted out of habit: the button waits a moment, then the confirmation goes once.
  const accept = card.getByRole("button", { name: "Sí, enviar correo" });
  await expect(accept).toBeDisabled();
  await expect(accept).toBeEnabled();
  const firstOrder = await card.locator(".confirm-actions button").allTextContents();
  await accept.click();
  await expect(page.locator(".turn-answer").first()).toContainText("Hecho.");
  // Its live id is the device's own (docs/conversacion.md 3.5): any, once.
  expect((await requests(page, "POST api/agent/confirm ")).map(withoutLive)).toEqual([
    'POST api/agent/confirm {"run":"run-c1","confirmation":"c1"}',
  ]);
  // The next confirmation puts its accept button on the other side.
  await ask(page, "y otro");
  const second = page.locator(".confirm-card").last();
  await expect(second).toBeVisible();
  const secondOrder = await second.locator(".confirm-actions button").allTextContents();
  expect(secondOrder).toEqual([...firstOrder].reverse());
  await second.getByRole("button", { name: "No", exact: true }).click();
  await expect(page.locator(".turn-error").last()).toHaveText("Cancelado.");
});

test("A-62 · a confirmation asked again says why: its minutes passed, what it shows changed, or this device may not; each one waits for its own «Sí»", async ({
  page,
}) => {
  const again = (id: string, error: string) => ({ ...confirmTurn(id), run: "run-c1", error });
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/turn": [confirmTurn("c1")],
      "POST api/agent/confirm": [
        again("c2", "card-expired"),
        again("c3", "changed"),
        again("c3", "confirm-on-a-personal-device"),
        { ...DONE, status: "stopped", replies: [], error: "card-stale" },
      ],
    },
  });
  await ask(page, "escribe a Ana: factura");
  await page.setViewportSize({ width: 390, height: 844 });
  const card = page.locator(".confirm-card");
  await expect(card.getByRole("status")).toHaveCount(0);
  const yes = card.getByRole("button", { name: "Sí, enviar correo" });
  await yes.click();
  await expect(card.getByRole("status")).toHaveText(
    "Esta confirmación había caducado. Revísala y responde otra vez.",
  );
  await expect(card.locator(".ask-state")).toHaveCount(0);
  await yes.click();
  await expect(card.locator(".ask-state")).toHaveText("Modificada");
  await expect(card.getByRole("status")).toHaveCount(0);
  await yes.click();
  await expect(card.getByRole("status")).toHaveText("Solo desde un dispositivo personal.");
  await page.screenshot({ path: `${SHOTS}/agent-confirm-again.png` });
  await yes.click();
  await expect(card).toHaveCount(0);
  await expect(page.locator(".turn-error")).toHaveText(
    "Lo que iba a tocar ha cambiado o ya no está, así que no lo ha hecho. Pídeselo otra vez.",
  );
  expect((await requests(page, "POST api/agent/confirm ")).map(withoutLive)).toEqual(
    ["c1", "c2", "c3", "c3"].map(
      (id) => `POST api/agent/confirm {"run":"run-c1","confirmation":"${id}"}`,
    ),
  );
});

test("A-62 · in English, on the phone: a confirmation the network cut, or read again after a reload, still waits and says why", async ({
  page,
}) => {
  const talk = { id: "k_1", title: "Invoice", updated: Date.now(), pinned: false, model: null };
  const waits = { ...confirmTurn("c2"), run: "run-c1", error: "card-expired" };
  await openApp(page, "/?still", {
    language: "en",
    agent: {
      "GET api/agent/conversations": [{ conversations: [talk] }],
      "GET api/agent/conversations/k_1": [
        {
          conversation: talk,
          turns: [{ id: "u_1", at: Date.now(), request: "write to Ana", steps: [], ...waits }],
        },
      ],
      "POST api/agent/confirm": [
        { ...waits, error: "changed" },
        { ...DONE, status: "stopped", replies: [], error: "card-stale" },
      ],
    },
  });
  const open = async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole("button", { name: /^Conversation/ }).click();
    await page.getByRole("button", { name: "Invoice", exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
  };
  const card = page.locator(".confirm-card");
  const expired = "This confirmation had expired. Check it and answer again.";
  await open();
  await expect(card.getByRole("status")).toHaveText(expired);
  const yes = card.getByRole("button", { name: /^Yes,/ });
  // No network: nothing was answered, and the card is still there to say it again.
  await fault(page, { on: "POST api/agent/confirm" });
  await yes.click();
  await expect(page.locator(".turn-error").last()).not.toHaveText(expired);
  await expect(yes).toBeEnabled();
  await fault(page, null);
  // Wide before it loads again: a window opened narrow keeps its sidebar put away.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.reload();
  await open();
  await expect(card.getByRole("status")).toHaveText(expired);
  await yes.click();
  await expect(card.locator(".ask-state")).toHaveText("Modified");
  await yes.click();
  await expect(card).toHaveCount(0);
  await expect(page.locator(".turn-error")).toHaveText(
    "What it was going to touch has changed or is gone, so it didn't do it. Ask again.",
  );
});

test("a question: the options are buttons, the answer goes back once", async ({ page }) => {
  await openApp(page, "/?still", {
    agent: { "POST api/agent/turn": [ASK_TURN], "POST api/agent/answer": [DONE] },
  });
  await ask(page, "escribe a Ana");
  await expect(page.locator(".ask-prompt")).toHaveText("¿A cuál de los dos?");
  // Never a password field, and nothing saying so (no explanations in the app).
  await expect(page.locator(".ask input[type=password]")).toHaveCount(0);
  await expect(page.locator(".ask")).not.toContainText("contraseña");
  await page.screenshot({ path: `${SHOTS}/agent-ask.png` });
  // Options that are not rows of one collection: «Otra…», never «Nueva…».
  await expect(page.getByRole("button", { name: "Otra…" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Nueva…" })).toHaveCount(0);
  await page.locator(".ask-options .pill").nth(1).click();
  await expect(page.locator(".turn-answer")).toContainText("Hecho.");
  expect((await requests(page, "POST api/agent/answer ")).map(withoutLive)).toEqual([
    'POST api/agent/answer {"run":"r-ask","ask":"a1","choice":1}',
  ]);
});

test("a card's free way out (task 27, §3.4): «Otra…» ends the question and his words are the next turn; the question stays as text", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/turn": [BOOK_ASK, DONE],
      "POST api/agent/answer": [BOOK_IN_WORDS],
    },
  });
  await ask(page, "marca como leído el de Cortázar");
  await expect(page.locator(".ask-prompt")).toHaveText("¿Cuál de los dos?");
  await page.getByRole("button", { name: "Otra…" }).click();
  const words = page.getByRole("textbox", { name: "Otra…" });
  await expect(words).toBeFocused();
  await words.pressSequentially("ninguno, el de Borges que tengo en papel", { delay: 40 });
  await words.press("Enter");
  await expect(page.locator(".turn-request")).toHaveText([
    "marca como leído el de Cortázar",
    "ninguno, el de Borges que tengo en papel",
  ]);
  await expect(page.locator(".turn-answer").last()).toContainText("Hecho.");
  // The question, answered in his words, stays as text with no buttons and no error.
  await expect(page.locator(".ask")).toHaveCount(0);
  await expect(page.locator(".reply-asked").first()).toContainText("¿Cuál de los dos?");
  await expect(page.locator(".turn-error")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Enviar" })).toBeVisible();
  expect((await requests(page, "POST api/agent/answer ")).map(withoutLive)).toEqual([
    'POST api/agent/answer {"run":"r-libro","ask":"a-libro","words":"ninguno, el de Borges que tengo en papel"}',
  ]);
  const turns = await requests(page, "POST api/agent/turn ");
  expect(turns).toHaveLength(2);
  expect(turns[1]).toContain('"text":"ninguno, el de Borges que tengo en papel"');
});

test("«Otra…» refused (task 27, §3.4): an answer the server does not take leaves the question open, and his words are not sent on their own", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/turn": [BOOK_ASK, DONE],
      "POST api/agent/answer": [{ ...BOOK_ASK, error: "wrong-answer" }],
    },
  });
  await ask(page, "marca como leído el de Cortázar");
  await page.getByRole("button", { name: "Otra…" }).click();
  const words = page.getByRole("textbox", { name: "Otra…" });
  await words.pressSequentially("el de Borges", { delay: 40 });
  await words.press("Enter");
  await expect(page.getByRole("button", { name: "Enviar" })).toBeVisible();
  await expect(page.locator(".ask-prompt")).toHaveText("¿Cuál de los dos?");
  await expect(page.locator(".turn-request")).toHaveText(["marca como leído el de Cortázar"]);
  expect(await requests(page, "POST api/agent/turn ")).toHaveLength(1);
});

test("«Nueva…» on a choice among rows (task 27, §3.4): the row is made in that collection with what he typed, and is the answer", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: { "POST api/agent/turn": [BOOK_ASK], "POST api/agent/answer": [BOOK_NEW] },
  });
  await ask(page, "marca como leído el que acabo de terminar");
  await page.getByRole("button", { name: "Nueva…" }).click();
  const name = page.getByRole("textbox", { name: "Nueva…" });
  await expect(name).toHaveAttribute("placeholder", "Libros");
  await name.pressSequentially("Cien años de soledad", { delay: 40 });
  await name.press("Enter");
  await expect(page.locator(".turn-answer")).toContainText("Marcado como leído.");
  await expect(page.locator(".reply-asked")).toContainText("Cien años de soledad");
  const made = (await recorded(page)).requests.filter((r) =>
    r.startsWith("POST api/data/types/t_libro/rows"),
  );
  expect(made).toEqual([
    'POST api/data/types/t_libro/rows {"values":{"f_titulo":"Cien años de soledad"}}',
  ]);
  expect((await requests(page, "POST api/agent/answer ")).map(withoutLive)).toEqual([
    'POST api/agent/answer {"run":"r-libro","ask":"a-libro","record":"n1"}',
  ]);
});

/** A value as the server paints it, the owner's. */
const his = (value: unknown) => ({ t: "v", value, integrity: "user", sensitivity: "personal" });

test("every kind of question has its answer on the card (task 27, §3.4): several with boxes and «Ninguna», a number as he writes it, a day, yes or no", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/turn": [SEVERAL_ASK, NUMBER_ASK, DATE_ASK, YESNO_ASK],
      "POST api/agent/answer": [
        answered(
          "r-varios",
          "¿Cuáles has leído?",
          { t: "list", items: [his("Rayuela"), his("Pedro Páramo")] },
          "several",
        ),
        answered("r-num", "¿Cuántas páginas tiene?", his(1250.5), "number"),
        answered("r-dia", "¿Qué día lo terminaste?", his("2026-11-20"), "date"),
        answered("r-sino", "¿Lo marco como favorito?", his(false), "yesno"),
      ],
    },
  });
  await ask(page, "marca los que he leído");
  const card = page.locator(".ask");
  await expect(card.locator(".ask-prompt")).toHaveText("¿Cuáles has leído?");
  await expect(card.getByRole("checkbox")).toHaveCount(3);
  await expect(card.getByRole("button", { name: "Responder", exact: true })).toBeDisabled();
  await expect(card.getByRole("button", { name: "Otra…" })).toBeVisible();
  await card.getByRole("checkbox", { name: "Rayuela" }).check();
  await card.getByRole("checkbox", { name: "Pedro Páramo" }).check();
  // Something ticked, «Ninguna» is not an answer.
  await expect(card.getByRole("button", { name: "Ninguna" })).toBeDisabled();
  await page.screenshot({ path: `${SHOTS}/agent-ask-several.png` });
  await card.getByRole("button", { name: "Responder (2)" }).click();
  await expect(page.locator(".reply-asked").last()).toContainText("Rayuela, Pedro Páramo");

  await ask(page, "apunta las páginas");
  const number = page.getByRole("textbox", { name: "Número" });
  await number.pressSequentially("doce", { delay: 40 });
  await number.press("Enter");
  await expect(page.locator(".ask .turn-error")).toHaveText("Número no válido");
  await number.fill("");
  await number.pressSequentially("1.250,5", { delay: 40 });
  await number.press("Enter");
  await expect(page.locator(".reply-asked").last()).toContainText("1.250,5");

  await ask(page, "y el día que lo terminé");
  await page.getByLabel("Fecha").fill("2026-11-20");
  await page.locator(".ask").getByRole("button", { name: "Responder" }).click();
  await expect(page.locator(".turn-answer").last()).toContainText("Hecho.");

  await ask(page, "¿y favorito?");
  // Yes or no: two buttons, neither tinted, and no other way out.
  await expect(page.locator(".ask .pill")).toHaveText(["Sí", "No"]);
  await expect(page.locator(".ask").getByRole("button", { name: "Otra…" })).toHaveCount(0);
  await page.locator(".ask").getByRole("button", { name: "No", exact: true }).click();
  await expect(page.locator(".reply-asked").last()).toContainText("No");
  expect((await requests(page, "POST api/agent/answer ")).map(withoutLive)).toEqual([
    'POST api/agent/answer {"run":"r-varios","ask":"a-varios","choices":[0,2]}',
    'POST api/agent/answer {"run":"r-num","ask":"a-num","number":1250.5}',
    'POST api/agent/answer {"run":"r-dia","ask":"a-dia","date":"2026-11-20"}',
    'POST api/agent/answer {"run":"r-sino","ask":"a-sino","yes":false}',
  ]);
});

test("AU-222 · a question of a page chat's run is a card with only its own controls: its options or its number, never «Otra…», «Más…» or «Nueva…»", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/turn": [CHAT_CHOICE_ASK, CHAT_NUMBER_ASK],
      "POST api/agent/answer": [
        answered("r-chat-1", "¿Qué mes miro?", his("Noviembre"), "choice"),
        answered("r-chat-2", "¿Cuánto es el límite?", his(300), "number"),
      ],
    },
  });
  await ask(page, "¿cuánto llevo?");
  const card = page.locator(".ask");
  await expect(card.locator(".ask-prompt")).toHaveText("¿Qué mes miro?");
  await expect(card.locator(".ask-options .pill")).toHaveText(["Octubre", "Noviembre"]);
  for (const name of ["Otra…", "Más…", "Nueva…"])
    await expect(card.getByRole("button", { name })).toHaveCount(0);
  await card.getByRole("button", { name: "Noviembre" }).click();
  await expect(page.locator(".reply-asked").last()).toContainText("Noviembre");

  await ask(page, "avísame si me paso");
  await expect(page.locator(".ask").getByRole("button", { name: "Otra…" })).toHaveCount(0);
  const number = page.getByRole("textbox", { name: "Número" });
  await number.pressSequentially("trescientos", { delay: 40 });
  await number.press("Enter");
  await expect(page.locator(".ask .turn-error")).toHaveText("Número no válido");
  await number.fill("");
  await number.pressSequentially("300", { delay: 40 });
  await number.press("Enter");
  await expect(page.locator(".reply-asked").last()).toContainText("300");
  expect((await requests(page, "POST api/agent/answer ")).map(withoutLive)).toEqual([
    'POST api/agent/answer {"run":"r-chat-1","ask":"s_preguntar:0","choice":1}',
    'POST api/agent/answer {"run":"r-chat-2","ask":"s_preguntar:0","number":300}',
  ]);
});

test("a choice among a property's options (task 27, §3.4): «Más…» finds the others, «Nueva…» adds one to the property and it is the answer", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/turn": [STATE_ASK, STATE_ASK],
      "POST api/agent/answer": [
        answered("r-estado", "¿En qué estado está?", his("Leído"), "choice"),
        answered("r-estado", "¿En qué estado está?", his("Abandonado"), "choice"),
      ],
    },
  });
  await ask(page, "cambia el estado de Rayuela");
  const card = page.locator(".ask");
  await expect(card.locator(".ask-options .pill").first()).toHaveText("Pendiente");
  await card.getByRole("button", { name: "Más…" }).click();
  const find = card.getByRole("textbox", { name: "Más…" });
  await find.pressSequentially("leid", { delay: 40 });
  await card.locator(".ask-found").getByRole("button", { name: "Leído" }).click();
  await expect(page.locator(".reply-asked").last()).toContainText("Leído");

  await ask(page, "y el de Ficciones");
  await page.locator(".ask").getByRole("button", { name: "Nueva…" }).click();
  const name = page.locator(".ask").getByRole("textbox", { name: "Nueva…" });
  await expect(name).toHaveAttribute("placeholder", "Estado");
  await name.pressSequentially("Abandonado", { delay: 40 });
  await name.press("Enter");
  await expect(page.locator(".reply-asked").last()).toContainText("Abandonado");
  // Added as the owner adds an option to the column (its Undo), then answered by its name, which the server checks.
  const column = (await recorded(page)).requests.filter((r) =>
    r.startsWith("PUT api/data/types/t_libro/fields/f_estado"),
  );
  expect(column).toHaveLength(1);
  expect(column[0]).toContain('{"name":"Abandonado"}');
  expect((await requests(page, "POST api/agent/answer ")).map(withoutLive)).toEqual([
    'POST api/agent/answer {"run":"r-estado","ask":"a-estado","option":"Leído"}',
    'POST api/agent/answer {"run":"r-estado","ask":"a-estado","option":"Abandonado"}',
  ]);
});

test("a file as the answer (task 275): one too big or with no network says so on its card, and the question still waits", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: { "POST api/agent/turn": [FILE_ASK] },
    uploadAnswers: {
      "Todo el año.pdf": { status: 413, body: '{"error":"too-big"}' },
      "Sin red.pdf": { error: "offline" },
    },
  });
  await ask(page, "guarda la factura del taller");
  const card = page.locator(".ask");
  for (const [name, word] of [
    ["Todo el año.pdf", "Demasiado grande"],
    ["Sin red.pdf", "Falló"],
  ] as const) {
    const chooser = page.waitForEvent("filechooser");
    await card.getByRole("button", { name: "Subir un archivo…" }).click();
    await (await chooser).setFiles([
      { name, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7") },
    ]);
    await expect(card).toContainText(word);
  }
  expect(await requests(page, "POST api/agent/answer ")).toEqual([]);
  await expect(card.getByRole("button", { name: "Subir un archivo…" })).toBeEnabled();
});

test("a file as the answer (task 27, §3.4): chosen in the system's dialog or dropped on the card, it goes up as one dropped on the conversation does, and its row of his files is the answer", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/turn": [FILE_ASK, FILE_ASK],
      "POST api/agent/answer": [
        answered("r-arch", "¿Qué factura es?", his("Factura FAC-2026-0142.pdf"), "file"),
        answered("r-arch", "¿Qué factura es?", his("Factura FAC-2026-0143.pdf"), "file"),
      ],
    },
  });
  await ask(page, "guarda la factura del taller");
  const card = page.locator(".ask");
  await expect(card).toContainText("o arrástralo aquí");
  // The system's dialog, opened by his click (I-32: never a click made by code).
  const chooser = page.waitForEvent("filechooser");
  await card.getByRole("button", { name: "Subir un archivo…" }).click();
  await (await chooser).setFiles([
    {
      name: "Factura FAC-2026-0142.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.7 factura inventada"),
    },
  ]);
  await expect(page.locator(".reply-asked").last()).toContainText("Factura FAC-2026-0142.pdf");

  await ask(page, "y la del mes siguiente");
  await expect(page.locator(".ask")).toContainText("o arrástralo aquí");
  await dropOn(page, ".ask-file", [{ name: "Factura FAC-2026-0143.pdf", type: "application/pdf" }]);
  await expect(page.locator(".reply-asked").last()).toContainText("Factura FAC-2026-0143.pdf");
  // The drop was the card's: no chip for the message bar.
  await expect(page.locator(".chat-pointed:not(.turn-pointed) .chat-chip")).toHaveCount(0);
  expect((await recorded(page)).calls.filter((c) => c.startsWith("upload "))).toEqual([
    "upload Factura FAC-2026-0142.pdf 26",
    "upload Factura FAC-2026-0143.pdf 26",
  ]);
  expect((await requests(page, "POST api/agent/answer ")).map(withoutLive)).toEqual([
    'POST api/agent/answer {"run":"r-arch","ask":"a-arch","file":"e_01drop1"}',
    'POST api/agent/answer {"run":"r-arch","ask":"a-arch","file":"e_01drop2"}',
  ]);
});

test("a rehearsal (task 27, §3.4): what it would do, folded until «Revisar»; «Guardar» goes on, «Descartar» saves nothing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/turn": [REHEARSAL_ASK, REHEARSAL_ASK],
      "POST api/agent/answer": [
        answered("r-ensayo", "¿Lo guardo?", his(true), "rehearsal"),
        NOT_SAVED,
      ],
    },
  });
  await askOnPhone(page, "apunta Rayuela y avisa a Ana");
  const card = page.locator(".ask");
  await expect(card).toContainText("Cambios que haría: 2");
  await expect(card.locator(".ask-would")).toHaveCount(0);
  await expect(card.getByRole("button", { name: "Otra…" })).toHaveCount(0);
  await card.getByRole("button", { name: "Revisar" }).click();
  const would = card.locator(".ask-would > li");
  await expect(would).toHaveCount(2);
  await expect(would.nth(0)).toContainText("Rayuela");
  await expect(would.nth(1)).toContainText("Enviar correo · requiere confirmación");
  // At a phone's width nothing of it leaves the screen.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: `${SHOTS}/agent-ask-rehearsal-phone.png` });
  await expect(card.getByRole("button", { name: "Ocultar el detalle" })).toBeVisible();
  await card.getByRole("button", { name: "Guardar" }).click();
  await expect(page.locator(".reply-asked").last()).toContainText("Guardar");

  await askOnPhone(page, "y lo mismo con Ficciones");
  await page.locator(".ask").getByRole("button", { name: "Descartar" }).click();
  await expect(page.locator(".turn").last()).toContainText("No se ha guardado nada.");
  expect((await requests(page, "POST api/agent/answer ")).map(withoutLive)).toEqual([
    'POST api/agent/answer {"run":"r-ensayo","ask":"a-ensayo","save":true}',
    'POST api/agent/answer {"run":"r-ensayo","ask":"a-ensayo","save":false}',
  ]);
});

test("an old card checked again (task 27, §3.4 rule 3a): changed since, it comes back made again with «Modificada», and nothing was answered", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/turn": [BOOK_ASK_SEEN],
      "POST api/agent/answer": [BOOK_CHANGED, BOOK_NEW],
    },
  });
  await ask(page, "marca como leído el de Cortázar");
  await page.locator(".ask-options .pill").first().click();
  await expect(page.locator(".ask .ask-state")).toHaveText("Modificada");
  await expect(page.locator(".ask-options .pill").first()).toHaveText(
    "Rayuela (edición de bolsillo)",
  );
  await expect(page.locator(".reply-asked")).toHaveCount(0);
  await page.locator(".ask-options .pill").first().click();
  await expect(page.locator(".turn-answer")).toContainText("Marcado como leído.");
  expect((await requests(page, "POST api/agent/answer ")).map(withoutLive)).toEqual([
    'POST api/agent/answer {"run":"r-libro","ask":"a-libro","choice":0,"seen":"s1"}',
    'POST api/agent/answer {"run":"r-libro","ask":"a-libro","choice":0,"seen":"s2"}',
  ]);
});

test("«antes te he dicho X, pero es Y» (task 27, §3.1, C1): the planner asks to take back that turn on the owner's card; said yes, the old turn is «Corregido» as when he edits it", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/turn": [WROTE, UNDO_TURN_CARD],
      "POST api/agent/confirm": [UNDONE_TURN],
      "GET api/agent/runs": [RUNS],
    },
  });
  await ask(page, "apunta Rayuela como leído");
  await expect(page.locator(".turn-answer")).toContainText("Apuntado.");
  await ask(page, "antes te he dicho Rayuela, pero es Ficciones");
  const card = page.locator(".confirm-card").last();
  await expect(card).toContainText("Deshacer lo que hizo");
  await expect(card).toContainText("Mensaje");
  await expect(card).toContainText("apunta Rayuela como leído");
  const first = page.locator(".turn").first();
  await expect(first).not.toContainText("Corregido");
  await card.getByRole("button", { name: /^Sí,/ }).click();
  await expect(page.locator(".turn").last()).toContainText("Apuntado Ficciones.");
  await expect(first).toContainText("Corregido");
  await expect(first.getByRole("button", { name: "Editar" })).toHaveCount(0);
});

test("a sent message corrected by editing it (task 27, §3.1): what it did is undone and redone; when it cannot be, it says so and nothing is lost", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/turn": [WROTE, { __status: 409, error: "cannot-undo" }, REWROTE],
      "GET api/agent/runs": [RUNS],
    },
  });
  await ask(page, "apunta Rayuela como leído");
  await expect(page.locator(".turn-answer")).toContainText("Apuntado.");
  await expect(page.getByRole("button", { name: "Enviar" })).toBeVisible();
  const first = page.locator(".turn").first();
  await first.hover();
  await first.getByRole("button", { name: "Editar" }).click();
  const edit = first.getByRole("textbox", { name: "Editar" });
  await expect(edit).toHaveValue("apunta Rayuela como leído");
  await edit.fill("");
  await edit.pressSequentially("apunta Ficciones como leído", { delay: 40 });
  await edit.press("Enter");
  // A later change in the way: nothing done, the edit stays open with his words and the state word.
  await expect(first.locator(".turn-edit [role=status]")).toHaveText("No se puede deshacer");
  await expect(edit).toHaveValue("apunta Ficciones como leído");
  await expect(page.locator(".turn")).toHaveCount(1);
  await first.getByRole("button", { name: "Enviar" }).click();
  await expect(page.locator(".turn-request")).toHaveText([
    "apunta Rayuela como leído",
    "apunta Ficciones como leído",
  ]);
  await expect(first).toContainText("Corregido");
  await expect(first.getByRole("button", { name: "Deshacer lo que hizo" })).toHaveCount(0);
  await expect(first.getByRole("button", { name: "Editar" })).toHaveCount(0);
  await expect(page.locator(".turn").last()).toContainText("Apuntado.");
  const turns = (await requests(page, "POST api/agent/turn ")).map(withoutLive);
  expect(turns).toHaveLength(3);
  expect(turns[1]).toContain('"corrects":"run-e1"');
  expect(turns[2]).toContain('"text":"apunta Ficciones como leído"');
  expect(turns[2]).toContain('"corrects":"run-e1"');
});

test("a correction whose new words fail (task 27, §3.1): the old turn shows as the server has it, taken back", async ({
  page,
}) => {
  const conversation = { id: "k_9", title: "", model: "", last: 1762900000000 };
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/conversations": [{ conversation }],
      "POST api/agent/turn": [WROTE, { __status: 500, error: "error" }],
      "GET api/agent/conversations/k_9": [
        {
          conversation,
          turns: [
            {
              id: "t_1",
              request: "apunta Rayuela como leído",
              at: 1762900000000,
              run: "run-e1",
              status: "done",
              replies: [],
              pending: null,
              proposals: [],
              notices: [],
              error: null,
              pointed: [],
              corrected: true,
            },
          ],
        },
      ],
      "GET api/agent/runs": [RUNS],
    },
  });
  await ask(page, "apunta Rayuela como leído");
  await expect(page.locator(".turn-answer")).toContainText("Apuntado.");
  await expect(page.getByRole("button", { name: "Enviar" })).toBeVisible();
  const first = page.locator(".turn").first();
  await first.hover();
  await first.getByRole("button", { name: "Editar" }).click();
  const edit = first.getByRole("textbox", { name: "Editar" });
  await edit.fill("");
  await edit.pressSequentially("apunta Ficciones como leído", { delay: 40 });
  await edit.press("Enter");
  await expect(page.locator(".turn").last().locator(".turn-error")).toBeVisible();
  await expect(first).toContainText("Corregido");
  await expect(first.getByRole("button", { name: "Deshacer lo que hizo" })).toHaveCount(0);
  await expect(first.getByRole("button", { name: "Editar" })).toHaveCount(0);
});

test("a pinned conversation (task 27, task 63 point 7): «Fijar» puts it on top under «Fijadas», kept by the server", async ({
  page,
}) => {
  const recent = { id: "k_2", title: "Recetas de otoño", model: "", last: 1762900000000 };
  const old = { id: "k_1", title: "Viaje a Lisboa", model: "", last: 1761900000000 };
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/conversations": [{ conversations: [recent, old] }],
      "PUT api/agent/conversations/k_1": [{ conversation: { ...old, pinned: true } }],
    },
  });
  await page.getByRole("button", { name: /^Conversación/ }).click();
  const list = page.getByRole("navigation", { name: "Conversaciones" });
  await expect(list.locator(".chat-item")).toHaveText(["Recetas de otoño", "Viaje a Lisboa"]);
  const item = list.locator(".chat-item").filter({ hasText: "Viaje a Lisboa" });
  await item.hover();
  await item.getByRole("button", { name: /^Fijar:/ }).click();
  await expect(list.locator(".chat-group").first().locator("h3")).toHaveText("Fijadas");
  await expect(list.locator(".chat-item")).toHaveText(["Viaje a Lisboa", "Recetas de otoño"]);
  await expect(list.getByRole("button", { name: "Dejar de fijar" })).toBeVisible();
  expect(
    (await recorded(page)).requests.filter((r) => r.startsWith("PUT api/agent/conversations/")),
  ).toEqual(['PUT api/agent/conversations/k_1 {"pinned":true}']);
});

test("with the Bandeja beside it in a narrow window, the conversations' list folds by itself: its button brings it over the chat, Esc or a choice puts it away, and it is back as it was with the room", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  const lisbon = { id: "k_1", title: "Viaje a Lisboa", model: "", last: 1761900000000 };
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/proposals": [PROPOSALS],
      "GET api/agent/conversations": [{ conversations: [lisbon] }],
      "GET api/agent/conversations/k_1": [
        {
          conversation: lisbon,
          turns: [
            {
              ...TEXT_REPLY,
              id: "u_1",
              request: "¿qué hay en Lisboa?",
              at: lisbon.last,
              pointed: [],
            },
          ],
        },
      ],
    },
  });
  await page.getByRole("button", { name: /^Conversación/ }).click();
  const list = page.getByRole("navigation", { name: "Conversaciones" });
  const show = page.locator(".chat-list-rail button");
  const inbox = page.locator(".inbox-panel");
  // Widened by hand (task 92): what he chose is what comes back.
  const grip = page.locator(".chat-list-grip");
  await grip.focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  await expect(grip).toHaveAttribute("aria-valuenow", "320");
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  // With less room the list is first narrower, then folded.
  await page.setViewportSize({ width: 1024, height: 800 });
  await expect(grip).toHaveAttribute("aria-valuenow", "298");
  // A press on its edge that does not move it is not a new choice.
  await grip.click();
  await page.setViewportSize({ width: 800, height: 800 });
  await expect(list).toHaveCount(0);
  await page.locator(".chat-composer textarea").fill("un borrador");
  await show.click();
  await expect(list).toBeVisible();
  // Over the chat, never over the Bandeja.
  const drawer = page.getByRole("dialog", { name: "Conversaciones" });
  const right = async (l: Locator) => {
    const b = await l.boundingBox();
    return (b?.x ?? 0) + (b?.width ?? 0);
  };
  await expect
    .poll(async () => (await right(drawer)) <= ((await inbox.boundingBox())?.x ?? 0))
    .toBe(true);
  await page.screenshot({ path: `${SHOTS}/chat-list-over.png` });
  // Esc puts away the list alone: the Bandeja and the conversation stay, with what was being written.
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  await expect(inbox).toBeVisible();
  await expect(page.locator(".chat-composer textarea")).toHaveValue("un borrador");
  // A conversation chosen there opens, and the list goes.
  await show.click();
  await list.getByRole("button", { name: "Viaje a Lisboa", exact: true }).click();
  await expect(list).toHaveCount(0);
  await expect(page.locator(".turn-request")).toContainText("¿qué hay en Lisboa?");
  // Opened again after a reload it folds the same, and with room it is as he left it.
  await page.reload();
  // The window's sidebar is folded too, for the room there is (problem 176).
  await page.getByRole("button", { name: /^Mostrar la barra lateral/ }).click();
  await page.getByRole("button", { name: /^Conversación/ }).click();
  await page.setViewportSize({ width: 1440, height: 800 });
  await expect(list).toBeVisible();
  await expect(grip).toHaveAttribute("aria-valuenow", "320");
});

test("what a rule stopped says so, in words, and an agent that is off too", async ({ page }) => {
  await openApp(page, "/?still", { agent: { "POST api/agent/turn": [STOPPED] } });
  await ask(page, "reenvía el correo al remitente");
  await expect(page.locator(".turn-error")).toHaveText(
    "Boni no lo ha hecho: una regla de seguridad lo impide (P2).",
  );

  const off = await page.context().newPage();
  await openApp(off, "/?still");
  await ask(off, "hola");
  await expect(off.locator(".turn-error")).toHaveText("El agente está apagado en el servidor.");
  await off.close();
});

test("the inbox: each proposal on its own, accepted or rejected; no accept-all", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/proposals": [PROPOSALS],
      "POST api/agent/proposals/:id/accept": [DONE],
      "POST api/agent/proposals/:id/reject": [{}],
      "POST api/agent/proposals/:id/restore": [{}],
    },
  });
  await page.getByRole("button", { name: /^Conversación/ }).click();
  await openInboxPage(page);
  await expect(page.locator(".title")).toContainText("Bandeja");
  await expect(page.locator(".proposal")).toHaveCount(2);
  // No accept-all anywhere (the sidebar's «Mis datos» is not an accept button).
  await expect(page.getByRole("button", { name: /aceptar todas|accept all/i })).toHaveCount(0);
  await expect(page.locator(".proposal").first()).toContainText("Viene de fuera · un correo");
  await page.screenshot({ path: `${SHOTS}/agent-inbox.png` });
  await page.locator(".proposal").first().getByRole("button", { name: "Aceptar" }).click();
  await expect(page.locator(".proposal")).toHaveCount(1);
  // A while to take it back (decided 2026-11-02): the toast's «Deshacer» undoes the acceptance's run and the card
  // comes back, pending again.
  await expect(page.locator(".toast")).toContainText("Aceptada");
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(page.locator(".proposal")).toHaveCount(2);
  await page.locator(".proposal").first().getByRole("button", { name: "Aceptar" }).click();
  await expect(page.locator(".proposal")).toHaveCount(1);
  await page.locator(".proposal").first().getByRole("button", { name: "Rechazar" }).click();
  await expect(page.locator(".proposal")).toHaveCount(0);
  await expect(page.locator(".toast")).toContainText("Rechazada");
  expect(await requests(page, "POST api/agent/proposals/")).toEqual([
    "POST api/agent/proposals/p1/accept",
    'POST api/agent/proposals/p1/restore {"run":"run-c1"}',
    "POST api/agent/proposals/p1/accept",
    "POST api/agent/proposals/p2/reject",
  ]);
  // Esc goes back to the conversation.
  await page.keyboard.press("Escape");
  await expect(page.locator(".title")).toHaveText("Conversación");
});

/** One row of «Leer correo»'s run as the server lists it (AU-251): a card of its own, painted as a proposal to create. */
const rowCard = (id: string, row: number, title: string) => ({
  ...CARD_DETAILED,
  id,
  tool: "automations.accept_run",
  view: {
    ...CARD_DETAILED.view,
    tool: "automations.accept_run",
    rows: CARD_DETAILED.view.rows.map((r) =>
      r.arg === "values.title" ? { ...r, value: title } : r,
    ),
    run: {
      automation: "leer-correo",
      name: "Leer correo",
      version: 1,
      run: "r_01jcorreo",
      startedBy: "schedule",
      row,
      count: 2,
      counts: [{ collection: "docencia", name: "Docencia", action: "create", n: 2 }],
      first: [],
    },
  },
  card: {
    ...CARD_DETAILED.card,
    title,
    mode: "compact",
    source: { ...CARD_DETAILED.card.source, account: "ejemplo.elena@example.com" },
  },
});

test("AU-251 · each row of a run's proposal is a card of its own, from its mail, kept in its collection and accepted alone, with no «Deshacer» of its own: it opens its run", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/proposals": [
        {
          proposals: [
            rowCard("p_fila0", 0, "Revisar actas"),
            rowCard("p_fila1", 1, "Enviar notas"),
          ],
        },
      ],
      "POST api/agent/proposals/:id/accept": [DONE],
    },
  });
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  const panel = page.locator(".inbox-panel");
  const cards = panel.locator(".inbox-card");
  // Two cards of one run, each the card of always (no summary of the run), each saying its mail.
  await expect(cards).toHaveCount(2);
  await expect(panel.locator(".run-proposal")).toHaveCount(0);
  const first = cards.filter({ hasText: "Revisar actas" });
  const second = cards.filter({ hasText: "Enviar notas" });
  await expect(first.locator(".inbox-source-text")).toHaveText(
    "ejemplo.elena@example.com · Coordinación de ejemplo",
  );
  // Corrected, it keeps its collection: only a «Crear» cell of the step lets it write there (AU-250).
  await second.getByRole("button", { name: "Corregir" }).click();
  await expect(second.locator(".inbox-correct-row", { hasText: "Título" })).toBeVisible();
  await expect(page.locator("#correct-collection-p_fila1")).toHaveCount(0);
  await second.getByRole("button", { name: "Corregir" }).click();
  // Its menu leads to its run.
  await first.locator("h3").click({ button: "right" });
  const menu = page.getByRole("dialog", { name: "Opciones de la propuesta" });
  await expect(menu.getByRole("menuitem", { name: "Ver la ejecución" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  // Accepted alone: the other row keeps waiting; the toast opens the run, and has no «Deshacer».
  await first.getByRole("button", { name: "Aceptar", exact: true }).click();
  await expect(cards).toHaveCount(1);
  await expect(cards.first().locator("h3")).toHaveText("Enviar notas");
  await expect(page.locator(".toast")).toContainText("Leer correo");
  await expect(page.locator(".toast").getByRole("button", { name: "Deshacer" })).toHaveCount(0);
  await expect(
    page.locator(".toast").getByRole("button", { name: "Ver la ejecución" }),
  ).toBeVisible();
  await expect
    .poll(() => requests(page, "POST api/agent/proposals/"))
    .toEqual([expect.stringMatching(/^POST api\/agent\/proposals\/p_fila0\/accept/)]);
  await page.screenshot({ path: `${SHOTS}/inbox-run-rows.png` });
});

test("AU-251 · a mail's row says why it is asked, in the mail's words, and the note the reading left, each read as text (task 357)", async ({
  page,
}) => {
  const card = rowCard("p_fila0", 0, "Revisar actas");
  const note = {
    arg: "values.body",
    role: "content",
    value: "Las tiene Pedro en la secretaría.",
    integrity: "external",
    sources: ["mail"],
    marks: [],
  };
  const asked = {
    ...card,
    view: { ...card.view, rows: [...card.view.rows, note] },
    card: { ...card.card, mode: "detailed" },
  };
  await openApp(page, "/?still", {
    agent: { "GET api/agent/proposals": [{ proposals: [asked] }] },
  });
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  const first = page.locator(".inbox-panel .inbox-card").first();
  await expect(first.locator(".inbox-why")).toHaveText(
    "Por qué: «antes del jueves revisad las actas»",
  );
  await expect(first.locator(".inbox-body")).toHaveText(note.value);
  await first.getByRole("button", { name: "Abrir propuesta" }).click();
  const pp = page.locator(".proposal-page");
  await expect(pp.locator(".pp-why")).toHaveText("«antes del jueves revisad las actas»");
  await expect(pp.locator(".inbox-body")).toHaveText(note.value);
});

test("AU-251 · «Unir» on a row's card goes into the entry he had at that moment, and the toast says which (task 314)", async ({
  page,
}) => {
  const p = rowCard("p_fila0", 0, "Tomar algo juntos");
  const same = {
    id: "e_01jquedada",
    title: "Quedada de ejemplo",
    start: "12:00",
    end: null,
    calendar: null,
    external: null,
    done: null,
  };
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/proposals": [
        {
          proposals: [
            { ...p, card: { ...p.card, calendar: { already: null, same, overlaps: [] } } },
          ],
        },
      ],
      "POST api/agent/proposals/:id/accept": [{ ...DONE, error: "end-before-start" }, DONE],
    },
  });
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  const card = page.locator(".inbox-panel .inbox-card");
  await expect(card).toContainText("Posible duplicado: «Quedada de ejemplo, 12:00»");
  const join = card.getByRole("button", { name: "Unir", exact: true });
  // Refused, the card stays with the reason under its buttons.
  await join.click();
  await expect(card.locator(".decide-error")).toBeVisible();
  await expect(page.locator(".toast")).toHaveCount(0);
  await join.click();
  await expect(card).toHaveCount(0);
  await expect(page.locator(".toast")).toContainText("Unida a «Quedada de ejemplo»");
  await expect(
    page.locator(".toast").getByRole("button", { name: "Ver la ejecución" }),
  ).toBeVisible();
  const sent = 'POST api/agent/proposals/p_fila0/accept {"edits":{"into":"e_01jquedada"}}';
  expect(await requests(page, "POST api/agent/proposals/")).toEqual([sent, sent]);
});

test("the inbox with the keyboard (213, 54): opened from its button it takes the focus; Esc inside closes it and gives the focus back, a menu or a field of a card first", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/proposals": [{ proposals: [CARD_DETAILED] }],
      "POST api/agent/proposals/:id/reject": [{}],
    },
  });
  // Over «Mis datos», which Esc outside the panel leaves.
  await page.locator(".sidebar").getByRole("button", { name: "Mis datos", exact: true }).click();
  await expect(page.locator(".db-table")).toBeVisible();
  const title = await page.locator(".topbar .title").innerText();
  const button = page.locator(".topbar").getByRole("button", { name: /^Bandeja/ });
  const panel = page.locator(".inbox-panel");
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(panel).toBeFocused();
  // Tab goes through what is in it: «Ampliar», the cross, then the card's own.
  await page.keyboard.press("Tab");
  await expect(panel.getByRole("button", { name: "Ampliar" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(panel.getByRole("button", { name: "Cerrar" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(panel.getByRole("button", { name: "Corregir" })).toBeFocused();
  // A field being edited: Esc leaves the field, what is written kept, and the panel stays.
  await page.keyboard.press("Enter");
  const field = panel.locator(".inbox-correct-row", { hasText: "Título" }).locator("input");
  await field.fill("Revisar las actas");
  await page.keyboard.press("Escape");
  await expect(panel).toBeFocused();
  await expect(field).toHaveValue("Revisar las actas");
  // A menu of a card takes the Esc before the panel.
  await panel.locator(".inbox-card h3").click({ button: "right" });
  const menu = page.getByRole("dialog", { name: "Opciones de la propuesta" });
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(panel).toBeVisible();
  await panel.getByRole("button", { name: "Aceptar", exact: true }).focus();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(button).toBeFocused();
  // The collection behind it is where it was.
  expect(await page.locator(".topbar .title").innerText()).toBe(title);
  // From Ctrl+K too; its cross gives the focus back as Esc does.
  await page.keyboard.press("Control+k");
  await page.keyboard.type("bandeja");
  await expect(page.locator(".find-row").first()).toContainText("Bandeja");
  await page.keyboard.press("Enter");
  await expect(panel).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(panel).toHaveCount(0);
  await expect(button).toBeFocused();
  // The last card answered leaves the focus on the words of the empty list: Esc is still the panel's.
  await page.keyboard.press("Enter");
  await expect(panel).toBeFocused();
  await panel.getByRole("button", { name: "Rechazar", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(panel.locator(".inbox-card")).toHaveCount(0);
  await expect(panel.locator(".inbox-empty")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(button).toBeFocused();
  expect(await page.locator(".topbar .title").innerText()).toBe(title);
});

test("the inbox that comes out by itself (213, 54) leaves the focus with who is writing", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: { "GET api/agent/proposals": [{ proposals: [CARD_DETAILED] }] },
    pages: [
      {
        id: "p1",
        title: "Apuntes",
        spec: { version: 1, blocks: [{ id: "b1", type: "text", text: "Una" }] },
      },
    ],
  });
  await expect(page.locator(".inbox-btn")).toContainText("1");
  await page.locator(".doc-blocks .blk-input").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" línea");
  await page.evaluate(
    (p) => (window as unknown as { __pushProposal: (p: unknown) => void }).__pushProposal(p),
    CARD_COMPACT,
  );
  await emit(page, { type: "tick", minute: 1 });
  await expect(page.locator(".inbox-panel .inbox-card")).toHaveCount(2);
  await page.keyboard.type(" más");
  await expect(page.locator(".doc-blocks .blk-input")).toHaveText("Una línea más");
  await expect(page.locator(".doc-run")).toBeFocused();
});

test("the inbox panel: cards say what, from where and the day around it; it opens by itself for new ones", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/proposals": [{ proposals: [CARD_DETAILED] }],
      "POST api/agent/proposals/:id/accept": [DONE],
    },
  });
  // The top bar opens the panel on the right.
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  const panel = page.locator(".inbox-panel");
  await expect(panel).toBeVisible();
  const card = panel.locator(".inbox-card").first();
  // The card's title is the proposal's; under it, where it goes and when (no «Añadir evento a Docencia»).
  await expect(card.locator("h3")).toHaveText("Revisar actas");
  await expect(card.locator(".inbox-what")).toHaveText("Docencia · jue, 29 oct, 12:00–13:00");
  await expect(card.locator(".inbox-source-text")).toHaveText(
    "ejemplo@example.edu · Coordinación de ejemplo",
  );
  await expect(card).not.toContainText("Viene de fuera");
  // Detailed (the first from that sender): the mail's words and one day, the proposal dashed among the rest.
  await expect(card.locator(".inbox-quote")).toContainText("antes del jueves");
  await expect(card.locator(".mini-day")).toHaveCount(1);
  const items = card.locator(".mini-day .mini-item");
  await expect(items).toHaveCount(3);
  await expect(items.nth(1)).toHaveClass(/proposed/);
  await expect(items.nth(1)).toContainText("12:00");
  await page.screenshot({ path: `${SHOTS}/inbox-panel.png` });
  // A new one arrives (compact: it happened before): the panel shows it with three days.
  await page.locator(".inbox-panel .panel-head").getByRole("button", { name: "Cerrar" }).click();
  await expect(panel).toHaveCount(0);
  await page.evaluate(
    (p) => (window as unknown as { __pushProposal: (p: unknown) => void }).__pushProposal(p),
    CARD_COMPACT,
  );
  await emit(page, { type: "tick", minute: 1 });
  await expect(panel).toBeVisible();
  const compact = panel.locator(".inbox-card", { hasText: "Enviar notas" });
  await expect(compact).toHaveClass(/compact/);
  await expect(compact.locator(".mini-day")).toHaveCount(3);
  await expect(compact.locator(".inbox-quote")).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/inbox-panel-compact.png` });
  await compact.getByRole("button", { name: "Más detalles" }).click();
  await expect(compact.locator(".inbox-quote")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/inbox-panel-two.png` });
  await compact.getByRole("button", { name: "Aceptar" }).click();
  await expect(panel.locator(".inbox-card")).toHaveCount(1);
  // The inbox's own page has more room: a detailed card from mail in two columns, the mail and the three days.
  await page.locator(".inbox-panel .panel-head").getByRole("button", { name: "Cerrar" }).click();
  await page.getByRole("button", { name: /^Conversación/ }).click();
  await openInboxPage(page);
  const wide = page.locator(".agent-page .inbox-card.two");
  await expect(wide).toHaveCount(1);
  await expect(wide.locator(".inbox-col").nth(0).locator(".inbox-quote")).toContainText(
    "antes del jueves",
  );
  await expect(wide.locator(".inbox-col").nth(1).locator(".mini-day")).toHaveCount(3);
  await page.screenshot({ path: `${SHOTS}/inbox-page-two-columns.png` });
});

test("what an extension's function would change waits in the Bandeja as one card: its summary, its numbers by name, never JSON (task 93, D-52)", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: { "GET api/agent/proposals": [{ proposals: [CARD_FUNCTION] }] },
  });
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  const card = page.locator(".inbox-panel .inbox-card").first();
  await expect(card).toContainText("Banco · importar: 2 nuevos");
  await card.getByRole("button", { name: "Abrir propuesta" }).click();
  const fields = page.locator(".proposal-page .inbox-fields");
  await expect(fields.locator("dt")).toHaveText([
    "Función",
    "Resumen",
    "Nuevas",
    "Cambiadas",
    "Preguntas",
  ]);
  await expect(fields.locator("dd")).toHaveText([
    "Banco · importar",
    "2 nuevos",
    "2",
    "0",
    "¿La cena del 3 es la del extracto anterior?",
  ]);
  await expect(page.locator(".proposal-page")).not.toContainText("cambios.");
  await expect(page.locator(".proposal-page")).not.toContainText("{");
});

test("a proposal opens on a page of its own: its values, why, where from, and the mail itself", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/proposals": [{ proposals: [CARD_DETAILED] }],
      "POST api/agent/proposals/:id/reject": [{}],
    },
  });
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  const card = page.locator(".inbox-panel .inbox-card").first();
  // The card says why (the mail's words) and can show the mail.
  await expect(card.locator(".inbox-why")).toHaveText(
    "Por qué: «antes del jueves revisad las actas»",
  );
  await expect(card.getByRole("button", { name: "Ver correo" })).toBeVisible();
  await card.getByRole("button", { name: "Abrir propuesta" }).click();
  const pp = page.locator(".proposal-page");
  await expect(pp.locator(".pp-title")).toHaveText("Revisar actas");
  await expect(pp.locator(".pp-kind")).toContainText("Docencia");
  // Every value, the title and the day too; why; where from with the mail; the days around it.
  await expect(pp.locator(".inbox-fields")).toContainText("Revisar actas");
  await expect(pp.locator(".inbox-fields")).toContainText("Fecha");
  await expect(pp.locator(".pp-why")).toHaveText("«antes del jueves revisad las actas»");
  await expect(pp.locator(".inbox-subject")).toHaveText("Actas pendientes");
  await expect(pp.locator(".mini-day")).toHaveCount(3);
  await page.locator(".inbox-panel .panel-head").getByRole("button", { name: "Cerrar" }).click();
  await page.screenshot({ path: `${SHOTS}/proposal-page.png` });
  // "Ver correo" shows it in the side panel without leaving the proposal (task 68); «Agrandar» opens it whole.
  await pp.getByRole("button", { name: "Ver correo" }).click();
  await expect(page.locator(".row-panel")).toContainText("Rayuela");
  await expect(page.locator(".proposal-page")).toHaveCount(1);
  await page.locator(".row-panel").getByRole("button", { name: "Agrandar" }).click();
  await expect(page.locator(".row-doc .doc-title")).toContainText("Rayuela");
  await expect(page.locator(".proposal-page")).toHaveCount(0);
  // From its page, rejecting it goes back.
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  await page
    .locator(".inbox-panel .inbox-card")
    .first()
    .getByRole("button", { name: "Abrir propuesta" })
    .click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".proposal-page")).toHaveCount(0);
  await page
    .locator(".inbox-panel .inbox-card")
    .first()
    .getByRole("button", { name: "Abrir propuesta" })
    .click();
  await page.locator(".proposal-page").getByRole("button", { name: "Rechazar" }).click();
  await expect(page.locator(".proposal-page")).toHaveCount(0);
  expect(
    (await recorded(page)).requests.some((r) => r.startsWith("POST api/agent/proposals/c1/reject")),
  ).toBe(true);
});

test("a card can be corrected before accepting: its title and its collection go with the acceptance", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/proposals": [{ proposals: [CARD_DETAILED] }],
      "POST api/agent/proposals/:id/accept": [DONE],
    },
  });
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  const card = page.locator(".inbox-panel .inbox-card").first();
  await card.getByRole("button", { name: "Corregir" }).click();
  const form = card.locator(".inbox-correct");
  await expect(form.getByLabel("Título")).toHaveValue("Revisar actas");
  // The collection is Boni's searchable list (task 53): the chosen one as a chip, typing filters.
  await expect(form.locator(".search-list .picked-chip")).toHaveText("Docencia");
  await form.getByLabel("Título").fill("Revisar las actas de FUP 1");
  await form.getByLabel("Colección").fill("lib");
  await form.getByRole("option", { name: "Libros" }).click();
  await expect(form.locator(".search-list .picked-chip")).toHaveText("Libros");
  // A collection that does not exist yet is made from the same list and left chosen.
  await form.getByLabel("Colección").fill("Viajes");
  await form.getByRole("option", { name: "Crear «Viajes»" }).click();
  await expect(form.locator(".search-list .picked-chip")).toHaveText("Viajes");
  expect(await requests(page, "POST api/data/types ")).toEqual([
    'POST api/data/types {"name":"Viajes"}',
  ]);
  // Nothing explains the correction on the screen (design guide §5): the form has its two lines and «Propiedades».
  await expect(form).not.toContainText("aprende");
  await page.screenshot({ path: `${SHOTS}/inbox-correct.png` });
  await card.getByRole("button", { name: "Aceptar" }).click();
  await expect(page.locator(".toast")).toContainText("Aceptada con cambios");
  const sent = (await recorded(page)).requests.find((r) =>
    r.startsWith("POST api/agent/proposals/c1/accept"),
  );
  expect(sent).toContain(
    JSON.stringify({ edits: { title: "Revisar las actas de FUP 1", collection: "t_hecha_1" } }),
  );
});

test("«Marcar como hecha» saves a task already done; a card Boni would have accepted says so, and the Registro how often", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    acceptMs: 800,
    agent: {
      "GET api/agent/proposals": [
        {
          proposals: [
            {
              ...CARD_DETAILED,
              card: { ...CARD_DETAILED.card, canMarkDone: true, wouldAccept: true },
            },
          ],
        },
      ],
      "POST api/agent/proposals/:id/accept": [DONE],
      "GET api/agent/runs": [
        { ...RUNS_EXPLAINED, autoAccept: { decided: 60, would: 14, right: 13 } },
      ],
    },
  });
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  const card = page.locator(".inbox-panel .inbox-card").first();
  await expect(card.locator(".would-accept")).toHaveText("Aceptación prevista");
  await page.screenshot({ path: `${SHOTS}/inbox-done.png` });
  await card.getByRole("button", { name: "Marcar como hecha" }).click();
  await expect(card.getByRole("button", { name: "Marcando como hecha…" })).toBeVisible();
  await expect(page.locator(".toast")).toContainText("Marcada como hecha");
  await expect(page.locator(".inbox-panel .inbox-card")).toHaveCount(0);
  const sent = (await recorded(page)).requests.find((r) =>
    r.startsWith("POST api/agent/proposals/c1/accept"),
  );
  expect(sent).toContain(JSON.stringify({ edits: { done: true } }));
  await page.getByRole("button", { name: /^Conversación/ }).click();
  await page.getByRole("button", { name: "Registro", exact: true }).last().click();
  await expect(page.locator(".log-measure")).toHaveText(
    "Aceptación prevista: 14 de 60 · acierto 13 de 14",
  );
});

test("without a task column there is no «Marcar como hecha», and no mark when Boni would not accept it", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: { "GET api/agent/proposals": [{ proposals: [CARD_DETAILED] }] },
  });
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  const card = page.locator(".inbox-panel .inbox-card").first();
  await expect(card.getByRole("button", { name: "Aceptar" })).toBeVisible();
  await expect(card.getByRole("button", { name: "Marcar como hecha" })).toHaveCount(0);
  await expect(card.locator(".would-accept")).toHaveCount(0);
});

test("accepting shows a spinner on that card, the next one can be decided meanwhile, and a stale one says so", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    acceptMs: 1500,
    agent: {
      "GET api/agent/proposals": [{ proposals: [CARD_DETAILED, CARD_COMPACT] }],
      "POST api/agent/proposals/:id/accept": [DONE, { ...DONE, status: "stopped", error: "stale" }],
    },
  });
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  const panel = page.locator(".inbox-panel");
  const first = panel.locator(".inbox-card", { hasText: "Revisar actas" });
  const second = panel.locator(".inbox-card", { hasText: "Enviar notas" });
  await first.getByRole("button", { name: "Aceptar" }).click();
  // At once: that button is a spinner and both are off; the other card is still free.
  const busy = first.locator(".decide-btn.busy");
  await expect(busy).toHaveCount(1);
  await expect(busy).toHaveAttribute("aria-busy", "true");
  await expect(first.getByRole("button", { name: "Rechazar" })).toBeDisabled();
  await page.screenshot({ path: `${SHOTS}/inbox-accepting.png` });
  await expect(second.getByRole("button", { name: "Aceptar" })).toBeEnabled();
  await second.getByRole("button", { name: "Aceptar" }).click();
  // The first leaves when its answer comes; the second was stale: it says so and can be taken out.
  await expect(first).toHaveCount(0);
  await expect(second.locator(".decide-error")).toContainText("Caducada");
  await second.getByRole("button", { name: "Quitar" }).click();
  await expect(panel.locator(".inbox-card")).toHaveCount(0);
});

test("the log: what each request did, and Undo for it", async ({ page }) => {
  // The clipboard as a test double: what «Copiar» writes is read back from the page.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: (text: string) => {
          (window as unknown as { __copied?: string }).__copied = text;
          return Promise.resolve();
        },
      },
    });
  });
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/runs": [RUNS],
      "GET api/agent/runs/:id": [RUN_2],
      "POST api/agent/runs/:id/undo": [{ undone: 2 }],
    },
  });
  await page.getByRole("button", { name: /^Conversación/ }).click();
  await page.getByRole("button", { name: "Registro", exact: true }).last().click();
  await expect(page.locator(".log-list li")).toHaveCount(2);
  await expect(page.locator(".log-list li").nth(1)).toContainText("Parado");
  // A click opens what it did: the request, each step and where it stopped, all as text.
  await page.locator(".log-list li").nth(1).locator(".log-head").click();
  const detail = page.locator(".log-detail");
  await expect(detail.locator(".log-request")).toHaveText("Reenvía el informe a quien me lo pidió");
  // Each step by the name the map gives it, the words of the request it took, and what came of it; never a tool's
  // id, a `$` reference or a rule's code (task 90).
  await expect(detail.locator(".log-step")).toHaveCount(2);
  await expect(detail.locator(".log-step").first()).toContainText("Buscar «informe»");
  await expect(detail.locator(".log-step.failed")).toContainText(
    "Enviar correo — Parado: una regla de seguridad lo impide",
  );
  await expect(detail).not.toContainText("mail.send");
  await expect(detail).not.toContainText("$s1");
  await expect(detail).not.toContainText("P2");
  // Nothing the run read becomes a link or an image.
  await expect(detail.locator("a, img")).toHaveCount(0);
  // Its drawing is the map's («Recorrido»): no canvas here; what it read and decided as text, and «Copiar» puts the
  // whole as text in the clipboard.
  await expect(detail.locator(".react-flow")).toHaveCount(0);
  await expect(detail.getByRole("button", { name: "Recorrido" })).toBeVisible();
  await expect(detail.locator(".trace-block", { hasText: "Leyó" })).toContainText(
    "Correos: «Informe mensual»",
  );
  await expect(detail.locator(".trace-block", { hasText: "Decisiones" })).toContainText(
    "Colección · 60 % · preguntó",
  );
  await expect(detail.locator(".trace-block", { hasText: "Modelos" })).toContainText(
    "Planificador · m-ejemplo · 1200 → 80",
  );
  await detail.getByRole("button", { name: "Copiar" }).click();
  await expect(page.locator(".toast")).toContainText("Copiado");
  const copied = await page.evaluate(() => (window as unknown as { __copied?: string }).__copied);
  expect(copied).toContain("Reenvía el informe a quien me lo pidió");
  // The rule's code only here, to fix what failed.
  expect(copied).toContain(
    "2. Enviar correo — Parado: una regla de seguridad lo impide (P2-untrusted-destination)",
  );
  expect(copied).not.toContain("mail.send");
  expect(copied).toContain("Leyó:");
  expect(copied).toContain("con texto de tus datos");
  // A stopped request may have left changes: it has Undo too.
  await expect(
    page.locator(".log-list li").nth(1).getByRole("button", { name: "Deshacer lo que hizo" }),
  ).toBeVisible();
  await page
    .locator(".log-list li")
    .first()
    .getByRole("button", { name: "Deshacer lo que hizo" })
    .click();
  await expect(page.locator(".toast")).toContainText("Deshecho (2 cambios)");
  expect(await requests(page, "POST api/agent/runs/")).toEqual(["POST api/agent/runs/run-1/undo"]);
});

test("the log's Undo of a request whose changes were changed again since says so in words, and it can still be asked (task 209)", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/runs": [RUNS],
      "POST api/agent/runs/:id/undo": [{ __status: 409, error: "cannot-undo" }],
    },
  });
  await page.getByRole("button", { name: /^Conversación/ }).click();
  await page.getByRole("button", { name: "Registro", exact: true }).last().click();
  const undo = page
    .locator(".log-list li")
    .first()
    .getByRole("button", { name: "Deshacer lo que hizo" });
  await undo.click();
  await expect(page.locator(".toast")).toContainText(
    "No se puede deshacer: no hizo cambios o han cambiado después",
  );
  await expect(undo).toBeVisible();
});

test("the Registro says what each run was and what came of it; quiet readings are one line", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: { "GET api/agent/runs": [RUNS_EXPLAINED], "GET api/agent/decisions": [ACCURACY] },
  });
  await page.getByRole("button", { name: /^Conversación/ }).click();
  await page.getByRole("button", { name: "Registro", exact: true }).last().click();
  const entries = page.locator(".agent-page > .log-list > li");
  await expect(entries).toHaveCount(5);
  await expect(entries.nth(0)).toContainText("«Apunta una tarea: llamar al taller el lunes»");
  await expect(entries.nth(0)).toContainText("Creó «Llamar al taller» en Tareas");
  // A mail's subject is outside text: shown as typed, never as markup.
  await expect(entries.nth(1).locator(".log-title")).toHaveText(
    "Correo «<b>Actas</b> de la reunión inventada del departamento con un asunto muy largo que no cabe»",
  );
  await expect(entries.nth(1).locator("b")).toHaveCount(0);
  await expect(entries.nth(1)).toContainText("de Coordinación de ejemplo");
  await expect(entries.nth(1)).toContainText("1 propuesta pendiente · 1 propuesta aceptada");
  // Three mails with nothing to do: one line, opened on a click.
  await expect(entries.nth(2)).toContainText("3 lecturas sin nada que hacer");
  await expect(entries.nth(2).locator(".log-group")).toHaveCount(0);
  await entries.nth(2).locator(".log-head").first().click();
  await expect(entries.nth(2).locator(".log-group > li")).toHaveCount(3);
  await expect(entries.nth(2).locator(".log-group")).toContainText("Nada que hacer");
  // A run of the retired Markdown mirror: named by its origin, never by a vault path (I-08, D-17).
  await expect(entries.nth(3)).toContainText("Cambio en Obsidian");
  await expect(entries.nth(3)).not.toContainText(".md");
  await expect(entries.nth(3)).toContainText("1 propuesta rechazada");
  await expect(entries.nth(4)).toContainText("Creó «Revisar actas» en Docencia (deshecho)");
  // Undo only where something is left to undo.
  const undo = page.getByRole("button", { name: "Deshacer lo que hizo" });
  await expect(undo).toHaveCount(1);
  await expect(entries.nth(0).getByRole("button", { name: "Deshacer lo que hizo" })).toBeVisible();
  // «Acierto» (docs/fiabilidad.md): each area's decisions, and by level on a click.
  const acc = page.locator(".log-accuracy");
  await expect(acc.locator(".log-area").nth(0)).toContainText(
    "Colecciones24 decisiones · 20 solas · 4 preguntadas · 0 sin decidir · acierto 19 de 20 (95 %)",
  );
  await expect(acc.locator(".log-area").nth(1)).toContainText("Campos");
  await expect(acc.locator(".log-area").nth(1)).toContainText("sin juzgar aún");
  await expect(acc.locator(".log-area").nth(2)).toContainText(
    "Aceptar propuestas24 decisiones · 0 solas · 24 preguntadas · 0 sin decidir · acierto 20 de 20 (100 %)",
  );
  await acc.getByRole("button", { name: "Por nivel" }).first().click();
  await expect(acc.locator(".log-levels li")).toHaveText([
    "0,6–0,7: 1 de 2",
    "0,7–0,8: 3 de 3",
    "0,8–0,9: 5 de 5",
    "0,9–1: 10 de 10",
  ]);
  await page.screenshot({ path: "e2e-boni/screenshots/registro.png" });
});

test("«Decisiones» in Settings: each area's accuracy, with nothing decided alone, and «Aprender»", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/decisions": [ACCURACY],
      "PUT api/agent/learning": [{ ...ACCURACY, learning: false }],
    },
  });
  await page.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  const modal = page.locator(".modal");
  await modal.getByRole("tab", { name: "Decisiones" }).click();
  await expect(modal.getByRole("heading", { name: "Decisiones" })).toBeVisible();
  const rows = modal.locator(".settings-pane .setting");
  await expect(rows).toHaveCount(4);
  // «Aprender» first (docs/preferencias.md §5): on, a switch.
  await expect(rows.nth(0)).toContainText("Aprender");
  // An area: its accuracy, no switch (what an automation does without asking is chosen in its own steps).
  await expect(rows.nth(1)).toContainText("Colecciones");
  await expect(rows.nth(1)).toContainText("acierto 19 de 20 (95 %)");
  await expect(rows.nth(1).getByRole("checkbox")).toHaveCount(0);
  await expect(rows.nth(2)).toContainText("sin juzgar aún");
  await expect(rows.nth(3)).toContainText("Aceptar propuestas");
  await expect(rows.nth(3)).toContainText("acierto 20 de 20 (100 %)");
  await expect(rows.nth(3).getByRole("checkbox")).toHaveCount(0);
  // «Aprender» off: no learner suggests anything on its own (A-14).
  const learn = modal.getByRole("checkbox", { name: "Aprender" });
  await expect(learn).toBeChecked();
  await learn.uncheck();
  await expect(learn).not.toBeChecked();
  expect(await requests(page, "PUT api/agent/learning")).toEqual([
    'PUT api/agent/learning {"on":false}',
  ]);
  await page.screenshot({ path: `${SHOTS}/decisions.png` });
});

test("what the AI sees: the owner chooses per collection in Settings", async ({ page }) => {
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/visibility": [VISIBILITY],
      "PUT api/agent/visibility/:type": [{ id: "t_proyecto", level: "restricted" }],
    },
  });
  await page.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  const modal = page.locator(".modal");
  // Settings open on the account; each section is one tab.
  await expect(modal.getByRole("tab", { name: "Cuenta" })).toHaveAttribute("aria-selected", "true");
  await modal.getByRole("tab", { name: "Privacidad" }).click();
  await expect(modal.getByRole("heading", { name: "Privacidad" })).toBeVisible();
  const row = (name: string) => modal.getByRole("combobox", { name });
  await expect(row("Diario")).toHaveValue("restricted");
  await expect(row("Movimientos")).toHaveValue("opaque");
  await row("Proyectos").selectOption("restricted");
  await expect(row("Proyectos")).toHaveValue("restricted");
  expect(await requests(page, "PUT api/agent/visibility")).toEqual([
    'PUT api/agent/visibility/t_proyecto {"level":"restricted"}',
  ]);
  await page.screenshot({ path: `${SHOTS}/agent-visibility.png` });

  // With the agent off it says so, and offers nothing to change.
  const off = await page.context().newPage();
  await openApp(off, "/?still");
  await off.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  await off.locator(".modal").getByRole("tab", { name: "Privacidad" }).click();
  await expect(off.locator(".modal")).toContainText("El agente está apagado en el servidor.");
  await expect(off.locator(".modal").getByRole("combobox")).toHaveCount(0);
  await off.close();
});

const openPrivacy = async (page: Page) => {
  await page.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  const modal = page.locator(".modal");
  await modal.getByRole("tab", { name: "Privacidad" }).click();
  return modal;
};
const asSeen = (level: string, set: string | null) => ({
  types: ACCESS.types.map((x) => ({
    ...x,
    actors: x.actors.map((a) => (a.kind === "automation" ? { ...a, set, level } : a)),
  })),
});

test("DT-20: Privacidad lists who else reaches each collection, and the owner gives each one less", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/visibility": [VISIBILITY],
      "GET api/agent/access": [ACCESS, asSeen("propose", "propose"), ACCESS],
      "PUT api/agent/access/:type": [{ id: "t_proyecto", actors: [] }],
    },
  });
  const modal = await openPrivacy(page);
  const who = (name: string) => modal.getByRole("button", { name: `Quién llega: ${name}` });
  // Closed, one line says who; a collection nobody else reaches has none.
  await expect(who("Proyectos")).toHaveAttribute("aria-expanded", "false");
  await expect(who("Proyectos")).toContainText(
    "1 con menos · lector, portatil, Revisar proyectos, Correo",
  );
  await expect(who("Diario")).toBeVisible();
  await expect(who("Movimientos")).toHaveCount(0);
  await who("Proyectos").click();
  const row = (name: string) =>
    modal.getByRole("combobox", { name: `${name}, Proyectos`, exact: true });
  await expect(row("lector")).toHaveValue("admin");
  await expect(row("portatil")).toHaveValue("read");
  await expect(row("Correo").locator("option")).toHaveText(["Escribe", "Nada"]);
  await expect(row("Revisar proyectos").locator("option")).toHaveText([
    "Escribe",
    "Propone",
    "Lee",
    "Nada",
  ]);
  await page.screenshot({ path: `${SHOTS}/access.png` });
  await row("Revisar proyectos").selectOption("propose");
  await expect(row("Revisar proyectos")).toHaveValue("propose");
  await expect(who("Proyectos")).toContainText("2 con menos");
  // Its first choice takes the limit away.
  await row("Revisar proyectos").selectOption("write");
  await expect(who("Proyectos")).toContainText("1 con menos");
  expect(await requests(page, "PUT api/agent/access")).toEqual([
    'PUT api/agent/access/t_proyecto {"actor":"automation:a_ejemplo","level":"propose"}',
    'PUT api/agent/access/t_proyecto {"actor":"automation:a_ejemplo","level":null}',
  ]);
  // One held back by what the AI sees of the collection says what it can do now.
  await who("Diario").click();
  await expect(modal).toContainText(
    "Asistente conectado · Ahora: Nada, por lo que ve la IA de esta colección",
  );
});

test("DT-20: a refused level goes back to what the server has, and a server from before shows no list", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/visibility": [VISIBILITY],
      "GET api/agent/access": [ACCESS],
      "PUT api/agent/access/:type": [{ __status: 403, error: "personal-device-only" }],
    },
  });
  const modal = await openPrivacy(page);
  await modal.getByRole("button", { name: "Quién llega: Proyectos" }).click();
  const row = modal.getByRole("combobox", { name: "lector, Proyectos", exact: true });
  await row.selectOption("none");
  await expect(page.locator(".toast")).toContainText(
    "Solo se puede cambiar desde un dispositivo personal",
  );
  await expect(row).toHaveValue("admin");

  const before = await page.context().newPage();
  await openApp(before, "/?still", {
    agent: {
      "GET api/agent/visibility": [VISIBILITY],
      "GET api/agent/access": [{ __status: 404, error: "not-found" }],
    },
  });
  const old = await openPrivacy(before);
  await expect(old.getByRole("combobox", { name: "Proyectos" })).toHaveValue("visible");
  await expect(old.getByRole("button", { name: /Quién llega/ })).toHaveCount(0);
  await expect(old.locator(".load-failed")).toHaveCount(0);
  await before.close();
});

test("DT-20: with no connection the choice goes back and it is said; opened again, or changed on another device, it shows what the server has", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/visibility": [VISIBILITY],
      "GET api/agent/access": [ACCESS, asSeen("read", "read"), asSeen("none", "none")],
      "PUT api/agent/access/:type": [{ id: "t_proyecto", actors: [] }],
    },
  });
  const modal = await openPrivacy(page);
  const row = (name: string) =>
    modal.getByRole("combobox", { name: `${name}, Proyectos`, exact: true });
  await modal.getByRole("button", { name: "Quién llega: Proyectos" }).click();
  await expect(row("Revisar proyectos")).toHaveValue("write");
  // Offline: neither the change nor the list can be asked.
  await fault(page, { on: "" });
  await row("Revisar proyectos").selectOption("propose");
  await expect(page.locator(".toast")).toContainText("No se pudo guardar");
  await expect(row("Revisar proyectos")).toHaveValue("write");
  await fault(page, null);
  // Meanwhile another device chose «Lee»: after a change here, the list is the server's.
  await row("lector").selectOption("propose");
  await expect(row("Revisar proyectos")).toHaveValue("read");
  // A choice is sent as it is made: the list closed right after has nothing to lose, and opens as the server has it.
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  await openPrivacy(page);
  await modal.getByRole("button", { name: "Quién llega: Proyectos" }).click();
  await expect(row("Revisar proyectos")).toHaveValue("none");
});

test("DT-20: the list by keyboard, and in English", async ({ page }) => {
  await openApp(page, "/?still", {
    language: "en",
    agent: { "GET api/agent/visibility": [VISIBILITY], "GET api/agent/access": [ACCESS] },
  });
  await page.locator(".sidebar").getByRole("button", { name: "Settings" }).click();
  const modal = page.locator(".modal");
  await modal.getByRole("tab", { name: "Privacy" }).click();
  await modal.getByRole("combobox", { name: "Proyectos", exact: true }).focus();
  await page.keyboard.press("Tab");
  const who = modal.getByRole("button", { name: "Who reaches it: Proyectos" });
  await expect(who).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(modal).toContainText("Connected assistant");
  await page.keyboard.press("Tab");
  const lector = modal.getByRole("combobox", { name: "lector, Proyectos", exact: true });
  await expect(lector).toBeFocused();
  await expect(lector.locator("option")).toHaveText([
    "Manages",
    "Writes",
    "Proposes",
    "Reads",
    "Knows it exists",
    "Nothing",
  ]);
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  await expect(page.locator(".sidebar").getByRole("button", { name: "Settings" })).toBeFocused();
});

/** «Libros», whose columns the app knows, reached by one assistant that has these parts of it limited. */
const books = (parts: object[], more: object = {}) => ({
  id: "t_libro",
  actors: [
    {
      actor: "mcp:lector",
      kind: "assistant",
      name: "lector",
      most: "admin",
      set: null,
      level: parts.length ? "write" : "admin",
      options: ["none", "know", "read", "propose", "write"],
      parts,
      above: 0,
      partOptions: ["none", "read", "propose"],
      needs: ["f_titulo"],
      ...more,
    },
  ],
});
const BOOKS = { types: [{ id: "t_libro", name: "Libros", level: "visible", count: 3 }] };
const PAGES = { id: "g_1", field: "f_paginas", filter: null, level: "none" };
const READ = {
  id: "g_2",
  field: null,
  filter: [{ field: "f_estado", op: "is", value: "o_leido" }],
  level: "read",
};

test("D-100: Privacidad limits an assistant in a field and in the rows a filter matches", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/visibility": [BOOKS],
      "GET api/agent/access": [
        { types: [books([])] },
        { types: [books([PAGES])] },
        { types: [books([PAGES, READ])] },
        { types: [books([{ ...PAGES, level: "read" }, READ])] },
        { types: [books([READ])] },
      ],
      "PUT api/agent/access/:type": [
        books([PAGES]),
        books([PAGES, READ]),
        books([{ ...PAGES, level: "read" }, READ]),
        books([READ]),
      ],
    },
  });
  const modal = await openPrivacy(page);
  const who = modal.getByRole("button", { name: "Quién llega: Libros" });
  await who.click();
  await modal.getByRole("button", { name: "Partes…: lector, Libros" }).click();
  const box = page.getByRole("dialog", { name: "lector en «Libros»" });
  await expect(box).toContainText("Ninguna: en toda la colección puede lo mismo.");

  // A field: the title is offered only with what leaves it readable, for a record with no title is nothing.
  await box.getByRole("button", { name: "Limitar un campo" }).click();
  const field = box.getByRole("combobox", { name: "Campo" });
  const level = box.getByRole("combobox", { name: "Qué puede hacer" });
  await field.selectOption({ label: "Título" });
  await expect(level.locator("option")).toHaveText(["Propone", "Lee"]);
  await field.selectOption({ label: "Páginas" });
  await level.selectOption({ label: "Nada" });
  await expect(box).toContainText("Es como si no existiera");
  await box.getByRole("button", { name: "Guardar" }).click();
  await expect(box.locator(".rule-row")).toHaveText([/^Campo Páginas/]);

  // The rows of a filter: not saved until it says what it compares with.
  await box.getByRole("button", { name: "Limitar con un filtro" }).click();
  const save = box.getByRole("button", { name: "Guardar" });
  await expect(save).toBeDisabled();
  await box.getByRole("combobox", { name: "Valor" }).selectOption({ label: "Leído" });
  await level.selectOption({ label: "Lee" });
  await page.screenshot({ path: `${SHOTS}/access-parts.png` });
  await save.click();
  await expect(box.locator(".rule-row")).toHaveCount(2);
  await expect(box.locator(".rule-row").last()).toContainText("Estado es Leído");

  // Another level, and none of them any more.
  await box.getByRole("combobox", { name: "Campo Páginas" }).selectOption({ label: "Lee" });
  await expect(box.getByRole("combobox", { name: "Campo Páginas" })).toHaveValue("read");
  await box.getByRole("button", { name: "Quitar el límite: Campo Páginas" }).click();
  await expect(box.locator(".rule-row")).toHaveCount(1);
  expect(await requests(page, "PUT api/agent/access")).toEqual(
    [
      { field: "f_paginas", level: "none" },
      { filter: [{ field: "f_estado", op: "is", value: "o_leido" }], level: "read" },
      { id: "g_1", level: "read" },
      { id: "g_1", level: null },
    ].map(
      (part) => `PUT api/agent/access/t_libro ${JSON.stringify({ actor: "mcp:lector", part })}`,
    ),
  );

  // Esc closes it alone; what is under it says how many there are, and what they cost.
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
  await expect(modal.getByRole("button", { name: "1 parte: lector, Libros" })).toBeFocused();
  await expect(who).toContainText("1 con menos · lector");
  await expect(modal).toContainText("Ahora: Escribe, porque tiene partes limitadas");
});

test("D-100: a refused part leaves the list as it was, one whose column is gone can be taken away, and a server from before offers none", async ({
  page,
}) => {
  const gone = { ...PAGES, field: "f_borrada" };
  const odd = { ...READ, filter: [{ join: "or", rules: READ.filter }] };
  const turned = { ...READ, id: "g_3", all: "unread" };
  const blind = { ...READ, id: "g_4", all: "unseen" };
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/visibility": [BOOKS],
      "GET api/agent/access": [{ types: [books([gone, odd, turned, blind], { above: 2 })] }],
      "PUT api/agent/access/:type": [{ __status: 403, error: "personal-device-only" }],
    },
  });
  const modal = await openPrivacy(page);
  await modal.getByRole("button", { name: "Quién llega: Libros" }).click();
  await modal.getByRole("button", { name: "4 partes: lector, Libros" }).click();
  const box = page.getByRole("dialog", { name: "lector en «Libros»" });
  await expect(box).toContainText("2 partes limitadas en las colecciones que contienen a esta");
  const rows = box.locator(".rule-row");
  await expect(rows.first()).toContainText("Columna borrada");
  await expect(rows.nth(1)).toContainText("Un filtro que esta versión de Boni no sabe leer");
  // It cannot be edited as another filter than it is; at another level it stays the one it is.
  await expect(rows.nth(1).getByRole("button", { name: /^Editar/ })).toHaveCount(0);
  await rows.nth(1).getByRole("combobox").selectOption({ label: "Nada" });
  await expect
    .poll(() => requests(page, "PUT api/agent/access"))
    .toEqual([
      `PUT api/agent/access/t_libro ${JSON.stringify({ actor: "mcp:lector", part: { id: "g_2", level: "none" } })}`,
    ]);
  // One that holds for every record says so, and why.
  await expect(rows.nth(2)).toContainText("Una columna suya ha cambiado: limita todos");
  await expect(rows.nth(3)).toContainText("Pregunta por algo que no ve: limita todos");
  await page.screenshot({ path: `${SHOTS}/access-parts-all.png` });
  await rows
    .first()
    .getByRole("button", { name: /^Quitar el límite/ })
    .click();
  await expect(page.locator(".toast")).toContainText(
    "Solo se puede cambiar desde un dispositivo personal",
  );
  await expect(rows).toHaveCount(4);

  const before = await page.context().newPage();
  const [reached] = books([]).actors;
  const {
    parts: _p,
    above: _a,
    partOptions: _o,
    needs: _n,
    ...old
  } = reached as object as Record<string, unknown>;
  await openApp(before, "/?still", {
    agent: {
      "GET api/agent/visibility": [BOOKS],
      "GET api/agent/access": [{ types: [{ id: "t_libro", actors: [old] }] }],
    },
  });
  const own = await openPrivacy(before);
  await own.getByRole("button", { name: "Quién llega: Libros" }).click();
  await expect(own.getByRole("combobox", { name: "lector, Libros" })).toHaveValue("admin");
  await expect(own.getByRole("button", { name: /^Partes/ })).toHaveCount(0);
  await before.close();
});

test("D-100: with no connection a part is not saved and stays in its form; saved, the list has what another device limited, and a reload halfway saves nothing", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/visibility": [BOOKS],
      "GET api/agent/access": [{ types: [books([])] }, { types: [books([PAGES, READ])] }],
      // Meanwhile another device limited the read ones: the answer brings both.
      "PUT api/agent/access/:type": [books([PAGES, READ])],
    },
  });
  const modal = await openPrivacy(page);
  await modal.getByRole("button", { name: "Quién llega: Libros" }).click();
  await modal.getByRole("button", { name: "Partes…: lector, Libros" }).click();
  const box = page.getByRole("dialog", { name: "lector en «Libros»" });
  await box.getByRole("button", { name: "Limitar un campo" }).click();
  const field = box.getByRole("combobox", { name: "Campo" });
  await field.selectOption({ label: "Páginas" });
  await fault(page, { on: "" });
  await box.getByRole("button", { name: "Guardar" }).click();
  await expect(page.locator(".toast")).toContainText("No se pudo guardar");
  await expect(field).toHaveValue("f_paginas");
  await fault(page, null);
  await box.getByRole("button", { name: "Guardar" }).click();
  await expect(box.locator(".rule-row")).toHaveCount(2);
  await expect(box.locator(".rule-row").last()).toContainText("Estado es Leído");

  // Over the conditions a filter may have, it says so and is not sent.
  await box.getByRole("button", { name: "Limitar con un filtro" }).click();
  await box.getByRole("combobox", { name: "Valor" }).selectOption({ label: "Leído" });
  const save = box.getByRole("button", { name: "Guardar" });
  await expect(save).toBeEnabled();
  for (let i = 0; i < 20; i++) await box.getByRole("button", { name: "Añadir filtro" }).click();
  await expect(box).toContainText("Como mucho 20 condiciones.");
  await expect(save).toBeDisabled();

  await page.reload();
  await expect(page.locator(".sidebar")).toBeVisible();
  await expect(box).toHaveCount(0);
  expect(await requests(page, "PUT api/agent/access")).toEqual([]);
});

test("D-100: the parts on a phone in English, with long names and by keyboard", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const long = "asistente-del-ordenador-de-la-biblioteca-de-la-facultad";
  const words = "una condición con un valor larguísimo que no cabe en una línea del teléfono";
  const wide = { ...READ, filter: [{ field: "f_titulo", op: "contains", value: words }] };
  await openApp(page, "/?still", {
    language: "en",
    agent: {
      "GET api/agent/visibility": [BOOKS],
      "GET api/agent/access": [{ types: [books([PAGES, wide], { name: long })] }],
    },
  });
  await page.getByRole("button", { name: "Settings" }).first().click();
  const modal = page.locator(".modal");
  await modal.getByRole("tab", { name: "Privacy" }).click();
  await modal.getByRole("button", { name: "Who reaches it: Libros" }).click();
  const open = modal.getByRole("button", { name: `2 parts: ${long}, Libros` });
  expect((await open.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(36);
  await page.screenshot({ path: `${SHOTS}/access-parts-phone-list.png` });
  await open.focus();
  await page.keyboard.press("Enter");
  const box = page.getByRole("dialog", { name: `${long} in “Libros”` });
  await expect(box).toContainText("Field Páginas");
  const fits = () =>
    box.evaluate((m) =>
      [m, ...m.querySelectorAll("*")].every((e) => e.getBoundingClientRect().right <= innerWidth),
    );
  expect(await fits()).toBe(true);
  for (const name of ["Limit with a filter", "Remove the limit: Field Páginas"])
    expect((await box.getByRole("button", { name }).boundingBox())?.height).toBeGreaterThanOrEqual(
      44,
    );
  // What each part is stands over its controls, whole.
  const said = await box.locator(".rule-when").last().boundingBox();
  const chosen = await box.locator(".rule-row").last().getByRole("combobox").boundingBox();
  expect((said?.y ?? 0) + (said?.height ?? 0)).toBeLessThanOrEqual(chosen?.y ?? 0);
  await box.getByRole("button", { name: "Limit with a filter" }).click();
  await page.screenshot({ path: `${SHOTS}/access-parts-phone.png` });
  expect(await fits()).toBe(true);
  // Tab stays in it.
  for (let i = 0; i < 14; i++) await page.keyboard.press("Tab");
  expect(await box.evaluate((m) => m.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
  await expect(open).toBeFocused();
});

test("DT-20: a mailbox kept from writing in its collection says so in Ajustes → Correo", async ({
  page,
}) => {
  const { mail } = MAIL;
  const shut = { mail: { ...mail, state: { ...mail.state, lastError: "fetch-closed" } } };
  for (const [language, settings, tab, words, width] of [
    ["es", "Ajustes", "Correo", "Privacidad no deja que el correo escriba en su colección.", 1280],
    ["en", "Settings", "Mail", "Privacy does not let mail write in its collection.", 1280],
    ["es", "Ajustes", "Correo", "Privacidad no deja que el correo escriba en su colección.", 360],
  ] as const) {
    const at = await page.context().newPage();
    await at.setViewportSize({ width, height: 780 });
    await openApp(at, "/?still", { language, agent: { "GET api/mail": [shut] } });
    await at.getByRole("button", { name: settings }).first().click();
    const modal = at.locator(".modal");
    await modal.getByRole("tab", { name: tab }).click();
    const line = modal.getByText(words);
    await expect(line).toBeVisible();
    const over = await line.evaluate((e) => e.getBoundingClientRect().right - innerWidth);
    expect(over).toBeLessThanOrEqual(0);
    await at.close();
  }
});

test("DT-20: what a connected assistant proposes says in its card who proposes it", async ({
  page,
}) => {
  const [first] = PROPOSALS.proposals;
  const card = { ...(first as { card: object }).card, by: "lector" };
  await openApp(page, "/?still", {
    agent: { "GET api/agent/proposals": [{ proposals: [{ ...first, card }] }] },
  });
  await openInboxPage(page);
  await expect(page.locator(".inbox-card .inbox-kind")).toHaveText("Propuesta · Lo propone lector");
  const small = await page.context().newPage();
  await small.setViewportSize({ width: 390, height: 844 });
  await openApp(small, "/?still", {
    language: "en",
    agent: { "GET api/agent/proposals": [{ proposals: [{ ...first, card }] }] },
  });
  await small
    .getByRole("button", { name: /^Inbox/ })
    .first()
    .click();
  await expect(small.locator(".inbox-card .inbox-kind")).toHaveText(
    "Proposal · lector proposes it",
  );
  await small.close();
});

test("DT-20: on the phone each one's name and its level fit, and the choice is as easy to press", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/visibility": [VISIBILITY],
      "GET api/agent/access": [ACCESS],
    },
  });
  await page.getByRole("button", { name: "Ajustes" }).first().click();
  const modal = page.locator(".modal");
  await modal.getByRole("tab", { name: "Privacidad" }).click();
  await modal.getByRole("button", { name: "Quién llega: Proyectos" }).click();
  const row = modal.getByRole("combobox", { name: "Revisar proyectos, Proyectos", exact: true });
  await expect(row).toBeVisible();
  const box = await row.boundingBox();
  expect((box?.x ?? 0) + (box?.width ?? 999)).toBeLessThanOrEqual(360);
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(36);
  expect(
    await modal.evaluate((m) =>
      [...m.querySelectorAll("*")].some((e) => e.scrollWidth > innerWidth),
    ),
  ).toBe(false);
  await page.screenshot({ path: `${SHOTS}/access-phone.png` });
});

test("on the phone, Boni is the third tab", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page, "/?still", { agent: { "POST api/agent/turn": [TEXT_REPLY] } });
  await page.getByRole("button", { name: "Boni" }).click();
  await expect(page.locator(".m-title")).toHaveText("Boni");
  const box = page.getByRole("textbox", { name: "Escribe a Boni…" });
  await box.fill("resume el último correo");
  await page.getByRole("button", { name: "Enviar" }).click();
  await expect(page.locator(".turn-answer")).toContainText("Gastado este mes");
  await page.screenshot({ path: `${SHOTS}/agent-phone.png` });
});

test("the mailbox in Settings: a wrong password is said, a good one connects; collections and check", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/visibility": [VISIBILITY],
      "GET api/mail": [{ mail: null }],
      "PUT api/mail": [{ __status: 400, error: "auth" }, MAIL, MAIL],
      "POST api/mail/check": [MAIL],
      "POST api/mail/reread": [{ mails: 4, withdrawn: 6 }],
    },
  });
  await page.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  const modal = page.locator(".modal");
  await modal.getByRole("tab", { name: "Correo" }).click();
  await expect(modal.getByRole("heading", { name: "Correo" })).toBeVisible();
  await modal.getByLabel("Servidor IMAP").fill("imap.example.com");
  await modal.getByLabel("Usuario", { exact: true }).last().fill("ejemplo@example.com");
  await modal.getByLabel("Contraseña de aplicación").fill("mala");
  await modal.getByRole("button", { name: "Conectar" }).click();
  await expect(modal.locator(".form-error")).toHaveText(
    "El servidor no acepta el usuario o la contraseña.",
  );
  await modal.getByLabel("Contraseña de aplicación").fill("abcdabcdabcdabcd");
  await modal.getByRole("button", { name: "Conectar" }).click();
  await expect(modal).toContainText("Conectado: ejemplo@example.com");
  await expect(modal).toContainText("12 correos");
  // The groups start closed, each with what is inside in one line.
  const collections = modal.getByRole("button", { name: /Colecciones de destino/ });
  await expect(collections).toHaveAttribute("aria-expanded", "false");
  await expect(collections).toContainText("Proyectos");
  await collections.click();
  // The mail collection itself is never a destination; hidden collections are not offered.
  await expect(modal.getByRole("checkbox", { name: "Proyectos" })).toBeChecked();
  await expect(modal.getByRole("checkbox", { name: "Diario" })).toHaveCount(0);
  await modal.getByRole("checkbox", { name: "Movimientos" }).check();
  await modal.getByRole("button", { name: "Guardar colecciones" }).click();
  await expect(modal.getByRole("button", { name: "Guardar colecciones" })).toBeDisabled();
  await modal.getByRole("button", { name: "Comprobar ahora" }).click();
  const puts = await requests(page, "PUT api/mail");
  expect(puts[0]).toContain('"password":"mala"');
  expect(puts[2]).toContain('"collections":["t_proyecto","t_movimiento"]');
  expect(puts[2]).not.toContain("password");
  expect(await requests(page, "POST api/mail/check")).toHaveLength(1);
  // Read again the last days' mail (under "Más opciones"): the days chosen go to the server, a toast
  // says how many.
  await expect(modal.getByLabel("Días")).toHaveCount(0);
  await modal.getByRole("button", { name: "Más opciones" }).click();
  await modal.getByLabel("Días").selectOption("14");
  await modal.getByRole("button", { name: "Leer", exact: true }).click();
  await expect(page.getByText("Correos que se vuelven a leer: 4")).toBeVisible();
  expect(await requests(page, "POST api/mail/reread")).toEqual([
    'POST api/mail/reread {"days":14}',
  ]);
  await page.screenshot({ path: `${SHOTS}/agent-mail-settings.png` });
});

test("AU-250 · «Autenticación» in Settings › Correo: the servers his mail shows with their counts, «Ninguno» first; a pick is saved, and one no longer seen says that Boni asks", async ({
  page,
}) => {
  const servers = [
    { id: "mx.ejemplo.net", count: 187 },
    { id: "relay.example.org", count: 13 },
    // Not an authserv-id as kept: never offered, nothing of it painted.
    { id: "<b>falso</b>", count: 99 },
  ];
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/visibility": [VISIBILITY],
      "GET api/mail": [MAIL],
      "GET api/mail/authserv": [
        { servers, trusted: null, seen: false },
        { servers: servers.slice(1), trusted: "mx.ejemplo.net", seen: false },
      ],
      "PUT api/mail/authserv": [{ servers, trusted: "mx.ejemplo.net", seen: true }],
    },
  });
  await page.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  const modal = page.locator(".modal");
  await modal.getByRole("tab", { name: "Correo" }).click();
  const select = modal.getByRole("combobox", { name: "Autenticación" });
  await expect(select).toHaveValue("");
  await expect(select.locator("option")).toHaveText([
    "Ninguno",
    "mx.ejemplo.net · 187",
    "relay.example.org · 13",
  ]);
  await expect(modal.locator("b")).toHaveCount(0);
  // Refused, or with no network: it is said, and «Ninguno» is still the one there is.
  for (const way of [{ status: 500, error: "server" }, {}]) {
    await fault(page, { on: "PUT api/mail/authserv", ...way });
    await select.selectOption("mx.ejemplo.net");
    await expect(page.locator(".toast")).toContainText(way.status ? "No se " : "Sin conexión");
    await expect(select).toHaveValue("");
  }
  await fault(page, null);
  await select.selectOption("mx.ejemplo.net");
  await expect(page.getByText("Autenticación guardada")).toBeVisible();
  await expect(select).toHaveValue("mx.ejemplo.net");
  expect((await requests(page, "PUT api/mail/authserv")).slice(2)).toEqual([
    'PUT api/mail/authserv {"id":"mx.ejemplo.net"}',
  ]);
  // Back later, the server he picked is no longer in his last mails: still his, and a line says Boni asks.
  await modal.getByRole("tab", { name: "Cuenta" }).click();
  await modal.getByRole("tab", { name: "Correo" }).click();
  await expect(select).toHaveValue("mx.ejemplo.net");
  await expect(modal.getByRole("note")).toHaveText(
    "mx.ejemplo.net no aparece en tus últimos 200 correos: mientras no aparezca, Boni pregunta siempre.",
  );
  await expect(select.locator("option", { hasText: "mx.ejemplo.net" })).toBeDisabled();
});

test("the reading guide: his words saved, rules added and removed, examples only removed", async ({
  page,
}) => {
  const saved = {
    guide: { ...GUIDE.guide, instructions: "Solo lo que me pidan a mí." },
  };
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/visibility": [VISIBILITY],
      "GET api/mail": [MAIL],
      "GET api/mail/guide": [GUIDE],
      "PUT api/mail/guide": [
        saved,
        {
          guide: {
            ...saved.guide,
            rules: [...saved.guide.rules, { id: "r3", from: "@x.example.com", action: "skip" }],
          },
        },
        { guide: { ...saved.guide, examples: [] } },
      ],
    },
  });
  await page.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  const modal = page.locator(".modal");
  await modal.getByRole("tab", { name: "Correo" }).click();
  const guideHead = modal.getByRole("button", { name: /Guía de lectura/ });
  await expect(guideHead).toContainText("Con indicaciones · Reglas: 2 · Ejemplos: 1");
  await guideHead.click();
  const text = modal.locator("#mail-guide-text");
  await expect(text).toHaveValue(GUIDE.guide.instructions);
  await expect(modal).toContainText("@lista.example.com");
  await expect(modal).toContainText("No leer nunca");
  await expect(modal).toContainText("Siempre a Proyectos");
  await expect(modal).toContainText("Confirmar la sala a Lucía");
  await text.fill("Solo lo que me pidan a mí.");
  await modal.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByText("Guía guardada")).toBeVisible();
  // A wrong sender is said (the server refuses it); a good one is added.
  await modal.getByLabel("Dirección o @dominio").fill("nadie");
  await modal.getByRole("button", { name: "Añadir", exact: true }).click();
  await expect(modal.locator(".form-error")).toContainText("Escribe una dirección");
  await modal.getByLabel("Dirección o @dominio").fill("@x.example.com");
  await modal.getByRole("button", { name: "Añadir", exact: true }).click();
  await expect(modal).toContainText("@x.example.com");
  // The example is removed by keeping the others (none).
  await modal.getByRole("button", { name: "Quitar" }).last().click();
  await expect(modal).not.toContainText("Confirmar la sala a Lucía");
  const puts = await requests(page, "PUT api/mail/guide");
  expect(puts[0]).toContain('"instructions":"Solo lo que me pidan a mí."');
  expect(puts[2]).toContain('"from":"@x.example.com","action":"skip"');
  expect(puts[3]).toContain('"keepExamples":[]');
  await modal.locator("#mail-guide-text").scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/agent-mail-guide.png` });
});

test("AU-249 · once «Leer correo» is an automation, Ajustes → Correo keeps the mailbox and has «Leer correo · Abrir», which opens it; its collections and guide are no longer there", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    automations: [{ id: "leer-correo", name: "Leer correo", trigger: "boni.mailArrives" }],
    agent: {
      "GET api/agent/visibility": [VISIBILITY],
      "GET api/mail": [{ mail: { ...MAIL.mail, automation: "leer-correo" } }],
      "GET api/mail/guide": [GUIDE],
    },
  });
  await page.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  const modal = page.locator(".modal");
  await modal.getByRole("tab", { name: "Correo" }).click();
  await expect(modal).toContainText("ejemplo@example.com");
  await expect(modal.getByRole("button", { name: /Guía de lectura/ })).toHaveCount(0);
  await expect(modal.getByRole("button", { name: /Colecciones de destino/ })).toHaveCount(0);
  await expect(modal.getByRole("button", { name: /Más opciones/ })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/agent-mail-automation.png` });
  await modal.getByRole("button", { name: "Abrir", exact: true }).click();
  await expect(modal).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Nombre de la automatización" })).toHaveValue(
    "Leer correo",
  );
});

test("the reviewer's suggestion: measured, shown with what it changes, added only when the owner says", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/visibility": [VISIBILITY],
      "GET api/mail": [MAIL_SUGGESTED],
      "GET api/mail/guide": [GUIDE],
      "POST api/mail/suggestion": [
        {
          guide: {
            ...GUIDE.guide,
            rules: [...GUIDE.guide.rules, MAIL_SUGGESTED.mail.state.suggestion.rules[0]],
          },
          mail: MAIL.mail,
        },
      ],
      "POST api/mail/review": [MAIL],
    },
  });
  await page.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  const modal = page.locator(".modal");
  await modal.getByRole("tab", { name: "Correo" }).click();
  // The guide's group opens by itself when a suggestion waits.
  const card = modal.getByRole("group", { name: "Sugerencia de la revisora" });
  await expect(card).toContainText("acertaría 37 de tus últimas 40 decisiones (ahora 31)");
  await expect(card).toContainText("@boletines.example.com: No leer nunca");
  await expect(card).toContainText("Ejemplo «Feria de empleo»: Nada que proponer");
  await page.screenshot({ path: `${SHOTS}/agent-mail-suggestion.png` });
  await card.getByRole("button", { name: "Añadir a la guía" }).click();
  await expect(card).toHaveCount(0);
  await expect(modal).toContainText("@boletines.example.com");
  expect(await requests(page, "POST api/mail/suggestion")).toEqual([
    'POST api/mail/suggestion {"id":"g-1","accept":true}',
  ]);
  // Review now with nothing clear: it says so.
  await modal.getByRole("button", { name: "Revisar ahora" }).click();
  await expect(page.getByText("Nada claro que sugerir por ahora")).toBeVisible();
});

test("the reviewer's suggestion in his words: «Cambiarlo…» puts it in his instructions, adds no rule", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/visibility": [VISIBILITY],
      "GET api/mail": [MAIL_SUGGESTED],
      "GET api/mail/guide": [GUIDE],
      "POST api/mail/suggestion": [{ guide: GUIDE.guide, mail: MAIL.mail }],
    },
  });
  await page.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  const modal = page.locator(".modal");
  await modal.getByRole("tab", { name: "Correo" }).click();
  const card = modal.getByRole("group", { name: "Sugerencia de la revisora" });
  await card.getByRole("button", { name: "Cambiarlo…" }).click();
  await expect(card).toHaveCount(0);
  // The suggestion, as a person would say it, at the end of his instructions, ready to rewrite and save.
  const text = modal.locator("#mail-guide-text");
  await expect(text).toHaveValue(
    `${GUIDE.guide.instructions}\nDe @boletines.example.com, nada.\n«Feria de empleo»: Nada que proponer.`,
  );
  await expect(text).toBeFocused();
  await expect(modal.getByRole("button", { name: "Guardar", exact: true })).toBeEnabled();
  expect(await requests(page, "POST api/mail/suggestion")).toEqual([
    'POST api/mail/suggestion {"id":"g-1","accept":false,"changed":true}',
  ]);
});

/** «Paquetes», from the «⋯» of «Automatizaciones» (AU-145): what was Ajustes → Extensiones. */
async function packages(page: Page) {
  await page.locator(".sidebar").getByRole("button", { name: "Automatizaciones" }).click();
  await page.locator(".flows-more").click();
  await page.getByRole("menuitem", { name: "Paquetes", exact: true }).click();
  return page.getByRole("dialog", { name: "Paquetes" });
}

test("AU-145 · what comes with Boni in «Paquetes»: what each does, on or off, and what it uses; Ajustes has no «Extensiones»", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/visibility": [VISIBILITY],
      "GET api/agent/extensions": [EXTENSIONS],
      "PUT api/agent/extensions/:id": [{ id: "correo", enabled: false }],
    },
  });
  const modal = await packages(page);
  await expect(modal.getByRole("checkbox", { name: "Correo" })).toBeChecked();
  await expect(modal.getByRole("checkbox", { name: "Plazos de los documentos" })).not.toBeChecked();
  // What it uses stays one click away, with whether it is still as it came.
  const uses = modal.getByRole("button", { name: /Qué usa/ }).first();
  await expect(uses).toContainText("Viene con Boni (versión 1)");
  await uses.click();
  await expect(modal).toContainText("Trae datos de: un buzón de correo (IMAP)");
  await expect(modal).toContainText("Busca: tareas, citas y eventos");
  await expect(modal).toContainText("Como mucho 150 lecturas de la IA al día");
  await modal.getByRole("checkbox", { name: "Correo" }).uncheck();
  await page.waitForTimeout(300);
  await expect(modal.getByRole("checkbox", { name: "Correo" })).not.toBeChecked();
  expect(await requests(page, "PUT api/agent/extensions")).toEqual([
    'PUT api/agent/extensions/correo {"enabled":false}',
  ]);
  await page.screenshot({ path: `${SHOTS}/agent-extensions.png` });
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  await page.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  await expect(page.locator(".modal").getByRole("tab", { name: "Privacidad" })).toBeVisible();
  await expect(page.locator(".modal").getByRole("tab", { name: "Extensiones" })).toHaveCount(0);
});

test("an extension proposed through the MCP: its card says what it asks for; the owner activates it, or goes back to the version before", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/visibility": [VISIBILITY],
      "GET api/agent/extensions": [
        {
          extensions: EXTENSIONS.extensions.map((x) =>
            x.id === "plazos" ? { ...x, enabled: true, previous: 2 } : x,
          ),
        },
      ],
      "GET api/agent/extensions/proposals": [EXTENSION_PROPOSALS, { proposals: [] }],
      "POST api/agent/extensions/:id/activate": [{ ok: true }],
      "POST api/agent/extensions/:id/revert": [{ ok: true }],
    },
  });
  const modal = await packages(page);
  const card = modal.getByRole("region", { name: "Paquete propuesto: Banco ING" });
  await expect(card).toContainText("La propone MCP · claude-ejemplo");
  await expect(card).toContainText("Lo que pide que no pedía la versión 1");
  for (const line of [
    "Código nuevo: «importar»",
    "Leer de Movimiento: fecha, importe",
    "Escribir en Movimiento: concepto",
    "Crear filas en Movimiento",
    "Preguntarte lo que no tenga claro",
  ])
    await expect(card.locator(".ext-proposal-asks")).toContainText(line);
  await expect(card).toContainText("No lee nada privado ni restringido.");
  await expect(card).toContainText("Sus pruebas: pasan 1 de 1");
  await expect(card).toContainText("«importar»: crearía 18 en Movimiento, te preguntaría 1");
  // Its code, folded, as plain text.
  await card.getByRole("button", { name: /Su código/ }).click();
  await expect(card.locator(".ext-proposal-code")).toContainText("function importar(input)");
  await page.screenshot({ path: `${SHOTS}/extension-proposal.png` });
  await card.getByRole("button", { name: "Activar la versión 2" }).click();
  await expect(card).toHaveCount(0);
  expect(await requests(page, "POST api/agent/extensions")).toEqual([
    "POST api/agent/extensions/banco/activate {}",
  ]);
  // The version before is one click away.
  await modal.getByRole("button", { name: "Volver a la versión 2" }).click();
  await expect
    .poll(() => requests(page, "POST api/agent/extensions/plazos"))
    .toEqual(["POST api/agent/extensions/plazos/revert {}"]);
});

test("the panel: questions and proposals in one queue as they came, each saying what it is (option A)", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/proposals": [{ proposals: [CARD_COMPACT] }],
      "GET api/agent/requests": [REQUESTS],
      "POST api/agent/requests/:id/answer": [DONE, DONE, ANSWER_GONE],
      "POST api/agent/requests/:id/dismiss": [{ dismissed: true }],
    },
  });
  const top = page.locator(".topbar").getByRole("button", { name: /^Bandeja/ });
  await expect(top).toHaveText("Bandeja (5)");
  await top.click();
  const panel = page.locator(".inbox-panel");
  const kinds = panel.locator(".inbox-card .inbox-kind");
  // In the order they arrived: q1 (3), the proposal (4), q2 (5), q3 (6), q4 (7).
  await expect(kinds).toHaveText([
    "Pregunta · caduca en 7 días",
    "Propuesta",
    "Pregunta · caduca en 7 días",
    "Pregunta · caduca en 7 días",
    "Pregunta · caduca en 7 días",
  ]);
  const q1 = panel.locator(".request-card").first();
  await expect(q1.locator(".request-prompt")).toHaveText("¿A qué colección va «Entrega de actas»?");
  // Where it came from, as text (no mark: the line itself says it is a mail; decided 2026-11-02), with "Ver correo".
  await expect(q1.locator(".inbox-source-text")).not.toHaveClass(/val-ext/);
  await expect(q1.locator(".inbox-source-text")).toContainText("Secretaría de ejemplo");
  await expect(q1.getByRole("button", { name: "Ver correo" })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/agent-requests.png` });

  await q1.getByRole("button", { name: "Gestiones" }).click();
  await expect(panel.locator(".request-card")).toHaveCount(3);
  const q2 = panel.locator(".request-card").first();
  await q2.getByRole("textbox", { name: "Responder" }).pressSequentially("Una funda de móvil");
  await q2.getByRole("button", { name: "Enviar" }).click();
  await expect(panel.locator(".request-card")).toHaveCount(2);
  await panel.locator(".request-card").first().getByRole("button", { name: "Descartar" }).click();
  await expect(panel.locator(".request-card")).toHaveCount(1);
  // One that no longer waits (answered elsewhere): it says so and can be taken out.
  const q4 = panel.locator(".request-card").first();
  await q4.getByRole("button", { name: "Sí" }).click();
  await expect(q4.locator(".decide-error")).toContainText("Pregunta cerrada");
  await q4.getByRole("button", { name: "Quitar" }).click();
  await expect(panel.locator(".request-card")).toHaveCount(0);
  await expect(top).toHaveText("Bandeja (1)");
  expect(await requests(page, "POST api/agent/requests/")).toEqual([
    'POST api/agent/requests/q1/answer {"choice":1}',
    'POST api/agent/requests/q2/answer {"text":"Una funda de móvil"}',
    "POST api/agent/requests/q3/dismiss",
    'POST api/agent/requests/q4/answer {"choice":0}',
  ]);
});

test("«Ver correo» shows the mail in the side panel as a mail client does, read only (D-22); Gmail opens that mail; the earlier mails of its thread (task 68)", async ({
  page,
}) => {
  // Where the host opens an outside address: here the browser's new tab, recorded instead of opened (task 55).
  await page.addInitScript(() => {
    (window as unknown as { __opened: string[] }).__opened = [];
    window.open = ((u: string | URL | undefined) => {
      (window as unknown as { __opened: string[] }).__opened.push(String(u));
      return null;
    }) as typeof window.open;
  });
  const GMAIL = "https://mail.google.com/mail/?authuser=ejemplo%40example.edu#all/18f0a1b2c3d4e5f6";
  // The same proposal also comes from an earlier mail of its thread.
  const threaded = {
    ...CARD_MAIL,
    card: {
      ...CARD_MAIL.card,
      earlier: [
        {
          from: "Coordinación de ejemplo",
          subject: "Actas: primera convocatoria",
          at: "2026-10-15T08:00:00Z",
          open: { type: "t_01m6correo", id: "m0" },
        },
      ],
    },
  };
  await openApp(page, "/?still", {
    mail: true,
    agent: {
      "GET api/agent/proposals": [{ proposals: [threaded] }],
      "GET api/mail": [MAIL],
      "GET api/mail/webmail/:id": [{ url: GMAIL }],
    },
  });
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  const card = page.locator(".inbox-panel .inbox-card").first();
  // A Gmail mailbox: the card's icon and the mail itself open that mail in Gmail, at the address the server gives
  // (its thread, in its account; task 68).
  const opened = () => page.evaluate(() => (window as unknown as { __opened: string[] }).__opened);
  await card.getByRole("button", { name: "Abrir en Gmail" }).click();
  await expect.poll(opened).toEqual([GMAIL]);
  expect(await requests(page, "GET api/mail/webmail/m1")).toEqual(["GET api/mail/webmail/m1"]);
  // The earlier mails of its thread, unfolded, each to see in the side panel; closed, the inbox is as it was.
  await card.getByRole("button", { name: "+1 correo" }).click();
  await expect(card.locator(".inbox-earlier-mail")).toContainText("Actas: primera convocatoria");
  await card.screenshot({ path: `${SHOTS}/inbox-mail-icons.png` });
  await card.locator(".inbox-earlier-mail").click();
  await expect(page.locator(".row-panel .mail-view .mail-subject")).toHaveText(
    "Actas: primera convocatoria",
  );
  await expect(page.locator(".inbox-panel")).toBeHidden();
  await page
    .locator(".side-panel:not(.inbox-panel)")
    .getByRole("button", { name: "Cerrar" })
    .click();
  await expect(page.locator(".inbox-panel")).toBeVisible();
  await expect(card.getByRole("button", { name: "+1 correo" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await card.getByRole("button", { name: "Ver correo" }).click();
  // In the side panel, the inbox a click away: the mail as a mail client shows it.
  const mail = page.locator(".row-panel .mail-view");
  await expect(mail.locator(".mail-subject")).toHaveText("Actas pendientes");
  await mail.getByRole("button", { name: "En Gmail" }).click();
  await expect.poll(opened).toHaveLength(2);
  await expect(mail.locator(".mail-line").nth(0)).toContainText(
    "Coordinación de ejemplo <coordinacion@example.edu>",
  );
  await expect(mail.locator(".mail-line").nth(1)).toContainText("ejemplo@example.edu");
  // Its attachments are files of the account: named by the mail, opened with a click.
  await expect(mail.locator(".mail-attachment")).toHaveText([
    "actas.pdf",
    "orden-del-dia.docx",
    "foto.png",
  ]);
  await mail.getByRole("button", { name: "actas.pdf" }).click();
  await expect.poll(() => requests(page, "GET api/data/rows/a1")).toEqual(["GET api/data/rows/a1"]);
  const body = mail.locator(".mail-body").first();
  await expect(body).toContainText("antes del jueves revisad las actas");
  // Outside text stays text: a tag in the body is shown as written, never painted.
  await expect(body).toContainText("<b>no es html</b>");
  await expect(mail.locator(".mail-body b")).toHaveCount(0);
  // The mail's own image, painted after the text from what Boni keeps (never from the net), and the webmail's
  // placeholder for it gone (task 48).
  await expect(mail.locator(".mail-images img")).toHaveCount(1);
  await expect(mail.locator(".mail-images img")).toHaveAttribute("src", /^data:image\/png;base64,/);
  await expect(body).not.toContainText("[image:");
  // The earlier message a reply quotes is folded behind «···», and opens in place.
  await expect(body).not.toContainText("Os paso las actas");
  await mail.getByRole("button", { name: "Texto citado" }).click();
  await expect(mail.locator(".mail-quote")).toContainText("Os paso las actas del tribunal");
  // Nothing on it edits: no title box, no properties, no text editor.
  await expect(page.locator(".row-doc .doc-title")).toHaveCount(0);
  await expect(page.locator(".row-prop")).toHaveCount(0);
  await expect(page.locator(".row-doc .blk-input")).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/mail-view.png` });
});

test("a long sender never hides a mail card's icons (task 68, I-21): the sender is cut, the icons stay whole", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    mail: true,
    agent: { "GET api/agent/proposals": [{ proposals: [LONG_SENDER] }], "GET api/mail": [MAIL] },
  });
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  await iconsWhole(page.locator(".inbox-panel .inbox-card").first());
  await page
    .locator(".inbox-panel .inbox-card")
    .first()
    .screenshot({ path: `${SHOTS}/inbox-long-sender.png` });
});

test("in the desktop app a card's mail opens in its own window and the Bandeja stays as it was; a question's card has both icons too (task 74)", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    mail: true,
    peek: true,
    agent: {
      "GET api/agent/proposals": [{ proposals: [CARD_MAIL] }],
      "GET api/agent/requests": [REQUESTS],
      "GET api/mail": [MAIL],
    },
  });
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  const inbox = page.locator(".inbox-panel");
  const proposal = inbox.locator(".inbox-card:not(.request-card)").first();
  await proposal.getByRole("button", { name: "Ver correo" }).click();
  // The peek, as the conversation opens a mail (task 30): nothing over the Bandeja.
  await expect.poll(async () => (await recorded(page)).calls).toContain("openPeek note:m1");
  await expect(inbox).toBeVisible();
  await expect(page.locator(".side-panel:not(.inbox-panel)")).toHaveCount(0);
  // A question about a mail: its two icons, whole, the mail in the peek too.
  const question = inbox.locator(".request-card").first();
  await iconsWhole(question);
  await question.getByRole("button", { name: "Ver correo" }).click();
  await expect.poll(async () => (await recorded(page)).calls).toContain("openPeek note:e_correo1");
  await inbox.screenshot({ path: `${SHOTS}/inbox-mail-icons-peek.png` });
});

test("Corregir: the proposal's other properties, folded under «Propiedades», sent by their key", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/proposals": [{ proposals: [CARD_BOOK] }],
      "POST api/agent/proposals/:id/accept": [DONE],
    },
  });
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  const card = page.locator(".inbox-panel .inbox-card").first();
  await card.getByRole("button", { name: "Corregir" }).click();
  const toggle = card.getByRole("button", { name: "Propiedades" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  const props = card.locator(".inbox-prop");
  await expect(props.locator(".inbox-prop-name")).toHaveText([
    "Estado",
    "Páginas",
    "Terminado",
    "Favorito",
    "Relacionado",
  ]);
  // The proposal's own value shows; another option from its menu, a box ticked.
  await expect(props.nth(0)).toContainText("Pendiente");
  await props.nth(0).getByRole("button", { name: "Estado" }).click();
  await page.getByRole("menuitemradio", { name: "Leído" }).click();
  await expect(props.nth(0)).toContainText("Leído");
  await props.nth(3).getByRole("checkbox", { name: "Favorito" }).check();
  await page.screenshot({ path: `${SHOTS}/inbox-correct-props.png` });
  await card.getByRole("button", { name: "Aceptar" }).click();
  await expect
    .poll(() => requests(page, "POST api/agent/proposals/c9/accept"))
    .toEqual([
      'POST api/agent/proposals/c9/accept {"edits":{"values":{"estado":"o_leido","fav":true}}}',
    ]);
});

test("Corregir: a box, a number and a list proposed show as they are, and only what he changes is sent (task 249)", async ({
  page,
}) => {
  const said = (key: string, name: string, value: string, detail?: string) => ({
    ...CARD_BOOK.view.rows[2],
    arg: `values.${key}`,
    name,
    value,
    detail,
  });
  const book = {
    ...CARD_BOOK,
    view: {
      ...CARD_BOOK.view,
      rows: [
        ...CARD_BOOK.view.rows,
        said("paginas", "Páginas", "320"),
        { ...said("fav", "Favorito", "true"), box: true },
      ],
    },
  };
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/proposals": [{ proposals: [book] }],
      "POST api/agent/proposals/:id/accept": [DONE],
    },
  });
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  const card = page.locator(".inbox-panel .inbox-card").first();
  // Before correcting it, a box is said in words.
  await card.locator(".inbox-more").click();
  await expect(card).not.toContainText("true");
  await card.getByRole("button", { name: "Corregir" }).click();
  await card.getByRole("button", { name: "Propiedades" }).click();
  const props = card.locator(".inbox-prop");
  const box = props.nth(3).getByRole("checkbox", { name: "Favorito" });
  await expect(props.nth(1)).toContainText("320");
  await expect(box).toBeChecked();
  await page.screenshot({ path: `${SHOTS}/inbox-correct-values.png` });
  await box.uncheck();
  await card.getByRole("button", { name: "Aceptar" }).click();
  await expect
    .poll(() => requests(page, "POST api/agent/proposals/c9/accept"))
    .toEqual(['POST api/agent/proposals/c9/accept {"edits":{"values":{"fav":false}}}']);
});

test("a proposal the calendar already has says so, and «Enlazar» accepts it linked to the external event (task 51)", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agenda: true,
    agent: {
      "GET api/agent/proposals": [{ proposals: [CARD_LINKED] }],
      "POST api/agent/proposals/:id/accept": [DONE],
    },
  });
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  const card = page.locator(".inbox-panel .inbox-card").first();
  await expect(card.locator(".inbox-already")).toContainText(
    "En el calendario: Reconocimiento, 12:00–13:00",
  );
  await expect(card.locator(".inbox-overlap")).toContainText("Se solapa con Clase FUP");
  // The primary button is «Enlazar», and it sends the event's id with the acceptance.
  const actions = card.locator(".inbox-actions");
  await expect(actions.getByRole("button", { name: "Aceptar" })).toHaveCount(0);
  await actions.getByRole("button", { name: "Enlazar" }).click();
  const prefix = "POST api/agent/proposals/c10/accept ";
  await expect
    .poll(() =>
      page.evaluate(
        (prefix) =>
          ((window as unknown as { __bodies?: string[] }).__bodies ?? []).find((b) =>
            b.startsWith(prefix),
          ) ?? null,
        prefix,
      ),
    )
    .not.toBeNull();
  const sent = await page.evaluate(
    (prefix) =>
      ((window as unknown as { __bodies?: string[] }).__bodies ?? [])
        .filter((b) => b.startsWith(prefix))
        .map((b) => JSON.parse(b.slice(prefix.length)) as unknown),
    prefix,
  );
  expect(sent[0]).toMatchObject({ edits: { link: "ext:campus:u1" } });
});

test("Corregir: task or event is the collection's group, the day and hours are its own rows and move with it (task 47)", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agenda: true,
    agent: {
      "GET api/agent/proposals": [{ proposals: [CARD_EVENT] }],
      "POST api/agent/proposals/:id/accept": [DONE],
    },
  });
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  const card = page.locator(".inbox-panel .inbox-card").first();
  // A proposal that took the place of an earlier one says what it was (task 46).
  await expect(card.locator(".inbox-before")).toContainText("Antes:");
  await expect(card.locator(".inbox-before")).toContainText("16:00–17:00");
  await card.getByRole("button", { name: "Corregir" }).click();
  const form = card.locator(".inbox-correct");
  const select = form.getByLabel("Colección");
  await expect(form.locator(".search-list .picked-chip")).toHaveText("Eventos");
  // One control: the collections grouped by what they keep (a task has a box; an event a day and no box).
  await select.click();
  await expect(form.locator(".option-group")).toHaveText(["Tareas", "Eventos", "Otras"]);
  // The day and the hours are the form's own rows, before «Propiedades».
  const when = form.locator(".inbox-when .inbox-prop");
  await expect(when.locator(".inbox-prop-name")).toHaveText([
    "Fecha",
    "Hora de inicio",
    "Hora de fin",
  ]);
  await expect(when.nth(1)).toContainText("17:00");
  // As a task: the same day and hours, under that collection's fields.
  await form.getByRole("option", { name: "Tareas" }).click();
  await expect(form.locator(".search-list .picked-chip")).toHaveText("Tareas");
  await expect(when.locator(".inbox-prop-name")).toHaveText(["Día", "Inicio", "Fin"]);
  await expect(when.nth(1)).toContainText("17:00");
  await when.nth(1).getByRole("button").click();
  await when.nth(1).locator("input").fill("18:00");
  await when.nth(1).locator("input").press("Enter");
  await expect(when.nth(1)).toContainText("18:00");
  await page.screenshot({ path: `${SHOTS}/inbox-correct-kind.png` });
  await card.getByRole("button", { name: "Aceptar" }).click();
  await expect
    .poll(() => requests(page, "POST api/agent/proposals/c7/accept"))
    .toEqual([
      'POST api/agent/proposals/c7/accept {"edits":{"collection":"t_tareas","values":{"dia":"2026-10-29","inicio":"18:00","fin":"19:00"}}}',
    ]);
});

test("a task without a time: the card offers the first free hour, one tap takes it and it goes with the acceptance", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/proposals": [{ proposals: [CARD_TIME] }],
      "POST api/agent/proposals/:id/accept": [DONE],
    },
  });
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  const card = page.locator(".inbox-panel .inbox-card").first();
  await expect(card.locator(".inbox-what")).toContainText("Docencia · jue, 29 oct");
  await expect(card.locator(".inbox-what .muted")).not.toContainText("16:00");
  await card.getByRole("button", { name: "Hora propuesta: 16:00" }).click();
  await expect(card.locator(".inbox-what")).toContainText("jue, 29 oct, 16:00–17:00");
  await expect(card.getByRole("button", { name: "Hora propuesta: 16:00" })).toHaveCount(0);
  await card.getByRole("button", { name: "Aceptar" }).click();
  await expect
    .poll(() => requests(page, "POST api/agent/proposals/c6/accept"))
    .toEqual([
      'POST api/agent/proposals/c6/accept {"edits":{"values":{"hora":"16:00","hora_fin":"17:00"}}}',
    ]);
});

test("a card checked again each time it is seen: «Hoy», «Leído», «Pasado», «Hecho»; nothing leaves on its own (task 73)", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    mail: true,
    agent: {
      "GET api/agent/proposals": [{ proposals: [CARD_TODAY, CARD_DONE] }],
      "GET api/mail": [MAIL],
    },
  });
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  const cards = page.locator(".inbox-panel .inbox-card");
  await expect(cards).toHaveCount(2);
  // Proposed yesterday from «hoy a las 12», seen today: «Hoy» before its day by name and number, no word.
  const today = cards.filter({ hasText: "Revisar actas" });
  await expect(today.locator(".inbox-what")).toContainText("Hoy, jue, 29 oct, 12:00–13:00");
  await expect(today.locator(".inbox-state")).toHaveCount(0);
  await expect(today.locator(".inbox-read")).toHaveText("· Leído");
  // Whole, never cut by a long sender.
  expect(
    await today.locator(".inbox-read").evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
  ).toBe(true);
  // The calendar has it ticked: «Hecho», with what it is.
  const done = cards.filter({ hasText: "Hecho" });
  await expect(done.locator(".inbox-state")).toHaveAttribute("data-state", "done");
  await expect(done.locator(".inbox-state")).toHaveText("· Hecho: Reconocimiento, 12:00–13:00");
  await expect(done.locator(".inbox-what")).toContainText("Hoy, ");
  await page.screenshot({ path: `${SHOTS}/inbox-recheck.png` });
});

test("«Aceptar» on a card that changed since it was seen is stopped and says so, the card still there (task 73)", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    mail: true,
    agent: {
      "GET api/agent/proposals": [{ proposals: [CARD_TODAY] }],
      "POST api/agent/proposals/:id/accept": [{ __status: 409, error: "changed", state: "past" }],
      "GET api/mail": [MAIL],
    },
  });
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  const card = page.locator(".inbox-panel .inbox-card").first();
  await card.getByRole("button", { name: "Aceptar" }).click();
  // Not taken: the card stays, saying it changed; the request carried no word (the card showed none).
  await expect(card.locator(".decide-error")).toHaveText("Modificada");
  await expect(page.locator(".inbox-panel .inbox-card")).toHaveCount(1);
  expect(await requests(page, "POST api/agent/proposals/c73/accept")).toEqual([
    "POST api/agent/proposals/c73/accept",
  ]);
});

test("a card that says «Pasado» is accepted only with that word, and on the phone too (task 73)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page, "/?still", {
    mail: true,
    agent: {
      "GET api/agent/proposals": [{ proposals: [CARD_PAST] }],
      "POST api/agent/proposals/:id/accept": [DONE],
      "GET api/mail": [MAIL],
    },
  });
  await page
    .locator(".m-tabs")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  const card = page.locator(".inbox-card").first();
  await expect(card.locator(".inbox-state")).toHaveText("· Pasado");
  await expect(card.locator(".inbox-what")).toContainText("Hoy, ");
  await iconsWhole(card, 48);
  await card.screenshot({ path: `${SHOTS}/phone-inbox-past.png` });
  await card.getByRole("button", { name: "Aceptar" }).click();
  await expect(page.locator(".inbox-card")).toHaveCount(0);
  expect(await requests(page, "POST api/agent/proposals/c73/accept")).toEqual([
    'POST api/agent/proposals/c73/accept {"seen":"past"}',
  ]);
});

/** A turn that says one line, as a reader's answer comes back (model text, painted as text). */
const said = (run: string, text: string) => ({
  run,
  status: "done",
  replies: [
    {
      component: "text",
      data: {
        template: { t: "v", value: "{a}", integrity: "model", sensitivity: "public" },
        a: { t: "v", value: text, integrity: "model", sensitivity: "personal" },
      },
    },
  ],
});
test("«Adjuntar» on the bar (§3.6, task 114): the system's file chooser, and what is chosen goes up as a dropped file does, by reference with the message", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    uploadMs: 600,
    agent: { "POST api/agent/turn": [said("r1", "El total es 1.234,56 €.")] },
  });
  await expect(page.getByRole("button", { name: "Boni · Ctrl+E" })).toBeVisible();
  await page.keyboard.press("Control+e");
  const win = page.getByRole("dialog", { name: "Boni" });
  const box = win.getByRole("textbox", { name: "Escribe a Boni…" });
  await expect(box).toBeFocused();
  const chooser = page.waitForEvent("filechooser");
  await win.getByRole("button", { name: "Adjuntar" }).click();
  const files = await chooser;
  expect(files.isMultiple()).toBe(true);
  await files.setFiles([
    {
      name: "Factura FAC-2026-0142.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.7 factura inventada"),
    },
  ]);
  const bar = win.locator(".chat-pointed:not(.turn-pointed)");
  await expect(bar.locator(".chat-chip.upload.uploading")).toHaveCount(1);
  const chip = bar.locator('.chat-chip:has([data-boni-action="files.read"])');
  await expect(chip).toHaveText("Factura FAC-2026-0142.pdf");
  // The writing box keeps the focus: typing goes on where it was.
  await expect(box).toBeFocused();
  expect((await recorded(page)).calls.filter((c) => c.startsWith("upload "))).toEqual([
    "upload Factura FAC-2026-0142.pdf 26",
  ]);
  await box.fill("¿cuánto es el total?");
  await box.press("Enter");
  expect((await turnWith(page, "¿cuánto es el total?")).screen.pointed).toEqual([
    { kind: "row", id: "e_01drop1" },
  ]);
  await expect(win.locator(".turn-answer").last()).toContainText("El total es 1.234,56 €.");
});

/** Files dropped on an element, as the system's file manager drops them. */
async function dropOn(
  page: Page,
  selector: string,
  files: { name: string; type: string; mb?: number }[],
) {
  const dt = await page.evaluateHandle((files) => {
    const d = new DataTransfer();
    // A file of «mb» megabytes made of one megabyte many times (a Blob of references: no gigabyte in memory).
    const mb = new Blob([new Uint8Array(1024 * 1024)]);
    for (const f of files)
      d.items.add(
        new File(
          f.mb ? Array.from({ length: f.mb }, () => mb) : ["%PDF-1.7 factura inventada"],
          f.name,
          {
            type: f.type,
          },
        ),
      );
    return d;
  }, files);
  const target = page.locator(selector);
  await target.dispatchEvent("dragenter", { dataTransfer: dt });
  await target.dispatchEvent("dragover", { dataTransfer: dt });
  await target.dispatchEvent("drop", { dataTransfer: dt });
}

test("files dropped on Boni's window (A-24, I-36): each goes up at once with its percent where its chip will be, the message waits for it, it goes by reference; over 1 GB it is refused with a word, and one a reader will not get says so", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    uploadMs: 1500,
    agent: {
      "POST api/agent/turn": [
        said("r1", "El total es 1.234,56 €."),
        said("r2", "Pone 45,20 € de gasolina."),
      ],
    },
  });
  await expect(page.getByRole("button", { name: "Boni · Ctrl+E" })).toBeVisible();
  await page.keyboard.press("Control+e");
  const win = page.getByRole("dialog", { name: "Boni" });
  const box = win.getByRole("textbox", { name: "Escribe a Boni…" });
  await expect(box).toBeFocused();
  const bar = win.locator(".chat-pointed:not(.turn-pointed)");
  // The place to drop shows while files are over the conversation.
  const dt = await page.evaluateHandle(() => {
    const d = new DataTransfer();
    d.items.add(new File(["x"], "x.pdf", { type: "application/pdf" }));
    return d;
  });
  await win.locator(".chat").dispatchEvent("dragover", { dataTransfer: dt });
  await expect(win.locator(".chat-drop")).toHaveText("Soltar");
  await page.screenshot({ path: `${SHOTS}/boni-drop-over.png` });
  await win.locator(".chat").dispatchEvent("dragleave", { dataTransfer: dt });
  await expect(win.locator(".chat-drop")).toHaveCount(0);
  // Dropped: it goes up now, before anything is written; its chip says how much has gone and the message waits.
  await dropOn(page, '[role="dialog"][aria-label="Boni"] .chat', [
    { name: "Factura FAC-2026-0142.pdf", type: "application/pdf" },
  ]);
  const going = bar.locator(".chat-chip.upload.uploading");
  await expect(going.locator(".chat-chip-text")).toHaveText("Factura FAC-2026-0142.pdf");
  await expect(going.getByRole("progressbar")).toBeVisible();
  await expect(going.locator(".chat-chip-word")).toHaveText(/^\d{1,2} %$/);
  await box.fill("¿cuánto es el total?");
  const send = win.getByRole("button", { name: "Subiendo" });
  await expect(send).toBeDisabled();
  await page.screenshot({ path: `${SHOTS}/boni-drop-uploading.png` });
  await box.press("Enter");
  expect(await requests(page, "POST api/agent/turn ")).toEqual([]);
  // Up: its chip is a row of his files, read for the message. Nothing was sent, and the file is his already.
  const chip = bar.locator('.chat-chip:has([data-boni-action="files.read"])');
  await expect(chip).toHaveText("Factura FAC-2026-0142.pdf");
  await expect(going).toHaveCount(0);
  expect((await recorded(page)).calls.filter((c) => c.startsWith("upload "))).toEqual([
    "upload Factura FAC-2026-0142.pdf 26",
  ]);
  expect(await requests(page, "POST api/agent/turn ")).toEqual([]);
  await page.screenshot({ path: `${SHOTS}/boni-drop-chip.png` });
  // Sent: it goes by reference, as a row pointed at, and the answer is the reader's.
  await win.getByRole("button", { name: "Enviar" }).click();
  expect((await turnWith(page, "¿cuánto es el total?")).screen.pointed).toEqual([
    { kind: "row", id: "e_01drop1" },
  ]);
  await expect(win.locator(".turn-answer").last()).toContainText("El total es 1.234,56 €.");
  await expect(bar.locator(".chat-chip")).toHaveCount(0);
  // A photo, the same way; over 1 GB is never sent, and says so; a file a reader will not get says it too.
  await dropOn(page, '[role="dialog"][aria-label="Boni"] .chat', [
    { name: "tique gasolinera.jpg", type: "image/jpeg" },
    { name: "vídeo de las vacaciones.mp4", type: "video/mp4", mb: 1000 },
    { name: "copia del disco.bin", type: "application/octet-stream" },
  ]);
  const big = bar.locator(".chat-chip.upload.too-big");
  await expect(big).toContainText("vídeo de las vacaciones.mp4");
  await expect(big.locator(".chat-chip-word")).toHaveText("Demasiado grande");
  await expect(bar.locator('.chat-chip:has([data-boni-action="files.read"])')).toHaveCount(2);
  await expect(bar.locator(".chat-chip", { hasText: "copia del disco.bin" })).toContainText(
    "Sin leer",
  );
  expect((await recorded(page)).calls.filter((c) => c.startsWith("upload "))).toHaveLength(3);
  await page.screenshot({ path: `${SHOTS}/boni-drop-states.png` });
  // The refused one is taken off with its «×»; the rest go with the message.
  await win.getByRole("button", { name: "Quitar: vídeo de las vacaciones.mp4" }).click();
  await expect(big).toHaveCount(0);
  await win.getByRole("button", { name: "Quitar: copia del disco.bin" }).click();
  await box.fill("¿qué pone en esta foto del tique?");
  await box.press("Enter");
  expect((await turnWith(page, "¿qué pone en esta foto del tique?")).screen.pointed).toEqual([
    { kind: "row", id: "e_01drop2" },
  ]);
  await expect(win.locator(".turn-answer").last()).toContainText("Pone 45,20 € de gasolina.");
});
