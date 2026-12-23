import { expect, type Page, test } from "@playwright/test";
import { CHOICES_AGENT, MAP, RUN_STOPPED, STOPPED, TEXT_REPLY } from "./agent-scenarios.ts";
import { fault, inBrowser, openApp, recorded } from "./fixtures.ts";

/**
 * The conversation while Boni answers and when it fails (task 222): the list stays usable and what is written waits
 * its turn, a failure is tried again where it is, its «Recorrido» says it and comes back, the list's search, the
 * model's menu, and pointing with the keyboard.
 */

const chat = (id: string, title: string, last: number) => ({ id, title, model: "", last });
const LISBON = chat("k_1", "Viaje a Lisboa", 1762900000000);
const NUMBER = chat("k_2", "Chat número 01", 1761900000000);
const reply = (text: string) => ({
  run: `r-${text}`,
  status: "done",
  replies: [
    {
      component: "text",
      data: { template: { t: "v", value: text, integrity: "model", sensitivity: "public" } },
    },
  ],
  pending: null,
  proposals: [],
  notices: [],
});
const LIST = {
  "GET api/agent/conversations": [{ conversations: [LISBON, NUMBER] }],
  "GET api/agent/conversations/k_1": [{ conversation: LISBON, turns: [] }],
  "GET api/agent/conversations/k_2": [{ conversation: NUMBER, turns: [] }],
};
const turns = async (page: Page) =>
  (await recorded(page)).requests
    .filter((r) => r.startsWith("POST api/agent/turn "))
    .map((r) => JSON.parse(r.slice("POST api/agent/turn ".length)) as Record<string, unknown>);
const said = async (page: Page) => (await turns(page)).map((t) => t.text);
const enter = (page: Page) => page.getByRole("button", { name: /^Conversación/ }).click();
const list = (page: Page) => page.getByRole("navigation", { name: "Conversaciones" });
const item = (page: Page, title: string) =>
  list(page).locator(".chat-item").filter({ hasText: title });
const bar = (page: Page) => page.getByRole("textbox", { name: "Escribe a Boni…" });
async function say(page: Page, text: string) {
  await bar(page).fill(text);
  await bar(page).press("Enter");
}

test("problem 120 · while Boni answers, the list is used as ever: another conversation opens, and the answer is said where he is", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    turnMs: 2500,
    agent: { ...LIST, "POST api/agent/turn": [reply("Lo de Lisboa, hecho.")] },
  });
  await enter(page);
  await item(page, "Viaje a Lisboa").getByRole("button").first().click();
  await say(page, "¿qué me falta?");
  await expect(item(page, "Viaje a Lisboa").getByLabel("Boni está contestando")).toBeVisible();
  await item(page, "Chat número 01").getByRole("button").first().click();
  await expect(item(page, "Chat número 01")).toHaveClass(/\bon\b/);
  await expect(page.locator(".turn-request")).toHaveCount(0);
  // Its answer, said over the other one, with the way to it.
  const toast = page.locator(".toast");
  await expect(toast).toContainText("Boni ha contestado en «Viaje a Lisboa»");
  await toast.getByRole("button", { name: "Abrir" }).click();
  await expect(item(page, "Viaje a Lisboa")).toHaveClass(/\bon\b/);
});

test("problem 120 · a message sent before the conversation he opened has loaded keeps its place under what was said there, and is answered", async ({
  page,
}) => {
  const before = { id: "t_0", request: "hola", at: 1762900000000, ...reply("Dime.") };
  await openApp(page, "/?still", {
    slow: { path: "api/agent/conversations/k_1", ms: 1200 },
    turnMs: 2000,
    agent: {
      ...LIST,
      "GET api/agent/conversations/k_1": [{ conversation: LISBON, turns: [before] }],
      "POST api/agent/turn": [reply("Uno.")],
    },
  });
  await enter(page);
  await item(page, "Viaje a Lisboa").getByRole("button").first().click();
  await say(page, "uno");
  await expect(page.locator(".turn-request")).toHaveText(["hola", "uno"]);
  await expect(page.locator(".turn-answer").nth(1)).toContainText("Uno.");
  await expect(page.locator(".turn-request")).toHaveText(["hola", "uno"]);
  expect(await said(page)).toEqual(["uno"]);
});

