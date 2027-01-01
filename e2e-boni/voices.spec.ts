import { expect, type Page, test } from "@playwright/test";
import { emit, inventedEars, type Options, openApp, recorded } from "./fixtures.ts";

/**
 * Ajustes › Voz (docs/conversacion.md §3.7, D-187): what hears him on his device and in which voice Boni speaks, with a
 * stand-in for the app that has their files. The app's own part: voice.test.cjs and VoiceFilesTest.kt.
 */

async function open(page: Page, opts: Options = {}, name = "Voz") {
  await openApp(page, "/", {
    voice: { here: true },
    speech: { ms: 300 },
    voices: inventedEars(),
    ...opts,
  });
  await settings(page, name);
}
async function settings(page: Page, name = "Voz") {
  await page.locator(".topbar").waitFor();
  await page.keyboard.press("Control+,");
  await page.getByRole("dialog").getByRole("tab", { name, exact: true }).click();
}
const radio = (page: Page, name: RegExp | string) =>
  page.getByRole("radio", { name, exact: typeof name === "string" });
const button = (page: Page, name: RegExp | string) => page.getByRole("button", { name });
const row = (page: Page, name: RegExp) =>
  page.locator(".setting").filter({ has: radio(page, name) });
const set = (page: Page, what: object) =>
  page.evaluate((w) => void Object.assign(window as object, w), what);
const got = (page: Page, how: string) =>
  page.evaluate((h) => (window as unknown as { __voiceGot(h: string): void }).__voiceGot(h), how);
const asked = async (page: Page) =>
  (await recorded(page)).calls.filter((c) => /^(voiceGet|use|remove|speechSpeak)/.test(c));
const ULTRA = "sherpa-onnx-nemo-parakeet-tdt-0.6b-ultra-int8";
const V3 = "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8";

