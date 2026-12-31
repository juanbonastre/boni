import { expect, type Page, test } from "@playwright/test";
import { DONE } from "./agent-scenarios.ts";
import { elsewhere, fault, inBrowser, openApp, recorded } from "./fixtures.ts";

/**
 * «Memoria» (task 241, docs/preferencias.md §4): what Boni remembers, in «Sobre ti» and «Hechos», each thing with where
 * it comes from, to correct, move or take out; and the part he picks on «¿Lo recuerdo?». What the server keeps and what
 * the planner has of it are tested in apps/server and packages/agent.
 */

const AT = Date.UTC(2026, 10, 12, 17, 0);
const memory = (id: string, text: string, more: object = {}) => ({
  id,
  version: 3,
  text,
  part: "fact",
  state: "used",
  at: AT,
  changed: null,
  from: { how: "asked", conversation: "c1", said: "los martes por la tarde no puedo" },
  ...more,
});
const TUESDAYS = "Los martes por la tarde no puede";
const SHORT = "Prefiere respuestas cortas";
const GUESSED = "Le gusta madrugar";
const CLOSED = "La cita de Ana Ejemplo es el día 3";
const FEW = [
  memory("e_1", TUESDAYS),
  memory("e_2", SHORT, {
    part: "you",
    from: { how: "words", conversation: null, said: "recuerda que me respondas corto" },
  }),
  memory("e_3", GUESSED, { state: "asks", from: { how: "model", conversation: null, said: null } }),
  memory("e_4", CLOSED, { state: "closed" }),
];

const screen = (page: Page) => page.locator(".memory-page");
const part = (page: Page, name: string) => screen(page).getByRole("list", { name, exact: true });
const row = (page: Page, text: string) =>
  screen(page).getByRole("listitem").filter({ hasText: text });
const goMemory = async (page: Page) => {
  await page.getByRole("button", { name: /^Conversación/ }).click();
  await page.locator(".chat-tools").getByRole("button", { name: "Memoria" }).click();
  await expect(screen(page)).toBeVisible();
};
const pick = async (page: Page, text: string, what: string) => {
  await screen(page)
    .getByRole("button", { name: `Más opciones: ${text}` })
    .click();
  await page.getByRole("menuitem", { name: what, exact: true }).click();
  // The box takes the focus a frame later: a key pressed before then, as only a test does, would have it taken back.
  if (what === "Cambiarlo…")
    await expect(screen(page).getByRole("textbox", { name: "Qué recordar" })).toBeFocused();
};
const undo = (page: Page) => page.locator(".toast").getByRole("button", { name: "Deshacer" });
const asked = async (page: Page, what: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(what));

test("what Boni remembers is in its two parts, each thing with where it comes from; what waits for his «Sí» is apart", async ({
  page,
}) => {
  await openApp(page, "/?still", { memories: FEW });
  await goMemory(page);
  await expect(page.locator(".cols-title")).toHaveText("Memoria");
  await expect(part(page, "Sobre ti").getByRole("listitem")).toHaveCount(1);
  await expect(part(page, "Sobre ti")).toContainText(SHORT);
  await expect(part(page, "Sobre ti")).toContainText("Con tus palabras");
  await expect(part(page, "Hechos").getByRole("listitem")).toHaveCount(2);
  await expect(row(page, TUESDAYS)).toContainText("Boni te preguntó y dijiste que sí");
  await expect(row(page, CLOSED)).toContainText("Boni no lo usa");
  const waits = part(page, "Esperan tu «Sí»").getByRole("listitem");
  await expect(waits).toHaveCount(1);
  await expect(waits).toContainText("Lo escribió Boni sin preguntarte");
  await page.screenshot({ path: "e2e-boni/screenshots/memory.png" });
  // «Sí»: it is one of the others, in «Hechos».
  await waits.getByRole("button", { name: `Sí: ${GUESSED}` }).click();
  await expect(part(page, "Hechos").getByRole("listitem")).toHaveCount(3);
  await expect(row(page, GUESSED)).toContainText("Lo escribió Boni y dijiste que sí");
  await expect(part(page, "Esperan tu «Sí»")).toHaveCount(0);
  await expect(
    screen(page).getByRole("button", { name: `Más opciones: ${GUESSED}` }),
  ).toBeFocused();
  // Taken back, it waits again; «No» takes it out.
  await undo(page).click();
  await expect(waits).toHaveCount(1);
  await waits.getByRole("button", { name: `No: ${GUESSED}` }).click();
  await expect(screen(page)).not.toContainText(GUESSED);
  await expect(page.locator(".toast")).toContainText("Ya no se recuerda");
  // Where it was said, there to open.
  await row(page, TUESDAYS)
    .getByRole("button", { name: /Abrir la conversación$/ })
    .click();
  await expect(page.locator(".chat-thread")).toBeVisible();
  await expect
    .poll(async () => (await asked(page, "GET api/agent/conversations/c1")).length)
    .toBeGreaterThan(0);
});

