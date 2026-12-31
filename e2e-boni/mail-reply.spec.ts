/**
 * Answering a mail as he does it (docs/internet.md F20b, D-146): from the mail, from the conversation and from the
 * Bandeja, on the computer and on the phone. The stand-in's mailbox is invented: nothing reaches any.
 */
import { devices, expect, type Page, test } from "@playwright/test";
import { MAIL } from "./agent-scenarios.ts";
import { emit, fault, grown, type Options, openApp, recorded } from "./fixtures.ts";

const SHOTS = "e2e-boni/screenshots";
const offline = (page: Page, on: boolean) =>
  page.evaluate((v) => {
    (window as unknown as { __offline: boolean }).__offline = v;
  }, on);
const requests = async (page: Page, start: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(start));
const SAY = "el jueves me va bien, a partir de las diez";
const TEXT = "Hola, Ana:\n\nEl jueves me va bien, a partir de las diez.\n\nUn saludo.";
const GMAIL = "https://mail.google.com/mail/u/0/#all/18f0";
const card = (more: object = {}, id = "p_reply") => ({
  id,
  tool: "mail.reply",
  run: "run_reply",
  created: Date.UTC(2026, 9, 20, 8),
  sources: [],
  view: {
    tool: "mail.reply",
    title: "Preparar respuesta",
    rows: [],
    reply: {
      mail: "m1",
      to: { name: "Coordinación de ejemplo", address: "coordinacion@example.edu" },
      subject: "Re: Actas pendientes",
      say: SAY,
      text: TEXT,
      box: "elena@imap.example.net",
      warn: {},
      links: [],
      asks: [],
      marks: [],
      ...more,
    },
  },
  reply: {},
  card: null,
});
const DONE = { run: "run_a", status: "done", error: null, proposals: [] };
const BOX = { "GET api/mail": [MAIL], "GET api/mail/webmail/:id": [{ url: GMAIL }] };
const open = (page: Page, o: Options = {}) =>
  openApp(page, "/?still", { mail: true, reply: card(), ...o, agent: { ...BOX, ...o.agent } });

/** The mail's page. */
async function toMail(page: Page) {
  await emit(page, { type: "navigate", screen: "note:m1" });
  await expect(page.locator(".mail-view .mail-subject")).toHaveText("Actas pendientes");
}
const words = (page: Page) => page.getByRole("textbox", { name: "Texto de la respuesta" });
const leave = (page: Page) => page.getByRole("button", { name: "Dejar en Borradores" });

test("D-146 · from the mail: he says what, corrects the text and leaves it in his drafts; nothing is sent", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // The webmail's page is not opened: only its address is looked at.
  await page.addInitScript(() => {
    const w = window as unknown as { __opened: string[]; open: (url: string) => null };
    w.__opened = [];
    w.open = (url) => {
      w.__opened.push(url);
      return null;
    };
  });
  await open(page, { agent: { "POST api/agent/proposals/:id/accept": [DONE] } });
  await toMail(page);
  await page.getByRole("button", { name: "Preparar respuesta" }).click();
  const ask = page.getByRole("textbox", { name: "¿Qué quieres decirle?" });
  await expect(ask).toBeFocused();
  await expect(page.getByRole("button", { name: "Preparar", exact: true })).toBeDisabled();
  await ask.fill(SAY);
  await page.locator(".mail-view").screenshot({ path: `${SHOTS}/mail-reply-ask.png` });
  await page.keyboard.press("Control+Enter");
  const shown = page.locator(".mail-view .reply-card");
  await expect(shown).toContainText("coordinacion@example.edu");
  await expect(shown).toContainText("Re: Actas pendientes");
  await expect(words(page)).toHaveValue(TEXT);
  // He has it in front: the Bandeja counts it and does not come out over the mail.
  await expect(page.locator(".inbox-panel")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Bandeja (1)" })).toBeVisible();
  await page.locator(".mail-view").screenshot({ path: `${SHOTS}/mail-reply-card.png` });
  const his = TEXT.replace("a partir de las diez", "a las once");
  await words(page).fill(his);
  await leave(page).click();
  await expect(page.locator(".toast")).toContainText("Está en tus Borradores");
  await expect(shown).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Preparar respuesta" })).toBeVisible();
  const [accepted] = await requests(page, "POST api/agent/proposals/p_reply/accept");
  expect(accepted).toContain(JSON.stringify({ edits: { values: { text: his } } }));
  expect((await requests(page, "POST api/agent/replies"))[0]).toContain(
    JSON.stringify({ mail: "m1", say: SAY }),
  );
  // It cannot be taken back from here, so nothing says that it can.
  await expect(page.locator(".toast").getByRole("button", { name: "Deshacer" })).toHaveCount(0);
  await page.locator(".toast").getByRole("button", { name: "En Gmail" }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __opened: string[] }).__opened))
    .toEqual([GMAIL]);
});

