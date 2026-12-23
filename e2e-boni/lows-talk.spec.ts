import { expect, type Locator, type Page, test } from "@playwright/test";
import { CARD_DETAILED, CARD_EVENT, CHOICES_AGENT, DONE, ROW_HISTORY } from "./agent-scenarios.ts";
import { elsewhere, fault, inBrowser, inFull, openApp, openInTree, recorded } from "./fixtures.ts";

/**
 * The conversation, the Bandeja, the phone's screens and sheets, and being without a connection (task 225): each test
 * names the test campaign's problems it goes through.
 */

// ---------- what they share ----------
const chat = (id: string, title: string, last: number) => ({ id, title, model: "", last });
const CHATS = {
  "GET api/agent/conversations": [
    {
      conversations: [
        chat("k_1", "Chat de prueba uno", 1762900000000),
        chat("k_2", "Chat de prueba dos", 1761900000000),
        chat("k_3", "Chat de prueba tres", 1760900000000),
      ],
    },
  ],
  "GET api/agent/conversations/k_1": [{ conversation: chat("k_1", "", 1), turns: [] }],
};
const ANSWERS = {
  "GET api/agent/models/choices": [CHOICES_AGENT],
};
const card = (id: string, title: string, more: Record<string, unknown> = {}) => ({
  ...CARD_DETAILED,
  id,
  card: { ...CARD_DETAILED.card, title, canMarkDone: true, ...more },
});
const INBOX = {
  "GET api/agent/proposals": [
    { proposals: [card("p1", "Primera"), card("p2", "Segunda"), card("p3", "Tercera")] },
  ],
  "POST api/agent/proposals/:id/accept": [DONE],
  "POST api/agent/proposals/:id/reject": [{}],
  "POST api/agent/proposals/:id/restore": [{}],
};
const topInbox = (page: Page) =>
  page.locator(".topbar").getByRole("button", { name: /^(Bandeja|Inbox)/ });
const panel = (page: Page) => page.locator(".inbox-panel");
const cardOf = (page: Page, title: string) => page.locator(".inbox-card", { hasText: title });
const toast = (page: Page) => page.locator(".toast");
const box = async (l: Locator) => {
  const b = await l.boundingBox();
  if (!b) throw new Error("not on the screen");
  return b;
};
const sent = async (page: Page, start: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(start));
/** The place that answers to a finger `dx`, `dy` away from the middle of `l`. */
const touches = (l: Locator, dx: number, dy: number) =>
  l.evaluate(
    (el, [dx, dy]) => {
      const r = el.getBoundingClientRect();
      const at = document.elementFromPoint(
        r.x + r.width / 2 + (dx as number),
        r.y + r.height / 2 + (dy as number),
      );
      return at === el || el.contains(at) || at?.closest("label")?.control === el;
    },
    [dx, dy],
  );
async function network(page: Page, on: boolean) {
  await page.evaluate((off) => {
    (window as unknown as { __offline: boolean }).__offline = off;
  }, !on);
  await page.context().setOffline(!on);
}

// ---------- the conversation ----------
const talk = (page: Page) => page.getByRole("button", { name: /^(Conversación|Conversation)/ });
const list = (page: Page) =>
  page.getByRole("navigation", { name: /^(Conversaciones|Conversations)$/ });
const writing = (page: Page) =>
  page.getByRole("textbox", { name: /^(Escribe a Boni…|Write to Boni…)$/ });

test("problems 353, 503 and 504 · the conversation has one «Bandeja», and names its model in words", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: { ...CHATS, ...ANSWERS, ...INBOX } });
  await talk(page).click();
  await expect(writing(page)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Bandeja/ })).toHaveCount(1);
  await expect(page.locator(".chat-model-btn")).toHaveText("Claude Opus 5.5");
  // Its cards over the whole main area are the panel's «Ampliar».
  await topInbox(page).click();
  await panel(page).getByRole("button", { name: "Ampliar" }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(page.locator(".content .inbox-card")).toHaveCount(3);
  await page.keyboard.press("Escape");
  await expect(writing(page)).toBeVisible();
});