test("a thing is corrected, moved to the other part and taken out, each with its «Deshacer», the button's or Ctrl+Z", async ({
  page,
}) => {
  await openApp(page, "/?still", { memories: FEW });
  await goMemory(page);
  await pick(page, TUESDAYS, "Cambiarlo…");
  const words = screen(page).getByRole("textbox", { name: "Qué recordar" });
  await expect(words).toBeFocused();
  await expect(words).toHaveValue(TUESDAYS);
  await words.fill("Los martes no puede en todo el día");
  await words.press("Control+Enter");
  await expect(row(page, "Los martes no puede en todo el día")).toContainText("lo cambiaste");
  await expect(page.locator(".toast")).toContainText("Cambiado");
  await undo(page).click();
  await expect(row(page, TUESDAYS)).toBeVisible();
  await pick(page, TUESDAYS, "Pasar a «Sobre ti»");
  await expect(part(page, "Sobre ti")).toContainText(TUESDAYS);
  await expect(page.locator(".toast")).toContainText("Está en «Sobre ti»");
  await expect(
    screen(page).getByRole("button", { name: `Más opciones: ${TUESDAYS}` }),
  ).toBeFocused();
  await page.keyboard.press("Control+z");
  await expect(part(page, "Hechos")).toContainText(TUESDAYS);
  await expect(
    screen(page).getByRole("button", { name: `Más opciones: ${TUESDAYS}` }),
  ).toBeFocused();
  await pick(page, TUESDAYS, "Quitar");
  await expect(screen(page)).not.toContainText(TUESDAYS);
  // The focus goes to the one beside it, so the keys go on from there.
  await expect(screen(page).getByRole("button", { name: `Más opciones: ${CLOSED}` })).toBeFocused();
  await undo(page).click();
  await expect(part(page, "Hechos")).toContainText(TUESDAYS);
});

test("what the server refuses, does not answer or has no connection for is said on it, and what was written stays", async ({
  page,
}) => {
  await openApp(page, "/?still", { memories: FEW });
  await goMemory(page);
  const PUT = "PUT api/data/memories/e_1";
  await pick(page, TUESDAYS, "Cambiarlo…");
  const words = screen(page).getByRole("textbox", { name: "Qué recordar" });
  const save = screen(page).getByRole("button", { name: "Guardar" });
  await words.fill("Otra cosa");
  for (const [f, said] of [
    [{ on: PUT, status: 500 }, "El servidor no pudo guardarlo"],
    [{ on: PUT }, "Sin conexión"],
    // The server never answers: cut at the limit.
    [{ on: PUT, cutAfter: 300 }, /./],
  ] as const) {
    await fault(page, f);
    await save.click();
    await expect(screen(page).getByRole("alert")).toContainText(said);
    await expect(words).toHaveValue("Otra cosa");
    await expect(page.locator(".toast")).toHaveCount(0);
  }
  await fault(page, { on: "DELETE api/data/memories/e_2", status: 500 });
  await pick(page, SHORT, "Quitar");
  await expect(row(page, SHORT).getByRole("alert")).toBeVisible();
  await fault(page, null);
  await save.click();
  await expect(row(page, "Otra cosa")).toBeVisible();
  await expect(row(page, "Otra cosa").getByRole("alert")).toHaveCount(0);
  // A «Deshacer» that does not get there is still there to press again.
  await fault(page, { on: "POST api/data/audit/undo" });
  await undo(page).click();
  await expect(page.locator(".toast")).toContainText("Sin conexión");
  await fault(page, null);
  await undo(page).click();
  await expect(row(page, TUESDAYS)).toBeVisible();
});

