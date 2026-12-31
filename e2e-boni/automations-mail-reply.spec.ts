/**
 * «Preparar respuesta» in an automation (docs/internet.md IN-25, D-157): the step in the editor, what its test says, what
 * «Publicar» tells of it and the card it leaves in the Bandeja. Who may write one, and from what, is
 * apps/server/src/mailReplies.test.ts's; here, what is seen and what is sent. The mail is invented and nothing is sent.
 */
import { expect, type Page, test } from "@playwright/test";
import { arrow, step, testOf } from "./automation-data.ts";
import {
  BEFORE,
  choose,
  head,
  lastDraft,
  openCanvas,
  openStep,
  panel,
  param,
  pick,
  SHOTS,
  salida,
  saved,
  view,
} from "./automations-kit.ts";
import { grown, type Options, openApp } from "./fixtures.ts";

const ID = "a_01jx9contestar7n9q2r4t6v8x";
const NAME = "Contestar a las citas";
const SAY = "que el jueves me va bien, a partir de las diez";
const TEXT = "Hola, Ana:\n\nEl jueves me va bien, a partir de las diez.\n\nUn saludo.";
const made = (over: Record<string, unknown> = {}, say = SAY) => ({
  id: ID,
  name: NAME,
  updated: 1761990000000,
  steps: [
    step("s_correo", "Llega un correo", "boni.mail"),
    step("s_responde", "Preparar respuesta", "boni.mailReply", { say }),
  ],
  arrows: [arrow("s_correo", "s_responde")],
  places: [
    { step: "s_correo", x: 0, y: 0 },
    { step: "s_responde", x: 300, y: 0 },
  ],
  ...over,
});
const open = (page: Page, automations: Options["automations"], more: Partial<Options> = {}) =>
  openApp(page, "/?still", { automations, mail: true, agent: BEFORE(), ...more });
const say = (page: Page) => param(page, "say").getByRole("textbox");
const tested = (prepared: Record<string, unknown>, text: string | null) => ({
  ...testOf(
    {
      s_responde: {
        state: "done",
        prepared,
        rows: { "out:main": [{ id: "m1", subject: "Actas pendientes", respuesta: text }] },
      },
    },
    { kept: 60_000 },
    { id: ID, name: NAME },
  ),
  ...made(),
});
const card = {
  id: "p_reply",
  tool: "mail.reply",
  run: "run_reply",
  created: Date.UTC(2026, 9, 20, 8),
  sources: [],
  madeBy: ID,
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
      by: { id: ID, name: NAME },
      warn: {},
      links: [],
      asks: [],
      marks: [],
    },
  },
  reply: {},
  card: null,
};

test("IN-25 · from an empty canvas: a mail starts it, he writes what to answer, and it says where the answer waits", async ({
  page,
}) => {
  await open(page, [{ id: ID, name: "Vacía", updated: 1 }]);
  await openCanvas(page, "Vacía", 0);
  await choose(page, "Llega un correo");
  await page.getByRole("button", { name: "Añadir un paso" }).first().click();
  await pick(page, "Preparar respuesta");
  await expect(view(page)).toContainText("La respuesta te espera en la Bandeja");
  await expect(view(page)).toContainText("Boni no envía nada");
  await say(page).fill(SAY);
  await expect
    .poll(async () => (await lastDraft(page, ID))?.steps.map((s) => [s.type, s.params]))
    .toEqual([
      ["boni.mail", {}],
      ["boni.mailReply", { say: SAY }],
    ]);
  await page.screenshot({ path: `${SHOTS}/automations-mail-reply-step.png` });
});

test("IN-25 · without a mailbox neither of the two is offered", async ({ page }) => {
  await open(page, [{ id: ID, name: "Vacía", updated: 1 }], { mail: false });
  await openCanvas(page, "Vacía", 0);
  // An empty canvas asks the server nothing until something is chosen; then it says what is missing.
  await panel(page).getByRole("button", { name: "Llega un correo", exact: true }).click();
  await expect(page.locator(".toast")).toContainText("conectar un buzón en Ajustes › Correo");
  await expect(
    panel(page).getByRole("button", { name: "Llega un correo", exact: true }),
  ).toHaveCount(0);
  await choose(page, "Disparado por el usuario");
  await page.getByRole("button", { name: "Añadir un paso" }).first().click();
  await expect(panel(page).getByRole("button", { name: "Avisar", exact: true })).toBeVisible();
  await expect(
    panel(page).getByRole("button", { name: "Preparar respuesta", exact: true }),
  ).toHaveCount(0);
});

test("IN-25 · with another way of starting, the step says which one is in the way", async ({
  page,
}) => {
  const auto = made();
  await open(page, [
    {
      ...auto,
      steps: [...auto.steps, step("s_mano", "A mano", "manual")],
      places: [...auto.places, { step: "s_mano", x: 0, y: 200 }],
    },
  ]);
  await openCanvas(page, NAME, 3);
  await openStep(page, "s_responde");
  await expect(param(page, "say")).toContainText(
    "Solo puede empezar con «Llega un correo», y también lo hace «A mano»",
  );
});

test("IN-25 · its test shows the answer and whom it is for, and that nothing waits yet; or why there is none", async ({
  page,
}) => {
  await open(page, [tested({ to: "coordinacion@example.edu", left: false, text: TEXT }, TEXT)]);
  await openCanvas(page, NAME, 2);
  await openStep(page, "s_responde");
  const said = salida(page).getByRole("region", { name: "Dejaría una respuesta en la Bandeja" });
  await expect(said).toContainText("Para coordinacion@example.edu");
  await expect(said).toContainText("El jueves me va bien, a partir de las diez.");
  await page.screenshot({ path: `${SHOTS}/automations-mail-reply-test.png` });
});

test("IN-25 · a mail nobody reads the answers to says so", async ({ page }) => {
  await open(page, [tested({ why: "no-reply" }, null)]);
  await openCanvas(page, NAME, 2);
  await openStep(page, "s_responde");
  await expect(salida(page).getByRole("region", { name: "Sin respuesta" })).toContainText(
    "nadie lee",
  );
});

test("IN-25 · «Publicar» says what it will do, and that it sends nothing", async ({ page }) => {
  await open(page, [made()]);
  await openCanvas(page, NAME, 2);
  await expect(saved(page)).toBeVisible();
  await head(page).getByRole("button", { name: "Publicar" }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "Prepara respuestas a tus correos, que te esperan en la Bandeja. No envía nada.",
  );
});

for (const [name, size, language] of [
  ["wide", { width: 1440, height: 900 }, "es"],
  ["narrow", { width: 390, height: 740 }, "en"],
] as const)
  test(`IN-25 · the card says which automation prepared it (${name}, ${language})`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await open(page, [made()], {
      language,
      agent: { ...BEFORE(), "GET api/agent/proposals": [{ proposals: [card] }] },
    });
    await page
      .getByRole("button", { name: language === "es" ? "Bandeja (1)" : "Inbox (1)" })
      .first()
      .click();
    const shown = page.locator(".reply-card");
    await expect(shown).toContainText(
      language === "es"
        ? `La preparó la automatización «${NAME}»`
        : `Prepared by the automation “${NAME}”`,
    );
    expect(await shown.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    await grown(page.locator(".reply-card"));
    await page.screenshot({ path: `${SHOTS}/automations-mail-reply-card-${name}.png` });
  });