test("IN-21, IN-23 · the card says what is odd about it, and a gap is filled before it can be left", async ({
  page,
}) => {
  const odd = card({
    warn: { unproved: true, touched: true, replyTo: "cobros@example.net", list: "everyone" },
    links: ["www.malo.example"],
    asks: ["tu DNI"],
    text: "Hola: nos vemos a las [falta: la hora]. Está en www.malo.example",
  });
  await open(page, { agent: { "GET api/agent/proposals": [{ proposals: [odd] }] } });
  await page.getByRole("button", { name: "Bandeja (1)" }).click();
  const shown = page.locator(".inbox-panel .reply-card");
  for (const said of [
    "No está comprobado",
    "se ha cambiado en Boni desde que llegó",
    "cobros@example.net",
    "le llegaría a todos",
    "Rellena lo que falta",
    "algo que no has dicho: tu DNI",
    "www.malo.example",
  ])
    await expect(shown).toContainText(said);
  await shown.screenshot({ path: `${SHOTS}/mail-reply-odd.png` });
  await leave(page).click();
  // Pressed with a gap, it takes him to it.
  await expect(words(page)).toBeFocused();
  await page.keyboard.type("seis");
  await expect(words(page)).toHaveValue("Hola: nos vemos a las seis. Está en www.malo.example");
  await expect(shown).not.toContainText("Rellena lo que falta");
  await words(page).fill("Hola: nos vemos a las seis.");
  await expect(shown).not.toContainText("www.malo.example");
  expect(await requests(page, "POST api/agent/proposals")).toEqual([]);
  // Esc leaves the box with what he wrote, and the panel stays.
  await page.keyboard.press("Escape");
  await expect(words(page)).not.toBeFocused();
  await expect(words(page)).toHaveValue("Hola: nos vemos a las seis.");
  await expect(shown).toBeVisible();
});

test("IN-24 · what cannot be left stays with its text and says why; cut half way, it says that it may be there", async ({
  page,
}) => {
  const no = (error: string) => ({ ...DONE, status: "stopped", error });
  await open(page, {
    agent: {
      "GET api/agent/proposals": [{ proposals: [card()] }],
      "POST api/agent/proposals/:id/accept": [
        no("tool-reply-no-drafts"),
        no("tool-reply-left-day"),
        no("tool-reply-unsure"),
        DONE,
      ],
    },
  });
  await page.getByRole("button", { name: "Bandeja (1)" }).click();
  const shown = page.locator(".inbox-panel .reply-card");
  await words(page).fill("Lo mío");
  await leave(page).click();
  const why = shown.getByRole("alert");
  await expect(why).toContainText("no tiene carpeta de borradores");
  await expect(words(page)).toHaveValue("Lo mío");
  const again = shown.getByRole("button", { name: "Otra vez" });
  await again.click();
  await expect(why).toContainText("20 borradores");
  await again.click();
  await expect(why).toContainText("Puede que ya esté en Borradores");
  await shown.screenshot({ path: `${SHOTS}/mail-reply-unsure.png` });
  await again.click();
  await expect(shown).toHaveCount(0);
  await expect(page.locator(".toast")).toContainText("Está en tus Borradores");
});