test("problem 120 · a conversation left before it loaded, with a message just sent, has what was said there when he comes back", async ({
  page,
}) => {
  const before = { id: "t_0", request: "hola", at: 1762900000000, ...reply("Dime.") };
  await openApp(page, "/?still", {
    slow: { path: "api/agent/conversations/k_1", ms: 1000 },
    turnMs: 3000,
    agent: {
      ...LIST,
      "GET api/agent/conversations/k_1": [{ conversation: LISBON, turns: [before] }],
      "POST api/agent/turn": [reply("Uno.")],
    },
  });
  await enter(page);
  await item(page, "Viaje a Lisboa").getByRole("button").first().click();
  await say(page, "uno");
  await item(page, "Chat número 01").getByRole("button").first().click();
  await expect
    .poll(async () => (await recorded(page)).answered)
    .toContain("GET api/agent/conversations/k_1");
  await expect(page.locator(".turn-request")).toHaveCount(0);
  await item(page, "Viaje a Lisboa").getByRole("button").first().click();
  await expect(page.locator(".turn-request")).toHaveText(["hola", "uno"]);
  await expect(page.locator(".turn-answer").nth(1)).toContainText("Uno.");
});

test("problem 120 · what is sent while Boni answers waits its turn, each message its own, and one can be taken back to the bar", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    turnMs: 1500,
    agent: {
      ...LIST,
      "POST api/agent/turn": [reply("Uno."), reply("Dos.")],
    },
  });
  await enter(page);
  await item(page, "Viaje a Lisboa").getByRole("button").first().click();
  await say(page, "uno");
  await say(page, "dos");
  await say(page, "tres");
  const waiting = page.locator(".turn-waiting");
  await expect(waiting.locator(".turn-request")).toHaveText(["dos", "tres"]);
  await expect(bar(page)).toHaveValue("");
  await waiting.getByRole("button", { name: "No enviar: tres" }).click();
  await expect(waiting.locator(".turn-request")).toHaveText(["dos"]);
  await expect(bar(page)).toHaveValue("tres");
  await expect(page.locator(".turn-answer").nth(1)).toContainText("Dos.");
  await expect(waiting).toHaveCount(0);
  expect(await said(page)).toEqual(["uno", "dos"]);
  expect((await turns(page)).map((t) => t.conversation)).toEqual(["k_1", "k_1"]);
  await expect(bar(page)).toHaveValue("tres");
});

test("problem 120 · after a turn that fails, what waited goes back to the bar, each on its own line", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    turnMs: 1000,
    agent: { ...LIST, "POST api/agent/turn": [{ __status: 502, error: "model-unavailable" }] },
  });
  await enter(page);
  await item(page, "Viaje a Lisboa").getByRole("button").first().click();
  await say(page, "uno");
  await say(page, "dos");
  await say(page, "tres");
  await expect(page.getByRole("button", { name: "Reintentar" })).toBeVisible();
  await expect(bar(page)).toHaveValue("dos\ntres");
  await expect(page.locator(".turn-waiting")).toHaveCount(0);
  expect(await said(page)).toEqual(["uno"]);
});

