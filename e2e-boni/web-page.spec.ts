import { expect, type Page, test } from "@playwright/test";
import { openApp, recorded } from "./fixtures.ts";

/**
 * Reading a web page from the chat (task 401, D-154): which page was read and what it says, as plain words; the card of one
 * he wrote before; what is said when it cannot be read; and Ajustes, with who sees what. The server is a stand-in.
 */
const SHOTS = "test-results/shots-boni";
const URL_ = "https://www.ejemplo.example.org/ayudas/plazos";
const v = (value: unknown, integrity = "external") => ({
  t: "v",
  value,
  integrity,
  sensitivity: "public",
});
const read = (more: object = {}) => ({
  component: "page",
  data: { address: v(URL_), title: v("Plazos de las <b>ayudas</b>"), whole: v(true), ...more },
});
const SAYS = {
  component: "text",
  data: {
    template: v("{a}", "model"),
    a: v("Se piden del 2 al 14 de marzo, por la sede electrónica o en persona."),
  },
};
const turn = (more: object) => ({
  run: "r-1",
  status: "done",
  replies: [],
  pending: null,
  proposals: [],
  notices: [],
  ...more,
});
const PENDING = turn({
  status: "waiting",
  pending: {
    kind: "confirm",
    id: "c-1",
    view: {
      tool: "web.read",
      title: "Leer una página web",
      rows: [{ arg: "url", role: "url", value: URL_, integrity: "user", sources: [], marks: [] }],
    },
  },
});
async function say(page: Page, text: string, name = "Escribe a Boni…") {
  const bar = page.getByRole("textbox", { name });
  if (!(await bar.isVisible()))
    await page
      .getByRole("button", { name: /^(Conversación|Boni$)/ })
      .first()
      .click();
  await bar.fill(text);
  await bar.press("Enter");
}

test("D-154 · the answer comes with the page it was read from, its title as plain words and its real site, and it opens outside", async ({
  page,
  context,
}) => {
  await context.route("https://www.ejemplo.example.org/**", (r) => r.fulfill({ body: "ok" }));
  await openApp(page, "/?still", {
    agent: { "POST api/agent/turn": [turn({ replies: [read(), SAYS] })] },
  });
  await say(page, `¿cuándo se piden? ${URL_}`);
  const reply = page.locator(".reply-web");
  await expect(reply).toContainText("Página leída");
  await expect(reply).toContainText("Plazos de las <b>ayudas</b>");
  await expect(reply).toContainText("ejemplo.example.org");
  await expect(reply).not.toContainText("solo ha leído el principio");
  await expect(page.locator(".turn").last()).toContainText("Se piden del 2 al 14 de marzo");
  await page.screenshot({ path: `${SHOTS}/web-page.png` });
  const popup = page.waitForEvent("popup");
  await reply.getByRole("button").click();
  expect((await popup).url()).toBe(URL_);
});

test("D-154 · an address of something that is no site opens nothing and is not shown", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/turn": [
        turn({ replies: [read({ address: v("javascript:alert(1)") }), SAYS] }),
      ],
    },
  });
  await say(page, "¿cuándo se piden?");
  await expect(page.locator(".turn").last()).toContainText("Se piden del 2 al 14 de marzo");
  await expect(page.locator(".reply-web")).toHaveCount(0);
});

