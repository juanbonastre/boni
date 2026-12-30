import { expect, type Page, test } from "@playwright/test";
import { arrow, step } from "./automation-data.ts";
import {
  AUTOMATIONS,
  BEFORE,
  CHAIN,
  card,
  cardNames,
  cards,
  exprOf,
  head,
  lastDraft,
  nameBox,
  openCanvas,
  openStep,
  param,
  press,
  SHOTS,
  saved,
  sent,
  settled,
  view,
} from "./automations-kit.ts";
import { elsewhere, fault, openApp, recorded } from "./fixtures.ts";

/**
 * Task 89 (docs/automatizaciones.md §5.12, §5.4): «Pedir a Boni» in the editor (AU-141), a change he describes, shown over
 * the draft step by step and taken whole, in part or not at all; and «Escribir con IA» (AU-39), the same for a code or an
 * expression. Over the stand-in, whose Boni answers what is written here: what is asked of the model and what of its answer
 * is let through is apps/server/src/automations/asking.test.ts, and the two together, e2e-boni-desktop/automations-ask.spec.ts.
 */

const steps = CHAIN.steps as ReturnType<typeof step>[];
const [inicio, buscar, filtrar] = steps as [
  ReturnType<typeof step>,
  ReturnType<typeof step>,
  ReturnType<typeof step>,
];
/** Of «Libros por leer»: fifty instead of ten, no order at the end and a notice in its place. */
const PROPOSED = {
  steps: [
    inicio,
    { ...buscar, params: { ...buscar.params, limit: 50 } },
    filtrar,
    step("s_01javiso", "Avisar de los que quedan", "notify", { text: "Quedan libros por leer" }),
  ],
  arrows: [
    arrow("s_inicio", "s_01jbuscar"),
    arrow("s_01jbuscar", "s_01jfiltrar"),
    arrow("s_01jfiltrar", "s_01javiso"),
  ],
};
const ASKED = "Avísame de los que quedan, hasta cincuenta, y no los ordenes";

/** «Contar libros»: a «Código» that may create books with «Sí», and one that writes by an expression. */
const SOURCE = "return $input.all().length;";
const CODED = {
  id: "a_01jx8q4m6p8r0t2v4x6z8b0d3g",
  name: "Contar libros",
  updated: 1761960000000,
  steps: [
    step("s_inicio", "Disparado por el usuario", "manual"),
    {
      ...step("s_01jcodigo", "Código", "code", { source: SOURCE }),
      connections: [
        {
          collection: "libros",
          read: {},
          create: { mode: "yes" },
          update: false,
          remove: false,
        },
      ],
    },
    step("s_01javiso", "Avisar", "notify", { text: { expr: "{{ $json.titulo }}" } }),
  ],
  arrows: [arrow("s_inicio", "s_01jcodigo"), arrow("s_01jcodigo", "s_01javiso")],
  places: [
    { step: "s_inicio", x: 0, y: 0 },
    { step: "s_01jcodigo", x: 300, y: 0 },
    { step: "s_01javiso", x: 600, y: 0 },
  ],
};

async function opened(page: Page, asks: unknown[], more: object = {}, of: typeof CHAIN = CHAIN) {
  await openApp(page, "/?still", {
    automations: [AUTOMATIONS[0], { ...of, asks }],
    agent: BEFORE(),
    ...more,
  } as Parameters<typeof openApp>[2]);
  await openCanvas(page, of.name, of.steps.length);
}
/** «Probar» and what else is done to the whole draft, at the foot of the canvas. */
const bar = (page: Page) => page.locator(".auto-test-bar");
const box = (page: Page) => page.getByRole("dialog", { name: "Pedir a Boni" });
const review = (page: Page) => page.locator(".auto-asked");
const change = (page: Page, text: string) =>
  review(page).getByRole("checkbox", { name: text, exact: true });
/** What each asking said, as the server got it. */
const askings = (page: Page) =>
  page.evaluate(() =>
    ((window as unknown as { __autoAsk?: string[] }).__autoAsk ?? []).map(
      (x) => JSON.parse(x) as Record<string, unknown>,
    ),
  );
