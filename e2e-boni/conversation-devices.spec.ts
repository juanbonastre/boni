import { expect, type Page, test } from "@playwright/test";
import { fault, openApp, recorded } from "./fixtures.ts";

/**
 * The conversation with Boni open on two devices, and when it is long (task 324): what the other one says comes by
 * itself and moves nothing under who reads further up, a card answered there goes, and one deleted there says so with
 * the way back. The devices themselves, over the real server: `apps/boni-web/src/offline/talk.test.ts`.
 */

const TALK = { id: "k_1", title: "Viaje a Lisboa", model: "", last: 1762900000000 };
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
const talk = (turns: unknown[], since: unknown[]) => ({
  "GET api/agent/conversations": [{ conversations: [TALK] }],
  "GET api/agent/conversations/k_1": [{ conversation: TALK, version: 5, turns }],
  "GET api/agent/conversations?since": since,
});
const thread = (page: Page) => page.locator(".chat-thread");
const bar = (page: Page) => page.getByRole("textbox", { name: "Escribe a Boni…" });
const top = (page: Page) => thread(page).evaluate((el) => el.scrollTop);
const fromEnd = (page: Page) =>
  thread(page).evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
/** What the next look brings (a real one is every four seconds). */
const look = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 780 } });

  test("a conversation of 300 turns is found, opened and read upwards, and what comes from another device moves nothing", async ({
    page,
  }) => {
    const all = Array.from({ length: 300 }, (_, i) => turn(i + 1));
    await openApp(page, "/?still", {
      agent: talk(all, [
        { version: 5, conversations: [TALK] },
        { version: 6, part: true, turns: [turn(301)] },
        { version: 6 },
      ]),
    });
    await page.getByRole("button", { name: "Boni", exact: true }).click();
    await page
      .getByRole("button", { name: /onversaciones/ })
      .first()
      .click();
    await page.getByRole("searchbox", { name: "Buscar conversaciones" }).fill("lisboa");
    await page.locator(".chat-item").getByRole("button").first().click();
    await expect(page.locator(".turn-request")).toHaveCount(300);
    await expect.poll(() => fromEnd(page)).toBeLessThan(5);
    await thread(page).evaluate((el) => el.scrollTo(0, 2000));
    await expect.poll(() => top(page)).toBe(2000);
    await look(page);
    await expect(page.locator(".turn-request")).toHaveCount(301);
    expect(await top(page)).toBe(2000);
    await thread(page).evaluate((el) => el.scrollTo(0, 0));
    await expect(page.getByText("Mensaje 1", { exact: true })).toBeInViewport();
  });

  for (const language of ["es", "en"] as const)
    test(`task 346 · the first message of a conversation that could not be made says so there, and tried again it is made with it (${language})`, async ({
      page,
    }) => {
      const made = { id: "k_9", title: "", model: "", last: 1762900000009 };
      await openApp(page, "/?still", {
        language,
        agent: {
          "GET api/agent/conversations": [{ conversations: [] }],
          "POST api/agent/conversations": [{ conversation: made }],
          "POST api/agent/turn": [{ run: "r_9", ...turn(9) }],
        },
      });
      await page.getByRole("button", { name: "Boni", exact: true }).click();
      const asked = async (path: string) =>
        (await recorded(page)).requests
          .filter((r) => r.startsWith(`POST ${path} `))
          .map((r) => JSON.parse(r.slice(r.indexOf("{"))));
      await fault(page, { on: "POST api/agent/conversations", status: 500, error: "internal" });
      const words = page.locator(".chat-composer textarea");
      await words.fill("Mensaje 9");
      await page
        .getByRole("button", { name: language === "es" ? "Enviar" : "Send", exact: true })
        .click();
      const again = page.getByRole("button", {
        name: language === "es" ? "Reintentar" : "Try again",
      });
      await expect(again).toBeVisible();
      await expect(page.locator(".turn-request")).toHaveText(["Mensaje 9"]);
      await expect(page.locator(".turn-error")).toHaveText(
        language === "es" ? "Algo ha fallado" : "Something went wrong",
      );
      expect(await asked("api/agent/turn")).toEqual([]);
      await fault(page, null);
      await again.click();
      await expect(page.locator(".turn-answer")).toContainText("Respuesta 9");
      const [first, second] = await asked("api/agent/conversations");
      expect(second.first).toBe(first.first);
      expect(await asked("api/agent/turn")).toMatchObject([
        { conversation: "k_9", sent: first.first },
      ]);
    });
});

