import { expect, type Page, test } from "@playwright/test";
import { step } from "./automation-data.ts";
import { AGENT, AGENT_ID, lastAgent, ordering } from "./automations-agent-kit.ts";
import {
  BEFORE,
  card,
  cardNames,
  head,
  list,
  nameBox,
  openCanvas,
  openStep,
  panel,
  param,
  press,
  SHOTS,
  sent,
  view,
} from "./automations-kit.ts";
import { elsewhere, fault, openApp } from "./fixtures.ts";

/**
 * Task 89 (docs/automatizaciones.md §5.12): «Funciones», the code saved once and called by its name (AU-147), and the
 * templates «Nueva» offers (AU-146). Over the stand-in, which keeps functions as the server does and runs no code:
 * what a test answers is written here, and the real box is e2e-boni-desktop/automations-functions.spec.ts.
 */

/** What runs of it: the same function, without its purpose and its tests. */
const RUNS = {
  name: "iva",
  inputs: [{ name: "importe", type: "number" }],
  code: "return $json.importe * 0.21;",
};
const IVA = { ...RUNS, about: "El IVA de un importe", tests: [] };
const SOURCE = "return [{ total: $fn('iva', { importe: 100 }) }];";
const CALLS = {
  id: "a_01jx8f0t2v4x6z8b0d2f4h6k8n",
  name: "Sumar el IVA",
  updated: 1761990000000,
  steps: [
    step("s_inicio", "Disparado por el usuario", "manual"),
    step("s_01jcodigo", "Código", "code", { source: SOURCE }),
  ],
  arrows: [
    { from: { step: "s_inicio", output: "main" }, to: { step: "s_01jcodigo", input: "main" } },
  ],
  places: [
    { step: "s_inicio", x: 0, y: 0 },
    { step: "s_01jcodigo", x: 300, y: 0 },
  ],
  published: { versions: 1, enabled: true, docs: { 1: { functions: [RUNS] } } },
};
const saved = (more: object = {}) => ({
  id: "n_01jiva",
  fn: IVA,
  usedBy: [{ id: CALLS.id, name: CALLS.name, behind: false }],
  ...more,
});
const open = (page: Page, more: object = {}) =>
  openApp(page, "/?still", {
    automations: [CALLS],
    functions: [saved()],
    agent: BEFORE(),
    ...more,
  } as Parameters<typeof openApp>[2]);

const screen = (page: Page) => page.getByRole("dialog", { name: "Funciones" });
const lines = (page: Page) => screen(page).locator(".auto-fns-list button:not(.auto-fns-new)");
const field = (page: Page, name: string) =>
  screen(page).getByRole("textbox", { name, exact: true });
const state = (page: Page) => screen(page).locator(".auto-fns-foot [role=status]");
const button = (page: Page, name: string) =>
  screen(page).getByRole("button", { name, exact: true });
const code = (page: Page) => screen(page).locator(".cm-content");
async function functions(page: Page) {
  await list(page);
  await page.locator(".flows-more").click();
  await page.getByRole("menuitem", { name: "Funciones", exact: true }).click();
  await expect(screen(page)).toBeVisible();
}
/** Its code, written over what there was. */
async function write(page: Page, text: string) {
  await code(page).click();
  await press(page, "Control+a");
  await page.keyboard.insertText(text);
}
const POST = "POST api/agent/automations/functions ";

