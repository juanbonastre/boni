import { clock, under } from "@boni/pace";
import { expect, type Page, test } from "@playwright/test";
import { budgetNotice, fetchMail, readMail, reviewInstructions } from "./automation-data.ts";
import { AGENT, BEFORE, CHOICES } from "./automations-agent-kit.ts";
import { serverDown } from "./automations-kit.ts";
import { fault, openApp } from "./fixtures.ts";

/**
 * The panels of «Leer correo»'s steps in the editor (docs/automatizaciones.md §5.17, F16 E2): the cap said in «Llega un
 * correo», «Regla del remitente»'s table, the «Lectora»'s «Indicaciones» and «Ejemplos» as text from outside, and
 * «Crear en la elegida»'s «Crear» cells with their count and «Solo conocidos» (AU-249, AU-250, AU-253, AU-197). And
 * the panels of Boni's other three automations, and a copy of one of Boni's, which loses its pieces and says so (AU-127).
 *
 * Over the mocked server of fixtures.ts: the automation as Boni draws it (apps/server's `drawReadMail`), its pieces in
 * order, over the fixture's «Tareas», «Eventos» and «Libros». No model is called and nothing runs.
 */

/** A value that looks like HTML, Markdown and a link: read letter by letter wherever it is painted (A-01). */
const LOOKS_LIKE_MARKUP =
  '<img src=x onerror="window.__pwned=1"> **negrita** [enlace](https://ejemplo.example.com/x)';

const card = (page: Page, id: string) => page.locator(`.auto-card[data-step="${id}"]`);
const view = (page: Page) => page.locator(".auto-view");
const param = (page: Page, key: string) => view(page).locator(`.auto-param[data-param="${key}"]`);
const rowOf = (page: Page, key: string) =>
  param(page, "connections").locator(`tr[data-collection="${key}"]`);
const cellOf = (page: Page, key: string) => rowOf(page, key).locator(".auto-conn-cell");
const ruleOf = (page: Page, at: number) => param(page, "rules").locator(`tr[data-rule="${at}"]`);

async function openCanvas(page: Page, steps: number) {
  await page
    .locator(".sidebar")
    .getByRole("button", { name: "Automatizaciones", exact: true })
    .click();
  await page.locator(".db-table tbody tr").getByText("Leer correo", { exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Nombre de la automatización" })).toHaveValue(
    "Leer correo",
  );
  await expect(page.locator(".auto-card")).toHaveCount(steps);
}
async function openStep(page: Page, id: string) {
  await card(page, id).dblclick();
  await expect(view(page)).toHaveAttribute("data-step", id);
}
async function openMail(page: Page, automation: unknown, step: string) {
  await openApp(page, "/?still", { automations: [automation as never], agenda: true });
  await openCanvas(page, 5);
  await openStep(page, step);
}
type Saved = {
  steps: { id: string; params: Record<string, unknown>; connections?: Record<string, unknown>[] }[];
};
/** The drafts the app saved of `id`, as the mock received them. */
const drafts = (page: Page, id: string) =>
  page.evaluate(
    (st) =>
      ((window as unknown as { __bodies?: string[] }).__bodies ?? [])
        .filter((b) => b.startsWith(st))
        .map((b) => JSON.parse(b.slice(st.length)).automation as Saved),
    `PUT api/agent/automations/${id}/draft `,
  );
const lastStep = async (page: Page, id: string, step: string) =>
  (await drafts(page, id)).at(-1)?.steps.find((s) => s.id === step) ?? null;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
});