test("changed elsewhere while he writes, it says what it says now before he saves over it; taken out elsewhere, it goes", async ({
  page,
}) => {
  await openApp(page, "/?still", { memories: FEW, changes: true });
  await goMemory(page);
  await pick(page, TUESDAYS, "Cambiarlo…");
  const words = screen(page).getByRole("textbox", { name: "Qué recordar" });
  await words.fill("Lo mío");
  await elsewhere(page, "PUT", "api/data/memories/e_1", { version: 3, text: "Lo de otro sitio" });
  await screen(page).getByRole("button", { name: "Guardar" }).click();
  await expect(screen(page)).toContainText("Ahora dice: «Lo de otro sitio»");
  await expect(words).toHaveValue("Lo mío");
  await screen(page).getByRole("button", { name: "Guardar" }).click();
  await expect(row(page, "Lo mío")).toBeVisible();
  // One that another device takes out, with this screen open all the while.
  await elsewhere(page, "DELETE", "api/data/memories/e_2?version=3");
  await expect(row(page, SHORT)).toHaveCount(0, { timeout: 15_000 });
  await expect(screen(page)).toContainText("Nada todavía");
});

test("taken out elsewhere while he writes on it, what he had written stays to copy, and it says so; one not being written goes, said too", async ({
  page,
}) => {
  await openApp(page, "/?still", { memories: FEW });
  await goMemory(page);
  await pick(page, TUESDAYS, "Cambiarlo…");
  const words = screen(page).getByRole("textbox", { name: "Qué recordar" });
  await words.fill("Lo mío");
  await elsewhere(page, "DELETE", "api/data/memories/e_1?version=3");
  await elsewhere(page, "DELETE", "api/data/memories/e_2?version=3");
  await words.press("Control+Enter");
  await expect(screen(page)).toContainText("Se quitó en otro sitio mientras escribías");
  await expect(words).toHaveValue("Lo mío");
  await expect(screen(page).getByRole("button", { name: "Guardar" })).toHaveCount(0);
  await expect(row(page, SHORT)).toHaveCount(0);
  await screen(page).getByRole("button", { name: "Cancelar" }).click();
  await expect(words).toHaveCount(0);
  await elsewhere(page, "DELETE", "api/data/memories/e_4?version=3");
  await pick(page, CLOSED, "Pasar a «Sobre ti»");
  await expect(page.locator(".toast")).toContainText("Ya no está: se quitó en otro sitio.");
  await expect(row(page, CLOSED)).toHaveCount(0);
});

test("the box to change something long shows it whole", async ({ page }) => {
  await openApp(page, "/?still", { memories: FEW });
  await goMemory(page);
  await pick(page, TUESDAYS, "Cambiarlo…");
  const words = screen(page).getByRole("textbox", { name: "Qué recordar" });
  await words.fill("Una cosa larga que recordar. ".repeat(12));
  const hidden = () => words.evaluate((el) => el.scrollHeight - el.clientHeight);
  expect(await hidden()).toBeLessThanOrEqual(1);
  // On the phone too, where a short one keeps its height for a finger.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(hidden).toBeLessThanOrEqual(1);
  await words.fill("Corta");
  expect((await words.boundingBox())?.height).toBeGreaterThanOrEqual(96);
});