test("problem 120 · a new conversation can be started while Boni answers in another: what is written there waits in it, and the list is not locked", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    turnMs: 1500,
    agent: {
      ...LIST,
      "POST api/agent/conversations": [{ conversation: chat("k_3", "", 1762900000001) }],
      "POST api/agent/turn": [reply("Uno."), reply("Dos.")],
    },
  });
  await enter(page);
  await item(page, "Viaje a Lisboa").getByRole("button").first().click();
  await say(page, "uno");
  await page.getByRole("button", { name: "Nueva conversación" }).first().click();
  await expect(page.locator(".turn-request")).toHaveCount(0);
  await say(page, "dos");
  await expect(page.locator(".turn-waiting .turn-request")).toHaveText(["dos"]);
  // The list is used as ever from there.
  await item(page, "Chat número 01").getByRole("button").first().click();
  await expect(item(page, "Chat número 01")).toHaveClass(/\bon\b/);
  await expect(page.locator(".turn-waiting")).toHaveCount(0);
  await expect.poll(() => said(page)).toEqual(["uno", "dos"]);
  expect((await turns(page)).map((t) => t.conversation)).toEqual(["k_1", "k_3"]);
});

test("problem 120 · a turn that fails stops only its own conversation's messages; another's go on", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    turnMs: 1500,
    agent: {
      ...LIST,
      "POST api/agent/turn": [{ __status: 502, error: "model-unavailable" }, reply("Hecho.")],
    },
  });
  await enter(page);
  await item(page, "Viaje a Lisboa").getByRole("button").first().click();
  await say(page, "uno");
  await say(page, "dos");
  await item(page, "Chat número 01").getByRole("button").first().click();
  await say(page, "tres");
  await expect(page.locator(".turn-waiting .turn-request")).toHaveText(["tres"]);
  await expect(page.locator(".turn-answer")).toContainText("Hecho.");
  await expect(bar(page)).toHaveValue("");
  expect(await said(page)).toEqual(["uno", "tres"]);
  await item(page, "Viaje a Lisboa").getByRole("button").first().click();
  await expect(bar(page)).toHaveValue("dos");
});

test("problem 120 · a message that waits goes with what was on the screen as he wrote it", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    turnMs: 1500,
    agent: { ...LIST, "POST api/agent/turn": [reply("Uno."), reply("Dos.")] },
  });
  await expect(page.locator(".sidebar").getByRole("button", { name: /^Buscar/ })).toBeVisible();
  await page.keyboard.press("Control+e");
  const win = page.getByRole("dialog", { name: "Boni" });
  const write = async (text: string) => {
    await win.getByRole("textbox", { name: "Escribe a Boni…" }).fill(text);
    await page.keyboard.press("Enter");
  };
  await write("uno");
  await write("dos");
  await expect(win.locator(".turn-waiting")).toHaveCount(1);
  await enter(page);
  await expect.poll(() => said(page)).toEqual(["uno", "dos"]);
  const [one, two] = (await turns(page)).map(
    (t) => (t.screen as { open: { kind: string } }).open.kind,
  );
  expect(one).not.toBe("chat");
  expect(two).toBe(one);
});

test("problem 120 · a conversation deleted with a message waiting does not send it; brought back, it is in its bar", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    turnMs: 2500,
    agent: { ...LIST, "POST api/agent/turn": [reply("Uno.")] },
  });
  await enter(page);
  await item(page, "Viaje a Lisboa").getByRole("button").first().click();
  await say(page, "uno");
  await item(page, "Chat número 01").getByRole("button").first().click();
  await say(page, "dos");
  await item(page, "Chat número 01").hover();
  await item(page, "Chat número 01").getByRole("button", { name: "Eliminar" }).click();
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(item(page, "Chat número 01")).toHaveClass(/\bon\b/);
  await expect(bar(page)).toHaveValue("dos");
  await expect(item(page, "Viaje a Lisboa").getByLabel("Boni está contestando")).toHaveCount(0);
  expect(await said(page)).toEqual(["uno"]);
});