test("problems 388 and 504 · each conversation's buttons say whose they are, and show with the pointer or the focus on it", async ({
  page,
}) => {
  await openApp(page, "/?still", { language: "en", agent: { ...CHATS, ...ANSWERS } });
  await talk(page).click();
  const one = list(page).locator(".chat-item", { hasText: "Chat de prueba uno" });
  await one.getByRole("button").first().click();
  await expect(one).toHaveClass(/\bon\b/);
  await writing(page).hover();
  await writing(page).focus();
  await expect(one.getByRole("button")).toHaveCount(1);
  for (const name of ["Pin", "Rename", "Delete"]) {
    await one.hover();
    await expect(
      list(page).getByRole("button", { name: `${name}: Chat de prueba uno`, exact: true }),
    ).toBeVisible();
  }
  // By the keyboard: from its name, Tab goes through them.
  await writing(page).hover();
  await list(page).getByRole("button", { name: "Chat de prueba dos", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(
    list(page).getByRole("button", { name: "Pin: Chat de prueba dos", exact: true }),
  ).toBeFocused();
});

test("problem 448 · «Nueva conversación» puts the caret in the box to write in", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: CHATS });
  await talk(page).click();
  await list(page).getByRole("button", { name: "Nueva conversación" }).click();
  await expect(writing(page)).toBeFocused();
  await page.keyboard.type("hola");
  await expect(writing(page)).toHaveValue("hola");
});

test("problem 354 · with «Señalar», a row of «Mis datos» is the collection or the page it names", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await page.locator(".sidebar").getByRole("button", { name: "Mis datos" }).click();
  await expect(page.locator(".db-table tbody tr", { hasText: "Libros" })).toBeVisible();
  await page.keyboard.press("Control+e");
  const win = page.locator(".boni-window");
  const chips = win.locator(".chat-pointed .chat-chip");
  for (const [name, says] of [
    ["Libros", "Colección: Libros"],
    ["Gastos", "Página: Gastos"],
  ] as const) {
    await win.getByRole("button", { name: /^Señalar/ }).click();
    await page.locator(".db-table tbody tr", { hasText: name }).locator("td").nth(1).click();
    await expect(chips.last()).toContainText(says);
  }
});

test("problem 505 · with nobody in there is one step to take: no list of places, no Boni over it, and «Entrar» is ready", async ({
  page,
}) => {
  await inBrowser(page);
  await page.addInitScript(() => localStorage.removeItem("boni:token"));
  await openApp(page, "/?still");
  const enter = page.locator(".empty-state").getByRole("button");
  await expect(enter).toHaveCount(1);
  for (const name of ["Buscar", "Conversación", "Mis datos"])
    await expect(page.locator(".sidebar").getByRole("button", { name })).toHaveCount(0);
  await expect(page.locator(".boni-circle")).toHaveCount(0);
  await page.keyboard.press("Control+e");
  await page.keyboard.press("Control+k");
  await expect(page.locator(".boni-window, .find-scrim")).toHaveCount(0);
  await enter.click();
  const form = page.getByRole("dialog", { name: "Ajustes" });
  await form.getByLabel("Usuario").fill("ejemplo");
  await form.getByRole("button", { name: "Entrar" }).click();
  await expect(form.getByLabel("Contraseña")).toBeFocused();
  expect(await sent(page, "POST api/v1/login")).toEqual([]);
});