test("D-146 · read again while it is being left, the card stays with his words; another device has them too", async ({
  page,
}) => {
  await open(page, {
    acceptMs: 1500,
    agent: {
      "GET api/agent/proposals": [{ proposals: [card({}, "p_otra"), card()] }],
      "POST api/agent/proposals/:id/accept": [
        { ...DONE, status: "stopped", error: "tool-reply-other-text" },
      ],
    },
  });
  await page.getByRole("button", { name: "Bandeja (2)" }).click();
  const shown = page.locator(".inbox-panel .reply-card").nth(1);
  const his = shown.getByRole("textbox", { name: "Texto de la respuesta" });
  await his.fill("Lo mío");
  await shown.getByRole("button", { name: "Dejar en Borradores" }).click();
  const before = (await requests(page, "GET api/agent/proposals")).length;
  await emit(page, { type: "tick", minute: 1 });
  await expect
    .poll(async () => (await requests(page, "GET api/agent/proposals")).length)
    .toBeGreaterThan(before);
  await expect(his).toHaveValue("Lo mío");
  await expect(shown.getByRole("alert")).toContainText("con el texto de antes");
  await expect(his).toHaveValue("Lo mío");
  await expect(page.locator(".inbox-panel .reply-card")).toHaveCount(2);
  // What the server kept is what any other screen shows, and pressing again there says yes to it.
  await his.fill("Lo mío, otra vez");
  await his.fill("Lo mío");
  await shown.getByRole("button", { name: "Otra vez" }).click();
  await expect
    .poll(async () => (await requests(page, "POST api/agent/proposals/p_reply/accept")).length)
    .toBe(2);
  for (const r of await requests(page, "POST api/agent/proposals/p_reply/accept"))
    expect(r).toContain(JSON.stringify({ edits: { values: { text: "Lo mío" } } }));
});

test("D-146 · being left from another device, the card waits for it: when it could not be, his words are there and it can be pressed", async ({
  page,
}) => {
  await open(page, {
    leftElsewhere: 2000,
    agent: {
      "GET api/agent/proposals": [{ proposals: [card()] }],
      "POST api/agent/proposals/:id/accept": [
        { ...DONE, status: "stopped", error: "no-such-proposal" },
      ],
    },
  });
  await page.getByRole("button", { name: "Bandeja (1)" }).click();
  const shown = page.locator(".inbox-panel .reply-card");
  await words(page).fill("Lo mío");
  await leave(page).click();
  // Not «Decidida»: it is being left, so nothing can be pressed.
  await expect(words(page)).toHaveAttribute("readonly", "");
  await expect(shown.getByRole("button", { name: "Descartar" })).toBeDisabled();
  await expect(shown.getByRole("alert")).toHaveCount(0);
  // It asks again by itself, and the other one could not leave it.
  await expect(shown.getByRole("button", { name: "Descartar" })).toBeEnabled({ timeout: 8000 });
  await expect(words(page)).toHaveValue("Lo mío");
});

test("with no network what he wrote stays, here and in the card; a refusal says why", async ({
  page,
}) => {
  await open(page);
  await toMail(page);
  await page.getByRole("button", { name: "Preparar respuesta" }).click();
  const ask = page.getByRole("textbox", { name: "¿Qué quieres decirle?" });
  await ask.fill(SAY);
  await fault(page, { on: "POST api/agent/replies", status: 403, error: "personal-device-only" });
  await page.getByRole("button", { name: "Preparar", exact: true }).click();
  await expect(page.locator(".reply-ask").getByRole("alert")).toContainText(
    "Solo desde un dispositivo personal",
  );
  await fault(page, null);
  await offline(page, true);
  await page.getByRole("button", { name: "Preparar", exact: true }).click();
  await expect(page.locator(".reply-ask").getByRole("alert")).toContainText(/conexión/i);
  await expect(ask).toHaveValue(SAY);
  // Closed and opened again, his words are there; Esc only closes the box, not the mail.
  await ask.press("Escape");
  await expect(ask).toHaveCount(0);
  await expect(page.locator(".mail-view")).toBeVisible();
  await expect(page.getByRole("button", { name: "Preparar respuesta" })).toBeFocused();
  await offline(page, false);
  // And after going elsewhere, the box is as he left it.
  await emit(page, { type: "navigate", screen: "home" });
  await expect(page.locator(".mail-view")).toHaveCount(0);
  await toMail(page);
  await expect(ask).toHaveValue(SAY);
  await page.getByRole("button", { name: "Preparar", exact: true }).click();
  await words(page).fill("Otra cosa");
  await offline(page, true);
  await leave(page).click();
  await expect(page.locator(".mail-view .reply-card").getByRole("alert")).toContainText(
    /conexión/i,
  );
  await expect(words(page)).toHaveValue("Otra cosa");
});