test.describe("«Leer correo»'s panels (F16 E2)", () => {
  test("AU-253 · «Llega un correo» says its cap in its panel, with nothing to change; the queue, only in Boni's «Leer correo»", async ({
    page,
  }) => {
    const id = "a_01jx8x0t2v4x6z8b0d2f4m0a01";
    await openMail(page, { ...readMail(id), boni: true }, "trigger");
    await expect(param(page, "cap")).toContainText(
      "150 llamadas al día · 20 por remitente · 500 en cola",
    );
    await expect(param(page, "cap").locator("input, select, textarea")).toHaveCount(0);
    // One of his own that starts with a mail: past its cap the mail waits in no queue.
    await openMail(page, readMail(id), "trigger");
    await expect(param(page, "cap").locator(".auto-boni-said")).toHaveText(
      "150 llamadas al día · 20 por remitente",
    );
  });

  test("AU-249 · «Regla del remitente» is a table: a rule added is born «No leer», «Colección» only names the «Decisora»'s and only for «A una colección», and the draft keeps what his hand typed", async ({
    page,
  }) => {
    const id = "a_01jx8x0t2v4x6z8b0d2f4m0a02";
    await openMail(
      page,
      readMail(id, [{ sender: "ejemplo.boletin@example.com", do: "skip" }]),
      "p-rule",
    );
    await expect(ruleOf(page, 0).getByRole("textbox")).toHaveValue("ejemplo.boletin@example.com");
    await param(page, "rules").getByRole("button", { name: "Añadir", exact: true }).click();
    await expect(param(page, "rules").locator("tbody tr")).toHaveCount(2);
    const doSelect = page.getByRole("combobox", { name: "Qué hacer · Regla 2" });
    const collection = page.getByRole("combobox", { name: "Colección · Regla 2" });
    await expect(doSelect).toHaveValue("skip");
    await expect(collection).toBeDisabled();
    await page
      .getByRole("textbox", { name: "Remitente · Regla 2" })
      .pressSequentially("ejemplo.banco@example.org", { delay: 25 });
    await doSelect.selectOption("collection");
    await expect(collection).toBeEnabled();
    await expect(collection.locator("option")).toHaveText(["—", "Tareas", "Eventos", "Libros"]);
    await collection.selectOption("libros");
    await expect
      .poll(async () => (await lastStep(page, id, "p-rule"))?.params.rules)
      .toEqual([
        { sender: "ejemplo.boletin@example.com", do: "skip" },
        { sender: "ejemplo.banco@example.org", do: "collection", collection: "libros" },
      ]);
    // Back to «No leer»: the collection goes with it.
    await doSelect.selectOption("skip");
    await expect
      .poll(async () => (await lastStep(page, id, "p-rule"))?.params.rules)
      .toEqual([
        { sender: "ejemplo.boletin@example.com", do: "skip" },
        { sender: "ejemplo.banco@example.org", do: "skip" },
      ]);
    await page.getByRole("button", { name: "Borrar: Regla 1" }).click();
    await expect(param(page, "rules").locator("tbody tr")).toHaveCount(1);
  });

  test("AU-249 · AU-197 · the «Lectora»'s «Indicaciones» are his text, and each of «Ejemplos» is a mail marked «de fuera», painted as plain text", async ({
    page,
  }) => {
    const id = "a_01jx8x0t2v4x6z8b0d2f4m0a03";
    await openMail(page, readMail(id), "p-reader");
    await expect(view(page).locator(".auto-view-look > .auto-param > .auto-param-name")).toHaveText(
      ["Busca", "Indicaciones", "Modelo", "Ejemplos"],
    );
    await param(page, "instructions")
      .getByRole("textbox", { name: "Indicaciones" })
      .pressSequentially("Las cenas son eventos", { delay: 25 });
    await expect
      .poll(async () => (await lastStep(page, id, "p-reader"))?.params.instructions)
      .toBe("Las cenas son eventos");
    const example = param(page, "examples").locator('.auto-example[data-example="0"]');
    await expect(example.locator(".auto-outside")).toHaveText("de fuera");
    const mail = page.getByRole("textbox", { name: "Correo · Ejemplo 1" });
    await expect(mail).toHaveValue(/^De: ejemplo\.ana@example\.com/);
    await mail.fill(LOOKS_LIKE_MARKUP);
    await expect(mail).toHaveValue(LOOKS_LIKE_MARKUP);
    await expect(param(page, "examples").locator("img, a, strong")).toHaveCount(0);
    expect(await page.evaluate(() => (window as { __pwned?: number }).__pwned)).toBeUndefined();
    await expect
      .poll(async () => (await lastStep(page, id, "p-reader"))?.params.examples)
      .toEqual([{ mail: LOOKS_LIKE_MARKUP, want: "Un evento el viernes a las 21:00" }]);
    await param(page, "examples").getByRole("button", { name: "Añadir", exact: true }).click();
    await expect(param(page, "examples").locator(".auto-example")).toHaveCount(2);
    await expect(
      param(page, "examples").locator('.auto-example[data-example="1"] .auto-outside'),
    ).toHaveText("de fuera");
  });

  test("AU-250 · «Crear en la elegida» has a «Crear» cell per collection of the «Decisora», with the count of his answers; «Sí» comes only from his hand, with «Solo conocidos» under it", async ({
    page,
  }) => {
    const id = "a_01jx8x0t2v4x6z8b0d2f4m0a04";
    await openMail(page, readMail(id), "p-create");
    await expect(param(page, "connections").locator("tbody tr")).toHaveCount(3);
    await expect(cellOf(page, "tareas")).toHaveAttribute("data-cell", "ask");
    await expect(cellOf(page, "eventos")).toHaveAttribute("data-cell", "ask");
    // A collection of the «Decisora» with no cell drawn: «No», never «Sí».
    await expect(cellOf(page, "libros")).toHaveAttribute("data-cell", "no");
    await expect(cellOf(page, "tareas").locator(".auto-conn-use")).toHaveText("18 de 20 aceptadas");
    await expect(param(page, "connections").getByText("Solo conocidos")).toHaveCount(0);
    // No read column, no «Conectar» nor «Desconectar»: the rows are the «Decisora»'s.
    await expect(param(page, "connections").locator("th")).toHaveText([
      "Colección",
      "Crear",
      "Tareas",
      "Eventos",
      "Libros",
    ]);
    await expect(view(page).getByRole("button", { name: "Desconectar" })).toHaveCount(0);
    expect(await drafts(page, id)).toEqual([]);

    await page.getByRole("combobox", { name: "Crear · Eventos" }).selectOption("yes");
    await expect(cellOf(page, "eventos")).toHaveAttribute("data-cell", "yes");
    await expect(cellOf(page, "eventos").locator(".auto-conn-use")).toHaveText("Solo conocidos");
    await expect
      .poll(async () => (await lastStep(page, id, "p-create"))?.connections)
      .toEqual([
        {
          collection: "tareas",
          read: false,
          create: { mode: "ask" },
          update: false,
          remove: false,
        },
        {
          collection: "eventos",
          read: false,
          create: { mode: "yes" },
          update: false,
          remove: false,
        },
      ]);
    await page.getByRole("combobox", { name: "Crear · Libros" }).selectOption("ask");
    await page.getByRole("combobox", { name: "Crear · Tareas" }).selectOption("no");
    const last = await (async () => {
      await expect
        .poll(async () =>
          ((await lastStep(page, id, "p-create"))?.connections ?? []).map((c) => c.collection),
        )
        .toEqual(["eventos", "libros"]);
      return (await lastStep(page, id, "p-create"))?.connections ?? [];
    })();
    expect(last.find((c) => c.collection === "libros")?.create).toMatchObject({ mode: "ask" });
    // Every draft saved: «Sí» only where his hand set it.
    for (const d of await drafts(page, id))
      for (const c of d.steps.find((s) => s.id === "p-create")?.connections ?? [])
        if ((c.create as { mode?: string } | false)?.mode === "yes")
          expect(c.collection).toBe("eventos");
  });
});

