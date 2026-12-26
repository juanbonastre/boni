import { expect, type Page, test } from "@playwright/test";
import { fault, openApp } from "./fixtures.ts";

/**
 * «Buscar conversaciones» and «Buscar» find what was said in a conversation, not only its title (task 333, D-93): the
 * line under it, and the conversation opened at that message. What the server finds: `apps/server/src/agent.test.ts`;
 * two devices over the real server: `apps/boni-web/src/offline/talk.test.ts`.
 */

const LONG = { id: "k_1", title: "Viaje a Lisboa", model: "", last: 1762900000000 };
const OTHER = { id: "k_2", title: "La compra", model: "", last: 1762800000000 };
const text = (value: string) => ({
  component: "text",
  data: { template: { t: "v", value, integrity: "model", sensitivity: "public" } },
});
const turn = (n: number, more: Record<string, unknown> = {}) => ({
  id: `t_${n}`,
  run: `r_${n}`,
  request: `Mensaje ${n}`,
  at: 1762000000000 + n * 1000,
  status: "done",
  replies: [text(`Respuesta ${n}`)],
  pending: null,
  proposals: [],
  notices: [],
  pointed: [],
  corrected: false,
  ...more,
});
const SAID = "El dentista es el martes, y lleva el volante.";
/** 300 messages; the fifth has a long answer with the line far down in it. */
const TURNS = Array.from({ length: 300 }, (_, i) =>
  i === 4
    ? turn(5, { replies: [text(`${"Una línea de la respuesta.\n".repeat(60)}${SAID}`)] })
    : turn(i + 1),
);
const hit = (more: Record<string, unknown> = {}) => ({
  conversation: "k_1",
  title: LONG.title,
  last: LONG.last,
  turn: "t_5",
  run: "r_5",
  mine: false,
  line: [SAID],
  ...more,
});
const answers = (byWord: Record<string, unknown> | null, turns: unknown[] = TURNS) => ({
  "GET api/agent/conversations": [{ conversations: [LONG, OTHER] }],
  "GET api/agent/conversations/k_1": [{ conversation: LONG, version: 5, turns }],
  "GET api/agent/conversations/k_2": [{ conversation: OTHER, version: 5, turns: [turn(900)] }],
  ...(byWord ? { "GET api/agent/conversations?find": [byWord] } : {}),
});
const FOUND = { dentista: { found: [hit()], more: false } };
const list = (page: Page) => page.getByRole("navigation", { name: /^Conversa/ });
const field = (page: Page) =>
  page.getByRole("searchbox", { name: /^(Buscar conversaciones|Search conversations)$/ });
const items = (page: Page) => page.locator(".chat-item");
const line = (page: Page) => page.locator(".turn-answer").getByText("El dentista es el martes");
const top = (page: Page) => page.locator(".chat-thread").evaluate((el) => el.scrollTop);
/** The line is on the screen, which does not mean its long block is. */
const lineShown = (page: Page) =>
  expect
    .poll(() =>
      page.locator(".chat-thread").evaluate((el, said) => {
        const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          const at = (n.nodeValue ?? "").indexOf(said);
          if (at < 0) continue;
          const r = document.createRange();
          r.setStart(n, at);
          r.setEnd(n, at + said.length);
          const [a, b] = [r.getBoundingClientRect(), el.getBoundingClientRect()];
          return a.top >= b.top && a.bottom <= b.bottom;
        }
        return null;
      }, SAID),
    )
    .toBe(true);
const talk = async (page: Page) => {
  await page.getByRole("button", { name: /^(Conversación|Conversation)/ }).click();
  await expect(items(page)).toHaveCount(2);
};

test("D-93 · a word said far back finds its conversation with the line, and it opens there and stays there", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: answers(FOUND) });
  await talk(page);
  await field(page).fill("dentista");
  await expect(items(page)).toHaveCount(1);
  await expect(items(page).locator(".chat-item-title")).toHaveText("Viaje a Lisboa");
  await expect(items(page).locator(".chat-item-said")).toHaveText(`Boni: ${SAID}`);
  await items(page).getByRole("button").first().click();
  await expect(page.locator(".turn-request")).toHaveCount(300);
  await lineShown(page);
  await expect(page.locator("[data-boni-lit]")).toHaveCount(1);
  // The next looks at what others said leave him there, and the light goes by itself.
  const at = await top(page);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator("[data-boni-lit]")).toHaveCount(0);
  expect(await top(page)).toBe(at);
  // Open already: from its end, the same press takes him there again.
  await page.locator(".chat-thread").evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(line(page)).not.toBeInViewport();
  await items(page).getByRole("button").first().click();
  await lineShown(page);
  // Without words, the whole list, and a conversation opens at its end as ever.
  await field(page).fill("");
  await expect(items(page)).toHaveCount(2);
  await expect(page.locator(".chat-item-said")).toHaveCount(0);
  await items(page).filter({ hasText: "La compra" }).getByRole("button").first().click();
  await expect(page.getByText("Mensaje 900", { exact: true })).toBeInViewport();
  await items(page).filter({ hasText: "Lisboa" }).getByRole("button").first().click();
  await expect(page.getByText("Mensaje 300", { exact: true })).toBeInViewport();
});