test("with no mailbox there is no button; discarded, «Deshacer» brings the card back with his words", async ({
  page,
}) => {
  await open(page, { agent: { "GET api/mail": [{ mail: null }] } });
  await toMail(page);
  await expect.poll(() => requests(page, "GET api/mail")).not.toEqual([]);
  await expect(page.locator(".mail-body").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Preparar respuesta" })).toHaveCount(0);

  await open(page, {
    agent: {
      "GET api/agent/proposals": [{ proposals: [card()] }],
      "POST api/agent/proposals/:id/reject": [{ ok: true }],
      "POST api/agent/proposals/:id/restore": [{ ok: true }],
    },
  });
  await toMail(page);
  await words(page).fill("Lo mío");
  await page.locator(".mail-view").getByRole("button", { name: "Descartar" }).click();
  await expect(page.locator(".toast")).toContainText("Respuesta descartada");
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(words(page)).toHaveValue("Lo mío");
});

test("asked in the conversation, its card is under the turn; «Copiar» copies what the card says", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await open(page, {
    language: "en",
    agent: {
      "GET api/agent/proposals": [{ proposals: [card()] }],
      "POST api/agent/turn": [
        {
          run: "run_reply",
          status: "done",
          blocks: [{ kind: "say", text: "It is ready." }],
          proposals: ["p_reply"],
          error: null,
          tokens: 10,
          pending: null,
        },
      ],
    },
  });
  await page.getByRole("button", { name: /^Conversation/ }).click();
  await page.getByRole("textbox", { name: "Write to Boni…" }).fill("Answer that mail");
  await page.keyboard.press("Enter");
  const shown = page.locator(".main .reply-card");
  await expect(shown.getByRole("button", { name: "Leave in Drafts" })).toBeVisible();
  await shown.getByRole("button", { name: "Copy" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(TEXT);
  await shown.screenshot({ path: `${SHOTS}/mail-reply-chat-en.png` });
});

test("on the phone the card is as wide as the Bandeja, the address whole and the buttons under the text", async ({
  browser,
}) => {
  const { defaultBrowserType: _, ...phone } = devices["Pixel 7"];
  const context = await browser.newContext(phone);
  const page = await context.newPage();
  const address = "secretaria.de.coordinacion.general.de.ejemplo@departamento.example.edu";
  await open(page, {
    agent: {
      "GET api/agent/proposals": [
        { proposals: [card({ to: { name: "Coordinación de ejemplo", address } })] },
      ],
    },
  });
  await page
    .getByRole("button", { name: /Bandeja/ })
    .first()
    .tap();
  const shown = page.locator(".reply-card");
  await expect(shown).toContainText(address);
  await grown(shown);
  const at = await shown.evaluate((el) => {
    const of = (q: string) => (el.querySelector(q) as HTMLElement).getBoundingClientRect();
    return {
      card: el.getBoundingClientRect().width,
      screen: window.innerWidth,
      wide: document.documentElement.scrollWidth,
      cut: [...el.querySelectorAll("dd")].some((x) => x.scrollWidth > x.clientWidth),
      text: of("textarea").bottom,
      buttons: of(".inbox-actions").top,
      tall: Math.min(...[...el.querySelectorAll("button")].map((b) => b.offsetHeight)),
    };
  });
  expect(at.card).toBeGreaterThan(at.screen * 0.85);
  expect(at.wide).toBeLessThanOrEqual(at.screen);
  expect(at.cut).toBe(false);
  expect(at.buttons).toBeGreaterThanOrEqual(at.text);
  expect(at.tall).toBeGreaterThanOrEqual(40);
  await page.screenshot({ path: `${SHOTS}/mail-reply-phone.png` });
  await context.close();
});