async function ask(page: Page, text = ASKED) {
  await bar(page).getByRole("button", { name: "Pedir a Boni" }).click();
  await box(page).getByRole("textbox", { name: "Cambio" }).fill(text);
  await press(page, "Enter");
}
const draftsSent = (page: Page, id = CHAIN.id) =>
  sent(page, `PUT api/agent/automations/${id}/draft `);

test("AU-141 · D-112 · «Pedir a Boni» shows the change step by step over the draft, and only what he leaves ticked reaches it, as one step of «Deshacer»", async ({
  page,
}) => {
  await opened(page, [PROPOSED]);
  await ask(page);
  await expect(review(page)).toBeVisible();
  expect(await askings(page)).toEqual([{ what: "change", rev: 1, text: ASKED }]);
  // Each change in words, all taken until he says otherwise, and marked on the canvas.
  await expect(review(page).locator(".auto-asked-change label")).toHaveText([
    "Cambia «Buscar filas en Libros»: parámetros",
    "Añade «Avisar de los que quedan»",
    "Quita «Ordenar»",
  ]);
  await expect(review(page).locator(".auto-asked-value").first()).toHaveText(/Límite.*10.*50/);
  await expect(review(page).locator(".auto-asked-value").last()).toHaveText(
    "Quedan libros por leer",
  );
  await expect(card(page, "s_01jbuscar")).toHaveAttribute("data-diff", "changed");
  await expect(card(page, "s_01javiso")).toHaveAttribute("data-diff", "added");
  await expect(card(page, "s_01jordenar")).toHaveAttribute("data-diff", "removed");
  await expect(review(page).getByRole("region", { name: "Lo que podrá hacer" })).toContainText(
    "Lee Libros",
  );
  await page.screenshot({ path: `${SHOTS}/automation-ask.png` });
  // Left out, «Ordenar» stays, and the canvas shows it so.
  await change(page, "Quita «Ordenar»").uncheck();
  await expect(card(page, "s_01jordenar")).not.toHaveAttribute("data-diff");
  // Nothing of it has reached the draft yet.
  expect(await draftsSent(page)).toEqual([]);

  await review(page).getByRole("button", { name: "Aceptar" }).click();
  await expect(review(page)).toHaveCount(0);
  await expect.poll(() => cardNames(page)).toHaveLength(5);
  await expect(saved(page)).toHaveText("Guardado");
  const draft = (await lastDraft(page, CHAIN.id)) as unknown as {
    name: string;
    steps: { id: string; params: object }[];
    arrows: { from: { step: string }; to: { step: string } }[];
  };
  expect(draft.steps.map((s) => s.id).sort()).toEqual(
    ["s_01javiso", "s_01jbuscar", "s_01jfiltrar", "s_01jordenar", "s_inicio"].sort(),
  );
  expect(draft.steps.find((s) => s.id === "s_01jbuscar")?.params).toMatchObject({ limit: 50 });
  // The new step's box is on nobody else's.
  const at = (id: string) => card(page, id).boundingBox();
  const [one, two] = [await at("s_01javiso"), await at("s_01jordenar")];
  expect(one && two && (one.y >= two.y + two.height || two.y >= one.y + one.height)).toBe(true);

  await press(page, "Control+z");
  await expect(cards(page)).toHaveCount(4);
  await expect(card(page, "s_01jbuscar")).toContainText("Límite 10");
  await press(page, "Control+y");
  await expect(cards(page)).toHaveCount(5);
});

test("AU-141 · while Boni prepares it nothing changes, and «Cancelar» leaves it; the answer that comes late is not shown", async ({
  page,
}) => {
  const path = `api/agent/automations/${CHAIN.id}/ask`;
  await opened(page, [PROPOSED], { slow: { path, ms: 1500 } });
  await ask(page);
  await expect(box(page).getByRole("status")).toHaveText("Preparando la propuesta…");
  await expect(box(page).getByRole("button", { name: "Pedir", exact: true })).toBeDisabled();
  await press(page, "Escape");
  await expect(box(page)).toHaveCount(0);
  await expect(nameBox(page)).toHaveValue(CHAIN.name);
  await expect.poll(async () => (await recorded(page)).answered).toContain(`POST ${path}`);
  await expect(review(page)).toHaveCount(0);
  await expect(box(page)).toHaveCount(0);
  expect(await cardNames(page)).toHaveLength(4);
});

