import { expect, type Page, test } from "@playwright/test";
import { fault, openApp, recorded } from "./fixtures.ts";

/**
 * Searching the internet from the chat (task 370, D-121): the answer with its pages, the card with the phrase he can
 * correct before it goes out, what is said when it cannot search, and the switch of Ajustes. The server is a stand-in.
 */
const SHOTS = "test-results/shots-boni";
const v = (value: string, integrity = "external") => ({
  t: "v",
  value,
  integrity,
  sensitivity: "public",
});
const page_ = (url: string, title: string) => ({
  t: "rec",
  integrity: "external",
  fields: { url: v(url), title: v(title) },
});
const ASK = "a qué hora cierra la biblioteca de Ejemplo";
const FOUND = {
  component: "web",
  data: {
    query: v(ASK, "own"),
    answer: v("Cierra a las 21:00 de lunes a viernes.\n<b>Los sábados</b>, a las 14:00."),
    sources: {
      t: "list",
      integrity: "external",
      items: [
        page_("https://www.biblioteca.example.org/horario", "Horario de la biblioteca"),
        page_("https://malo.example.net/", "biblioteca.example.org"),
        page_("javascript:alert(1)", "Un título que engaña"),
      ],
    },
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
      tool: "web.search",
      title: "Buscar en internet",
      rows: [
        {
          arg: "query",
          role: "query",
          value: "biblioteca de la calle Inventada domingos",
          integrity: "model",
          sources: [],
          marks: [],
        },
      ],
    },
  },
});
const ON = { on: true, key: true, today: 3, max: 30, eur: 0.027 };
async function say(page: Page, text: string, phone = false) {
  if (!phone) await page.getByRole("button", { name: /^Conversación/ }).click();
  const bar = page.getByRole("textbox", { name: "Escribe a Boni…" });
  await bar.fill(text);
  await bar.press("Enter");
}
const sent = async (page: Page, route: string) =>
  (await recorded(page)).requests
    .filter((r) => r.startsWith(`${route} `))
    .map((r) => JSON.parse(r.slice(route.length + 1)) as Record<string, unknown>);

test("D-121 · what was searched, the answer as plain words and its pages, each with its real site; one opens outside", async ({
  page,
  context,
}) => {
  await context.route("https://www.biblioteca.example.org/**", (r) => r.fulfill({ body: "ok" }));
  await openApp(page, "/?still", {
    agent: { "POST api/agent/turn": [turn({ replies: [FOUND] })] },
  });
  await say(page, `busca ${ASK}`);
  const web = page.locator(".reply-web");
  await expect(web).toContainText(`Buscado en internet: ${ASK}`);
  // As text: no page brings marks of its own.
  await expect(web).toContainText("<b>Los sábados</b>, a las 14:00.");
  const pages = web.getByRole("list", { name: "Páginas de donde sale" }).getByRole("listitem");
  await expect(pages).toHaveText([
    "Horario de la bibliotecabiblioteca.example.org",
    "biblioteca.example.orgmalo.example.net",
  ]);
  await page.screenshot({ path: `${SHOTS}/web-search.png` });
  const popup = page.waitForEvent("popup");
  await pages.first().getByRole("button").click();
  expect((await popup).url()).toBe("https://www.biblioteca.example.org/horario");
});

test("D-121 · a phrase Boni wrote is shown before it goes out: he corrects it, and an empty one cannot be sent", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/turn": [PENDING],
      "POST api/agent/confirm": [turn({ replies: [FOUND] })],
    },
  });
  await say(page, "¿y los domingos?");
  const card = page.getByRole("region", { name: "Confirmación" });
  const phrase = card.getByRole("textbox", { name: "Qué se busca" });
  await expect(phrase).toHaveValue("biblioteca de la calle Inventada domingos");
  const yes = card.getByRole("button", { name: "Sí, buscar en internet" });
  await phrase.fill("  ");
  await expect(yes).toBeDisabled();
  await phrase.fill("bibliotecas abiertas en domingo ");
  await page.screenshot({ path: `${SHOTS}/web-search-card.png` });
  await yes.click();
  await expect(page.locator(".reply-web")).toBeVisible();
  await expect(card).toHaveCount(0);
  expect(await sent(page, "POST api/agent/confirm")).toMatchObject([
    { run: "r-1", confirmation: "c-1", query: "bibliotecas abiertas en domingo" },
  ]);
});