// ---------- the side panels ----------
test("problem 506 · the panels on the right are one: from the top, 352 px, the same head and place for the cross", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: { ...CHATS, ...INBOX, "GET api/data/rows/r1/history": [ROW_HISTORY] },
  });
  await openInTree(page, "Libros");
  await page.getByRole("button", { name: "Título: Rayuela", exact: true }).click();
  const seen = async (p: Locator, head: string) => {
    const [all, top, x] = [
      await box(p),
      await box(p.locator(head)),
      await box(p.locator(head).getByRole("button").last()),
    ];
    return {
      y: all.y,
      width: all.width,
      head: top.height,
      right: top.x + top.width - x.x - x.width,
      middle: x.y + x.height / 2 - top.y,
    };
  };
  await inFull(page);
  await page.locator(".row-history").click();
  const history = page.locator(".history-panel");
  await expect(history).toBeVisible();
  const first = await seen(history, ".panel-head");
  expect(first).toMatchObject({ y: 0, width: 352, head: 62, right: 14 });
  // One at a time, in the same place: the Bandeja takes the History's.
  await topInbox(page).click();
  await expect(history).toHaveCount(0);
  await expect.poll(() => seen(panel(page), ".panel-head")).toEqual(first);
  await topInbox(page).click();
  // Boni's window, docked to the right; and Ajustes, whose head is the same.
  await page.keyboard.press("Control+e");
  await page.locator(".boni-window").getByRole("button", { name: "Llevar a la derecha" }).click();
  await expect.poll(() => seen(page.locator(".boni-docked"), ".panel-head")).toEqual(first);
  await page.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  const ajustes = await seen(page.locator(".modal"), ".modal-head");
  expect(ajustes).toMatchObject({ head: 62, right: 14, middle: first.middle });
});

// ---------- the Bandeja ----------
test("problem 355 · Ctrl+Z takes back the last decision of the Bandeja, as its notice does, one at a time; in a field it is the field's", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: { ...CHATS, ...INBOX } });
  await topInbox(page).click();
  await cardOf(page, "Primera").getByRole("button", { name: "Aceptar" }).click();
  await expect(toast(page)).toContainText("Aceptada");
  await cardOf(page, "Segunda").getByRole("button", { name: "Rechazar" }).click();
  await expect(toast(page)).toContainText("Rechazada");
  // Typing to Boni, the keys are the box's.
  await page.locator(".boni-circle").click();
  await writing(page).fill("");
  await writing(page).pressSequentially("ab");
  await page.keyboard.press("Control+z");
  await expect(page.locator(".inbox-card")).toHaveCount(1);
  await page.locator(".boni-window").getByRole("button", { name: "Cerrar" }).click();
  await page.locator(".inbox-card h3").first().click();
  await page.keyboard.press("Control+z");
  await expect(cardOf(page, "Segunda")).toBeVisible();
  await expect(page.locator(".inbox-card")).toHaveCount(2);
  await page.keyboard.press("Control+z");
  await expect(cardOf(page, "Primera")).toBeVisible();
  await expect(toast(page)).toContainText("Deshecho");
  await page.keyboard.press("Control+z");
  await expect(page.locator(".inbox-card")).toHaveCount(3);
  expect(await sent(page, "POST api/agent/proposals/")).toEqual([
    "POST api/agent/proposals/p1/accept",
    "POST api/agent/proposals/p2/reject",
    "POST api/agent/proposals/p2/restore {}",
    'POST api/agent/proposals/p1/restore {"run":"run-c1"}',
  ]);
});

test("problem 355 · a decision the server refuses leaves nothing to undo, and Ctrl+Z in a page's text is the text's", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: { ...CHATS, ...INBOX } });
  await openInTree(page, "Gastos");
  await topInbox(page).click();
  await cardOf(page, "Primera").getByRole("button", { name: "Rechazar" }).click();
  await expect(page.locator(".inbox-card")).toHaveCount(2);
  await fault(page, { on: "POST api/agent/proposals/p2/reject", status: 500, error: "disk" });
  await cardOf(page, "Segunda").getByRole("button", { name: "Rechazar" }).click();
  await expect(cardOf(page, "Segunda").getByRole("alert")).toBeVisible();
  await fault(page, null);
  const text = page.locator(".doc-title, .page-title").first();
  await text.click();
  await page.keyboard.press("Control+z");
  await expect(page.locator(".inbox-card")).toHaveCount(2);
  await cardOf(page, "Segunda").locator("h3").click();
  await page.keyboard.press("Control+z");
  await expect(cardOf(page, "Primera")).toBeVisible();
  expect(await sent(page, "POST api/agent/proposals/p2/restore")).toEqual([]);
});