test.describe("the panels of «Traer correo», «Revisar instrucciones» and «Aviso del presupuesto» (AU-127)", () => {
  const FETCH = fetchMail("a_01jx8x0t2v4x6z8b0d2f4n0a01");
  const REVIEW = reviewInstructions("a_01jx8x0t2v4x6z8b0d2f4n0a02");
  const NOTICE = budgetNotice("a_01jx8x0t2v4x6z8b0d2f4n0a03");
  const ALL = [FETCH, REVIEW, NOTICE];
  const nameBox = (page: Page) =>
    page.getByRole("textbox", { name: "Nombre de la automatización" });
  async function openOne(page: Page, name: string) {
    await page
      .locator(".sidebar")
      .getByRole("button", { name: "Automatizaciones", exact: true })
      .click();
    await page.locator(".db-table tbody tr").getByText(name, { exact: true }).click();
    await expect(nameBox(page)).toHaveValue(name);
  }
  const panelOf = (page: Page) => view(page).locator(".auto-view-look");
  /** The words of an open step's «Parámetros», control by control: each row's name, and what is only said. */
  const said = (page: Page) =>
    panelOf(page).locator(".auto-param-name, .auto-boni-said").allTextContents();
  async function closeStep(page: Page) {
    await view(page).getByRole("button", { name: "Cerrar" }).click();
    await expect(view(page)).toHaveCount(0);
  }

  test("AU-127 · each piece shows only what it lets change and the cap its code keeps; one with nothing says so, and what a piece passes to the next is not in sight", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: ALL as never, agenda: true });
    const NOTHING = ["Nada que cambiar"];
    for (const [a, panels] of [
      [FETCH, { trigger: NOTHING, "p-save": NOTHING }],
      [
        REVIEW,
        {
          trigger: ["Cada cuántas decisiones"],
          "p-decisions": NOTHING,
          "p-reviewer": ["Modelo"],
          "p-measure": ["Tope", "45 llamadas al día", "Cuántos casos repite"],
          "p-suggest": ["Tope", "1 sugerencia al día"],
        },
      ],
      [NOTICE, { trigger: ["Tope", "1 aviso al mes"], notify: ["Acción", "Texto", "Por dónde"] }],
    ] as const) {
      await openOne(page, a.name);
      // In Boni's own, no card is marked.
      await expect(page.locator(".auto-card.problem")).toHaveCount(0);
      for (const [step, words] of Object.entries(panels)) {
        await openStep(page, step);
        expect(await said(page), `${a.name} · ${step}`).toEqual(words);
        await closeStep(page);
      }
    }
    // Looking changes nothing.
    for (const a of ALL) expect(await drafts(page, a.id)).toEqual([]);
  });

  /** The choices of a reading, with the model that reviews apart (AU-245). */
  const READING = { ...CHOICES, kind: "reading", reviewer: "anthropic:claude-ejemplo-revisor" };
  test("AU-245 · the «Revisora»'s «Modelo» names the model that reviews, which may not be the reading's", async ({
    page,
  }) => {
    const reading = READING;
    await openApp(page, "/?still", {
      automations: ALL as never,
      agenda: true,
      agent: { ...AGENT(), "GET api/agent/models/choices?kind=reading": [reading] },
    });
    await openOne(page, REVIEW.name);
    await openStep(page, "p-reviewer");
    const model = param(page, "model").getByRole("combobox", { name: "Modelo" });
    await expect(model.locator("option:checked")).toHaveText(
      "El de la cuenta · claude-ejemplo-revisor",
    );
    await expect(model.locator("option").nth(1)).toHaveText("Rápido · claude-ejemplo-rapido");

    // A server that does not say who reviews, or that refuses the list: no name, never the reading's model.
    const { reviewer: _, ...older } = reading;
    for (const list of [[older], []]) {
      await openApp(page, "/?still", {
        automations: ALL as never,
        agenda: true,
        agent: { ...BEFORE(), "GET api/agent/models/choices": list },
      });
      await openOne(page, REVIEW.name);
      await openStep(page, "p-reviewer");
      await expect(model).toHaveValue("");
      await expect(model.locator("option:checked")).toHaveText("El de la cuenta");
      await expect(model.locator("option")).toHaveCount(list.length ? 7 : 1);
    }
  });

  test("AU-127 · AU-211 · «Cada cuántas decisiones», «Cuántos casos repite» and the notice's «Texto» are his to change; the draft keeps them and what the pieces pass on", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: ALL as never, agenda: true });
    await openOne(page, REVIEW.name);
    await openStep(page, "trigger");
    const every = param(page, "every").getByRole("spinbutton", { name: "Cada cuántas decisiones" });
    await every.fill("40");
    await expect
      .poll(async () => (await lastStep(page, REVIEW.id, "trigger"))?.params)
      .toEqual({ every: 40 });
    await closeStep(page);
    await openStep(page, "p-measure");
    await param(page, "mails").getByRole("spinbutton", { name: "Cuántos casos repite" }).fill("8");
    const drawn = REVIEW.steps.find((s) => s.id === "p-measure")?.params;
    await expect
      .poll(async () => (await lastStep(page, REVIEW.id, "p-measure"))?.params)
      .toEqual({ ...drawn, mails: 8 });
    await closeStep(page);
    await openOne(page, NOTICE.name);
    await openStep(page, "notify");
    const text = param(page, "text").getByRole("textbox").first();
    await text.click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" Mira el gasto.", { delay: 15 });
    await expect
      .poll(async () =>
        JSON.stringify((await lastStep(page, NOTICE.id, "notify"))?.params.text ?? null),
      )
      .toContain(".notice }} Mira el gasto.");
  });

  test("AU-127 · AU-62 · «Duplicar» on one of Boni's says how many of its steps do not work in the copy, and each says why; the copy is his: no «De: Boni», and it can be deleted", async ({
    page,
  }) => {
    const mail = { ...readMail("a_01jx8x0t2v4x6z8b0d2f4n0a04"), boni: true };
    await openApp(page, "/?still", {
      automations: [...ALL, mail] as never,
      agenda: true,
    });
    const head = page.locator(".auto-head");
    const more = () => head.getByRole("button", { name: "Más" }).click();
    for (const [a, says, pieces] of [
      [REVIEW, "4 pasos de Boni no funcionan en la copia", 4],
      [FETCH, "Un paso de Boni no funciona en la copia", 1],
      // «Llega un correo» starts any automation, so it goes on working in the copy.
      [mail, "4 pasos de Boni no funcionan en la copia", 4],
    ] as const) {
      await openOne(page, a.name);
      await expect(head.locator(".auto-head-boni")).toHaveText("De: Boni");
      await more();
      await page.getByRole("menuitem", { name: "Duplicar" }).click();
      await expect(nameBox(page)).toHaveValue(`${a.name} (copia)`);
      await expect(page.locator(".toast")).toContainText(says);
      await expect(page.locator(".auto-card.problem")).toHaveCount(pieces);
      await expect(head.locator(".auto-head-boni")).toHaveCount(0);
    }
    // Each says why, in its card and in its panel; what it held is still there to read.
    await openStep(page, "p-reader");
    await expect(panelOf(page).locator(".auto-param-lost")).toHaveText(
      "Este paso solo funciona en la automatización de Boni",
    );
    await expect(param(page, "examples").locator(".auto-example")).toHaveCount(1);
    await closeStep(page);
    await openStep(page, "trigger");
    await expect(panelOf(page).locator(".auto-param-lost")).toHaveCount(0);
    // Not the queue of Boni's «Leer correo»: the copy is his.
    expect(await said(page)).toEqual(["Tope", "150 llamadas al día · 20 por remitente"]);
    await closeStep(page);
    // Without the pieces nothing is marked.
    for (const id of ["p-rule", "p-reader", "p-decider", "p-create"]) {
      await card(page, id).click();
      await page.keyboard.press("Delete");
    }
    await expect(page.locator(".auto-card")).toHaveCount(1);
    await expect(page.locator(".auto-card.problem")).toHaveCount(0);
    // Deleted as any of his: the list keeps the one it came from.
    await more();
    await page.getByRole("menuitem", { name: "Eliminar", exact: true }).click();
    const titles = page.locator(".db-table tbody tr");
    await expect(titles.getByText(`${mail.name} (copia)`, { exact: true })).toHaveCount(0);
    await expect(titles.getByText(mail.name, { exact: true })).toHaveCount(1);
  });

  test("AU-127 · AU-62 · in English, the copy's notice and its steps say it", async ({ page }) => {
    await openApp(page, "/?still", {
      automations: [REVIEW] as never,
      agenda: true,
      language: "en",
    });
    await page
      .locator(".sidebar")
      .getByRole("button", { name: "Automations", exact: true })
      .click();
    await page
      .locator(".db-table tbody tr")
      .getByText("Review instructions", { exact: true })
      .click();
    await page.locator(".auto-head").getByRole("button", { name: "More" }).click();
    await page.getByRole("menuitem", { name: "Duplicate" }).click();
    await expect(page.locator(".toast")).toContainText("4 of Boni’s steps do not work in the copy");
    await openStep(page, "p-reviewer");
    await expect(panelOf(page).locator(".auto-param-lost")).toHaveText(
      "This step only works in Boni’s own automation",
    );
  });

  test("AU-127 · AU-211 · «Cada cuántas decisiones» outside 10 to 500 is said in its card and its panel; with the server down it stays and is saved later; Tab leaves it, Esc keeps it, Ctrl+Z undoes it, and closed right after typing it is saved", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: ALL as never, agenda: true });
    const saved = page.locator(".auto-head").getByRole("status");
    const every = param(page, "every").getByRole("spinbutton");
    const kept = async () => (await lastStep(page, REVIEW.id, "trigger"))?.params.every;
    await openOne(page, REVIEW.name);
    await openStep(page, "trigger");
    for (const n of ["9", "501"]) {
      await every.fill(n);
      await expect(param(page, "every")).toContainText("Un número entero de 10 a 500");
      await expect(card(page, "trigger")).toHaveClass(/problem/);
    }
    // The two ends are in.
    for (const n of ["10", "500"]) {
      await every.fill(n);
      await expect(param(page, "every")).not.toContainText("Un número entero de 10 a 500");
    }
    await expect.poll(kept).toBe(500);
    await expect(saved).toHaveText("Guardado");

    // Refused by the server, and with no connection.
    await serverDown(page, true);
    await every.fill("60");
    await expect(saved).toContainText("Sin guardar");
    await expect(every).toHaveValue("60");
    await serverDown(page, false);
    await every.fill("61");
    await expect.poll(kept).toBe(61);
    await expect(saved).toHaveText("Guardado");
    await fault(page, { on: `PUT api/agent/automations/${REVIEW.id}/draft` });
    await every.fill("60");
    await expect(saved).toContainText("Sin guardar");
    await expect(every).toHaveValue("60");
    await fault(page, null);
    await every.press("Tab");
    await expect(every).not.toBeFocused();
    await expect(view(page)).toBeVisible();
    await every.focus();
    await page.keyboard.press("Escape");
    await expect(every).toHaveValue("60");
    await closeStep(page);
    await saved.getByRole("button", { name: "Reintentar" }).click();
    await expect(saved).toHaveText("Guardado");
    expect(await kept()).toBe(60);
    // Undone whole, in the panel and in what is saved.
    await openStep(page, "trigger");
    await every.fill("70");
    await expect.poll(kept).toBe(70);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+z");
    await expect(every).toHaveValue("60");
    await expect.poll(kept).toBe(60);
    // Closed right after typing: it goes with the draft at once, not after the pause of typing.
    await every.fill("80");
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(await kept()).toBe(80);
  });

  test("AU-127 · AU-62 · a «Duplicar» the server refuses, or that never leaves, is said and leaves the original open; one changed in another tab is not copied until he chooses", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: ALL as never, agenda: true });
    await openOne(page, REVIEW.name);
    const duplicate = async () => {
      await page.locator(".auto-head").getByRole("button", { name: "Más" }).click();
      await page.getByRole("menuitem", { name: "Duplicar" }).click();
    };
    const on = `POST api/agent/automations/${REVIEW.id}/duplicate`;
    for (const f of [{ on, status: 500, error: "disk" }, { on }]) {
      await fault(page, f);
      await duplicate();
      await expect(page.locator(".toast")).toBeVisible();
      await expect(page.locator(".toast")).not.toContainText("no funcionan en la copia");
      await expect(nameBox(page)).toHaveValue(REVIEW.name);
      await expect(page.locator(".auto-card.problem")).toHaveCount(0);
      await page.locator(".toast").waitFor({ state: "detached" });
    }
    await fault(page, null);
    await page.evaluate(async (path) => {
      const { request } = (
        window as unknown as {
          boniDesktop: { request(m: string, p: string, b?: unknown): Promise<{ body: string }> };
        }
      ).boniDesktop;
      const { rev, automation } = JSON.parse((await request("GET", path)).body);
      await request("PUT", `${path}/draft`, { automation: { ...automation, name: "Otra" }, rev });
    }, `api/agent/automations/${REVIEW.id}`);
    await openStep(page, "trigger");
    await param(page, "every").getByRole("spinbutton").fill("33");
    const saved = page.locator(".auto-head").getByRole("status");
    await expect(saved).toContainText("Cambiada en otro sitio");
    await closeStep(page);
    await duplicate();
    await expect(page.locator(".toast")).toBeVisible();
    await expect(nameBox(page)).toHaveValue(REVIEW.name);
    await openStep(page, "trigger");
    await expect(param(page, "every").getByRole("spinbutton")).toHaveValue("33");
  });

  test.describe("on the phone, in English", () => {
    test.use({ hasTouch: true, isMobile: true });
    test("AU-127 · AU-74 · each piece's panel is there to read, whole within the screen, and nothing can be changed", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 360, height: 740 });
      // In a column with the four opened first, within the phone's canvas (as «Leer correo»'s, below).
      const order = ["p-decisions", "p-measure", "p-suggest", "p-reviewer", "trigger"];
      const column = {
        ...REVIEW,
        // As Boni's own are: unpublished, the line that says so (D-190) takes the room of the column's last one.
        published: { versions: 1 },
        places: REVIEW.places.map((p) => ({ ...p, x: 0, y: order.indexOf(p.step) * 120 })),
      };
      await openApp(page, "/?still", {
        automations: [column] as never,
        agenda: true,
        language: "en",
        agent: { ...BEFORE(), "GET api/agent/models/choices": [READING] },
      });
      await page
        .locator(".m-tabs")
        .getByRole("button", { name: /^Pages/ })
        .tap();
      await page.locator(".m-item-main", { hasText: "Automations" }).tap();
      // Boni's own are named in the app's language.
      await page.getByRole("button", { name: "Review instructions", exact: true }).tap();
      await expect(page.locator(".auto-card")).toHaveCount(REVIEW.steps.length);
      for (const [step, words] of Object.entries({
        "p-decisions": ["Nothing to change"],
        "p-measure": ["Cap", "45 calls a day", "How many cases it repeats"],
        "p-suggest": ["Cap", "1 suggestion a day"],
      })) {
        await card(page, step).tap();
        await expect(view(page)).toHaveAttribute("data-step", step);
        for (const w of words) await expect(view(page)).toContainText(w);
        const box = await view(page).locator(".auto-boni-said").first().boundingBox();
        expect(box?.x).toBeGreaterThanOrEqual(0);
        expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(360);
        if (step === "p-measure")
          await expect(param(page, "mails").getByRole("spinbutton")).toBeDisabled();
        await view(page).getByRole("button", { name: "Close" }).tap();
      }
      // Which model reviews, to read (AU-245).
      await card(page, "p-reviewer").tap();
      const model = param(page, "model").getByRole("combobox");
      await expect(model).toBeDisabled();
      await expect(model.locator("option:checked")).toHaveText(
        "The account's · claude-ejemplo-revisor",
      );
    });
  });

  test("AU-127 · AU-62 · the copy of a published one is not published: its switch and its state are its own", async ({
    page,
  }) => {
    const on = { ...REVIEW, published: { versions: 1, enabled: true } };
    await openApp(page, "/?still", { automations: [on] as never, agenda: true });
    await openOne(page, on.name);
    const toggle = page.locator('.auto-head input[data-boni-action="automations.enable"]');
    await expect(toggle).toBeChecked();
    await page.locator(".auto-head").getByRole("button", { name: "Más" }).click();
    await page.getByRole("menuitem", { name: "Duplicar" }).click();
    await expect(nameBox(page)).toHaveValue(`${on.name} (copia)`);
    await expect(page.locator(".auto-head")).toContainText("Sin publicar");
    await expect(toggle).toHaveCount(0);
  });
});