test("D-121 · its card says who wrote the phrase, warns of its tricks and shows a long one whole", async ({
  page,
}) => {
  const long = `${"bibliotecas de la ciudad inventada abiertas los domingos por la tarde ".repeat(6)}fin`;
  const row = { ...PENDING.pending.view.rows[0], value: long, marks: ["mixed-script"] };
  const pending = { ...PENDING.pending, view: { ...PENDING.pending.view, rows: [row] } };
  await page.setViewportSize({ width: 390, height: 740 });
  await openApp(page, "/?still", { agent: { "POST api/agent/turn": [{ ...PENDING, pending }] } });
  const bar = page.getByRole("textbox", { name: "Escribe a Boni…" });
  if (!(await bar.isVisible())) await page.getByRole("button", { name: "Boni" }).first().click();
  await bar.fill("¿y los domingos?");
  await bar.press("Enter");
  const card = page.getByRole("region", { name: "Confirmación" });
  const phrase = card.getByRole("textbox", { name: "Qué se busca" });
  await expect(phrase).toHaveValue(long);
  expect(await phrase.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
  await expect(card.locator(".confirm-prov")).toHaveCount(1);
  await expect(card.locator(".mark-warn")).toHaveCount(1);
  await page.screenshot({ path: `${SHOTS}/web-search-card-long.png` });
  await phrase.fill("bibliotecas en domingo");
  await expect(card.locator(".confirm-prov, .mark-warn")).toHaveCount(0);
});

test("D-121 · the phrase left as it was is confirmed as any card, and «No» searches nothing", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/turn": [PENDING, PENDING],
      "POST api/agent/confirm": [turn({ replies: [FOUND] })],
      "POST api/agent/decline": [turn({ status: "stopped", error: "stopped-by-owner" })],
    },
  });
  await say(page, "¿y los domingos?");
  const card = page.getByRole("region", { name: "Confirmación" });
  await card.getByRole("button", { name: "Sí, buscar en internet" }).click();
  await expect(page.locator(".reply-web")).toBeVisible();
  const [body] = await sent(page, "POST api/agent/confirm");
  expect(body).not.toHaveProperty("query");
  await say(page, "¿y en agosto?", true);
  await card.getByRole("button", { name: "No", exact: true }).click();
  await expect(card).toHaveCount(0);
  expect(await sent(page, "POST api/agent/confirm")).toHaveLength(1);
});

test("D-121 · why it did not search is said in words", async ({ page }) => {
  const failed = (error: string) => turn({ status: "stopped", error });
  const WHY = [
    ["tool-search-off", "está apagado o falta la clave de OpenRouter"],
    ["tool-search-turn", "Demasiadas búsquedas en internet para una petición"],
    ["tool-search-day", "Ya no quedan búsquedas en internet por hoy"],
    ["tool-search-nothing", "No se ha encontrado ninguna página que lo diga"],
    ["tool-search-phrase", "La frase para buscar estaba vacía o era demasiado larga"],
    ["P33-external-search", "un texto que viene de un correo o de una web"],
    ["P33-kept-from-models", "algo que has cerrado a los modelos"],
  ] as const;
  await openApp(page, "/?still", {
    agent: { "POST api/agent/turn": WHY.map(([e]) => failed(e)) },
  });
  for (const [i, [, words]] of WHY.entries()) {
    await say(page, `busca la cosa número ${i}`, i > 0);
    await expect(page.locator(".turn").last()).toContainText(words);
  }
});

test("D-121 · Ajustes › Privacidad: the switch, where the question goes and what today's searches cost; refused, it goes back", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: { "GET api/agent/search": [ON], "PUT api/agent/search": [{ ...ON, on: false }] },
  });
  await page.getByRole("button", { name: "Ajustes", exact: true }).click();
  const modal = page.locator(".modal");
  await modal.getByRole("tab", { name: "Privacidad" }).click();
  const on = modal.getByLabel("Salir a internet desde el chat");
  await expect(on).toBeChecked();
  await expect(modal).toContainText("a su buscador, Exa, que puede guardarla");
  await expect(modal).toContainText("Hoy: 3 de 30 búsquedas · 0,03 €");
  await page.screenshot({ path: `${SHOTS}/settings-web-search.png` });
  for (const [f, says] of [
    [{ status: 403, error: "personal-device-only" }, "Solo se puede cambiar desde un dispositivo"],
    [{}, "No se pudo guardar"],
  ] as const) {
    await fault(page, { on: "PUT api/agent/search", ...f });
    await on.click();
    await expect(page.locator(".toast")).toContainText(says);
    await expect(on).toBeEnabled();
    await expect(on).toBeChecked();
  }
  await fault(page, null);
  await on.click();
  await expect(on).not.toBeChecked();
});

test("D-121 · in English and within a narrow screen: the answer, the card and the switch with no key", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await openApp(page, "/?still", {
    language: "en",
    agent: {
      "GET api/agent/search": [{ ...ON, key: false, today: 0, eur: 0 }],
      "POST api/agent/turn": [turn({ ...PENDING, replies: [FOUND] })],
    },
  });
  const bar = page.getByRole("textbox", { name: "Write to Boni…" });
  if (!(await bar.isVisible())) await page.getByRole("button", { name: "Boni" }).first().click();
  await bar.fill("and on Sundays?");
  await bar.press("Enter");
  await expect(page.locator(".reply-web")).toContainText(`Searched the internet: ${ASK}`);
  await expect(page.getByRole("textbox", { name: "What to search for" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Yes, / })).toBeVisible();
  for (const c of [".reply-web", ".confirm-card"])
    expect(
      await page.locator(c).evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `${SHOTS}/web-search-narrow.png` });
});