test("problem 355 · a decision that could not be taken back with no connection is taken back by the next Ctrl+Z", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: { ...CHATS, ...INBOX } });
  await topInbox(page).click();
  await cardOf(page, "Primera").getByRole("button", { name: "Rechazar" }).click();
  await expect(toast(page)).toContainText("Rechazada");
  await fault(page, { on: "POST api/agent/proposals/p1/restore" });
  await page.locator(".inbox-card h3").first().click();
  await page.keyboard.press("Control+z");
  await expect(toast(page)).toContainText("Sin conexión");
  await fault(page, null);
  await page.keyboard.press("Control+z");
  await expect(cardOf(page, "Primera")).toBeVisible();
});

test("problem 356 · deciding by the keyboard goes on to the next card, then to the words of an empty list; undone, to the card that is back", async ({
  page,
}) => {
  await openApp(page, "/?still", { acceptMs: 300, agent: { ...CHATS, ...INBOX } });
  await topInbox(page).click();
  const press = async (title: string, name: string) => {
    await cardOf(page, title).getByRole("button", { name, exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(cardOf(page, title)).toHaveCount(0);
  };
  await press("Primera", "Aceptar");
  await expect(cardOf(page, "Segunda")).toBeFocused();
  // Tab goes on from there.
  await page.keyboard.press("Tab");
  await expect(cardOf(page, "Segunda").getByRole("button").first()).toBeFocused();
  // The last of the list: the one before it.
  await press("Tercera", "Rechazar");
  await expect(cardOf(page, "Segunda")).toBeFocused();
  await press("Segunda", "Marcar como hecha");
  await expect(page.locator(".inbox-empty")).toBeFocused();
  await page.keyboard.press("Control+z");
  await expect(cardOf(page, "Segunda")).toBeFocused();
  // On the whole main area, the same.
  await panel(page).getByRole("button", { name: "Ampliar" }).click();
  await press("Segunda", "Rechazar");
  await expect(page.locator(".inbox-empty")).toBeFocused();
});

test("problem 449 · marking a proposal as done is said with one word, and undoing it is said too", async ({
  page,
}) => {
  await openApp(page, "/?still", { language: "en", acceptMs: 300, agent: { ...CHATS, ...INBOX } });
  await topInbox(page).click();
  const done = cardOf(page, "Primera").getByRole("button", { name: "Mark as done" });
  await expect(done).toHaveText("Done");
  await expect(done).toHaveAttribute("title", "Mark as done");
  await done.click();
  await expect(
    cardOf(page, "Primera").getByRole("button", { name: "Marking as done…" }),
  ).toBeVisible();
  await expect(toast(page)).toContainText("Marked as done");
  await toast(page).getByRole("button", { name: "Undo" }).click();
  await expect(cardOf(page, "Primera")).toBeVisible();
  await expect(toast(page)).toHaveText("Undone");
});

const row = async (l: Locator) =>
  new Set(await l.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().y))))
    .size;
for (const language of ["es", "en"] as const)
  test(`problem 520 · a card's buttons are one row in the panel, in ${language}`, async ({
    page,
  }) => {
    await openApp(page, "/?still", { language, agent: { ...CHATS, ...INBOX } });
    await topInbox(page).click();
    const buttons = page.locator(".inbox-card").first().locator(".decide-btn");
    await expect(buttons).toHaveCount(3);
    expect(await row(buttons)).toBe(1);
  });