test.describe("«Leer correo»'s panels on the phone (F16 E2)", () => {
  test.use({ hasTouch: true, isMobile: true });
  for (const [step, what] of [
    ["p-rule", "«Reglas»"],
    ["p-reader", "«Indicaciones» and «Ejemplos»"],
    ["p-create", "«Crear» cells"],
  ] as const)
    test(`AU-74 · AU-249 · AU-250 · on the phone ${what} are there to read: nothing changes and no draft is saved`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 360, height: 740 });
      const id = "a_01jx8x0t2v4x6z8b0d2f4m0a05";
      const a = readMail(id, [
        { sender: "ejemplo.banco@example.org", do: "collection", collection: "libros" },
      ]);
      // In a column, the step opened first: the phone's canvas keeps a zoom it can read, so the last cards of a
      // long column sit under its tabs.
      const order = [step, ...a.places.map((p) => p.step).filter((s) => s !== step)];
      a.places = a.places.map((p) => ({ ...p, x: 0, y: order.indexOf(p.step) * 140 }));
      await openApp(page, "/?still", { automations: [a as never], agenda: true });
      await page
        .locator(".m-tabs")
        .getByRole("button", { name: /^Páginas/ })
        .tap();
      await page.locator(".m-item-main", { hasText: "Automatizaciones" }).tap();
      await page.getByText("Leer correo", { exact: true }).first().tap();
      await expect(page.locator(".auto-card")).toHaveCount(5);
      await card(page, step).tap();
      await expect(view(page)).toHaveAttribute("data-step", step);
      await expect(view(page)).toHaveClass(/\bphone\b/);
      const controls = view(page).locator(
        ".auto-param select, .auto-param input, .auto-param textarea",
      );
      expect(await controls.count()).toBeGreaterThan(0);
      for (const c of await controls.all()) await expect(c).toBeDisabled();
      await expect(view(page).getByRole("button", { name: /^(Añadir|Borrar)/ })).toHaveCount(0);
      expect(await drafts(page, id)).toEqual([]);
    });

  test("AU-220 · «Probar con…» beside «Probar» of an automation started by «Llega un correo» lists the mails by subject, filtered as one types, and tries it with the one chosen", async ({
    page,
  }) => {
    const id = "a_01jx8x0t2v4x6z8b0d2f4m0a09";
    await openApp(page, "/?still", {
      automations: [readMail(id) as never],
      agenda: true,
      mail: true,
    });
    await openCanvas(page, 5);
    const bar = page.locator(".auto-test-bar");
    await bar.getByRole("button", { name: "Probar con…" }).click();
    const list = page.getByRole("dialog", { name: "Probar con…" });
    await expect(list.getByRole("textbox", { name: "Buscar correo" })).toBeFocused();
    await page.keyboard.type("actas", { delay: 15 });
    await list.getByRole("menuitem", { name: "Actas pendientes" }).click();
    await expect(list).toBeHidden();
    await expect
      .poll(() =>
        page.evaluate(() =>
          ((window as unknown as { __autoTests?: string[] }).__autoTests ?? []).map(
            (b) => JSON.parse(b) as { trigger: string; fields: Record<string, unknown> },
          ),
        ),
      )
      .toEqual([{ trigger: "trigger", fields: { id: "m1" } }]);
  });
});