test.describe("«Funciones»", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test("AU-147 · one is written with its inputs, its code and its tests, tried and saved; what is wrong is said where it is", async ({
    page,
  }) => {
    await open(page, { functions: [] });
    await functions(page);
    await expect(screen(page)).toContainText("Sin funciones");
    await button(page, "Nueva función").click();
    await expect(state(page)).toHaveText("Sin guardar");
    await button(page, "Guardar").click();
    await expect(screen(page)).toContainText("Falta el nombre");
    await expect(screen(page)).toContainText("Falta el código");
    await field(page, "Nombre").pressSequentially("con iva", { delay: 20 });
    await expect(field(page, "Nombre")).toHaveAttribute("aria-invalid", "true");
    await field(page, "Nombre").fill("iva");
    await button(page, "Añadir entrada").click();
    await field(page, "Nombre de la entrada 1").fill("importe");
    await screen(page)
      .getByRole("combobox", { name: "Tipo de la entrada 1" })
      .selectOption({ label: "Número" });
    // It has its inputs and nothing of the step that calls it: marked, and not saved.
    await write(page, "return $input.all().length;");
    await expect(screen(page).locator(".cm-lintRange-error")).toBeVisible();
    await button(page, "Guardar").click();
    await expect(page.locator(".toast")).toHaveText("Corrige antes lo marcado en el código");
    expect(await sent(page, POST)).toHaveLength(0);
    await write(page, IVA.code);
    await expect(screen(page).locator(".cm-lintRange-error")).toHaveCount(0);
    await expect(screen(page)).toContainText("$fn('iva', { importe: … })");
    // A test, with a number as he writes it.
    await button(page, "Añadir prueba").click();
    await field(page, "importe").pressSequentially("12,5", { delay: 20 });
    await field(page, "Debe dar").pressSequentially("2,625", { delay: 20 });
    await page.evaluate(() => {
      (window as unknown as Record<string, unknown>).__functionResults = [{ ok: false, got: 2.6 }];
    });
    await button(page, "Probar").click();
    await expect(screen(page).locator(".auto-fns-result")).toHaveText("Fallida: 2,6");
    // One that fails says why, in the words of a step's failure.
    await page.evaluate(() => {
      (window as unknown as Record<string, unknown>).__functionResults = [
        {
          ok: false,
          error: {
            message: "",
            why: { code: "code.threw", detail: { message: "iva, línea 1: sin importe" } },
          },
        },
      ];
    });
    await button(page, "Probar").click();
    await expect(screen(page).locator(".auto-fns-result")).toHaveText(
      "El código falló: iva, línea 1: sin importe",
    );
    // A change of what was tried takes its result away.
    await field(page, "Para qué sirve").fill(IVA.about);
    await expect(screen(page).locator(".auto-fns-result")).toHaveCount(0);
    await page.screenshot({ path: `${SHOTS}/automations-functions.png` });
    await button(page, "Guardar").click();
    await expect(state(page)).toHaveText("Guardado");
    await expect(lines(page)).toHaveText(["iva"]);
    expect((await sent(page, POST)).at(-1)?.fn).toEqual({
      ...IVA,
      tests: [{ name: "", inputs: { importe: 12.5 }, gives: 2.625 }],
    });
  });

  test("AU-147 · the keys: Tab indents its code, a first Esc lets go of it and the next closes the screen", async ({
    page,
  }) => {
    await open(page);
    await functions(page);
    await code(page).click();
    await press(page, "Control+Home");
    await press(page, "Tab");
    expect(await code(page).locator(".cm-line").first().textContent()).toMatch(/^\s+return/);
    await press(page, "Escape");
    await expect(screen(page)).toBeVisible();
    await expect(code(page)).not.toBeFocused();
    await press(page, "Tab");
    await expect(screen(page).locator(":focus")).toHaveCount(1);
    await press(page, "Escape");
    await expect(screen(page)).toHaveCount(0);
  });

  test("AU-147 · what is not saved stays written on closing it, on another one and over a reload, and is discarded when he says so", async ({
    page,
  }) => {
    await open(page, {
      functions: [saved(), saved({ id: "n_01jdoble", fn: { ...IVA, name: "doble" }, usedBy: [] })],
    });
    await functions(page);
    await lines(page).filter({ hasText: "iva" }).click();
    await field(page, "Para qué sirve").fill("Otra cosa");
    await lines(page).filter({ hasText: "doble" }).click();
    await expect(field(page, "Para qué sirve")).toHaveValue(IVA.about);
    await expect(lines(page).filter({ hasText: "iva" })).toContainText("Sin guardar");
    await press(page, "Escape");
    await page.reload();
    await functions(page);
    await lines(page).filter({ hasText: "iva" }).click();
    await expect(field(page, "Para qué sirve")).toHaveValue("Otra cosa");
    await button(page, "Descartar cambios").click();
    await expect(field(page, "Para qué sirve")).toHaveValue(IVA.about);
    await expect(state(page)).toHaveText("Guardado");
    await expect(page.locator(".toast")).toContainText("Cambios descartados");
    await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
    await expect(field(page, "Para qué sirve")).toHaveValue("Otra cosa");
    await expect(state(page)).toHaveText("Sin guardar");
  });

  test("AU-147 · saved elsewhere meanwhile, it says so: the other one, or this one over it", async ({
    page,
  }) => {
    await open(page);
    await functions(page);
    const other = (rev: number, about: string) =>
      elsewhere(page, "PUT", "api/agent/automations/functions/n_01jiva", {
        rev,
        fn: { ...IVA, about },
      });
    await field(page, "Para qué sirve").fill("Lo mío");
    await other(1, "Lo de otra ventana");
    await button(page, "Guardar").click();
    await expect(screen(page).getByRole("alert")).toContainText("Cambiada en otro sitio");
    await button(page, "Recargar").click();
    await expect(field(page, "Para qué sirve")).toHaveValue("Lo de otra ventana");
    await field(page, "Para qué sirve").fill("Lo mío otra vez");
    await other(2, "Lo de otra ventana, después");
    await button(page, "Guardar").click();
    await button(page, "Sobrescribir").click();
    await expect(state(page)).toHaveText("Guardado");
    await expect(screen(page).getByRole("alert")).toHaveCount(0);
    await expect(field(page, "Para qué sirve")).toHaveValue("Lo mío otra vez");
  });

  test("AU-147 · with no connection nothing is lost: it says so, and saves once it is back", async ({
    page,
  }) => {
    await open(page);
    await functions(page);
    await field(page, "Para qué sirve").fill("Sin conexión");
    await fault(page, { on: "PUT api/agent/automations/functions" });
    await button(page, "Guardar").click();
    await expect(page.locator(".toast")).toBeVisible();
    await expect(state(page)).toHaveText("Sin guardar");
    await fault(page, null);
    await button(page, "Guardar").click();
    await expect(state(page)).toHaveText("Guardado");
  });

  test("AU-147 · «Eliminar» comes back with «Deshacer», with what was written and not saved, in a new one too; a name another one has is refused", async ({
    page,
  }) => {
    await open(page);
    await functions(page);
    await field(page, "Para qué sirve").fill("Sin guardar todavía");
    await button(page, "Eliminar").click();
    await expect(lines(page)).toHaveCount(0);
    await expect(page.locator(".toast")).toContainText("«iva» eliminada");
    await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
    await expect(lines(page)).toHaveCount(1);
    await expect(field(page, "Para qué sirve")).toHaveValue("Sin guardar todavía");
    await button(page, "Nueva función").click();
    await field(page, "Nombre").fill("iva");
    await expect(screen(page)).toContainText("Ese nombre está repetido");
    await field(page, "Nombre").fill("nueva");
    await write(page, "return 7;");
    await button(page, "Eliminar").click();
    await expect(lines(page)).toHaveCount(1);
    await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
    await expect(field(page, "Nombre")).toHaveValue("nueva");
    await expect(code(page)).toHaveText("return 7;");
  });

  test("AU-147 · who uses it, and which of them go on with the one of before; its name opens it", async ({
    page,
  }) => {
    await open(page, {
      functions: [saved({ usedBy: [{ id: CALLS.id, name: CALLS.name, behind: true }] })],
    });
    await functions(page);
    const users = screen(page).getByRole("region", { name: "Se usa en" });
    await expect(users).toHaveText(/Sumar el IVA\s*Versión anterior: cambios sin publicar/);
    await field(page, "Nombre").fill("impuesto");
    await expect(screen(page)).toContainText("Quien la llama como «iva»");
    await users.getByRole("button", { name: CALLS.name }).click();
    await expect(nameBox(page)).toHaveValue(CALLS.name);
    await expect(screen(page)).toHaveCount(0);
  });

  test("AU-147 · a server from before them says so, and nothing of the code is marked for it; a shared device cannot save", async ({
    page,
    browser,
  }) => {
    await open(page, { functions: null });
    await functions(page);
    await expect(screen(page)).toContainText("«Funciones» necesita un servidor más nuevo");
    await press(page, "Escape");
    await openCanvas(page, CALLS.name, 2);
    await expect(head(page)).toContainText("Versión 1");
    await openStep(page, "s_01jcodigo");
    await expect(view(page).locator(".cm-content")).toContainText("$fn('iva'");
    await expect(view(page).locator(".cm-lintRange-error")).toHaveCount(0);
    const other = await browser.newPage();
    await open(other, { sharedDevice: true });
    await functions(other);
    await field(other, "Para qué sirve").fill("Otra");
    await button(other, "Guardar").click();
    await expect(other.locator(".toast")).toBeVisible();
    await expect(state(other)).toHaveText("Sin guardar");
    await other.close();
  });
});