test("D-154 · a page he wrote before is read again only with his yes, on a card with its address whole", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/turn": [PENDING, PENDING],
      "POST api/agent/confirm": [turn({ replies: [read(), SAYS] })],
      "POST api/agent/decline": [turn({ status: "stopped", error: "stopped-by-owner" })],
    },
  });
  await say(page, "¿y qué dice del precio?");
  const card = page.getByRole("region", { name: "Confirmación" });
  await expect(card).toContainText(URL_);
  await expect(card.getByRole("textbox")).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/web-page-card.png` });
  await card.getByRole("button", { name: "Sí, leer una página web" }).click();
  await expect(page.locator(".reply-web")).toBeVisible();
  await say(page, "¿y de los requisitos?");
  await card.getByRole("button", { name: "No", exact: true }).click();
  await expect(card).toHaveCount(0);
  expect(
    (await recorded(page)).requests.filter((r) => r.startsWith("POST api/agent/confirm ")),
  ).toHaveLength(1);
});

test("D-154 · why a page was not read is said in words", async ({ page }) => {
  const WHY = [
    ["tool-page-off", "salir a internet desde el chat está apagado"],
    ["tool-page-turn", "Demasiadas páginas para una petición"],
    ["tool-page-day", "Ya no se pueden leer más páginas hoy"],
    ["tool-page-moved", "Esa dirección lleva a otro sitio"],
    ["tool-page-loop", "no enseña la página sin una sesión"],
    ["tool-page-address-shape", "Escribe su dirección entera"],
    ["tool-page-private", "lleva a una red privada"],
    ["tool-page-certificate", "El certificado de esa web no vale"],
    ["tool-page-silent", "La web no contesta"],
    ["tool-page-status-404", "contestó 404"],
    ["tool-page-large", "demasiado grande"],
    ["tool-page-pdf", "Es un PDF"],
    ["tool-page-type", "no es una página que se pueda leer"],
    ["tool-page-empty", "La página llega vacía"],
    ["tool-page-address-key", "La dirección lleva algo que parece una clave"],
    ["P35-not-his-address", "solo lee direcciones que escribes tú"],
    ["P35-external-page", "no deciden qué páginas lee Boni"],
    ["P35-page-device", "desde un dispositivo personal tuyo"],
    ["P35-kept-from-models", "que has cerrado a los modelos"],
  ] as const;
  await openApp(page, "/?still", {
    agent: { "POST api/agent/turn": WHY.map(([error]) => turn({ status: "stopped", error })) },
  });
  for (const [i, [, words]] of WHY.entries()) {
    await say(page, `lee la página número ${i}`);
    await expect(page.locator(".turn").last()).toContainText(words);
  }
});

test("D-154 · Ajustes › Privacidad says who sees what of a page, with today's; without a key only searching is missing", async ({
  page,
}) => {
  const state = { on: true, key: false, today: 0, max: 30, eur: 0 };
  await openApp(page, "/?still", {
    agent: { "GET api/agent/search": [{ ...state, pages: { today: 2, max: 50 } }] },
  });
  await page.getByRole("button", { name: "Ajustes", exact: true }).click();
  const modal = page.locator(".modal");
  await modal.getByRole("tab", { name: "Privacidad" }).click();
  await expect(modal.getByLabel("Salir a internet desde el chat")).toBeChecked();
  await expect(modal).toContainText("Buscar: hace falta la clave de OpenRouter");
  await expect(modal).toContainText("solo la dirección que tú escribas");
  await expect(modal).toContainText("Hoy: 2 de 50 páginas");
  await page.screenshot({ path: `${SHOTS}/settings-web-page.png` });
});

test("D-154 · in English and within a narrow screen: a long page read only at its start, with a long address, and the card", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 740 });
  const long = `https://www.ejemplo.example.org/${"ayudas-de-la-ciudad-inventada-".repeat(8)}plazos`;
  const pending = {
    ...PENDING.pending,
    view: { ...PENDING.pending.view, rows: [{ ...PENDING.pending.view.rows[0], value: long }] },
  };
  await openApp(page, "/?still", {
    language: "en",
    agent: {
      "POST api/agent/turn": [
        turn({
          ...PENDING,
          pending,
          replies: [read({ address: v(long), title: v(""), whole: v(false) }), SAYS],
        }),
      ],
    },
  });
  await say(page, "what does it say?", "Write to Boni…");
  const reply = page.locator(".reply-web");
  await expect(reply).toContainText("Page read");
  await expect(reply).toContainText("Boni has only read its start");
  // What goes out is never under a scroll.
  const value = page.locator(".confirm-card .confirm-value");
  await expect(value).toHaveText(long);
  expect(await value.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
  for (const c of [".reply-web", ".confirm-card"])
    expect(
      await page.locator(c).evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `${SHOTS}/web-page-narrow.png` });
});