test("a box he opened and did not touch has the words of now, never the ones from before", async ({
  page,
}) => {
  await openApp(page, "/?still", { memories: FEW, changes: true });
  await goMemory(page);
  await pick(page, TUESDAYS, "Cambiarlo…");
  const words = screen(page).getByRole("textbox", { name: "Qué recordar" });
  await expect(words).toHaveValue(TUESDAYS);
  await elsewhere(page, "PUT", "api/data/memories/e_1", { version: 3, text: "Lo de otro sitio" });
  await expect(words).toHaveValue("Lo de otro sitio", { timeout: 15_000 });
  await screen(page).getByRole("button", { name: "Guardar" }).click();
  await expect(row(page, "Lo de otro sitio")).toBeVisible();
  expect(await asked(page, "PUT api/data/memories/e_1")).toHaveLength(1);
});

test("what he was writing is there when he comes back to the screen, and a reload asks first", async ({
  page,
}) => {
  await inBrowser(page);
  await openApp(page, "/?still", { memories: FEW });
  await goMemory(page);
  await pick(page, TUESDAYS, "Cambiarlo…");
  const words = screen(page).getByRole("textbox", { name: "Qué recordar" });
  await words.fill("A medias");
  // Esc leaves the box, not the screen; then the screen, for the conversation it was opened from.
  await words.press("Escape");
  await expect(screen(page).getByRole("button", { name: "Guardar" })).toBeFocused();
  await expect(words).toHaveValue("A medias");
  await page.keyboard.press("Tab");
  await expect(screen(page).getByRole("button", { name: "Cancelar" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".chat-tools")).toBeVisible();
  const asks = page.waitForEvent("dialog");
  void page.evaluate(() => location.reload()).catch(() => undefined);
  const dialog = await asks;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await goMemory(page);
  await expect(words).toHaveValue("A medias");
  await screen(page).getByRole("button", { name: "Cancelar" }).click();
  await expect(row(page, TUESDAYS)).toBeVisible();
});

test("words over 2,000 characters, or none, are not sent, and it says how many there are", async ({
  page,
}) => {
  await openApp(page, "/?still", { memories: FEW });
  await goMemory(page);
  await pick(page, TUESDAYS, "Cambiarlo…");
  const words = screen(page).getByRole("textbox", { name: "Qué recordar" });
  for (const bad of ["a".repeat(2001), "   "]) {
    await words.fill(bad);
    await expect(screen(page).getByRole("button", { name: "Guardar" })).toBeDisabled();
    await words.press("Control+Enter");
    await expect(words).toBeFocused();
    await expect(words).toHaveAttribute("aria-invalid", "true");
  }
  await words.fill("a".repeat(2001));
  await expect(screen(page).locator(".over-limit-count")).toHaveText("2001 de 2000 caracteres");
  expect(await asked(page, "PUT api/data/memories")).toEqual([]);
});

test("a server from before says it is older, and one that cannot be read is asked again; with nothing it says how to begin", async ({
  page,
}) => {
  await openApp(page, "/?still", { memories: null });
  await goMemory(page);
  await expect(screen(page)).toContainText("Tu servidor de Boni es anterior a esta función");
  const other = await page.context().newPage();
  await openApp(other, "/?still");
  await fault(other, { on: "GET api/data/memories", status: 500 });
  await goMemory(other);
  await expect(screen(other).locator(".load-failed")).toBeVisible();
  await fault(other, null);
  await screen(other).getByRole("button", { name: "Reintentar" }).click();
  await expect(screen(other)).toContainText("«recuerda que…»");
  await expect(screen(other).getByText("Nada todavía.", { exact: true })).toHaveCount(2);
});

test("writing to Boni with «Memoria» open says a screen every server knows", async ({ page }) => {
  await openApp(page, "/?still", {
    memories: FEW,
    agent: { "POST api/agent/turn": [DONE] },
  });
  await expect(page.getByRole("button", { name: /^Conversación/ })).toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(page.locator(".find-box")).toBeVisible();
  await page.keyboard.type("memoria", { delay: 15 });
  await expect(page.locator(".find-row").first()).toHaveAttribute(
    "data-boni-action",
    "memory.save",
  );
  await page.keyboard.press("Enter");
  await expect(screen(page)).toBeVisible();
  const bar = page.getByRole("textbox", { name: "Escribe a Boni…" });
  if (!(await bar.isVisible())) await page.locator(".boni-circle").click();
  await bar.fill("hola");
  await bar.press("Enter");
  await expect.poll(async () => (await asked(page, "POST api/agent/turn")).length).toBe(1);
  expect((await asked(page, "POST api/agent/turn"))[0]).not.toContain('"kind":"memory"');
});

test("a year of it, 500 things, opens at once, and a long one is whole with nothing out of the window", async ({
  page,
}) => {
  await page.setViewportSize({ width: 760, height: 700 });
  const long = `${"Palabra ".repeat(200)}${"x".repeat(300)}`;
  await openApp(page, "/?still", {
    memories: [
      memory("e_long", long),
      ...Array.from({ length: 499 }, (_, i) => memory(`e_n${i}`, `Recuerdo número ${i}`)),
    ],
  });
  if (!(await page.locator(".sidebar").isVisible()))
    await page.locator(".topbar .icon-btn").first().click();
  await goMemory(page);
  await expect(part(page, "Hechos").getByRole("listitem")).toHaveCount(500);
  const wide = await screen(page).evaluate((e) => e.scrollWidth - e.clientWidth);
  expect(wide).toBeLessThanOrEqual(0);
});

test.describe("on a phone, in English", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("«Memory» is at the foot of the conversations, its menu a sheet, and Back returns to Boni", async ({
    page,
  }) => {
    await openApp(page, "/?still", { language: "en", memories: FEW });
    await page.locator(".m-tabs").getByRole("button", { name: "Boni" }).tap();
    await page.getByRole("button", { name: "Conversations" }).tap();
    await page.locator(".chat-drawer-foot").getByRole("button", { name: "Memory" }).tap();
    await expect(part(page, "About you")).toContainText(SHORT);
    await expect(row(page, TUESDAYS)).toContainText("Boni asked you and you said yes");
    await page.screenshot({ path: "e2e-boni/screenshots/memory-phone.png" });
    await screen(page)
      .getByRole("button", { name: `More options: ${TUESDAYS}` })
      .tap();
    await expect(page.locator(".pop-box.as-sheet")).toBeVisible();
    const change = page.getByRole("menuitem", { name: "Change it…" });
    expect((await change.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await change.tap();
    const words = screen(page).getByRole("textbox", { name: "What to remember" });
    await words.fill("Never on Tuesdays");
    await page.screenshot({ path: "e2e-boni/screenshots/memory-phone-write.png" });
    await screen(page).getByRole("button", { name: "Save" }).tap();
    await expect(row(page, "Never on Tuesdays")).toContainText("you changed it");
    const wide = await screen(page).evaluate((e) => e.scrollWidth - e.clientWidth);
    expect(wide).toBeLessThanOrEqual(0);
    await page.getByRole("button", { name: "Back" }).tap();
    await expect(page.locator(".chat.compact")).toBeVisible();
  });
});

const ASKED = {
  id: "m1",
  tool: "memory.save",
  run: "run-m1",
  created: AT,
  sources: ["model:plan"],
  view: {
    tool: "memory.save",
    title: "Recordar",
    rows: [
      {
        arg: "text",
        role: "content",
        value: SHORT,
        integrity: "model",
        sources: ["model"],
        marks: [],
      },
    ],
  },
  card: { title: SHORT },
};
const ACCEPT = "POST api/agent/proposals/m1/accept";
const cardOf = async (page: Page, memory?: object, language: "es" | "en" = "es") => {
  await openApp(page, "/?still", {
    language,
    agent: {
      "GET api/agent/proposals": [{ proposals: [{ ...ASKED, ...(memory ? { memory } : {}) }] }],
      "POST api/agent/proposals/:id/accept": [DONE],
      "POST api/agent/proposals/:id/restore": [{}],
    },
  });
  if (language === "en") {
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Inbox/ })
      .tap();
    return page.getByRole("region", { name: "Shall I remember it?" });
  }
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  return page.locator(".inbox-panel").getByRole("region", { name: "¿Lo recuerdo?" });
};