test("AU-141 · why there is no proposal is said where he asked, with his words still there; what the model says is plain text", async ({
  page,
}) => {
  const why = "<b>No hay</b> [ningún](https://example.com) paso para eso";
  await opened(page, [
    { refused: "cannot", why },
    { refused: "model", why: "budget" },
    { refused: "model", why: "timeout" },
    { refused: "closed", names: ["Diario"] },
    { refused: "unfit" },
    PROPOSED,
  ]);
  await ask(page);
  const said = box(page).getByRole("alert");
  await expect(said).toHaveText(`No se puede: ${why}`);
  await expect(said.locator("b, a")).toHaveCount(0);
  await expect(box(page).getByRole("textbox")).toHaveValue(ASKED);
  const go = box(page).getByRole("button", { name: "Pedir", exact: true });
  for (const words of [
    "Presupuesto del mes agotado",
    "Tiempo de espera del modelo agotado",
    "Usa datos cerrados a los modelos: «Diario»",
    "Sin una propuesta válida",
  ]) {
    await go.click();
    await expect(said).toHaveText(words);
  }
  // No network: said too, and the next try goes through.
  await fault(page, { on: "POST api/agent/automations" });
  await go.click();
  await expect(said).toContainText(/conexión/i);
  await fault(page, null);
  await go.click();
  await expect(review(page)).toBeVisible();
});

test("AU-141 · Esc closes the step looked at, then discards the proposal, which «Deshacer» brings back; the editor stays", async ({
  page,
}) => {
  await opened(page, [PROPOSED]);
  await ask(page);
  await openStep(page, "s_01javiso");
  await expect(param(page, "text")).toContainText("Texto");
  // Looked at: nothing of a proposal is written on, nor written with AI.
  await expect(view(page).getByRole("button", { name: "Escribir con IA" })).toHaveCount(0);
  await press(page, "Escape");
  await expect(view(page)).toHaveCount(0);
  await expect(review(page)).toBeVisible();
  await press(page, "Escape");
  // The step was still chosen: the next one is the proposal's.
  if (await review(page).count()) await press(page, "Escape");
  await expect(review(page)).toHaveCount(0);
  await expect(nameBox(page)).toHaveValue(CHAIN.name);
  await expect(page.locator(".toast")).toContainText("Propuesta descartada");
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(review(page).locator(".auto-asked-change")).toHaveCount(3);
  await review(page).getByRole("button", { name: "Descartar" }).click();
  await expect(cards(page)).toHaveCount(4);
  expect(await draftsSent(page)).toEqual([]);
});

test("AU-141 · a draft changed in another tab leaves the proposal «Caducada»: it cannot be taken, and is asked again with the same words", async ({
  page,
}) => {
  await opened(page, [PROPOSED]);
  await ask(page);
  await expect(review(page)).toBeVisible();
  // Its name is not part of the proposal.
  await nameBox(page).fill("Libros de verano");
  await expect(saved(page)).toHaveText("Guardado");
  await expect(review(page).getByRole("button", { name: "Aceptar" })).toBeEnabled();
  const path = `api/agent/automations/${CHAIN.id}`;
  const { rev, automation } = (await elsewhere(page, "GET", path)).body;
  automation.steps[2].name = "Filtrar los largos";
  expect((await elsewhere(page, "PUT", `${path}/draft`, { automation, rev })).status).toBe(200);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(review(page).getByRole("alert")).toHaveText("Caducada: el borrador cambió después");
  await expect(review(page).getByRole("button", { name: "Aceptar" })).toHaveCount(0);
  await review(page).getByRole("button", { name: "Pedir otra vez" }).click();
  await expect(box(page).getByRole("textbox")).toHaveValue(ASKED);
  await expect(card(page, "s_01jfiltrar")).toContainText("Filtrar los largos");
});