test("D-93 · titles go on being found at once, with what was said beside them; a day and an amount are written as in the conversation", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: answers({
      compra: {
        found: [
          hit({
            line: [
              "La ",
              "compra",
              " del ",
              { value: "2026-03-02" },
              ": ",
              { value: { amount: 1234.5, currency: "EUR" } },
            ],
          }),
        ],
        more: true,
      },
    }),
  });
  await talk(page);
  await field(page).fill("compra");
  await expect(items(page).locator(".chat-item-title")).toHaveText(["Viaje a Lisboa", "La compra"]);
  await expect(page.locator(".chat-item-said")).toHaveText(
    /^Boni: La compra del .*mar.*: 1\.?234,50\s€$/,
  );
  await expect(list(page)).toContainText("Hay más conversaciones donde se dijo");
  // No more is typed than the server takes.
  await field(page).fill("");
  await page.keyboard.insertText("a".repeat(250));
  await expect(field(page)).toHaveValue("a".repeat(200));
});

test("D-93 · a message that failed and was tried again opens at the try that is shown", async ({
  page,
}) => {
  const failed = turn(5, {
    request: "Cita del dentista",
    status: "stopped",
    replies: [],
    error: "model-timeout",
  });
  const turns = TURNS.map((x, i) =>
    i === 4 ? failed : i === 5 ? turn(6, { request: "Cita del dentista" }) : x,
  );
  await openApp(page, "/?still", {
    agent: answers(
      { dentista: { found: [hit({ mine: true, line: ["Cita del dentista"] })], more: false } },
      turns,
    ),
  });
  await talk(page);
  await field(page).fill("dentista");
  await expect(page.locator(".chat-item-said")).toHaveText("Tú: Cita del dentista");
  await items(page).getByRole("button").first().click();
  await expect(page.getByText("Cita del dentista", { exact: true })).toBeInViewport();
});

test("D-93 · it opens at the line, not at the same words of his message, nor at the top for a day in it", async ({
  page,
}) => {
  const val = (value: unknown) => ({
    t: "v",
    value,
    integrity: "model",
    sensitivity: "public",
  });
  const row = (what: string, when: string) => ({
    t: "rec",
    fields: { que: val(what), cuando: val(when) },
  });
  const rows = Array.from({ length: 80 }, (_, i) => row(`Cita ${i}`, "2026-12-01"));
  const table = {
    component: "list",
    data: { items: { t: "list", items: [...rows, row("Dentista", "2026-12-29")] } },
  };
  const turns = TURNS.map((x, i) =>
    i === 4 ? turn(5, { request: "¿Cuándo voy al Dentista?", replies: [table] }) : x,
  );
  const at = hit({ line: [{ value: "Dentista" }, " · ", { value: "2026-12-29" }] });
  await openApp(page, "/?still", {
    agent: answers({ dentista: { found: [at], more: false } }, turns),
  });
  await talk(page);
  await field(page).fill("dentista");
  await items(page).getByRole("button").first().click();
  const lit = page.locator("[data-boni-lit]");
  await expect(lit).toContainText("Dentista");
  await expect(lit).toContainText("29 dic");
  await expect(lit).not.toContainText("Cita 7");
  await expect(lit).toBeInViewport();
});

test("D-93 · refused or without network the titles are still found, said so, and «Reintentar» finds the rest; what is typed stays", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: answers(FOUND) });
  await talk(page);
  for (const broken of [
    { on: "GET api/agent/conversations?find", status: 500, error: "disk" },
    { on: "GET api/agent/conversations?find", nothing: true },
  ] as const) {
    await fault(page, broken as never);
    await field(page).fill("lisboa");
    await expect(items(page)).toHaveCount(1);
    await expect(list(page)).toContainText("Solo se ha buscado en los títulos.");
    await field(page).fill("dentista");
    await expect(items(page)).toHaveCount(0);
    await expect(list(page)).toContainText("Solo se ha buscado en los títulos.");
    await expect(list(page)).not.toContainText("Sin resultados");
    await fault(page, null);
    // «Reintentar» is reached with Tab after the field.
    const again = list(page).getByRole("button", { name: "Reintentar" });
    await field(page).press("Tab");
    await expect(again).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(items(page)).toHaveCount(1);
    await expect(field(page)).toHaveValue("dentista");
    await expect(list(page)).not.toContainText("Solo se ha buscado");
  }
});