test("problem 237 · a correction that did not arrive is tried again as a correction of the same message", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: { ...LIST, "POST api/agent/turn": [reply("Uno."), reply("Dos.")] },
  });
  await enter(page);
  await item(page, "Viaje a Lisboa").getByRole("button").first().click();
  await say(page, "apunta uno");
  const first = page.locator(".turn").first();
  await expect(first).toContainText("Uno.");
  await fault(page, { on: "POST api/agent/turn", cutAfter: 50 });
  await first.hover();
  await first.getByRole("button", { name: "Editar" }).click();
  await first.getByRole("textbox", { name: "Editar" }).fill("apunta dos");
  await first.getByRole("textbox", { name: "Editar" }).press("Enter");
  const retry = page.getByRole("button", { name: "Reintentar" });
  await expect(retry).toBeVisible();
  await fault(page, null);
  await retry.click();
  await expect(page.locator(".turn").last()).toContainText("Dos.");
  await expect(first).toContainText("Corregido");
  await expect(page.locator(".turn-request")).toHaveText(["apunta uno", "apunta dos"]);
  expect((await turns(page)).map((t) => t.corrects)).toEqual([undefined, "r-Uno.", "r-Uno."]);
});

test("problem 237 · when only the answer was lost, «Reintentar» shows it and sends nothing again", async ({
  page,
}) => {
  const kept = { id: "t_1", request: "apunta uno", at: 1762900000000, ...reply("Apuntado.") };
  await openApp(page, "/?still", {
    agent: {
      ...LIST,
      "GET api/agent/conversations/k_1": [
        { conversation: LISBON, turns: [] },
        { conversation: LISBON, turns: [kept] },
      ],
      "POST api/agent/turn": [reply("Otra vez.")],
    },
  });
  await enter(page);
  await item(page, "Viaje a Lisboa").getByRole("button").first().click();
  await fault(page, { on: "POST api/agent/turn", cutAfter: 50 });
  await say(page, "apunta uno");
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.locator(".turn-answer")).toContainText("Apuntado.");
  await expect(page.locator(".turn-request")).toHaveText(["apunta uno"]);
  expect(await said(page)).toHaveLength(1);
});

test("problem 237 · a message that fails, without the network or by the server, is tried again with one press and only its last try stays", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: { ...LIST, "POST api/agent/turn": [reply("Ahora sí.")] },
  });
  await enter(page);
  await item(page, "Viaje a Lisboa").getByRole("button").first().click();
  await fault(page, { on: "POST api/agent/turn", cutAfter: 50 });
  await say(page, "¿qué me falta?");
  const retry = page.getByRole("button", { name: "Reintentar" });
  await expect(retry).toBeVisible();
  await fault(page, { on: "POST api/agent/turn", status: 502, error: "model-unavailable" });
  const why = await page.locator(".turn-error").textContent();
  await retry.click();
  // Failed again, by the server now: another reason.
  await expect(page.locator(".turn-error")).not.toHaveText(why ?? "");
  await expect(page.locator(".turn-request")).toHaveText(["¿qué me falta?"]);
  await expect(retry).toBeVisible();
  await fault(page, null);
  await retry.click();
  await expect(page.locator(".turn-answer")).toContainText("Ahora sí.");
  await expect(page.locator(".turn-request")).toHaveText(["¿qué me falta?"]);
  await expect(retry).toHaveCount(0);
  await expect(bar(page)).toHaveValue("");
});

test("problem 238 · the «Recorrido» of a message that failed says where it stopped and why, and goes back to the conversation", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      ...LIST,
      "POST api/agent/turn": [{ ...STOPPED, run: "run-4" }],
      "GET api/agent/runs/:id": [{ ...RUN_STOPPED, origin: "turn" }],
      "GET api/agent/map": [MAP],
    },
  });
  await enter(page);
  await say(page, "Resume el correo");
  const answer = page.locator(".turn-answer").first();
  for (const by of ["button", "Escape"]) {
    await answer.getByRole("button", { name: "Recorrido" }).click();
    const stop = page.locator(".mp-way-stop");
    await expect(stop).toHaveText(/^Se paró en «.+»: .+/);
    // In words, never the rule's code.
    await expect(stop).not.toContainText("P7");
    if (by === "button")
      await page.getByRole("button", { name: "Volver a la conversación" }).click();
    else await page.keyboard.press("Escape");
    await expect(page.locator(".turn-request")).toHaveText(["Resume el correo"]);
  }
});