test.describe("«Leer correo»'s panels at volume (F16 E2)", () => {
  test("AU-249 · A-15 · with 500 rules, «Regla del remitente» opens at once and a letter typed in one is drawn at once", async ({
    page,
  }, info) => {
    const id = "a_01jx8x0t2v4x6z8b0d2f4m0a06";
    const rules = Array.from({ length: 500 }, (_, i) =>
      i % 3 === 0
        ? { sender: `ejemplo.${i}@example.org`, do: "collection", collection: "tareas" }
        : { sender: `ejemplo.${i}@example.com`, do: "skip" },
    );
    await openApp(page, "/?still", { automations: [readMail(id, rules) as never], agenda: true });
    await openCanvas(page, 5);
    await card(page, "p-rule").click();
    const pressed = clock();
    await page.keyboard.press("Enter");
    await page.waitForFunction(
      () =>
        document.querySelector(".auto-view")?.getAttribute("data-step") === "p-rule" &&
        document.querySelectorAll(".auto-rules-table tbody tr").length === 500,
      null,
      { polling: "raf" },
    );
    const opening = clock() - pressed;
    // No «Añadir» at the cap.
    await expect(
      param(page, "rules").getByRole("button", { name: "Añadir", exact: true }),
    ).toHaveCount(0);
    const box = page.getByRole("textbox", { name: "Remitente · Regla 250" });
    await box.click();
    await page.keyboard.press("End");
    const typed = clock();
    await page.keyboard.type("x");
    await page.waitForFunction(
      () =>
        (document.querySelector('tr[data-rule="249"] input') as HTMLInputElement | null)?.value ===
        "ejemplo.249@example.orgx",
      null,
      { polling: "raf" },
    );
    const drawn = clock() - typed;
    info.annotations.push({
      type: "A-15",
      description: `500 rules: «Regla del remitente» opened in ${opening.toFixed(0)} ms; a letter drawn in ${drawn.toFixed(0)} ms`,
    });
    console.log(info.annotations.at(-1)?.description);
    // Measured here (2026-11-19, headless Chrome, on the clock): opened in 496 ms from the key, a letter drawn in 66 ms.
    // Each rule is a memoised row, so a letter repaints its own row; the margins are for CI.
    under(opening, 1_500, "clock", "opening «Regla del remitente» with 500 rules");
    under(drawn, 300, "clock", "drawing a letter typed in one of 500 rules");
  });
});