test("AU-141 · what cannot be asked nor taken yet has its button off, and a part that needs another change says which step", async ({
  page,
}) => {
  const cites = (name: string) => ({ expr: `{{ $('${name}').first().json.titulo }}` });
  await opened(page, [
    {
      steps: [
        ...steps,
        step("s_01javiso", "Contar", "notify", { text: "Quedan" }),
        step("s_01jultimo", "Resumir", "notify", { text: cites("Contar") }),
      ],
      arrows: [
        ...CHAIN.arrows,
        arrow("s_01jordenar", "s_01javiso"),
        arrow("s_01javiso", "s_01jultimo"),
      ],
    },
  ]);
  await bar(page).getByRole("button", { name: "Pedir a Boni" }).click();
  await expect(box(page).getByRole("button", { name: "Pedir", exact: true })).toBeDisabled();
  await press(page, "Escape");
  await ask(page);
  const accept = review(page).getByRole("button", { name: "Aceptar" });
  await expect(accept).toBeEnabled();
  await change(page, "Añade «Contar»").uncheck();
  await expect(review(page).getByRole("alert")).toHaveText(
    "Incompleta: falta otro cambio en «Resumir»",
  );
  await expect(accept).toBeDisabled();
  await change(page, "Añade «Resumir»").uncheck();
  await expect(review(page).getByRole("alert")).toHaveCount(0);
  // Nothing is ticked: there is nothing to take.
  await expect(accept).toBeDisabled();
  await change(page, "Añade «Contar»").check();
  await expect(accept).toBeEnabled();
});

test("AU-141 · asked over a draft that is not on the server, or that another device changed, says so in the box and asks nothing", async ({
  page,
}) => {
  await opened(page, [PROPOSED]);
  const path = `api/agent/automations/${CHAIN.id}`;
  const { rev, automation } = (await elsewhere(page, "GET", path)).body;
  automation.steps[2].name = "Filtrar los largos";
  expect((await elsewhere(page, "PUT", `${path}/draft`, { automation, rev })).status).toBe(200);
  await ask(page);
  await expect(box(page).getByRole("alert")).toHaveText(
    "Caducada: el borrador cambió en otro dispositivo",
  );
  await expect(card(page, "s_01jfiltrar")).toContainText("Filtrar los largos");
  await press(page, "Escape");
  const before = (await askings(page)).length;
  await fault(page, { on: "PUT api/agent/automations" });
  await nameBox(page).fill("Libros de verano");
  await ask(page);
  await expect(box(page).getByRole("alert")).toHaveText("Sin guardar");
  expect(await askings(page)).toHaveLength(before);
});

test("AU-141 · D-112 · reloaded with a proposal not taken yet, it is gone, and the draft is as it was", async ({
  page,
}) => {
  await opened(page, [PROPOSED]);
  await ask(page);
  await expect(review(page)).toBeVisible();
  expect(await draftsSent(page)).toEqual([]);
  await page.reload();
  await openCanvas(page, CHAIN.name, CHAIN.steps.length);
  await expect(review(page)).toHaveCount(0);
  expect(await cardNames(page)).toHaveLength(4);
});

test("AU-141 · it speaks English, and is not offered in «Ejecuciones»", async ({ page }) => {
  await openApp(page, "/?still", {
    automations: [{ ...CHAIN, asks: [PROPOSED] }],
    agent: BEFORE(),
    language: "en",
  } as unknown as Parameters<typeof openApp>[2]);
  await page.locator(".sidebar").getByRole("button", { name: "Automations", exact: true }).click();
  await page.locator(".db-table tbody tr").getByText(CHAIN.name, { exact: true }).click();
  await expect(cards(page)).toHaveCount(4);
  const button = bar(page).getByRole("button", { name: "Ask Boni" });
  await expect(button).toBeVisible();
  await button.click();
  await page.getByRole("dialog", { name: "Ask Boni" }).getByRole("textbox").fill("Tell me");
  await press(page, "Enter");
  await expect(review(page).getByRole("button", { name: "Accept" })).toBeVisible();
  await expect(review(page)).toContainText("Adds “Avisar de los que quedan”");
  await review(page).getByRole("button", { name: "Discard" }).click();
  await head(page).getByRole("tab", { name: "Runs" }).click();
  await expect(button).toHaveCount(0);
});

test("AU-141 · AU-221 · one of Boni's own offers no «Pedir a Boni»", async ({ page }) => {
  await opened(page, [PROPOSED], {}, { ...CHAIN, boni: true } as typeof CHAIN);
  await expect(head(page).getByRole("button", { name: "Publicar", exact: true })).toBeVisible();
  await expect(bar(page).getByRole("button", { name: "Pedir a Boni" })).toHaveCount(0);
});