test("D-187 · one he asks for comes with its percent, hears him from then on, and the other can go", async ({
  page,
}) => {
  await open(page);
  await expect(radio(page, /^Parakeet v3/)).toBeChecked();
  await expect(row(page, /^Parakeet Ultra/)).toContainText("El que mejor entiende · 488 MB");
  await expect(row(page, /^TinyASR/)).toContainText("El más rápido, solo en español · 55 MB");
  // One that is not here cannot be chosen; the one in use cannot go.
  await expect(radio(page, /^Parakeet Ultra/)).toBeDisabled();
  await expect(button(page, /^Borrar/)).toHaveCount(0);
  await button(page, "Descargar: Parakeet Ultra").click();
  await emit(page, { type: "voice", have: 121_951_259, bytes: 487_805_035 });
  const bar = row(page, /^Parakeet Ultra/).getByRole("progressbar");
  await expect(bar).toHaveText("25 %");
  // One at a time. And closing Ajustes does not stop it, nor is it lost from sight.
  await expect(button(page, "Descargar: TinyASR")).toBeDisabled();
  await page.keyboard.press("Escape");
  await settings(page);
  await expect(bar).toHaveText("25 %");
  await expect(radio(page, /^Parakeet v3/)).toBeChecked();
  await page.screenshot({ path: "e2e-boni/screenshots/settings-voice.png" });
  await got(page, "ready");
  await expect(radio(page, /^Parakeet Ultra/)).toBeChecked();
  await button(page, "Borrar: Parakeet v3").click();
  await button(page, "¿Borrarlo?: Parakeet v3").click();
  await expect(button(page, "Descargar: Parakeet v3")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Para entenderte" })).toBeFocused();
  expect(await asked(page)).toEqual([`voiceGet ${ULTRA}`, `removeVoice ${V3}`]);
});

test("D-187 · one that comes is seen and stopped after a reload, and its half can go with nothing else here", async ({
  page,
}) => {
  await open(page, {
    voices: inventedEars().map((m) => ({ ...m, used: false, ready: false, have: 0 })),
  });
  await button(page, "Descargar: TinyASR").click();
  await expect(button(page, "Parar: TinyASR")).toBeVisible();
  await page.reload();
  await settings(page);
  // It came on meanwhile: what the app says of it, each second.
  const bar = row(page, /^TinyASR/).getByRole("progressbar");
  await expect(bar).toHaveText("0 %");
  await page.evaluate(() => {
    const w = window as unknown as { __ears: { bytes: number; have: number; coming?: boolean }[] };
    w.__ears = w.__ears.map((m) => (m.coming ? { ...m, have: m.bytes / 2 } : m));
  });
  await expect(bar).toHaveText("50 %");
  await expect(button(page, "Descargar: Parakeet Ultra")).toBeDisabled();
  await expect(button(page, "Borrar: TinyASR")).toHaveCount(0);
  await button(page, "Parar: TinyASR").click();
  await button(page, "Borrar: TinyASR").click();
  await button(page, "¿Borrarlo?: TinyASR").click();
  await expect(button(page, "Borrar: TinyASR")).toHaveCount(0);
  await expect(button(page, "Descargar: Parakeet Ultra")).toBeEnabled();
  const TINY = "sherpa-onnx-tiny-asr-zipformer-es-int8";
  expect((await recorded(page)).calls.filter((c) => c.includes(TINY))).toEqual([
    `voiceCancel ${TINY}`,
    `removeVoice ${TINY}`,
  ]);
});

test("D-187 · one that another window asked for is not asked for twice here", async ({ page }) => {
  await openApp(page, "/", {
    voice: { here: false },
    speech: { ms: 300 },
    voices: inventedEars().map((m) => ({ ...m, used: false, ready: false, have: 0 })),
  });
  await settings(page);
  await expect(button(page, "Descargar: Parakeet Ultra")).toBeEnabled();
  // As another window of his, side by side with this one: it is read as he comes to this one.
  await page.evaluate(() => {
    const w = window as unknown as { __ears: { id: string; bytes: number }[] };
    w.__ears = w.__ears.map((m, i) => (i ? m : { ...m, coming: true, have: m.bytes / 4 }));
    window.dispatchEvent(new Event("focus"));
  });
  await expect(row(page, /^Parakeet Ultra/).getByRole("progressbar")).toHaveText("25 %");
  await expect(button(page, "Descargar: TinyASR")).toBeDisabled();
});

test("D-187 · a download that does not come says why, and he is heard as before", async ({
  page,
}) => {
  await open(page);
  const get = button(page, "Descargar: TinyASR");
  for (const [how, words] of [
    ["offline", "Sin conexión"],
    ["space", "Sin espacio"],
    ["error", "Falló"],
  ] as const) {
    await get.click();
    await expect(row(page, /^TinyASR/).getByRole("alert")).toHaveCount(0);
    await got(page, how);
    await expect(row(page, /^TinyASR/).getByRole("alert")).toHaveText(words);
  }
  // One that never answers is stopped by him, with the key that began it: the focus is where it was.
  await get.press("Enter");
  const stop = button(page, "Parar: TinyASR");
  await expect(stop).toBeFocused();
  await stop.press("Enter");
  await expect(get).toBeFocused();
  await expect(row(page, /^TinyASR/).getByRole("alert")).toHaveCount(0);
  await expect(radio(page, /^Parakeet v3/)).toBeChecked();
});

test("D-187 · a download that a reload left halfway goes on, or goes", async ({ page }) => {
  await open(page, {
    voices: inventedEars().map((m) => (m.id === ULTRA ? { ...m, have: m.bytes / 2 } : m)),
  });
  await expect(button(page, "Descargar: Parakeet Ultra")).toBeEnabled();
  await button(page, "Borrar: Parakeet Ultra").click();
  await button(page, "¿Borrarlo?: Parakeet Ultra").click();
  await expect(button(page, "Borrar: Parakeet Ultra")).toHaveCount(0);
  await button(page, "Descargar: Parakeet Ultra").click();
  await got(page, "ready");
  await expect(radio(page, /^Parakeet Ultra/)).toBeChecked();
});

test("D-187 · what the app refuses changes nothing, and what it has is read again as he comes back", async ({
  page,
}) => {
  const here = inventedEars().map((m) => ({ ...m, ready: true, have: m.bytes }));
  await open(page, { voices: here });
  await set(page, { __earsRefuse: true });
  const toast = page.locator(".toast").last();
  await radio(page, /^TinyASR/).click();
  await expect(toast).toContainText("No se pudo cambiar");
  await expect(radio(page, /^Parakeet v3/)).toBeChecked();
  await radio(page, "Voz 4").click();
  await expect(radio(page, "Voz 1")).toBeChecked();
  await button(page, "Borrar: TinyASR").click();
  await button(page, "¿Borrarlo?: TinyASR").click();
  await expect(button(page, "Borrar: TinyASR")).toBeVisible();
  // Another window of his, side by side with this one, chose meanwhile: neither is ever hidden.
  await page.evaluate(() => {
    const w = window as unknown as { __ears: { id: string }[]; __speaker: number };
    w.__ears = w.__ears.map((m) => ({ ...m, used: m.id.includes("tiny") }));
    w.__speaker = 6;
    window.dispatchEvent(new Event("focus"));
  });
  await expect(radio(page, /^TinyASR/)).toBeChecked();
  await expect(radio(page, "Voz 7")).toBeChecked();
});

test("D-187 · what could not be read is said, with a way to ask again", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { __earsLost: boolean }).__earsLost = true;
  });
  await open(page);
  await expect(radio(page, /^Parakeet/)).toHaveCount(0);
  await set(page, { __earsLost: false });
  await button(page, "Reintentar").click();
  await expect(radio(page, /^Parakeet v3/)).toBeChecked();
});