test("D-93 · with a server of before, the titles alone, as it was", async ({ page }) => {
  await openApp(page, "/?still", { agent: answers(null) });
  await talk(page);
  await field(page).fill("lisboa");
  await expect(items(page)).toHaveCount(1);
  await field(page).fill("dentista");
  await expect(list(page).getByRole("status")).toHaveText("Sin resultados");
  await page.keyboard.press("Control+k");
  await page.locator(".find-input input").fill("dentista");
  await expect(page.locator(".find-none")).toHaveText("Sin resultados");
});

test("D-93 · «Buscar» lists ten conversations at most, those found by their title alone first, and says what it could not look in", async ({
  page,
}) => {
  const found = Array.from({ length: 12 }, (_, i) =>
    hit({ conversation: `k_${10 + i}`, title: `Charla ${i}` }),
  );
  const titled = [
    { conversation: "k_2", title: "La compra del dentista" },
    { conversation: "k_10", title: "Charla 0" },
  ];
  await openApp(page, "/?still", { agent: answers({ dentista: { found, more: false, titled } }) });
  await expect(page.locator(".sidebar .page-row").first()).toBeVisible();
  await page.keyboard.press("Control+k");
  const input = page.locator(".find-input input");
  await input.fill("dentista");
  const rows = page.locator(".find-row");
  await expect(rows).toHaveCount(10);
  await expect(rows.nth(0).locator(".find-name")).toHaveText("La compra del dentista");
  await expect(rows.nth(0).locator(".find-path")).toHaveText("Conversación");
  await expect(rows.nth(1).locator(".find-name")).toHaveText("Charla 0");
  // Refused, that part alone: said, and found when it is tried again.
  await fault(page, {
    on: "GET api/agent/conversations?find",
    status: 500,
    error: "disk",
  } as never);
  await input.fill("");
  await input.fill("dentista");
  await expect(page.locator(".find-failed")).toBeVisible();
  await expect(rows).toHaveCount(0);
  await fault(page, null);
  await page.locator(".find-failed").getByRole("button", { name: "Reintentar" }).click();
  await expect(rows).toHaveCount(10);
  await rows.first().click();
  await expect(page.getByText("Mensaje 900", { exact: true })).toBeInViewport();
});

test("D-93 · «Buscar» lists it after his own, and Enter opens it at the message, in English too", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    language: "en",
    titled: [
      { id: "n1", type: "t_nota", collection: "Notas", title: "Dentista de Eva", updated: 1 },
    ],
    agent: answers(FOUND),
  });
  await expect(page.locator(".sidebar .page-row").first()).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("dentista", { delay: 30 });
  const rows = page.locator(".find-row");
  await expect(rows.locator(".find-name")).toHaveText(["Dentista de Eva", "Viaje a Lisboa"]);
  await expect(rows.last().locator(".find-path")).toHaveText(`Conversation · Boni: ${SAID}`);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator(".find-box")).toHaveCount(0);
  await expect(page.locator(".turn-request")).toHaveCount(300);
  await lineShown(page);
  await field(page).fill("dentista");
  await expect(page.locator(".chat-item-said")).toHaveText(`Boni: ${SAID}`);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 780 } });

  test("D-93 · from the drawer and from «Buscar», the line shows whole enough to read and opens in its place", async ({
    page,
  }) => {
    await openApp(page, "/?still", { agent: answers(FOUND) });
    await page.getByRole("button", { name: "Boni", exact: true }).click();
    const drawer = page.getByRole("dialog", { name: "Conversaciones" });
    await page.locator(".m-top").getByRole("button", { name: "Conversaciones" }).click();
    await field(page).fill("dentista");
    await expect(drawer.locator(".chat-item-said")).toHaveText(`Boni: ${SAID}`);
    const inside = await drawer
      .locator(".chat-item-open")
      .evaluate((el) => el.scrollWidth <= el.clientWidth);
    expect(inside).toBe(true);
    await drawer.locator(".chat-item-open").click();
    await expect(drawer).toHaveCount(0);
    await lineShown(page);
    await page.getByRole("button", { name: "Páginas", exact: true }).click();
    await page.locator(".m-searchbar").click();
    await page.locator(".find-input input").fill("dentista");
    await page.locator(".find-row", { hasText: SAID }).click();
    await expect(page.locator(".find-box")).toHaveCount(0);
    await lineShown(page);
  });
});