test.describe("a saved function where it is called", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test("AU-147 · «Código» completes its name and marks one that is not there, or an input it lacks", async ({
    page,
  }) => {
    await open(page);
    await openCanvas(page, CALLS.name, 2);
    await openStep(page, "s_01jcodigo");
    const editor = view(page).locator(".cm-content");
    const marks = view(page).locator(".cm-lintRange-error");
    // On a busy machine a pointer that goes there once and stays still may get no words, with the mark there (CI,
    // 2026-12-24): it goes there again, as a hand does.
    const said = (text: string) =>
      expect(async () => {
        await page.mouse.move(0, 0);
        await marks.first().hover({ timeout: 1000 });
        await expect(page.locator(".cm-tooltip-lint")).toContainText(text, { timeout: 1000 });
      }).toPass({ timeout: 15_000 });
    await expect(editor).toContainText("$fn('iva'");
    await expect(marks).toHaveCount(0);
    await editor.click();
    await press(page, "Control+a");
    await page.keyboard.type("return $fn('", { delay: 30 });
    await expect(page.locator(".cm-tooltip-autocomplete li")).toHaveText(["ivaiva (importe)"]);
    await press(page, "Control+a");
    await page.keyboard.insertText("return [{ a: $fn('otra', {}) }];");
    await said("No hay ninguna función «otra»");
    await editor.click();
    await press(page, "Control+a");
    await page.keyboard.insertText("return [{ a: $fn('iva', {}) }];");
    await said("A «iva» le falta la entrada «importe»");
  });

  test("AU-147 · one that reads a collection the step is not connected to is marked, and its button connects it", async ({
    page,
  }) => {
    const reads = { ...IVA, code: "return $col('Libros').count() * $json.importe;" };
    await open(page, { functions: [saved({ fn: reads })] });
    await openCanvas(page, CALLS.name, 2);
    await openStep(page, "s_01jcodigo");
    await expect(view(page).locator(".cm-lintRange-error")).not.toHaveCount(0);
    await view(page)
      .getByRole("button", { name: /^Conectar/ })
      .click();
    await expect(view(page).locator(".cm-lintRange-error")).toHaveCount(0);
  });

  test("AU-147 · changing it leaves its automation «Con cambios»", async ({ page }) => {
    await open(page);
    await openCanvas(page, CALLS.name, 2);
    await expect(head(page)).toContainText("Versión 1");
    await head(page).getByRole("button", { name: "Más" }).click();
    await page.getByRole("menuitem", { name: "Funciones", exact: true }).click();
    await write(page, "return $json.importe * 0.1;");
    await button(page, "Guardar").click();
    await expect(state(page)).toHaveText("Guardado");
    await press(page, "Escape");
    await expect(screen(page)).toHaveCount(0);
    await expect(head(page)).toContainText("Con cambios");
  });

  test("AU-147 · AU-96 · one saved elsewhere while «Publicar» is open is not published without a word: it says which, the screen is asked again, and then it goes", async ({
    page,
  }) => {
    await open(page);
    const other = (rev: number, code: string) =>
      elsewhere(page, "PUT", "api/agent/automations/functions/n_01jiva", {
        rev,
        fn: { ...IVA, code },
      });
    await other(1, "return $json.importe * 0.1;");
    await openCanvas(page, CALLS.name, 2);
    await head(page).getByRole("button", { name: "Publicar", exact: true }).click();
    const screen = page.getByRole("dialog", { name: "Publicar «Sumar el IVA»" });
    const go = screen.getByRole("button", { name: "Publicar versión 2" });
    await expect(go).toBeEnabled();
    await other(2, "return 0;");
    await go.click();
    await expect(page.locator(".toast")).toContainText("Sin publicar: cambió en «Funciones» «iva»");
    await expect(go).toBeEnabled();
    await go.click();
    await expect(page.locator(".toast")).toContainText("Publicada la versión 2");
    const asked = (await sent(page, `POST api/agent/automations/${CALLS.id}/publish `)) as {
      functions: Record<string, string>;
    }[];
    expect(asked.map((x) => JSON.parse(x.functions.iva ?? "{}").code)).toEqual([
      "return $json.importe * 0.1;",
      "return 0;",
    ]);
  });

  test("AU-58 AU-147 · an «Agente» takes one as a code tool, as it is and changed only in «Funciones»", async ({
    page,
  }) => {
    const auto = ordering("a_01jx8g0t2v4x6z8b0d2f4h6k8n") as unknown as {
      id: string;
      name: string;
      steps: unknown[];
    };
    await open(page, { automations: [auto], agent: AGENT(), agenda: true });
    await openCanvas(page, auto.name, auto.steps.length);
    await openStep(page, AGENT_ID);
    await view(page).getByRole("button", { name: "Añadir opción" }).click();
    await page.getByRole("menuitem", { name: "Herramientas de código" }).click();
    const tools = param(page, "tools");
    await tools.getByRole("button", { name: "Añadir de «Funciones»" }).click();
    await page.getByRole("menuitem", { name: "iva", exact: true }).click();
    const line = tools.getByRole("button", { name: /^iva · 1 entrada · Funciones$/ });
    await line.click();
    await expect(tools.getByRole("textbox", { name: "Nombre", exact: true })).not.toBeEditable();
    await expect(tools.locator(".cm-content")).toHaveAttribute("contenteditable", "false");
    await expect
      .poll(async () => JSON.stringify(await lastAgent(page, auto.id)))
      .toContain('"saved":true');
    await expect(tools.getByRole("button", { name: "Añadir de «Funciones»" })).toHaveCount(0);
    // Deleted elsewhere, its tool is marked: its code of before is there to be looked at, and is not published.
    await elsewhere(page, "DELETE", "api/agent/automations/functions/n_01jiva");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await press(page, "Escape");
    await press(page, "Escape");
    await head(page).getByRole("button", { name: "Más" }).click();
    await page.getByRole("menuitem", { name: "Funciones", exact: true }).click();
    await expect(screen(page)).toContainText("Sin funciones");
    await press(page, "Escape");
    await openStep(page, AGENT_ID);
    await tools.getByRole("button", { name: /^iva · 1 entrada · Funciones$/ }).click();
    await expect(tools).toContainText("No hay ninguna función «iva» en «Funciones»");
  });
});