test.describe("on the phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("AU-141 · AU-39 · AU-74 · the phone looks at an automation and asks for no change nor code", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openApp(page, "/?still", {
      // One under the other, so that the three are on a phone's screen.
      automations: [
        {
          ...CODED,
          asks: [PROPOSED],
          places: CODED.places.map((p, i) => ({ ...p, x: 0, y: i * 160 })),
        },
      ],
      agent: BEFORE(),
    } as unknown as Parameters<typeof openApp>[2]);
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Páginas/ })
      .tap();
    await page.locator(".m-item-main", { hasText: "Automatizaciones" }).tap();
    await page.getByText(CODED.name, { exact: true }).first().tap();
    await expect(cards(page)).toHaveCount(3);
    await expect(page.getByRole("button", { name: "Pedir a Boni" })).toHaveCount(0);
    await page.locator(".auto-zoom").getByRole("button", { name: "Encajar" }).tap();
    await settled(page);
    await card(page, "s_01javiso").tap();
    await expect(view(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Escribir con IA" })).toHaveCount(0);
  });
});

test("AU-39 · D-112 · «Escribir con IA» in a «Código»: the code is a proposal until «Usar», which lowers the «Sí» it was not given to, in one step of «Deshacer»", async ({
  page,
}) => {
  const source =
    'const n = $input.all().length;\n$col("Libros").create({ titulo: "Uno" });\nreturn [{ total: n }]; // "<b>"';
  await opened(page, [{ source }], {}, CODED as unknown as typeof CHAIN);
  await openStep(page, "s_01jcodigo");
  const code = param(page, "source");
  const editor = code.locator(".cm-content");
  await expect(editor).toHaveText(SOURCE);
  await code.getByRole("button", { name: "Escribir con IA" }).click();
  const write = code.getByRole("region", { name: "Escribir con IA" });
  await expect(write.getByRole("textbox", { name: "Qué hace" })).toBeFocused();
  await write.getByRole("textbox").fill("Cuántos llegan, en un campo total");
  await press(page, "Enter");
  await expect(write.locator("pre")).toHaveText(source);
  expect(await askings(page)).toEqual([
    { what: "code", rev: 1, step: "s_01jcodigo", text: "Cuántos llegan, en un campo total" },
  ]);
  await expect(editor).toHaveText(SOURCE);
  expect(await draftsSent(page, CODED.id)).toEqual([]);
  // What the step will be able to do with it, before he takes it (AU-182).
  await expect(write.getByRole("region", { name: "Lo que podrá hacer" })).toContainText(
    "Crea filas en Libros · pregunta",
  );
  await page.screenshot({ path: `${SHOTS}/automation-write-ai.png` });

  await write.getByRole("button", { name: "Usar" }).click();
  await expect(editor).toContainText("const n = $input.all().length;");
  await expect(page.locator(".toast")).toContainText("Permisos de «Código»: «Preguntar»");
  await expect(code.getByRole("button", { name: "Escribir con IA" })).toBeFocused();
  type Coded = { steps: { params: { source?: string }; connections?: { create: unknown }[] }[] };
  const now = async () =>
    ((await lastDraft(page, CODED.id)) as unknown as Coded | undefined)?.steps[1];
  await expect.poll(async () => (await now())?.params.source).toBe(source);
  expect((await now())?.connections?.[0]?.create).toEqual({ mode: "ask" });

  await press(page, "Control+z");
  await expect(editor).toHaveText(SOURCE);
  await expect.poll(async () => (await now())?.connections?.[0]?.create).toEqual({ mode: "yes" });
});

