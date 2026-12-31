import { expect, type Page, test } from "@playwright/test";
import { inventedVoice } from "../apps/boni-web/src/core/inventedVoice.ts";
import { ASK_TURN, TEXT_REPLY } from "./agent-scenarios.ts";
import { type Options, openApp, recorded } from "./fixtures.ts";

/**
 * Talking with Boni (docs/conversacion.md §3.7, D-124): an invented voice every 5.2 seconds is the microphone's, its
 * words and Boni's voice are the test's, and all between them is the app's own.
 */

test.use({
  launchOptions: {
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-audio-capture=${inventedVoice(4)}`,
    ],
  },
});

const text = (template: string) => ({
  component: "text",
  data: { template: { t: "v", value: template, integrity: "user", sensitivity: "normal" } },
});
const turn = (run: string, ...said: string[]) => ({ ...TEXT_REPLY, run, replies: said.map(text) });
const bar = (page: Page) => page.locator(".chat-composer");
const box = (page: Page) => bar(page).getByRole("textbox");
const start = (page: Page) => bar(page).getByRole("button", { name: "Hablar", exact: true });
const stop = (page: Page) => bar(page).getByRole("button", { name: "Dejar de hablar" });
const now = (page: Page) => bar(page).locator(".chat-voice [role=status]");
const spoken = async (page: Page) =>
  (await recorded(page)).calls.flatMap((c) => /^speechSpeak es (.*)/.exec(c)?.[1] ?? []);
const sent = async (page: Page) =>
  (await recorded(page)).requests.filter((r) => r.startsWith("POST api/agent/turn "));

async function open(page: Page, says: string[], turns: unknown[], opts: Options = {}) {
  await openApp(page, "/", {
    agent: { "POST api/agent/turn": turns },
    voice: { here: true, says },
    speech: { ms: 600 },
    ...opts,
  });
  await page
    .getByRole("button", { name: /^(Conversación|Boni)$/ })
    .first()
    .click();
  await expect(box(page)).toBeVisible();
}

test("D-124 · he speaks, it is sent when he rests, and the answer is said aloud; then it is his turn", async ({
  page,
}) => {
  await open(
    page,
    ["¿Cuánto he gastado?"],
    [turn("r_1", "Has gastado 1.234,56 €. Menos que antes.")],
  );
  await start(page).click();
  await expect(now(page)).toHaveText("Te escucho");
  await expect.poll(() => sent(page), { timeout: 15_000 }).toHaveLength(1);
  expect((await sent(page))[0]).toContain("¿Cuánto he gastado?");
  await expect(now(page)).toHaveText("Hablando");
  expect(await spoken(page)).toEqual([
    "Has gastado mil doscientos treinta y cuatro euros con cincuenta y seis.",
    "Menos que antes.",
  ]);
  await expect(now(page)).toHaveText("Te escucho");
  await expect(box(page)).toHaveValue("");
  await stop(page).click();
  await expect(start(page)).toBeVisible();
  await expect(now(page)).toHaveCount(0);
});

test("over its voice he is heard: it is quiet, and what he said goes", async ({ page }) => {
  await open(
    page,
    ["¿Qué tengo mañana?", "Espera, dime solo el martes"],
    [turn("r_1", "Mañana tienes tres tareas.", "La primera es llamar."), turn("r_2", "Nada.")],
    { speech: { ms: 9000 } },
  );
  await start(page).click();
  await expect(now(page)).toHaveText("Hablando", { timeout: 15_000 });
  await expect.poll(() => sent(page), { timeout: 15_000 }).toHaveLength(2);
  expect((await sent(page))[1]).toContain("Espera, dime solo el martes");
  expect(await spoken(page)).toContain("Nada.");
});

test("its own voice come back by the microphone is not taken for his", async ({ page }) => {
  await open(
    page,
    ["¿Qué tengo mañana?", "tienes tres tareas para mañana"],
    [turn("r_1", "Tienes tres tareas para mañana.")],
    { speech: { ms: 8000 } },
  );
  await start(page).click();
  await expect(now(page)).toHaveText("Hablando", { timeout: 15_000 });
  // It says it to the end, which is after what was heard over it.
  await expect(now(page)).toHaveText("Te escucho", { timeout: 20_000 });
  expect((await recorded(page)).calls.filter((c) => c.startsWith("voiceRecognise"))).toHaveLength(
    2,
  );
  await expect(box(page)).toHaveValue("");
  expect(await sent(page)).toHaveLength(1);
});

test("«Para» makes it quiet, and nothing is sent for it", async ({ page }) => {
  await open(page, ["Hola", "Para."], [turn("r_1", "Esto es muy largo.")], {
    speech: { ms: 20_000 },
  });
  await start(page).click();
  await expect(now(page)).toHaveText("Hablando", { timeout: 15_000 });
  await expect(now(page)).toHaveText("Te escucho", { timeout: 10_000 });
  await expect(box(page)).toHaveValue("");
  expect(await sent(page)).toHaveLength(1);
});

test("«Callar» makes it quiet, and Enter sends what he has said without waiting", async ({
  page,
}) => {
  await open(page, ["Hola"], [turn("r_1", "Esto es muy largo.")], { speech: { ms: 20_000 } });
  await start(page).click();
  await expect(now(page)).toHaveText("Te escucho");
  await box(page).fill("Hola");
  await box(page).press("Enter");
  await expect(now(page)).toHaveText("Hablando");
  await bar(page).getByRole("button", { name: "Callar" }).click();
  await expect(now(page)).toHaveText("Te escucho");
  expect(await sent(page)).toHaveLength(1);
});

test("D-124 · a confirmation is read, and only a touch says yes to it", async ({ page }) => {
  const view = { tool: "entities.create", title: "Crear una nota", rows: [] };
  await open(
    page,
    ["Crea una nota", "Sí"],
    [
      {
        ...turn("r_1"),
        status: "waiting",
        replies: [],
        pending: { kind: "confirm", id: "p_1", view },
      },
      turn("r_2", "Vale."),
    ],
  );
  await start(page).click();
  await expect
    .poll(() => spoken(page), { timeout: 15_000 })
    .toContain("Confírmalo en la pantalla.");
  await expect.poll(() => sent(page), { timeout: 15_000 }).toHaveLength(2);
  expect((await recorded(page)).requests.some((r) => r.includes("/confirm"))).toBe(false);
});

test("a question is read with its options, and what he says answers it", async ({ page }) => {
  await open(page, ["Llama a Ana", "La segunda"], [], {
    agent: {
      "POST api/agent/turn": [ASK_TURN],
      "POST api/agent/answer": [turn("r-ask", "Hecho.")],
    },
  });
  await start(page).click();
  const answers = async () =>
    (await recorded(page)).requests.filter((r) => r.startsWith("POST api/agent/answer "));
  await expect.poll(answers, { timeout: 20_000 }).toHaveLength(1);
  expect((await answers())[0]).toContain('"choice":1');
  await expect.poll(() => spoken(page)).toContain("Hecho.");
  expect((await spoken(page)).filter((s) => s.includes("¿A cuál de los dos?"))).toHaveLength(1);
  expect(await sent(page)).toHaveLength(1);
});

test("a voice that fails says so, and the answers go on being written", async ({ page }) => {
  await open(page, ["Hola"], [turn("r_1", "Buenas.")], { speech: { ms: 600, mute: true } });
  await start(page).click();
  await expect(now(page)).toHaveText("Te escucho · Sin voz", { timeout: 15_000 });
  await expect(page.locator(".reply-text")).toHaveText("Buenas.");
});

test("what went wrong is read as well: the message did not arrive", async ({ page }) => {
  await open(page, ["Hola"], [TEXT_REPLY]);
  await page.evaluate(() => {
    (window as unknown as { __offline: boolean }).__offline = true;
  });
  await start(page).click();
  await expect.poll(() => spoken(page), { timeout: 15_000 }).not.toHaveLength(0);
  const shown = await page.locator(".turn-error").first().innerText();
  expect((await spoken(page))[0]).toContain(shown.replace(/[.…]$/, ""));
  await expect(now(page)).toHaveText("Te escucho");
});

test("on a phone, in English: what is missing is offered together, and it fits", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openApp(page, "/", {
    voice: { here: true },
    speech: { here: false, ms: 600 },
    language: "en",
  });
  await page
    .getByRole("button", { name: /^(Conversation|Boni)$/ })
    .first()
    .click();
  const talk = bar(page).getByRole("button", { name: "Talk", exact: true });
  await talk.click();
  await expect(bar(page).locator(".chat-voice")).toContainText("Talk · 129 MB");
  await bar(page).getByRole("button", { name: "Download" }).click();
  await expect(bar(page).locator(".chat-voice")).toHaveCount(0);
  await talk.click();
  await expect(now(page)).toHaveText("Listening");
  const [b, end] = [
    await bar(page).boundingBox(),
    await bar(page).getByRole("button", { name: "Stop talking" }).boundingBox(),
  ];
  expect((end?.x ?? 0) + (end?.width ?? 0)).toBeLessThanOrEqual((b?.x ?? 0) + (b?.width ?? 0));
  await page.screenshot({ path: "/tmp/shots/talk-phone.png" });
  await box(page).press("Escape");
  await expect(talk).toBeVisible();
});