test.describe("the templates of «Nueva»", () => {
  const start = async (page: Page, more: object = {}) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, more);
    await list(page);
    await page.locator(".db-head").getByRole("button", { name: "Nueva", exact: true }).click();
    await expect(panel(page)).toContainText("Plantillas");
  };
  const row = (page: Page, name: string) => panel(page).getByRole("button", { name });

  test("AU-146 · the empty canvas offers them; one copies its steps to a draft of his, says what is left to choose, and is one step of Ctrl+Z", async ({
    page,
  }) => {
    await start(page);
    await page.screenshot({ path: `${SHOTS}/automations-templates.png` });
    await row(page, "Avisarme cada día de unas filas").click();
    await expect(nameBox(page)).toHaveValue("Avisarme cada día de unas filas");
    await expect(page.locator(".auto-card")).toHaveCount(3);
    expect(await cardNames(page)).toEqual(["Programada", "Buscar filas", "Avisar"]);
    await expect.poll(() => sent(page, "POST api/agent/automations ")).toHaveLength(1);
    const made = (await sent(page, "POST api/agent/automations ")).at(-1)?.automation as {
      steps: { id: string; type: string; params: object }[];
      arrows: unknown[];
    };
    expect(made.steps.map((s) => s.type)).toEqual(["schedule", "collection", "notify"]);
    expect(made.arrows).toHaveLength(2);
    // It names no collection: the one left to choose is marked as soon as its step opens.
    const find = made.steps[1] as { id: string; params: object };
    expect(find.params).not.toHaveProperty("collection");
    await expect(card(page, find.id)).toBeVisible();
    // In the middle of the canvas it is left with, without the panel's place.
    const off = () =>
      page.evaluate(() => {
        const cards = [...document.querySelectorAll(".auto-card")].map((c) =>
          c.getBoundingClientRect(),
        );
        const canvas = document.querySelector(".auto-canvas")?.getBoundingClientRect() as DOMRect;
        const middle =
          (Math.min(...cards.map((c) => c.left)) + Math.max(...cards.map((c) => c.right))) / 2;
        return Math.abs(middle - (canvas.left + canvas.right) / 2);
      });
    await expect.poll(off).toBeLessThan(20);
    await page.screenshot({ path: `${SHOTS}/automations-template-chosen.png` });
    await openStep(page, find.id);
    await expect(param(page, "collection")).toHaveClass(/marked/);
    await page.screenshot({ path: `${SHOTS}/automations-template-made.png` });
    await press(page, "Escape");
    await press(page, "Escape");
    await press(page, "Control+z");
    await expect(page.locator(".auto-card")).toHaveCount(0);
  });

  test("AU-146 · found by the search and chosen with the keyboard; a name he wrote before stays", async ({
    page,
  }) => {
    await start(page);
    await nameBox(page).fill("La mía");
    const search = panel(page).getByRole("textbox");
    await search.fill("preguntarme");
    // Esc leaves the search, not what is offered; Tab reaches each one.
    await search.press("Escape");
    await expect(search).toHaveValue("");
    await expect(row(page, "Avisarme si algo falla")).toBeVisible();
    await search.fill("preguntarme");
    await press(page, "Tab");
    await expect(row(page, "Preguntarme antes de guardar")).toBeFocused();
    await press(page, "Enter");
    await expect(page.locator(".auto-card")).toHaveCount(2);
    await expect(nameBox(page)).toHaveValue("La mía");
  });

  test("AU-61 AU-146 · chosen with the server refusing or out of reach, it stays on the canvas as not saved, and is made once it answers", async ({
    page,
  }) => {
    await start(page);
    await fault(page, { on: "POST api/agent/automations", status: 503, error: "disk" });
    await row(page, "Avisarme si algo falla").click();
    await expect(page.locator(".auto-card")).toHaveCount(2);
    await expect(head(page)).toContainText("Sin guardar");
    await fault(page, { on: "POST api/agent/automations" });
    await nameBox(page).fill("Avisos de fallos");
    await press(page, "Enter");
    await expect(head(page)).toContainText("Sin guardar");
    await expect(page.locator(".auto-card")).toHaveCount(2);
    await fault(page, null);
    await nameBox(page).fill("Avisos de fallos.");
    await press(page, "Enter");
    await expect(head(page)).toContainText("Guardado");
    await list(page);
    await expect(page.getByText("Avisos de fallos.").first()).toBeVisible();
  });

  test("AU-61 AU-146 · reloaded right after choosing one, its steps are still on the canvas and it is made; Ctrl+Z empties it (task 275)", async ({
    page,
  }) => {
    await start(page);
    // The request it had on its way is lost with the window.
    await fault(page, { on: "POST api/agent/automations", cutAfter: 60_000 });
    await row(page, "Avisarme cada día de unas filas").click();
    await expect(page.locator(".auto-card")).toHaveCount(3);
    await page.reload();
    await expect(page.locator(".auto-card")).toHaveCount(3);
    await expect(nameBox(page)).toHaveValue("Avisarme cada día de unas filas");
    await expect(head(page)).toContainText("Guardado");
    expect(await sent(page, "POST api/agent/automations ")).toHaveLength(1);
    await press(page, "Control+z");
    await expect(page.locator(".auto-card")).toHaveCount(0);
    // Made, or left for another screen, «Nueva» is an empty canvas again.
    await list(page);
    await page.locator(".db-head").getByRole("button", { name: "Nueva", exact: true }).click();
    await expect(page.locator(".auto-card")).toHaveCount(0);
    await expect(panel(page)).toContainText("Plantillas");
  });

  test("AU-61 AU-146 · one made whose answer was lost is sent again as the same one, with what he changed meanwhile (task 275)", async ({
    page,
  }) => {
    await start(page);
    await fault(page, { on: "POST api/agent/automations", lost: true });
    await row(page, "Avisarme si algo falla").click();
    await expect(head(page)).toContainText("Sin guardar");
    await fault(page, null);
    await nameBox(page).fill("Avisos de fallos");
    await press(page, "Enter");
    await expect(head(page)).toContainText("Guardado");
    await list(page);
    await expect(page.getByText("Avisos de fallos", { exact: true })).toHaveCount(1);
    await expect(page.getByText("Avisarme si algo falla", { exact: true })).toHaveCount(0);
  });

  test("AU-61 · a first step added by hand is still there after a reload just then (task 275)", async ({
    page,
  }) => {
    await start(page);
    await fault(page, { on: "POST api/agent/automations", cutAfter: 60_000 });
    await panel(page).getByRole("button", { name: "Programada", exact: true }).click();
    await expect(page.locator(".auto-card")).toHaveCount(1);
    await page.reload();
    await expect(page.locator(".auto-card")).toHaveCount(1);
    await expect(head(page)).toContainText("Guardado");
    expect(await sent(page, "POST api/agent/automations ")).toHaveLength(1);
  });

  test("AU-61 AU-146 · left before the server answers, it is made while he is elsewhere: «Nueva» is empty again, and he is not taken back to the first (task 275)", async ({
    page,
  }) => {
    await start(page);
    await fault(page, { on: "POST api/agent/automations" });
    await row(page, "Avisarme si algo falla").click();
    await expect(head(page)).toContainText("Sin guardar");
    await list(page);
    await page.locator(".db-head").getByRole("button", { name: "Nueva", exact: true }).click();
    await expect(page.locator(".auto-card")).toHaveCount(0);
    await row(page, "Avisarme cada día de unas filas").click();
    await expect(page.locator(".auto-card")).toHaveCount(3);
    await expect(head(page)).toContainText("Sin guardar");
    await fault(page, null);
    await expect(head(page)).toContainText("Guardado", { timeout: 15_000 });
    // The first goes on trying by itself.
    await expect
      .poll(
        async () =>
          new Set((await sent(page, "POST api/agent/automations ")).map((b) => b.once)).size,
      )
      .toBe(2);
    await page.waitForTimeout(6_000);
    await expect(nameBox(page)).toHaveValue("Avisarme cada día de unas filas");
    await list(page);
    for (const name of ["Avisarme si algo falla", "Avisarme cada día de unas filas"])
      await expect(page.getByText(name, { exact: true })).toHaveCount(1);
  });

  test("A-61 AU-61 · not made yet as his session ends: they are on «Nueva», one after another, when he is back, and made once each (task 328)", async ({
    page,
  }) => {
    const session = (over: boolean) =>
      page.evaluate(async (sessionEnded) => {
        const app = window as unknown as {
          boniDesktop: { getSettings(): Promise<object> };
          __emit(e: unknown): void;
        };
        const settings = await app.boniDesktop.getSettings();
        app.__emit({ type: "settings", settings: { ...settings, sessionEnded } });
      }, over);
    const again = () =>
      page.locator(".db-head").getByRole("button", { name: "Nueva", exact: true }).click();
    await start(page);
    await fault(page, { on: "POST api/agent/automations" });
    await row(page, "Avisarme si algo falla").click();
    await expect(head(page)).toContainText("Sin guardar");
    await list(page);
    await again();
    await row(page, "Avisarme cada día de unas filas").click();
    await expect(head(page)).toContainText("Sin guardar");
    await session(true);
    await expect(page.locator(".empty-state")).toContainText("La sesión ha terminado");
    await fault(page, null);
    const before = (await sent(page, "POST api/agent/automations ")).length;
    await page.waitForTimeout(6_000);
    expect(await sent(page, "POST api/agent/automations ")).toHaveLength(before);
    await session(false);
    await expect(page.locator(".auto-card").first()).toBeVisible();
    await expect(head(page)).toContainText("Guardado");
    await list(page);
    await again();
    await expect(page.locator(".auto-card").first()).toBeVisible();
    await expect(head(page)).toContainText("Guardado");
    await list(page);
    for (const name of ["Avisarme si algo falla", "Avisarme cada día de unas filas"])
      await expect(page.getByText(name, { exact: true })).toHaveCount(1);
    await again();
    await expect(page.locator(".auto-card")).toHaveCount(0);
  });

  test("AU-61 · made with its answer lost, then opened from the list and changed: the one left trying takes nothing away from it (task 275)", async ({
    page,
  }) => {
    await start(page);
    await fault(page, { on: "POST api/agent/automations", lost: true });
    await row(page, "Avisarme si algo falla").click();
    await expect(head(page)).toContainText("Sin guardar");
    const tries = async () => (await sent(page, "POST api/agent/automations ")).length;
    await list(page);
    await page.getByText("Avisarme si algo falla", { exact: true }).click();
    await expect(page.locator(".auto-card")).toHaveCount(2);
    await nameBox(page).fill("Avisos de fallos");
    await press(page, "Enter");
    await expect(head(page)).toContainText("Guardado");
    const before = await tries();
    await fault(page, null);
    await expect.poll(tries, { timeout: 20_000 }).toBeGreaterThan(before);
    await page.waitForTimeout(1_500);
    await expect(nameBox(page)).toHaveValue("Avisos de fallos");
    await expect(page.locator(".toast")).toHaveCount(0);
    await list(page);
    await expect(page.getByText("Avisos de fallos", { exact: true })).toHaveCount(1);
    await expect(page.getByText("Avisarme si algo falla", { exact: true })).toHaveCount(0);
  });

  test("AU-61 · made with its answer lost and deleted since: left, it does not come back; still on the canvas, it is another (task 275)", async ({
    page,
  }) => {
    await start(page);
    const tries = async () => (await sent(page, "POST api/agent/automations ")).length;
    const name = page.getByText("Avisarme si algo falla", { exact: true });
    const lose = async (id: string) => {
      await fault(page, { on: "POST api/agent/automations", lost: true });
      await row(page, "Avisarme si algo falla").click();
      await expect(head(page)).toContainText("Sin guardar");
      await elsewhere(page, "DELETE", `api/agent/automations/${id}`);
    };
    await lose("a_01jejemplo0002");
    await list(page);
    const before = await tries();
    await fault(page, null);
    await expect.poll(tries, { timeout: 20_000 }).toBeGreaterThan(before);
    await expect(name).toHaveCount(0);
    await page.locator(".db-head").getByRole("button", { name: "Nueva", exact: true }).click();
    await lose("a_01jejemplo0003");
    await fault(page, null);
    await expect(head(page)).toContainText("Guardado", { timeout: 20_000 });
    await list(page);
    await expect(name).toHaveCount(1);
  });

  test("AU-146 · one with a step the server does not have is not made, and says why", async ({
    page,
  }) => {
    await start(page, { beforeCalls: true });
    await row(page, "Avisarme si algo falla").click();
    await expect(page.locator(".toast")).toHaveText("Este paso necesita un servidor más nuevo");
    await expect(page.locator(".auto-card")).toHaveCount(0);
  });
});