test("problem 239 · «Buscar conversaciones» does without accents, and says when it finds nothing", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: LIST });
  await enter(page);
  const search = list(page).getByRole("searchbox", { name: "Buscar conversaciones" });
  await search.fill("numero");
  await expect(list(page).locator(".chat-item")).toHaveText(["Chat número 01"]);
  await search.fill("zzzz");
  await expect(list(page).locator(".chat-item")).toHaveCount(0);
  await expect(list(page).getByRole("status")).toHaveText("Sin resultados");
});

test("problem 270 · pointing without a mouse: Tab goes through what can be pointed at, Enter adds it, and closing the conversation gives the focus back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { agent: { "POST api/agent/turn": [TEXT_REPLY] } });
  const search = page.locator(".sidebar").getByRole("button", { name: /^Buscar/ });
  await search.focus();
  const win = page.getByRole("dialog", { name: "Boni" });
  await page.keyboard.press("Control+e");
  await expect(win.getByRole("textbox", { name: "Escribe a Boni…" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(win).toHaveCount(0);
  await expect(search).toBeFocused();

  const lit = page.locator("[data-boni-pointed]");
  await page.keyboard.press("Control+Shift+e");
  await expect(page.locator("html")).toHaveAttribute("data-boni-pointing", "");
  await page.keyboard.press("Tab");
  await expect(lit).toHaveCount(1);
  // By its place: one page may be in two lists of the sidebar, by the same name.
  const at = async () => (await lit.boundingBox())?.y;
  const one = await at();
  const first = await lit.getAttribute("data-boni-title");
  await page.keyboard.press("Tab");
  await expect.poll(at).not.toBe(one);
  await page.keyboard.press("Shift+Tab");
  await expect.poll(at).toBe(one);
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).not.toHaveAttribute("data-boni-pointing", "");
  await expect(win.locator(".chat-pointed .chat-chip")).toHaveCount(1);
  await expect(win.locator(".chat-pointed .chat-chip")).toContainText(first ?? "");
});

test.describe("on the phone", () => {
  test.use({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });

  test("problem 260 · Back, Esc or a tap outside closes the model's menu and nothing else", async ({
    page,
  }) => {
    await inBrowser(page);
    await openApp(page, "/?still", {
      agent: {
        "GET api/agent/models/choices": [CHOICES_AGENT],
      },
    });
    await page.locator(".m-tabs").getByRole("button", { name: /^Boni/ }).tap();
    const chip = page.locator(".chat-model-btn");
    const menu = page.locator(".chat-model-menu");
    const ways = [
      () => page.keyboard.press("Escape"),
      () => page.goBack(),
      () => page.touchscreen.tap(200, 200),
    ];
    for (const close of ways) {
      await chip.tap();
      await expect(menu).toBeVisible();
      await close();
      await expect(menu).toHaveCount(0);
      await expect(bar(page)).toBeVisible();
    }
  });

  test("task 222 · on a phone, in English: what waits, the way to take it back and «Try again» fit and say so", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      language: "en",
      turnMs: 1500,
      agent: { ...LIST, "POST api/agent/turn": [{ __status: 502, error: "model-unavailable" }] },
    });
    await page.locator(".m-tabs").getByRole("button", { name: /^Boni/ }).tap();
    const write = page.getByRole("textbox", { name: "Write to Boni…" });
    for (const text of ["one", "two"]) {
      await write.fill(text);
      await page.getByRole("button", { name: "Send", exact: true }).tap();
    }
    const waiting = page.locator(".turn-waiting");
    await expect(waiting).toContainText("Waiting");
    await waiting.getByRole("button", { name: "Don't send: two" }).tap();
    await expect(write).toHaveValue("two");
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    const wide = await page
      .locator(".turn")
      .first()
      .evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(wide).toBeLessThanOrEqual(0);
  });
});