test("another device's message shows, at the end he is at, and what he is writing stays", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: talk(
      Array.from({ length: 30 }, (_, i) => turn(i + 1)),
      [
        { version: 5, conversations: [TALK] },
        {
          version: 6,
          part: true,
          turns: [turn(31, { status: "waiting", replies: [], working: true })],
        },
        { version: 7, part: true, turns: [turn(31)] },
      ],
    ),
  });
  await page.getByRole("button", { name: /^Conversación/ }).click();
  await page.locator(".chat-item").getByRole("button").first().click();
  await expect(page.locator(".turn-request")).toHaveCount(30);
  await bar(page).fill("a medias");
  await look(page);
  await expect(page.locator(".turn").last()).toContainText("Boni está pensando…");
  // The next look comes by itself.
  await expect(page.locator(".turn").last()).toContainText("Respuesta 31", { timeout: 15_000 });
  await expect.poll(() => fromEnd(page)).toBeLessThan(5);
  await expect(bar(page)).toHaveValue("a medias");
});

test("a question answered on another device goes, and the words half written in it are in the bar", async ({
  page,
}) => {
  const pending = {
    kind: "ask",
    id: "q1",
    control: "text",
    prompt: { t: "v", value: "¿Qué día?", integrity: "model", sensitivity: "public" },
    options: [],
  };
  await openApp(page, "/?still", {
    agent: talk(
      [turn(1, { status: "waiting", replies: [], pending })],
      [
        { version: 5, conversations: [TALK] },
        { version: 6, part: true, turns: [turn(1)] },
      ],
    ),
  });
  await page.getByRole("button", { name: /^Conversación/ }).click();
  await page.locator(".chat-item").getByRole("button").first().click();
  await page.locator(".ask-text input").fill("el jueves");
  await look(page);
  await expect(page.locator(".turn").last()).toContainText("Respuesta 1");
  await expect(page.locator(".ask-text")).toHaveCount(0);
  await expect(bar(page)).toHaveValue("el jueves");
});

test("deleted on another device, it says so and comes back with what he was writing", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: talk(
      [turn(1)],
      [
        { version: 5, conversations: [TALK] },
        { version: 6, conversations: [], gone: true },
        { version: 7 },
      ],
    ),
  });
  await page.getByRole("button", { name: /^Conversación/ }).click();
  await page.locator(".chat-item").getByRole("button").first().click();
  await bar(page).fill("a medias");
  await look(page);
  await expect(
    page.getByText("Esta conversación se ha eliminado en otro dispositivo"),
  ).toBeVisible();
  await expect(page.locator(".turn-request")).toHaveCount(0);
  await expect(bar(page)).toHaveValue("a medias");
  await page.getByRole("button", { name: "Recuperar" }).click();
  await expect(page.locator(".turn-request")).toHaveCount(1);
  await expect(bar(page)).toHaveValue("a medias");
  expect((await recorded(page)).requests.some((r) => r.startsWith("POST api/agent/turn"))).toBe(
    false,
  );
});

test("his session closed from elsewhere, what he was writing in a card and in a message he was correcting is in the bar when he is back (A-61, task 328)", async ({
  page,
}) => {
  const pending = {
    kind: "ask",
    id: "q1",
    control: "text",
    prompt: { t: "v", value: "¿Qué día?", integrity: "model", sensitivity: "public" },
    options: [],
  };
  await openApp(page, "/?still", {
    agent: talk(
      [turn(1), turn(2, { status: "waiting", replies: [], pending })],
      [{ version: 5, conversations: [TALK] }],
    ),
  });
  const session = (sessionEnded: boolean) =>
    page.evaluate(async (over) => {
      const app = window as unknown as {
        boniDesktop: { getSettings(): Promise<object> };
        __emit(e: unknown): void;
      };
      const settings = await app.boniDesktop.getSettings();
      app.__emit({ type: "settings", settings: { ...settings, sessionEnded: over } });
    }, sessionEnded);
  await page.getByRole("button", { name: /^Conversación/ }).click();
  await page.locator(".chat-item").getByRole("button").first().click();
  await page.locator(".ask-text input").fill("el jueves");
  await page.locator(".turn").first().hover();
  await page.locator(".turn").first().getByRole("button", { name: "Editar" }).click();
  await page.locator(".turn-edit textarea").fill("Mensaje corregido");
  await session(true);
  await expect(page.locator(".empty-state")).toContainText("La sesión ha terminado");
  await expect(page.locator(".app")).not.toContainText("el jueves");
  await session(false);
  await expect(bar(page)).toHaveValue(/el jueves/);
  await expect(bar(page)).toHaveValue(/Mensaje corregido/);
});