test("AU-39 · an expression is asked for by its place, a refusal is said there, and «Descartar» leaves the one he had", async ({
  page,
}) => {
  await opened(
    page,
    [
      { refused: "cannot", why: "Ese dato no llega a este paso" },
      { source: "{{ $json.titulo.toUpperCase() }}" },
    ],
    {},
    CODED as unknown as typeof CHAIN,
  );
  await openStep(page, "s_01javiso");
  const text = param(page, "text");
  const was = "{{ $json.titulo }}";
  await text.getByRole("button", { name: "Escribir con IA" }).click();
  const write = text.getByRole("region", { name: "Escribir con IA" });
  await write.getByRole("textbox").fill("El título en mayúsculas");
  await write.getByRole("button", { name: "Pedir", exact: true }).click();
  await expect(write.getByRole("alert")).toHaveText("No se puede: Ese dato no llega a este paso");
  await write.getByRole("button", { name: "Pedir", exact: true }).click();
  await expect(write.locator("pre")).toHaveText("{{ $json.titulo.toUpperCase() }}");
  expect((await askings(page)).at(-1)).toMatchObject({ step: "s_01javiso", param: "text" });
  await write.getByRole("button", { name: "Descartar" }).click();
  expect(await exprOf(text.locator(".auto-expr"))).toBe(was);

  await text.getByRole("button", { name: "Escribir con IA" }).click();
  await write.getByRole("textbox").fill("El título en mayúsculas");
  await press(page, "Enter");
  await write.getByRole("button", { name: "Usar" }).click();
  await expect
    .poll(() => exprOf(text.locator(".auto-expr")))
    .toBe("{{ $json.titulo.toUpperCase() }}");
});

test("AU-39 · D-112 · a code written over a draft that changed since is «Caducada» and cannot be used; with no network it says so there", async ({
  page,
}) => {
  await opened(page, [{ source: "return [];" }], {}, CODED as unknown as typeof CHAIN);
  await openStep(page, "s_01jcodigo");
  const code = param(page, "source");
  await code.getByRole("button", { name: "Escribir con IA" }).click();
  const write = code.getByRole("region", { name: "Escribir con IA" });
  const go = write.getByRole("button", { name: "Pedir", exact: true });
  await expect(go).toBeDisabled();
  await write.getByRole("textbox").fill("Ninguna");
  await fault(page, { on: "POST api/agent/automations" });
  await go.click();
  await expect(write.getByRole("alert")).toContainText(/conexión/i);
  await fault(page, null);
  await go.click();
  await expect(write.getByRole("button", { name: "Usar" })).toBeVisible();
  // Another tab changes the draft: the code was written for the one of before.
  const path = `api/agent/automations/${CODED.id}`;
  const { rev, automation } = (await elsewhere(page, "GET", path)).body;
  automation.steps[1].params.source = "return $input.all();";
  expect((await elsewhere(page, "PUT", `${path}/draft`, { automation, rev })).status).toBe(200);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(write.getByRole("alert")).toHaveText("Caducada: el borrador cambió después");
  await expect(write.getByRole("button", { name: "Usar" })).toHaveCount(0);
  await write.getByRole("button", { name: "Pedir otra vez" }).click();
  await write.getByRole("button", { name: "Usar" }).click();
  await expect(code.locator(".cm-content")).toHaveText("return [];");
});

test("AU-39 · with the keyboard and in English: Tab goes through the box, Esc leaves it and the step stays open", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    automations: [{ ...CODED, asks: [{ source: "return [];" }] }],
    agent: BEFORE(),
    language: "en",
  } as unknown as Parameters<typeof openApp>[2]);
  await page.locator(".sidebar").getByRole("button", { name: "Automations", exact: true }).click();
  await page.locator(".db-table tbody tr").getByText(CODED.name, { exact: true }).click();
  await openStep(page, "s_01jcodigo");
  const code = param(page, "source");
  const button = code.getByRole("button", { name: "Write with AI" });
  await button.focus();
  await press(page, "Enter");
  const write = code.getByRole("region", { name: "Write with AI" });
  await expect(write.getByRole("textbox")).toBeFocused();
  await page.keyboard.type("None");
  await press(page, "Tab");
  await expect(write.getByRole("button", { name: "Cancel" })).toBeFocused();
  await press(page, "Shift+Tab");
  await press(page, "Enter");
  await expect(write.getByRole("region", { name: "What it will be able to do" })).toBeVisible();
  await expect(write.getByRole("button", { name: "Use", exact: true })).toBeVisible();
  await write.getByRole("textbox").focus();
  await press(page, "Escape");
  await expect(write).toHaveCount(0);
  await expect(button).toBeFocused();
  await expect(view(page)).toBeVisible();
});