test("«¿Lo recuerdo?» goes to «Hechos» unless he picks «Sobre ti», which «Deshacer» brings back with the question", async ({
  page,
}) => {
  const card = await cardOf(page, { part: "fact", closed: false });
  const parts = card.getByRole("group", { name: "Se guarda en" });
  await expect(parts.getByRole("button", { name: "Hechos" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await card.getByRole("button", { name: "Sí", exact: true }).click();
  await expect(card).toHaveCount(0);
  await undo(page).click();
  await parts.getByRole("button", { name: "Sobre ti" }).click();
  await page.screenshot({ path: "e2e-boni/screenshots/memory-card.png" });
  await card.getByRole("button", { name: "Sí", exact: true }).click();
  await expect(card).toHaveCount(0);
  await undo(page).click();
  await expect(parts.getByRole("button", { name: "Sobre ti" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // The first answer, «Hechos», says nothing of the part; the second says his.
  const sent = await page.evaluate(
    (start) =>
      ((window as unknown as { __bodies?: string[] }).__bodies ?? []).filter((b) =>
        b.startsWith(start),
      ),
    ACCEPT,
  );
  expect(await asked(page, ACCEPT)).toHaveLength(2);
  expect(sent).toEqual([`${ACCEPT} {"edits":{"part":"you"}}`]);
});

test("«¿Lo recuerdo?» says when it would be kept and never used, and a server from before shows it as it did", async ({
  page,
}) => {
  const card = await cardOf(page, { part: "fact", closed: true });
  await expect(card).toContainText("pero Boni no lo usará");
  const other = await page.context().newPage();
  const before = await cardOf(other);
  await expect(before.getByRole("button", { name: "Sí", exact: true })).toBeVisible();
  await expect(before.getByRole("group")).toHaveCount(0);
});

test("«¿Lo recuerdo?» by the keyboard: the part comes before «Sí», and refused it keeps the part picked", async ({
  page,
}) => {
  const card = await cardOf(page, { part: "fact", closed: false });
  const you = card.getByRole("button", { name: "Sobre ti" });
  await you.focus();
  await page.keyboard.press("Enter");
  await expect(you).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Tab");
  await expect(card.getByRole("button", { name: "Hechos" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(card.getByRole("button", { name: "Sí", exact: true })).toBeFocused();
  await fault(page, { on: ACCEPT, status: 500, error: "disk" });
  await page.keyboard.press("Enter");
  await expect(card.getByRole("alert")).toBeVisible();
  await expect(you).toHaveAttribute("aria-pressed", "true");
});

test.describe("the card on a phone, in English", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("its part can be picked and its three answers fit in one line", async ({ page }) => {
    const card = await cardOf(page, { part: "fact", closed: false }, "en");
    await card.getByRole("button", { name: "About you" }).tap();
    await page.screenshot({ path: "e2e-boni/screenshots/memory-card-phone.png" });
    const tops = new Set<number>();
    for (const name of ["Yes", "No", "Change it…"]) {
      const box = await card.getByRole("button", { name, exact: true }).boundingBox();
      tops.add(Math.round(box?.y ?? 0));
    }
    expect(tops.size).toBe(1);
    await card.getByRole("button", { name: "Yes", exact: true }).tap();
    await expect(card).toHaveCount(0);
  });
});