test("AU-146 AU-147 · in English, both", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { language: "en" });
  await page.locator(".sidebar").getByRole("button", { name: "Automations", exact: true }).click();
  await page.locator(".flows-more").click();
  await page.getByRole("menuitem", { name: "Functions", exact: true }).click();
  const box = page.getByRole("dialog", { name: "Functions" });
  await expect(box.locator(".auto-fns-foot [role=status]")).toHaveText("Saved");
  await expect(box).toContainText("Used in");
  await press(page, "Escape");
  await page.locator(".content .btn.primary", { hasText: "New" }).click();
  await panel(page).getByRole("button", { name: "Tell me if something fails" }).click();
  await expect(nameBoxIn(page)).toHaveValue("Tell me if something fails");
});
const nameBoxIn = (page: Page) => page.locator(".auto-head input");

test.describe("on the phone", () => {
  test.use({ hasTouch: true, isMobile: true });
  test("AU-74 AU-146 AU-147 · neither «Funciones» nor «Nueva» with its templates is offered where automations are only looked at", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    await page.getByRole("button", { name: "Páginas", exact: true }).click();
    await page.getByRole("button", { name: "Automatizaciones" }).first().click();
    await expect(page.getByText(CALLS.name).first()).toBeVisible();
    // Its «⋯» has «Paquetes» alone (AU-145).
    await page.locator(".flows-more").tap();
    await expect(page.getByRole("menuitem")).toHaveText(["Paquetes"]);
    await page.keyboard.press("Escape");
    await expect(
      page.locator(".content").getByRole("button", { name: "Nueva", exact: true }),
    ).toHaveCount(0);
  });
});