// ---------- without a connection ----------
test("problem 363 · without a connection one word says it wherever he is, for as long as it lasts, and nothing says it is empty", async ({
  page,
}) => {
  await inBrowser(page);
  await openApp(page, "/?still", { agent: { ...CHATS } });
  await openInTree(page, "Libros");
  await expect(page.locator(".db-table tbody tr")).toHaveCount(3);
  await network(page, false);
  const bar = page.locator(".topbar .status", { hasText: "Sin conexión" });
  await expect(bar).toBeVisible();
  await page.locator(".db-head").getByRole("button", { name: "Nuevo" }).click();
  await expect(toast(page)).toContainText("Sin conexión");
  await page.keyboard.press("Control+k");
  await page.keyboard.type("Lucía");
  await expect(page.locator(".find-scrim .load-failed")).toContainText("Sin conexión");
  await expect(page.locator(".find-none")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await topInbox(page).click();
  await expect(panel(page).locator(".load-failed")).toContainText("Sin conexión");
  await expect(panel(page)).not.toContainText("Sin propuestas");
  await expect(bar).toBeVisible();
  // It goes away by itself, everywhere.
  await network(page, true);
  await expect(bar).toHaveCount(0);
  await expect(page.locator(".load-failed")).toHaveCount(0);
  await expect(panel(page).locator(".inbox-empty")).toBeVisible();
});

test("problem 363 · the conversations and the Registro that could not be read say so, and come by themselves", async ({
  page,
}) => {
  await inBrowser(page, "en");
  await openApp(page, "/?still", { agent: { ...CHATS } });
  await network(page, false);
  await talk(page).click();
  await expect(list(page).locator(".load-failed")).toContainText("Offline");
  await page.locator(".chat-tools").getByRole("button", { name: "Log" }).click();
  await expect(page.locator(".agent-page .load-failed")).toContainText("Offline");
  await network(page, true);
  await expect(page.locator(".agent-page .load-failed")).toHaveCount(0);
  await talk(page).click();
  await expect(list(page).locator(".chat-item")).toHaveCount(3);
});

// ---------- the phone ----------
test.describe("on the phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const tab = (page: Page, name: string) =>
    page.locator(".m-tabs").getByRole("button", { name: new RegExp(`^${name}`) });
  const sheet = (page: Page) => page.locator(".m-bottom-sheet");
  const back = (page: Page) =>
    page.locator(".m-top").getByRole("button", { name: /^(Atrás|Back)$/ });
  const make = async (page: Page, what: string) => {
    await page.locator(".m-fab").tap();
    await sheet(page).getByRole("button", { name: what }).tap();
  };

  test("problems 461 and 448 · the box to write in has air under it and 48 px buttons, a notice sits above it, and a new conversation has the caret", async ({
    page,
  }) => {
    await openApp(page, "/?still", { agent: { ...CHATS, ...ANSWERS, ...INBOX } });
    await tab(page, "Bandeja").tap();
    await cardOf(page, "Primera").getByRole("button", { name: "Aceptar" }).tap();
    await expect(toast(page)).toContainText("Aceptada");
    await tab(page, "Boni").tap();
    const [bar, tabs] = [page.locator(".chat-composer"), page.locator(".m-tabs")];
    await expect
      .poll(async () => (await box(tabs)).y - (await box(bar)).y - (await box(bar)).height)
      .toBeGreaterThanOrEqual(8);
    await expect
      .poll(
        async () =>
          (await box(bar)).y - (await box(toast(page))).y - (await box(toast(page))).height,
      )
      .toBeGreaterThanOrEqual(0);
    for (const at of [".chat-send", ".chat-model-btn", ".chat-attach"]) {
      const b = await box(bar.locator(at));
      expect(b.height, at).toBeGreaterThanOrEqual(48);
      expect(b.width, at).toBeGreaterThanOrEqual(48);
    }
    await page.locator(".m-top").getByRole("button", { name: "Nueva conversación" }).tap();
    await expect(writing(page)).toBeFocused();
  });

  test("problem 546 · the phone's conversation has no «Señalar»", async ({ page }) => {
    await openApp(page, "/?still", { language: "en", agent: { ...CHATS, ...ANSWERS } });
    await tab(page, "Boni").tap();
    await expect(page.locator(".chat-model-btn")).toHaveText("Claude Opus 5.5");
    await expect(page.locator(".chat-point")).toHaveCount(0);
  });

  test("problem 358 · «+» left with nothing written leaves nothing: a page, and a row", async ({
    page,
  }) => {
    await openApp(page, "/?still");
    await make(page, "Página");
    await expect(page.locator(".doc-title, .page-title").first()).toBeVisible();
    await back(page).tap();
    await expect.poll(() => sent(page, "DELETE api/pages/")).toHaveLength(1);
    await tab(page, "Páginas").tap();
    await expect(page.locator(".m-item-title", { hasText: "Libros" })).toBeVisible();
    await expect(page.locator(".m-item-title", { hasText: "Sin título" })).toHaveCount(0);
    await expect(toast(page)).toHaveCount(0);
    // A row.
    await page.locator(".m-item-main", { hasText: "Libros" }).tap();
    await expect(page.locator(".m-item-title", { hasText: "Rayuela" })).toBeVisible();
    await page.locator(".m-fab").tap();
    await expect(page.locator(".m-row")).toBeVisible();
    await back(page).tap();
    await expect.poll(() => sent(page, "DELETE api/data/rows/")).toHaveLength(1);
    await expect(page.locator(".m-item-title", { hasText: "Rayuela" })).toBeVisible();
    await expect(page.locator(".m-item-title", { hasText: "Sin título" })).toHaveCount(0);
  });

  test("problem 358 · what has something written, or could not be saved, stays; and one opened later and left stays too", async ({
    page,
  }) => {
    await inBrowser(page);
    await openApp(page, "/?still");
    await make(page, "Página");
    await page.getByRole("button", { name: "Escribir al final de la página" }).tap();
    await page.keyboard.type("Algo escrito");
    await expect(page.locator(".blk-input").first()).toHaveText("Algo escrito");
    await back(page).tap();
    await tab(page, "Páginas").tap();
    const untitled = page.locator(".m-item-title", { hasText: "Sin título" });
    await expect(untitled).toHaveCount(1);
    // Its making failed: it is kept, to go later, and never dropped.
    await fault(page, { on: "POST api/pages" });
    await tab(page, "Inicio").tap();
    await make(page, "Página");
    await back(page).tap();
    await fault(page, null);
    await tab(page, "Páginas").tap();
    await expect(untitled).toHaveCount(2);
    // Opened again in another visit and left: it is there.
    await untitled.last().tap();
    await expect(page.locator(".doc-title, .page-title").first()).toBeVisible();
    await back(page).tap();
    await expect(untitled).toHaveCount(2);
    expect(await sent(page, "DELETE api/pages/")).toEqual([]);
  });

  test("problem 358 · a row whose only text is a link half written stays, and has it when it is opened again", async ({
    page,
  }) => {
    await openApp(page, "/?still");
    await elsewhere(page, "POST", "api/data/types/t_libro/fields", { name: "Web", type: "url" });
    await tab(page, "Páginas").tap();
    await page.locator(".m-item-main", { hasText: "Libros" }).tap();
    await page.locator(".m-fab").tap();
    const web = page
      .locator(".row-prop")
      .filter({ has: page.locator(".row-prop-name", { hasText: "Web" }) });
    const facts = page.getByRole("button", { name: "Propiedades" });
    await facts.tap();
    await web.locator(".db-cell").tap();
    await web.locator("input.db-input").fill("ejemplo sin enlace");
    await page.getByRole("dialog").getByRole("button", { name: "Cerrar" }).tap();
    await back(page).tap();
    const untitled = page.locator(".m-item-title", { hasText: "Sin título" });
    await expect(untitled).toHaveCount(1);
    await untitled.tap();
    await facts.tap();
    await web.locator(".db-cell").tap();
    await expect(web.locator("input.db-input")).toHaveValue("ejemplo sin enlace");
    expect(await sent(page, "DELETE api/data/rows/")).toEqual([]);
  });

  test("problem 358 · one another tab wrote in meanwhile stays, though nothing was written here", async ({
    page,
  }) => {
    await inBrowser(page);
    await openApp(page, "/?still");
    await make(page, "Página");
    await expect.poll(() => sent(page, "POST api/pages ")).toHaveLength(1);
    const { pages } = (await elsewhere(page, "GET", "api/pages")).body;
    const { id } = pages.find((p: { title: string }) => !p.title);
    const put = await elsewhere(page, "PUT", `api/pages/${id}`, { title: "De otra pestaña" });
    expect(put.status).toBe(200);
    await back(page).tap();
    await tab(page, "Páginas").tap();
    await expect(page.locator(".m-item-title", { hasText: "De otra pestaña" })).toBeVisible();
    expect(await sent(page, "DELETE api/pages/")).toEqual([]);
  });

  const TODO = {
    pages: [
      {
        id: "p1",
        title: "Lista",
        spec: {
          version: 1 as const,
          blocks: [
            { id: "b1", type: "todo", text: "Comprar pan", done: false },
            { id: "b2", type: "todo", text: "Llamar al taller", done: false },
          ],
        },
      },
    ],
  };
  test("problem 369 · a to-do's box in a page takes a finger 48 px wide", async ({ page }) => {
    await openApp(page, "/?still", TODO);
    await tab(page, "Páginas").tap();
    await page.locator(".m-item-main", { hasText: "Lista" }).tap();
    const check = page.locator(".blk-check").first();
    await expect(check).toBeVisible();
    for (const [dx, dy] of [
      [0, 0],
      [0, 22],
      [0, -22],
      [-22, 0],
      [22, 0],
    ] as const)
      expect(await touches(check, dx, dy), `${dx} ${dy}`).toBe(true);
    const [b, second] = [await box(check), page.locator(".blk-check").nth(1)];
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height + 7);
    await expect(check).toBeChecked();
    // The next one keeps its own.
    await second.tap();
    await expect(second).toBeChecked();
    await expect(check).toBeChecked();
  });

  const TASKS = {
    collections: [
      {
        type: {
          id: "t_01m7tarea",
          key: "tarea",
          name: "Tareas",
          titleField: "f_t",
          done: "f_h",
          roles: { done: "f_h" },
          fields: [
            { id: "f_t", key: "titulo", name: "Título", type: "text" },
            { id: "f_h", key: "hecha", name: "Hecha", type: "checkbox" },
          ],
        },
        rows: [
          { id: "k1", values: { f_t: "Regar las plantas", f_h: false } },
          { id: "k2", values: { f_t: "Ordenar el trastero", f_h: false } },
        ],
      },
    ],
  };
  test("problems 369 and 458 · a list's circle and its chips are for a thumb, and no sentence about gestures ends it", async ({
    page,
  }) => {
    await openApp(page, "/?still", TASKS);
    await tab(page, "Páginas").tap();
    await page.locator(".m-item-main", { hasText: "Tareas" }).tap();
    const tick = page.locator(".m-tick").first();
    await expect(tick).toBeVisible();
    for (const [dx, dy] of [
      [22, 0],
      [-15, 0],
      [0, 22],
      [0, -22],
    ] as const)
      expect(await touches(tick, dx, dy), `${dx} ${dy}`).toBe(true);
    for (const chip of await page.locator(".m-chip").all()) {
      expect((await box(chip)).height).toBeGreaterThanOrEqual(48);
      expect(await chip.evaluate((e) => getComputedStyle(e).fontSize)).toBe("16px");
    }
    await expect(page.locator(".m-screen")).not.toContainText("Desliza");
  });

  test("problem 521 · the notice of a deletion names what went and sits above «+»", async ({
    page,
  }) => {
    await openApp(page, "/?still");
    await tab(page, "Páginas").tap();
    await page.locator(".m-item-main", { hasText: "Libros" }).tap();
    await page.locator(".m-item-main", { hasText: "Rayuela" }).tap();
    await page.locator(".m-top").getByRole("button", { name: "Más" }).tap();
    await page.locator(".m-action", { hasText: "papelera" }).tap();
    await expect(toast(page)).toContainText("Borrado: Rayuela");
    const [t, plus] = [await box(toast(page)), await box(page.locator(".m-fab"))];
    expect(t.y + t.height).toBeLessThanOrEqual(plus.y);
  });

  test("problem 462 · a notice never covers the sheet that is open", async ({ page }) => {
    await openApp(page, "/?still");
    await tab(page, "Páginas").tap();
    await page.locator(".m-item-main", { hasText: "Libros" }).tap();
    await page.locator(".m-item-main", { hasText: "Rayuela" }).tap();
    await page.locator(".m-top").getByRole("button", { name: "Más" }).tap();
    await page.locator(".m-action", { hasText: "papelera" }).tap();
    await expect(toast(page)).toContainText("Rayuela");
    await tab(page, "Inicio").tap();
    await page.locator(".m-fab").tap();
    await expect(sheet(page)).toBeVisible();
    await expect(toast(page)).toBeVisible();
    await expect
      .poll(
        async () =>
          (await box(sheet(page))).y - (await box(toast(page))).y - (await box(toast(page))).height,
      )
      .toBeGreaterThanOrEqual(0);
  });

  test("problem 522 · the blocks' sheet shows no keyboard shortcuts, and its last row is whole", async ({
    page,
  }) => {
    await openApp(page, "/?still", { language: "en", ...TODO });
    await tab(page, "Pages").tap();
    await page.locator(".m-item-main", { hasText: "Lista" }).tap();
    await page.locator(".blk-input").last().tap();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("/");
    const menu = page.locator(".over-bar");
    await expect(menu.getByRole("menuitem").first()).toBeVisible();
    await expect(menu.locator(".menu-hint")).toHaveCount(0);
    const last = menu.getByRole("menuitem").last();
    await last.scrollIntoViewIfNeeded();
    const [m, l] = [await box(menu), await box(last)];
    expect(l.height).toBeGreaterThanOrEqual(48);
    expect(l.y + l.height).toBeLessThanOrEqual(m.y + m.height);
  });

  for (const [language, create, name] of [
    ["es", "Nuevo atajo", "Nombre"],
    ["en", "New shortcut", "Name"],
  ] as const)
    test(`problem 547 · a new shortcut reads its two options whole, with the caret in its name, in ${language}`, async ({
      page,
    }) => {
      await openApp(page, "/?still", { language });
      await make(page, create);
      await expect(page.getByLabel(name, { exact: true })).toBeFocused();
      for (const b of await page.locator(".m-segmented button").all())
        expect(await b.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    });

  test("problem 363 · on the phone too, in English: a chart, a list and the inbox say «Offline» while it lasts", async ({
    page,
  }) => {
    await inBrowser(page, "en");
    await openApp(page, "/?still");
    await expect(page.locator(".m-chart-row").first()).toBeVisible();
    await network(page, false);
    const word = page.locator(".m-status", { hasText: "Offline" });
    await expect(word).toBeVisible();
    await page.locator(".m-chart-row").first().tap();
    await expect(page.locator(".m-chart-screen")).toBeVisible();
    await expect(word).toBeVisible();
    await page.locator(".m-chart-screen .m-icon").first().tap();
    await tab(page, "Inbox").tap();
    await expect(page.locator(".load-failed")).toContainText("Offline");
    await expect(page.locator(".inbox-empty")).toHaveCount(0);
    await network(page, true);
    await expect(word).toHaveCount(0);
    await expect(page.locator(".inbox-empty")).toBeVisible();
  });

  test("problem 505 · signed out, the phone has one button and no tabs", async ({ page }) => {
    await inBrowser(page);
    await page.addInitScript(() => localStorage.removeItem("boni:token"));
    await openApp(page, "/?still");
    await expect(page.locator(".empty-state").getByRole("button")).toHaveCount(1);
    await expect(page.locator(".m-tabs, .m-fab")).toHaveCount(0);
  });

  for (const width of [360, 390, 412])
    for (const language of ["es", "en"] as const)
      test(`problem 520 · at ${width} px, in ${language}, a card's buttons are one row, and its correction one kind of field`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 844 });
        await openApp(page, "/?still", {
          language,
          agenda: true,
          agent: {
            ...INBOX,
            "GET api/agent/proposals": [{ proposals: [card("p1", "Primera"), CARD_EVENT] }],
          },
        });
        await tab(page, language === "es" ? "Bandeja" : "Inbox").tap();
        const buttons = cardOf(page, "Primera").locator(".decide-btn");
        await expect(buttons).toHaveCount(3);
        expect(await row(buttons)).toBe(1);
        const event = page.locator(".inbox-card", { hasText: "reconocimiento" });
        await event.getByRole("button", { name: /^(Corregir|Correct|Fix)$/ }).tap();
        await expect(event.locator(".inbox-correct-row").first()).toBeVisible();
        // Its values start in one column, each in the same field.
        const starts = await event
          .locator(".inbox-correct .input, .inbox-prop-value .db-cell")
          .evaluateAll((els) =>
            els.map((e) => {
              const c = getComputedStyle(e);
              return [e.getBoundingClientRect().x, c.borderTopWidth, c.fontSize, c.height].join();
            }),
          );
        expect(starts.length).toBeGreaterThan(3);
        expect(new Set(starts).size).toBe(1);
      });
});
