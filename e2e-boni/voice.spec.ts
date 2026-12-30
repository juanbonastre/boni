import { expect, type Page, test } from "@playwright/test";
import { inventedVoice } from "../apps/boni-web/src/core/inventedVoice.ts";
import { emit, type Options, openApp, recorded } from "./fixtures.ts";

/**
 * Dictating in Boni's bar (docs/conversacion.md §3.7, D-124), with an invented sound as the microphone and a stand-in
 * for the recogniser: what is heard is real, up to the pieces the page cuts; the words of each are the test's.
 */

test.use({
  launchOptions: {
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-audio-capture=${inventedVoice()}`,
    ],
  },
});

const chat = (id: string, title: string, last: number) => ({ id, title, model: "", last });
const CHATS = {
  "GET api/agent/conversations": [
    { conversations: [chat("k_1", "Chat uno", 1762900000000), chat("k_2", "Chat dos", 1)] },
  ],
  "GET api/agent/conversations/k_1": [{ conversation: chat("k_1", "Chat uno", 1), turns: [] }],
  "GET api/agent/conversations/k_2": [{ conversation: chat("k_2", "Chat dos", 1), turns: [] }],
};
const bar = (page: Page) => page.locator(".chat-composer");
const box = (page: Page) => bar(page).getByRole("textbox");
const start = (page: Page) => bar(page).getByRole("button", { name: "Dictar", exact: true });
const stop = (page: Page) => bar(page).getByRole("button", { name: "Terminar de dictar" });
const send = (page: Page) => bar(page).getByRole("button", { name: "Enviar" });
const line = (page: Page) => bar(page).locator(".chat-voice");
/** Whether the page has the microphone open: every track it was given is noted as it is given. */
const listening = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __tracks: MediaStreamTrack[] }).__tracks.some(
      (t) => t.readyState === "live",
    ),
  );
async function open(
  page: Page,
  voice?: { here: boolean; says?: (string | null)[] },
  opts: Options = {},
) {
  await page.addInitScript(() => {
    const w = window as unknown as { __tracks: MediaStreamTrack[]; __refuse?: string };
    w.__tracks = [];
    const ask = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (what) => {
      if (w.__refuse) throw new DOMException("", w.__refuse);
      const stream = await ask(what);
      w.__tracks.push(...stream.getTracks());
      return stream;
    };
  });
  await openApp(page, "/", { agent: CHATS, voice, ...opts });
  await page
    .getByRole("button", { name: /^(Conversación|Conversation|Boni)$/ })
    .first()
    .click();
  await expect(box(page)).toBeVisible();
}

test("D-124 · what is said is written in the bar, is corrected there, and goes when he sends it", async ({
  page,
}) => {
  await open(page, { here: true, says: ["Compra pan.", "Y leche"] });
  await box(page).fill("Hoy:");
  // Nothing but reading goes out while he dictates: no request of the page, nor of the shell for it.
  const out: string[] = [];
  page.on("request", (r) => r.method() !== "GET" && out.push(r.url()));
  const writes = async () => (await recorded(page)).requests.filter((r) => !r.startsWith("GET"));
  const before = await writes();
  await start(page).click();
  await expect(stop(page)).toHaveAttribute("aria-pressed", "true");
  await expect(bar(page).locator(".chat-mic-time")).toHaveText(/^0:0\d$/);
  expect(await listening(page)).toBe(true);
  await expect(box(page)).toHaveValue("Hoy: Compra pan. Y leche", { timeout: 15_000 });
  // It is not sent half said: Enter ends the dictation first.
  await expect(send(page)).toBeDisabled();
  await box(page).press("Enter");
  await expect(start(page)).toBeVisible();
  expect(await listening(page)).toBe(false);
  expect(await writes()).toEqual(before);
  expect(out).toEqual([]);
  await box(page).fill("Hoy: Compra pan y leche.");
  await send(page).click();
  await expect
    .poll(async () =>
      (await recorded(page)).requests.filter((r) => r.includes("Compra pan y leche")),
    )
    .toHaveLength(1);
  // The recogniser was given pieces of speech, never the whole time the microphone was open: about 1.5 s each.
  const pieces = (await recorded(page)).calls.flatMap(
    (c) => /^voiceRecognise (\d+)/.exec(c)?.[1] ?? [],
  );
  for (const b of pieces) expect(Number(b) / 32_000).toBeLessThan(2.4);
});

test("the recogniser is offered with its size, downloads with its percent, and then he dictates", async ({
  page,
}) => {
  await open(page, { here: false, says: ["Compra pan."] });
  await start(page).click();
  await expect(line(page)).toContainText("Dictado · 488 MB");
  expect(await listening(page)).toBe(false);
  await line(page).getByRole("button", { name: "Descargar" }).click();
  await emit(page, { type: "voice", have: 122_035_237, bytes: 488_140_948 });
  await expect(line(page).getByRole("progressbar")).toHaveText("25 %");
  const got = (how: string) =>
    page.evaluate((h) => (window as unknown as { __voiceGot(h: string): void }).__voiceGot(h), how);
  // All of it is here, and still has to be checked and unpacked.
  await emit(page, { type: "voice", have: 488_140_948, bytes: 488_140_948 });
  await expect(line(page).getByRole("progressbar")).toHaveText("Preparando…");
  // Cut: it says why, and goes on from there.
  await got("offline");
  await expect(line(page).getByRole("alert")).toHaveText("Sin conexión");
  await line(page).getByRole("button", { name: "Reintentar" }).click();
  await expect(line(page).getByRole("progressbar")).toBeVisible();
  await got("ready");
  await expect(line(page)).toHaveCount(0);
  await start(page).click();
  await expect(box(page)).toHaveValue("Compra pan.", { timeout: 10_000 });
});

test("a download left with «×» stops, and the bar is as it was", async ({ page }) => {
  await open(page, { here: false });
  await start(page).click();
  await line(page).getByRole("button", { name: "Descargar" }).click();
  await line(page).getByRole("button", { name: "Quitar" }).click();
  await expect(line(page)).toHaveCount(0);
  await expect(start(page)).toBeVisible();
});

test("words that failed are asked for again, and what was said is not lost", async ({ page }) => {
  await open(page, { here: true, says: [null, "Compra pan."] });
  await start(page).click();
  await expect(line(page).getByRole("alert")).toHaveText("Faltan palabras", { timeout: 10_000 });
  expect(await listening(page)).toBe(false);
  await line(page).getByRole("button", { name: "Reintentar" }).click();
  await expect(box(page)).toHaveValue("Compra pan.");
  await expect(line(page)).toHaveCount(0);
});

test("words that failed wait in their own conversation, and dictating again writes them first", async ({
  page,
}) => {
  await open(page, { here: true, says: [null, "Compra pan.", "Y leche"] });
  const list = page.getByRole("navigation", { name: "Conversaciones" });
  await list.getByRole("button", { name: /^Chat uno/ }).click();
  await start(page).click();
  await expect(line(page).getByRole("alert")).toHaveText("Faltan palabras", { timeout: 10_000 });
  await list.getByRole("button", { name: /^Chat dos/ }).click();
  await expect(line(page)).toHaveCount(0);
  await list.getByRole("button", { name: /^Chat uno/ }).click();
  await expect(line(page).getByRole("alert")).toHaveText("Faltan palabras");
  await start(page).click();
  await expect(box(page)).toHaveValue("Compra pan. Y leche", { timeout: 15_000 });
  await box(page).press("Escape");
  await expect(start(page)).toBeVisible();
  expect(await listening(page)).toBe(false);
  await expect(box(page)).toHaveValue("Compra pan. Y leche");
});

test("a microphone refused or missing is said, and nothing else changes", async ({ page }) => {
  await open(page, { here: true });
  await box(page).fill("Hoy");
  for (const [error, words] of [
    ["NotAllowedError", "Micrófono sin permiso"],
    ["NotFoundError", "Sin micrófono"],
  ] as const) {
    await page.evaluate((e) => {
      (window as unknown as { __refuse: string }).__refuse = e;
    }, error);
    await start(page).click();
    await expect(line(page).getByRole("alert")).toHaveText(words);
  }
  await expect(box(page)).toHaveValue("Hoy");
  await expect(send(page)).toBeEnabled();
});

test("leaving the conversation closes the microphone, and the words reach the one they were said to", async ({
  page,
}) => {
  await open(page, { here: true, says: ["Compra pan."] });
  const list = page.getByRole("navigation", { name: "Conversaciones" });
  await list.getByRole("button", { name: /^Chat uno/ }).click();
  await start(page).click();
  await expect.poll(() => listening(page)).toBe(true);
  // Some of it said, and no rest yet.
  await expect
    .poll(() =>
      bar(page)
        .locator(".chat-mic")
        .evaluate((b) => Number((b as HTMLElement).style.getPropertyValue("--heard"))),
    )
    .toBeGreaterThan(0.2);
  await page.waitForFunction(
    () => document.querySelector(".chat-mic-time")?.textContent !== "0:00",
  );
  await list.getByRole("button", { name: /^Chat dos/ }).click();
  await expect.poll(() => listening(page)).toBe(false);
  await expect(box(page)).toHaveValue("");
  await expect(start(page)).toBeVisible();
  await list.getByRole("button", { name: /^Chat uno/ }).click();
  await expect(box(page)).toHaveValue("Compra pan.");
});

test("Boni put away closes the microphone", async ({ page }) => {
  await open(page, { here: true });
  await start(page).click();
  await expect.poll(() => listening(page)).toBe(true);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => listening(page)).toBe(false);
});

test("with no network he dictates the same, and a reload closes the microphone", async ({
  page,
}) => {
  await open(page, { here: true, says: ["Compra pan."] });
  await page.evaluate(() => {
    (window as unknown as { __offline: boolean }).__offline = true;
  });
  await start(page).click();
  await expect(box(page)).toHaveValue("Compra pan.", { timeout: 10_000 });
  await page.reload();
  await expect(box(page)).toBeVisible();
  await expect(start(page)).toBeVisible();
  expect(await listening(page)).toBe(false);
});

test("on a phone, in English: a finger's size, and nothing goes out of the bar", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await open(page, { here: false, says: ["Buy bread."] }, { language: "en" });
  const mic = bar(page).getByRole("button", { name: "Dictate" });
  const inside = async () => {
    const [b, m] = [
      await bar(page).boundingBox(),
      await bar(page).locator(".chat-send").boundingBox(),
    ];
    expect((m?.x ?? 0) + (m?.width ?? 0)).toBeLessThanOrEqual((b?.x ?? 0) + (b?.width ?? 0));
  };
  expect((await mic.boundingBox())?.width).toBeGreaterThanOrEqual(44);
  await mic.click();
  await expect(line(page)).toContainText("Dictation · 488 MB");
  await line(page).getByRole("button", { name: "Download" }).click();
  await page.evaluate(() =>
    (window as unknown as { __voiceGot(h: string): void }).__voiceGot("space"),
  );
  await expect(line(page).getByRole("alert")).toHaveText("No space left");
  await inside();
  await line(page).getByRole("button", { name: "Try again" }).click();
  await page.evaluate(() =>
    (window as unknown as { __voiceGot(h: string): void }).__voiceGot("ready"),
  );
  await mic.click();
  await expect(box(page)).toHaveValue("Buy bread.", { timeout: 10_000 });
  await inside();
  await bar(page).getByRole("button", { name: "Stop dictating" }).click();
  await expect(mic).toBeVisible();
});

test("a shell from before dictation has no microphone", async ({ page }) => {
  await open(page);
  await expect(start(page)).toHaveCount(0);
});