test("D-187 · a voice is heard before he chooses it, and the arrows go through them", async ({
  page,
}) => {
  await open(page, { speech: { ms: 300, here: false } });
  await expect(page.getByText("10 voces")).toBeVisible();
  await expect(radio(page, "Voz 1")).toHaveCount(0);
  await button(page, "Descargar: Para hablarte").click();
  await expect(radio(page, "Voz 1")).toBeChecked();
  await button(page, "Oír: Voz 7").click();
  await expect(button(page, "Parar: Voz 7")).toBeVisible();
  // It ends by itself, and nothing was chosen.
  await expect(button(page, "Oír: Voz 7")).toBeVisible();
  await expect(radio(page, "Voz 1")).toBeChecked();
  // Tab: the radios are one stop, and each ▶ another.
  await radio(page, "Voz 1").focus();
  await page.keyboard.press("Tab");
  await expect(button(page, "Oír: Voz 1").first()).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(radio(page, "Voz 1")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(radio(page, "Voz 2")).toBeChecked();
  expect(await asked(page)).toEqual([
    "speechSpeak es Hola, soy Boni. Mañana tienes el taller a las nueve y media. 6",
    "useSpeaker 1",
  ]);
});

test("in English, and a voice that cannot be played says so", async ({ page }) => {
  await open(page, { language: "en", speech: { ms: 300, mute: true } }, "Voice");
  await expect(row(page, /^TinyASR/)).toContainText("The quickest, only in Spanish · 55 MB");
  await expect(page.getByRole("heading", { name: "To understand you" })).toBeVisible();
  await button(page, "Listen: Voice 2").click();
  await expect(page.locator(".toast").last()).toContainText("That voice could not be played.");
  await expect(button(page, "Listen: Voice 2")).toBeVisible();
});

test("an app from before he could choose has no such section", async ({ page }) => {
  await openApp(page, "/", { voice: { here: true }, speech: { ms: 300 } });
  await page.locator(".topbar").waitFor();
  await page.keyboard.press("Control+,");
  await expect(page.getByRole("tab", { name: "Modelos" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Voz", exact: true })).toHaveCount(0);
});
