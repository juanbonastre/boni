import { clock, under } from "@boni/pace";
import { expect, type Page, test } from "@playwright/test";
import { MAP, MODELS } from "./agent-scenarios.ts";
import { arrow, LEER_CORREO, readMail, step, TESTED } from "./automation-data.ts";
import { elsewhere, type FakeRun, fault, openApp, openInTree } from "./fixtures.ts";

/**
 * What came from before, in the app (docs/automatizaciones.md §5.10 to §5.13, phase F16): the flows converted to
 * automations as the person sees them, Boni's own with their pieces in the canvas, the chat of a page, a proposal
 * from the assistant, and the old editor gone (AU-127, AU-137, AU-140, AU-152, AU-221, AU-225, AU-229).
 *
 * P1 makes the screens of the conversion real: the band «Convertidas en automatizaciones» and «⋯ → Conversión»,
 * the app's one notice, «Convertida» in «Versiones», Boni's «De: Boni» and «Volver al de Boni», on a shared device and
 * at phone size. They run over the mocked server of fixtures.ts with ids shaped like the user's and a name that would
 * be HTML if it were painted as such. There is no way back to the flow (AU-152).
 */

/** A value that looks like HTML, Markdown and a link: a model wrote it, so it is read letter by letter (A-01). */
const LOOKS_LIKE_MARKUP =
  '<img src=x onerror="window.__pwned=1"> **negrita** [enlace](https://ejemplo.example.com/x)';
/**
 * An automation a model proposed, as the server's `automationProposalView` draws it (automations/assistant.ts): its
 * name, its steps in words and «Lo que podrá hacer», every «Sí» already lowered to «Preguntar».
 */
const AUTO_PROPOSAL = {
  id: "p_01jx8x0t2v4x6z8b0d2f4h6kpr",
  tool: "automations.create",
  view: null,
  sources: [],
  created: Date.now() - 10 * 60_000,
  run: "run-ejemplo",
  card: null,
  automation: {
    name: TESTED.name,
    changes: null,
    steps: [
      { id: "s_inicio", type: "manual", name: "Disparado por el usuario" },
      { id: "s_01jbuscar", type: "collection", name: LOOKS_LIKE_MARKUP },
      { id: "s_01jeliminar", type: "collection", name: "Eliminar filas en Libros" },
    ],
    abilities: [
      { collection: "libros", action: "read", steps: ["s_01jbuscar"] },
      { collection: "libros", action: "remove", how: "asks", steps: ["s_01jeliminar"] },
    ],
    stale: false,
  },
};

/** What the server answers before anything is done: «Modelos» and the map (agent-scenarios.ts). */
const BEFORE = () => ({
  "GET api/agent/models": [MODELS],
  "GET api/agent/map": [MAP],
});

const DAY = 86_400_000;
/** When the conversion ran: ten days ago. */
const CONVERTED_AT = Date.now() - 10 * DAY;
/** A run of an automation at `at`, ended as `state`. */
const ranAt = (id: string, at: number, state = "done"): FakeRun => ({
  id,
  at,
  state,
  version: 2,
  startedBy: "schedule",
  ms: 800,
  line: { writes: [], asked: [], outside: false },
});

/**
 * «Revisar pendientes», converted from a flow with two versions (each «Convertida»), on: three runs since, one of
 * them failed, and one before the conversion that does not count; two versions of before were not converted.
 */
const CONVERTED = {
  ...TESTED,
  published: { versions: 2 },
  conversion: {
    state: "converted" as const,
    at: CONVERTED_AT,
    changes: ["automationLimits", "asksNow"],
    skipped: 2,
    flows: { 1: 3, 2: 4 },
  },
  runs: [
    ranAt("r_01jx8x0t2v4x6z8b0d2f4h6a01", CONVERTED_AT + DAY),
    ranAt("r_01jx8x0t2v4x6z8b0d2f4h6a02", CONVERTED_AT + 2 * DAY, "failed"),
    ranAt("r_01jx8x0t2v4x6z8b0d2f4h6a03", CONVERTED_AT + 3 * DAY),
    ranAt("r_01jx8x0t2v4x6z8b0d2f4h6a04", CONVERTED_AT - DAY, "failed"),
  ],
};
/** A converted one that does the same, with no run since; its name read as plain text. */
const SAME = {
  ...TESTED,
  id: "a_01jx8x0t2v4x6z8b0d2f4h6c02",
  name: "Resumen <b>semanal</b>",
  published: { versions: 1 },
  conversion: { state: "converted" as const, at: CONVERTED_AT, changes: [], flows: { 1: 1 } },
};
/** One of Boni's, converted: version 1 is Boni's, version 2 the owner's, which runs. */
const BONI = {
  ...TESTED,
  id: "a_01jx8x0t2v4x6z8b0d2f4h6b03",
  name: "Aviso de prueba",
  boni: true,
  published: {
    versions: 2,
    by: { 1: "preset" as const, 2: "user" as const },
    docs: { 1: { steps: TESTED.steps.slice(0, 2), arrows: TESTED.arrows.slice(0, 1) } },
  },
  conversion: { state: "converted" as const, at: CONVERTED_AT, changes: ["automationLimits"] },
};

/** A value as the server labels what a model wrote. */
const said = (value: unknown) => ({
  t: "v",
  value,
  integrity: "model",
  sensitivity: "personal",
});
/** The chat of a page as its automation: its message, its «Agente» and its answer, with the run a message left. */
const CHAT = {
  id: "chat-gastos-3fa9c1",
  name: "Chat · Gastos",
  updated: 1761990000000,
  published: { versions: 1 },
  conversion: { state: "converted" as const, at: CONVERTED_AT, changes: [], flows: { 1: 1 } },
  steps: [
    step("s_01jmensaje", "Mensaje de chat", "boni.chat", {
      page: "p_gastos",
      welcome: "Pregúntame por tus gastos.",
      buttons: [],
    }),
    step("s_01jagente", "Agente", "agent", { instructions: "Contesta sobre los gastos." }),
    step("s_01jresponder", "Responder", "reply", { text: "Lo que dijo" }),
  ],
  arrows: [arrow("s_01jmensaje", "s_01jagente"), arrow("s_01jagente", "s_01jresponder")],
  runs: [
    {
      id: "r_01jx8x0t2v4x6z8b0d2f4h6ch1",
      at: Date.now() - 60_000,
      state: "done",
      version: 1,
      startedBy: "user",
      ms: 900,
      line: { writes: [], asked: [], outside: false, reply: LOOKS_LIKE_MARKUP },
      reply: { step: "s_01jresponder", text: LOOKS_LIKE_MARKUP },
      steps: {
        s_01jmensaje: { state: "done", in: {}, out: { main: 1 }, ms: 1 },
        s_01jagente: { state: "done", in: { main: 1 }, out: { main: 1 }, ms: 800 },
        s_01jresponder: { state: "done", in: { main: 1 }, out: { main: 1 }, ms: 1 },
      },
    },
  ],
};
/** What the page's block reads of it (`GET api/agent/chats/:id`): an automation now, changed in its editor. */
const CHAT_VIEW = {
  flow: CHAT.id,
  version: 1,
  name: CHAT.name,
  page: "p_gastos",
  welcome: "Pregúntame por tus gastos.",
  buttons: [],
  instructions: "Contesta sobre los gastos.",
  actions: ["entities.query"],
  defaults: { instructions: "", actions: ["entities.query"] },
  enabled: true,
  automation: true,
};

const head = (page: Page) => page.locator(".auto-head");
const band = (page: Page) => page.getByRole("region", { name: "Convertidas en automatizaciones" });
const toast = (page: Page) => page.locator(".toast");
const toggle = (page: Page) => head(page).locator('input[data-boni-action="automations.enable"]');
const nameBox = (page: Page) => page.getByRole("textbox", { name: "Nombre de la automatización" });
const recorded = (page: Page, key: string) =>
  page.evaluate((k) => ((window as unknown as Record<string, string[]>)[k] ?? []).slice(), key);
/** The bodies the app sent to `start` («METHOD path »), in order. */
const sent = (page: Page, start: string) =>
  page.evaluate(
    (st) =>
      ((window as unknown as { __bodies?: string[] }).__bodies ?? [])
        .filter((b) => b.startsWith(st))
        .map((b) => JSON.parse(b.slice(st.length)) as Record<string, unknown>),
    start,
  );
async function openList(page: Page) {
  await page
    .locator(".sidebar")
    .getByRole("button", { name: "Automatizaciones", exact: true })
    .click();
  await expect(page.locator(".flows-head h1")).toBeVisible();
}
async function openCanvas(page: Page, name: string) {
  await openList(page);
  await page.locator(".db-table tbody tr").getByText(name, { exact: true }).click();
  await expect(nameBox(page)).toHaveValue(name);
}
const menuItems = async (page: Page) => {
  await head(page).getByRole("button", { name: "Más" }).click();
  const items = await page.locator(".pop-box .menu-item").allTextContents();
  await page.keyboard.press("Escape");
  return items;
};
async function more(page: Page, item: string) {
  await head(page).getByRole("button", { name: "Más" }).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}
const listMore = (page: Page) => page.locator(".flows-head").getByRole("button", { name: "Más" });

test.describe("what came from before, as automations (F16)", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test("AU-225 · the first time «Automatizaciones» opens after the conversion, a band lists the converted ones, each with «Lo que cambia» or «Hace lo mismo» and its runs since; it stays until closed, and none shows «Formato anterior»", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: [CONVERTED, SAME, BONI], agent: BEFORE() });
    await openList(page);
    await expect(band(page)).toBeVisible();
    // By name, each one's name as plain text, never HTML.
    const items = band(page).locator(".auto-conv-item");
    await expect(items.locator(".auto-conv-name")).toHaveText([
      "Aviso de prueba",
      "Resumen <b>semanal</b>",
      "Revisar pendientes",
    ]);
    await expect(band(page).locator("b")).toHaveCount(0);
    // Since the conversion: three runs, one failed (the one before it does not count); none for one that did not run.
    await expect(items.nth(2).locator(".auto-conv-runs")).toHaveText(
      "3 ejecuciones desde la conversión · 1 falló",
    );
    await expect(items.nth(1).locator(".auto-conv-runs")).toHaveText(
      "Sin ejecuciones desde la conversión",
    );
    // «Hace lo mismo», or «Lo que cambia» folded with its lines.
    await expect(items.nth(1).locator(".auto-conv-same")).toHaveText("Hace lo mismo");
    const changes = items.nth(2).locator(".auto-conv-changes");
    await expect(changes.locator("summary")).toHaveText("Lo que cambia");
    await changes.locator("summary").click();
    await expect(changes.locator("li")).toHaveText([
      "Sus límites son los de una automatización",
      "Antes escribía sin preguntar cuando la iniciabas tú; ahora pregunta",
    ]);
    await expect(band(page).locator(".auto-conv-skipped")).toHaveText(
      "2 versiones de antes no se pudieron convertir",
    );
    await expect(page.getByText("Formato anterior")).toHaveCount(0);
    // It stays: away and back, it is there.
    await page.locator(".db-table tbody tr").getByText(SAME.name, { exact: true }).click();
    await expect(nameBox(page)).toHaveValue(SAME.name);
    await head(page).getByRole("button", { name: "Volver a Automatizaciones" }).click();
    await expect(band(page)).toBeVisible();
    // A name opens its automation.
    await band(page).getByRole("button", { name: CONVERTED.name }).click();
    await expect(nameBox(page)).toHaveValue(CONVERTED.name);
    await head(page).getByRole("button", { name: "Volver a Automatizaciones" }).click();
    // «Cerrar»: for the account; the list goes to «⋯ → Conversión».
    await band(page).getByRole("button", { name: "Cerrar" }).click();
    await expect(band(page)).toHaveCount(0);
    expect(await recorded(page, "__autoConversion")).toEqual(["close"]);
    await page.locator(".db-table tbody tr").getByText(SAME.name, { exact: true }).click();
    await head(page).getByRole("button", { name: "Volver a Automatizaciones" }).click();
    await expect(page.locator(".flows-head h1")).toBeVisible();
    await expect(band(page)).toHaveCount(0);
    await listMore(page).click();
    await page.getByRole("menuitem", { name: "Conversión", exact: true }).click();
    const screen = page.getByRole("dialog", { name: "Convertidas en automatizaciones" });
    await expect(screen.locator(".auto-conv-name")).toHaveText([
      "Aviso de prueba",
      "Resumen <b>semanal</b>",
      "Revisar pendientes",
    ]);
    await expect(screen.locator(".auto-conv-skipped")).toHaveText(
      "2 versiones de antes no se pudieron convertir",
    );
  });

  test("AU-225 · the app's one notice of the conversion leads to the band, once per device", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: [CONVERTED, SAME], agent: BEFORE() });
    await expect(toast(page)).toContainText("Convertidas en automatizaciones");
    await toast(page).getByRole("button", { name: "Ver" }).click();
    await expect(band(page)).toBeVisible();
    // Given once: the app opened again, on another screen (a reload comes back to the one it was on), says nothing.
    await page.locator(".sidebar").getByRole("button", { name: "Conversación" }).click();
    await page.reload();
    await expect(page.locator(".sidebar")).toBeVisible();
    // The notice is not asked again: the list is not read until «Automatizaciones» opens.
    await page.waitForTimeout(1000);
    await expect(toast(page)).toHaveCount(0);
    expect(await recorded(page, "__automations")).not.toContain("GET conversion");
  });

  test("AU-225 · a converted automation opens in the canvas with its steps, «Versiones» marks the converted ones, and there is no way back to the flow", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: [CONVERTED], agent: BEFORE() });
    await openCanvas(page, CONVERTED.name);
    await expect(page.locator(".auto-card")).toHaveCount(TESTED.steps.length);
    // «Versiones»: each one from a version of the flow says «Convertida».
    await more(page, "Versiones");
    await expect(page.locator(".auto-vers-item .auto-vers-converted")).toHaveText([
      "Convertida",
      "Convertida",
    ]);
    await expect(page.locator(".auto-run-line")).toContainText("Convertida");
    await page.getByRole("button", { name: "Volver al editor" }).click();
    // On, as any other: nothing goes back to the flow.
    await expect(toggle(page)).toBeChecked();
    expect((await menuItems(page)).join(" ")).not.toMatch(/formato anterior|convertir/i);
  });

  test("AU-225 · on a shared device closing the band is refused with nothing changed", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      automations: [CONVERTED],
      agent: BEFORE(),
      sharedDevice: true,
    });
    await openList(page);
    await band(page).getByRole("button", { name: "Cerrar" }).click();
    await expect(toast(page)).toContainText("Solo desde un dispositivo personal.");
    await expect(band(page)).toBeVisible();
  });

  test("AU-225 · P1 A-15 · with 200 converted automations and a year of runs, the band is drawn at once from one read", async ({
    page,
  }) => {
    const many = Array.from({ length: 200 }, (_, i) => ({
      ...TESTED,
      id: `a_01jx8x0t2v4x6z8b0d2f4${String(i).padStart(5, "0")}`,
      name: `Automatización ${String(i).padStart(3, "0")}`,
      published: { versions: 1 },
      conversion: { state: "converted" as const, at: CONVERTED_AT, changes: ["automationLimits"] },
      ...(i === 0 ? { manyRuns: 8_760 } : {}),
    }));
    await openApp(page, "/?still", { automations: many, agent: BEFORE() });
    const pressed = clock();
    await openList(page);
    await expect(band(page).locator(".auto-conv-item")).toHaveCount(200);
    under(clock() - pressed, 2000, "clock", "the band with 200, from the sidebar");
    // Asked once by the notice and once by the list: never again while it is open.
    const asked = () =>
      recorded(page, "__automations").then((r) => r.filter((x) => x === "GET conversion").length);
    const before = await asked();
    expect(before).toBeLessThanOrEqual(2);
    await page.waitForTimeout(2500);
    expect(await asked()).toBe(before);
  });

  test("AU-127 · a piece of Boni opens its panel with only what it lets change, and the add panel does not offer it in another automation", async ({
    page,
  }) => {
    // «Leer correo» as the server sends it: Boni's (`boni`), its pieces as steps of their own types.
    const mail = {
      ...readMail("a_01jx8x0t2v4x6z8b0d2f4h6b05"),
      name: "Leer el correo de prueba",
      boni: true,
    };
    await openApp(page, "/?still", {
      automations: [mail as never, CONVERTED],
      agenda: true,
      agent: BEFORE(),
    });
    await openCanvas(page, mail.name);
    await expect(head(page).locator(".auto-head-boni")).toHaveText("De: Boni");
    await expect(page.locator(".auto-card")).toHaveCount(mail.steps.length);
    const view = page.locator(".auto-view");
    const shown = () =>
      view
        .locator(".auto-view-look > .auto-param")
        .evaluateAll((els) => els.map((e) => e.getAttribute("data-param")));
    const open = async (step: string) => {
      if (await view.count()) {
        await page.keyboard.press("Escape");
        await expect(view).toHaveCount(0);
      }
      await page.locator(`.auto-card[data-step="${step}"]`).dblclick();
      await expect(view).toHaveAttribute("data-step", step);
    };
    // «Llega un correo» lets nothing change: its cap is said, with nothing to type or choose.
    await open("trigger");
    expect(await shown()).toEqual(["cap"]);
    await expect(view.locator(".auto-view-look").locator("input, select, textarea")).toHaveCount(0);
    // The «Decisora»: its collections and its model, nothing of a generic step's.
    await open("p-decider");
    expect(await shown()).toEqual(["collections", "model"]);
    // The «Lectora»: what it looks for, his text, its model and his examples.
    await open("p-reader");
    expect(await shown()).toEqual(["modules", "instructions", "model", "examples"]);
    // In another automation the add panel has no «Boni» and finds none of its pieces.
    await openCanvas(page, CONVERTED.name);
    await page.locator(".auto-add-top").click();
    const panel = page.locator(".auto-panel");
    await expect(panel.locator("h3")).toHaveText([
      "Leer o escribir en una colección",
      "Transformar filas",
      "Decidir el camino",
      "Usar IA",
      "Preguntar o avisar",
      // Once the server has said that it has them (F17).
      "Actuar en una página",
    ]);
    const find = panel.getByRole("textbox", { name: "Buscar un paso" });
    for (const piece of ["Llega un correo", "Regla del remitente", "Lectora", "Decisora"]) {
      await find.fill("");
      await find.pressSequentially(piece, { delay: 25 });
      await expect(panel).toContainText(`Nada con «${piece}»`);
      await expect(panel.locator(".auto-start-row")).toHaveCount(0);
    }
  });

  test("AU-221 · Boni's automations say «De: Boni» in the list, can be turned off and not deleted, and «Volver al de Boni» brings Boni's version back", async ({
    page,
  }) => {
    await openApp(page, "/?still", { automations: [BONI, CONVERTED], agent: BEFORE() });
    await openList(page);
    // «De» is «Boni» on Boni's and «Tú» on his, cell by cell.
    const cells = (name: string) =>
      page.locator(".db-table tbody tr", { hasText: name }).locator("td").allTextContents();
    await expect.poll(() => cells(BONI.name)).toContain("Boni");
    expect(await cells(CONVERTED.name)).toContain("Tú");
    expect(await cells(CONVERTED.name)).not.toContain("Boni");
    await page.locator(".db-table tbody tr").getByText(BONI.name, { exact: true }).click();
    await expect(nameBox(page)).toHaveValue(BONI.name);
    await expect(head(page).locator(".auto-head-boni")).toHaveText("De: Boni");
    // Turned off and on by its switch; never deleted.
    await toggle(page).click();
    await expect(toggle(page)).not.toBeChecked();
    await toggle(page).click();
    await expect(toggle(page)).toBeChecked();
    const items = await menuItems(page);
    expect(items).not.toContain("Eliminar");
    expect(items).toContain("Volver al de Boni");
    // «Volver al de Boni» is «Volver a esta» on Boni's last: «Publicar» about version 1, then a new version.
    await more(page, "Volver al de Boni");
    await expect(page.locator(".auto-modal")).toBeVisible();
    expect(await recorded(page, "__autoPublishView")).toEqual(["version=1"]);
    await page.locator(".auto-modal").getByRole("button", { name: "Publicar versión 3" }).click();
    await expect(page.locator(".auto-modal")).toHaveCount(0);
    expect(await sent(page, `POST api/agent/automations/${BONI.id}/publish `)).toEqual([
      { version: 1 },
    ]);
    // Boni's runs again: nothing to go back to.
    await expect
      .poll(async () => (await menuItems(page)).includes("Volver al de Boni"))
      .toBe(false);
    // One of the owner's has «Eliminar» and no «Volver al de Boni».
    await head(page).getByRole("button", { name: "Volver a Automatizaciones" }).click();
    await page.locator(".db-table tbody tr").getByText(CONVERTED.name, { exact: true }).click();
    await expect(nameBox(page)).toHaveValue(CONVERTED.name);
    await expect(head(page).locator(".auto-head-boni")).toHaveCount(0);
    const mine = await menuItems(page);
    expect(mine).toContain("Eliminar");
    expect(mine).not.toContain("Volver al de Boni");
  });

  test("AU-137 · the «Chat» block of a page opens its automation, and a message in that chat gets its answer as plain text and a run in «Ejecuciones»", async ({
    page,
  }) => {
    const words = "¿Cuánto llevo gastado?";
    const conversation = { id: "k_chat", title: "", model: "", last: Date.now(), flow: CHAT.id };
    await openApp(page, "/?still", {
      pages: [
        {
          id: "p_gastos",
          title: "Gastos",
          spec: { version: 1, blocks: [{ id: "b_chat", type: "chat", flow: CHAT.id }] },
        },
      ],
      automations: [CHAT],
      agent: {
        ...BEFORE(),
        "GET api/agent/chats/:id": [{ chat: CHAT_VIEW }],
        "POST api/agent/conversations": [{ conversation }],
        "GET api/agent/conversations": [{ conversations: [conversation] }],
        "POST api/agent/turn": [
          {
            run: "run-chat-1",
            status: "done",
            replies: [{ component: "text", data: { template: said(LOOKS_LIKE_MARKUP) } }],
            pending: null,
            proposals: [],
            notices: [],
            error: null,
          },
        ],
      },
    });
    // Its message goes to the chat's automation, and the answer is read letter by letter (A-01).
    const chat = page.locator(".pchat");
    await expect(chat.locator(".pchat-welcome")).toHaveText("Pregúntame por tus gastos.");
    await chat.getByRole("textbox").fill(words);
    await chat.getByRole("button", { name: "Enviar" }).click();
    await expect
      .poll(async () => sent(page, "POST api/agent/conversations "))
      .toEqual([expect.objectContaining({ flow: CHAT.id })]);
    const win = page.getByRole("dialog", { name: "Boni" });
    await expect(win).toContainText(LOOKS_LIKE_MARKUP);
    await expect(win.locator("img[src='x']")).toHaveCount(0);
    expect(await page.evaluate(() => "__pwned" in window)).toBe(false);
    expect((await sent(page, "POST api/agent/turn "))[0]).toMatchObject({
      conversation: "k_chat",
      text: words,
    });
    await page.keyboard.press("Escape");

    // The block's panel changes nothing of an automation: it opens it, on its three steps.
    const block = page.locator('.blk[data-block="b_chat"]');
    await block.hover();
    await block.getByRole("button", { name: /^Mover o modificar/ }).click();
    await page.getByRole("menuitem", { name: "Modificar…" }).click();
    const settings = page.locator(".side-panel .pchat-settings");
    await expect(settings.getByRole("textbox")).toHaveCount(0);
    await settings.getByRole("button", { name: "Abrir la automatización" }).click();
    await expect(nameBox(page)).toHaveValue(CHAT.name);
    await expect(page.locator(".auto-card")).toHaveCount(3);
    await expect(page.locator('.auto-card[data-step="s_01jmensaje"]')).toContainText(
      "Mensaje de chat",
    );
    // The message's run, with what it answered, as plain text too.
    await head(page).getByRole("tab", { name: "Ejecuciones" }).click();
    await page.locator(".auto-runs-item").first().click();
    await expect(page.locator(".auto-run-bar")).toContainText("Completada");
    await expect(page.locator(".auto-run-bar")).toContainText(LOOKS_LIKE_MARKUP);
    await expect(page.locator(".auto-page img[src='x'], .auto-run-bar img[src='x']")).toHaveCount(
      0,
    );
    expect(await page.evaluate(() => "__pwned" in window)).toBe(false);
  });
  test("AU-140 · the assistant's proposal of an automation is a card with «Lo que podrá hacer»; accepting it opens a draft in the canvas, not published", async ({
    page,
  }) => {
    // The server made the draft (never published) when it was accepted: the canvas finds it by its id.
    await openApp(page, "/?still", {
      automations: [TESTED],
      agent: {
        "GET api/agent/models": [MODELS],
        "GET api/agent/map": [MAP],
        "GET api/agent/proposals": [{ proposals: [AUTO_PROPOSAL] }],
        "POST api/agent/proposals/:id/accept": [{ automation: TESTED.id }],
      },
    });
    await page
      .locator(".topbar")
      .getByRole("button", { name: /^Bandeja/ })
      .click();
    const card = page.locator(".automation-proposal");
    await expect(card).toBeVisible();
    await expect(card.locator(".inbox-kind")).toContainText("Automatización propuesta");
    await expect(card.getByRole("heading", { level: 3 })).toHaveText(TESTED.name);
    // Its steps in words, what a model named them read as plain text.
    const steps = card.getByRole("list", { name: "Pasos" }).locator("li");
    await expect(steps).toHaveCount(3);
    await expect(steps.nth(0)).toContainText("Disparado por el usuario");
    await expect(steps.nth(1)).toContainText(LOOKS_LIKE_MARKUP);
    await expect(card.locator("img")).toHaveCount(0);
    await expect(card.locator("a")).toHaveCount(0);
    expect(await page.evaluate(() => (window as { __pwned?: number }).__pwned)).toBeUndefined();
    // «Lo que podrá hacer», as «Publicar» says it.
    await expect(card.getByRole("heading", { name: "Lo que podrá hacer" })).toBeVisible();
    const can = card.locator(".auto-proposal-can li");
    await expect(can).toHaveText(["Lee Libros", "Elimina filas en Libros · pregunta"]);
    await expect(card.getByRole("button", { name: "Rechazar" })).toBeVisible();

    // «Abrir borrador»: the canvas opens the draft, never published and with no switch to turn it on.
    await card.getByRole("button", { name: "Abrir borrador" }).click();
    await expect(toast(page)).toContainText("Borrador abierto, sin publicar");
    await expect(page.locator(".auto-head .auto-published")).toHaveText("Sin publicar");
    await expect(page.getByRole("textbox", { name: "Nombre de la automatización" })).toHaveValue(
      TESTED.name,
    );
    await expect(
      page.locator('.auto-head input[data-boni-action="automations.enable"]'),
    ).toHaveCount(0);
    await expect(page.locator(".automation-proposal")).toHaveCount(0);
    // D-190: from the notice, the editor being open already, the screen that says what it will be able to do.
    await toast(page).getByRole("button", { name: "Publicar" }).click();
    const publish = page.locator(".auto-modal");
    await expect(publish.getByRole("heading", { name: "Lo que podrá hacer" })).toBeVisible();
    expect(await recorded(page, "__autoPublish")).toEqual([]);
    await publish.getByRole("button", { name: "Publicar versión 1" }).click();
    await expect(page.locator(".auto-head .auto-published")).toHaveText("Versión 1");
  });
  for (const late of [false, true])
    test(`D-190 · AU-140 · a change accepted in the Bandeja over its own open editor: ${late ? "«Publicar» pressed before the new draft is here opens on it too" : "the editor shows the new draft, and «Publicar» of the notice opens on it"}`, async ({
      page,
    }) => {
      const changed = { ...AUTO_PROPOSAL.automation, changes: { name: TESTED.name } };
      await openApp(page, "/?still", {
        automations: [{ ...TESTED, published: { versions: 1 } }],
        agent: {
          ...BEFORE(),
          "GET api/agent/proposals": [{ proposals: [{ ...AUTO_PROPOSAL, automation: changed }] }],
          "POST api/agent/proposals/:id/accept": [{ automation: TESTED.id }],
        },
      });
      await openList(page);
      await page.locator(".db-table tbody tr").getByText(TESTED.name, { exact: true }).click();
      const state = page.locator(".auto-head .auto-published");
      await expect(state).toHaveText("Versión 1");
      // The draft the server makes as it accepts: the editor still has the one of before.
      const path = `api/agent/automations/${TESTED.id}`;
      const now = (await elsewhere(page, "GET", path)).body;
      const automation = { ...now.automation, name: "Revisar pendientes de hoy" };
      await elsewhere(page, "PUT", `${path}/draft`, { automation, rev: now.rev });
      await page
        .locator(".topbar")
        .getByRole("button", { name: /^Bandeja/ })
        .click();
      if (late) await fault(page, { on: `GET ${path}`, status: 500 });
      await page
        .locator(".automation-proposal")
        .getByRole("button", { name: "Abrir borrador" })
        .click();
      if (late) {
        await expect(toast(page)).toContainText("Borrador abierto, sin publicar");
        await expect(nameBox(page)).toHaveValue(TESTED.name);
        await fault(page, null);
      } else {
        await expect(state).toHaveText("Con cambios");
        await expect(nameBox(page)).toHaveValue("Revisar pendientes de hoy");
      }
      await toast(page).getByRole("button", { name: "Publicar" }).click();
      await expect(page.locator(".auto-modal")).toContainText("Será la versión 2.");
      await expect(nameBox(page)).toHaveValue("Revisar pendientes de hoy");
    });
  test("AU-152 · no flow of the old format is left: the list and the map open the new canvas, a page's button made before still starts the same one, and the old editor's route is asked for nothing", async ({
    page,
  }) => {
    // What was a flow keeps its id as an automation: a page's button made before still names it.
    const mine = {
      ...TESTED,
      id: "revisar-pendientes",
      // Opened to pages by the server, as a page's button names it (convertedButtons.ts).
      steps: TESTED.steps.map((s) =>
        s.type === "manual" ? { ...s, params: { fields: [], startFrom: ["page"] } } : s,
      ),
      published: { versions: 2 },
      conversion: CONVERTED.conversion,
    };
    await openApp(page, "/?still", {
      automations: [LEER_CORREO, mine],
      agent: BEFORE(),
      pages: [
        {
          id: "p_gastos",
          title: "Gastos",
          spec: {
            version: 1,
            blocks: [{ id: "b_ir", type: "action", label: "Revisar", does: "flow", flow: mine.id }],
          },
        },
      ],
    });
    const former = async () =>
      expect(page.locator("body")).not.toContainText(/formato anterior|flujo/i);
    // The list.
    await openList(page);
    await expect(page.locator(".db-table tbody tr")).toHaveCount(2);
    await former();
    await page.locator(".db-table tbody tr").getByText(mine.name, { exact: true }).click();
    await expect(page.locator(".auto-card")).toHaveCount(mine.steps.length);
    await former();
    await page.getByRole("button", { name: "Volver a Automatizaciones" }).click();
    // The map.
    await page.getByRole("tab", { name: "Mapa" }).click();
    await page.locator(".mp-stage .mp-card.automation", { hasText: "Leer correo" }).click();
    await former();
    await page.locator(".mp-panel").getByRole("button", { name: "Abrir", exact: true }).click();
    await expect(page.locator(".auto-card")).toHaveCount(LEER_CORREO.steps.length);
    await expect(nameBox(page)).toHaveValue("Leer correo");
    // A page's button: pressed it starts it, and its panel names it.
    await openInTree(page, "Gastos");
    const button = page.locator('.blk[data-block="b_ir"]');
    await button.getByRole("button", { name: "Revisar", exact: true }).click();
    await expect.poll(() => recorded(page, "__pressed")).toHaveLength(1);
    await button.hover();
    await button.getByRole("button", { name: /^Mover o modificar/ }).click();
    await page.getByRole("menuitem", { name: "Modificar…" }).click();
    await expect(
      page.locator(".side-panel").getByRole("combobox", { name: "Automatización" }),
    ).toHaveValue(mine.id);
    await former();
    expect(
      (await recorded(page, "__requests")).filter((r) => r.includes("api/agent/flows")),
    ).toEqual([]);
  });
});

test.describe("what came from before, on a phone (F16)", () => {
  test.use({ hasTouch: true, isMobile: true });

  test("AU-229 · at phone size a converted automation is seen, run and switched, the notice shows, and nothing offers to edit", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await openApp(page, "/?still", { automations: [CONVERTED, SAME], agent: BEFORE() });
    // The notice, and «Ver» opens the list with the band.
    await expect(toast(page)).toContainText("Convertidas en automatizaciones");
    await toast(page).getByRole("button", { name: "Ver" }).tap();
    await expect(band(page)).toBeVisible();
    // A converted one: looked at, run and switched; no «Publicar», no «⋯», the name not a field.
    await page.getByText(CONVERTED.name, { exact: true }).last().tap();
    await expect(head(page).locator(".auto-name")).toHaveText(CONVERTED.name);
    await expect(nameBox(page)).toHaveCount(0);
    await expect(head(page).getByRole("button", { name: "Publicar", exact: true })).toHaveCount(0);
    await expect(head(page).getByRole("button", { name: "Más" })).toHaveCount(0);
    await expect(head(page).locator(".auto-run-phone")).toBeVisible();
    await toggle(page).tap();
    await expect(toggle(page)).not.toBeChecked();
    await toggle(page).tap();
    await expect(toggle(page)).toBeChecked();
    expect(await recorded(page, "__autoConversion")).toEqual([]);
  });
});

/** D-190's words, as each language says them on the phone. */
const SAID = {
  es: {
    inbox: /^Bandeja/,
    pages: /^Páginas/,
    list: "Automatizaciones",
    open: "Abrir borrador",
    opened: "Borrador abierto, sin publicar",
    still: "Sin publicar: sigue en marcha la versión 1",
    publish: "Publicar",
    will: "Lo que podrá hacer",
    version: "Publicar versión 2",
    done: "Publicada la versión 2",
    run: "Ejecutar",
  },
  en: {
    inbox: /^Inbox/,
    pages: /^Pages/,
    list: "Automations",
    open: "Open as a draft",
    opened: "Draft opened, not published",
    still: "Not published: version 1 is still running",
    publish: "Publish",
    will: "What it will be able to do",
    version: "Publish version 2",
    done: "Version 2 published",
    run: "Run",
  },
} as const;
test.describe("a proposed change on the phone", () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  for (const lang of ["es", "en"] as const) {
    const say = SAID[lang];
    test(`D-190 · AU-140 · opened from the Bandeja, it says that the version of before still runs, and «Publicar» is there, with what it will be able to do (${lang})`, async ({
      page,
    }) => {
      const changed = { ...AUTO_PROPOSAL.automation, changes: { name: TESTED.name } };
      await openApp(page, "/?still", {
        automations: [{ ...TESTED, published: { versions: 1, docs: { 1: { name: "Antes" } } } }],
        agent: {
          ...BEFORE(),
          "GET api/agent/proposals": [{ proposals: [{ ...AUTO_PROPOSAL, automation: changed }] }],
          "POST api/agent/proposals/:id/accept": [{ automation: TESTED.id }],
        },
        language: lang,
      });
      await page.getByRole("button", { name: say.inbox }).first().tap();
      await page
        .locator(".automation-proposal")
        .getByRole("button", { name: say.open, exact: true })
        .tap();
      await expect(toast(page)).toContainText(say.opened);
      // Its line has «Publicar», and stays: the notice has none, which would be there twice.
      await expect(toast(page).getByRole("button")).toHaveCount(0);
      const line = page.locator(".auto-not-running");
      await expect(line.locator("span")).toHaveText(say.still);
      await expect(line).toBeInViewport({ ratio: 1 });
      await expect(head(page).locator(".auto-run-phone")).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      await page.screenshot({ path: `e2e-boni/screenshots/phone-draft-opened-${lang}.png` });
      await line.getByRole("button", { name: say.publish, exact: true }).tap();
      const publish = page.locator(".auto-modal");
      await expect(publish.getByRole("heading", { name: say.will })).toBeVisible();
      // The whole screen, as the phone's others, and its buttons in sight.
      expect(await publish.evaluate((el) => el.getBoundingClientRect().width)).toBe(360);
      const go = publish.getByRole("button", { name: say.version, exact: true });
      await expect(go).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: `e2e-boni/screenshots/phone-publish-${lang}.png` });
      // Nothing was published until this.
      expect(await recorded(page, "__autoPublish")).toEqual([]);
      await go.tap();
      await expect(toast(page)).toContainText(say.done);
      expect(await recorded(page, "__autoPublish")).toHaveLength(1);
      await expect(line).toHaveCount(0);
      await expect(head(page).getByRole("button", { name: say.publish, exact: true })).toHaveCount(
        0,
      );
    });
  }
});

test.describe("a page's chat on the phone, in English (AU-137)", () => {
  test.use({ hasTouch: true, isMobile: true });
  test("AU-137 · AU-74 · its block's menu has «Modify…», whose sheet opens its automation, there to look at", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openApp(page, "/?still", {
      pages: [
        {
          id: "p_gastos",
          title: "Gastos",
          spec: { version: 1, blocks: [{ id: "b_chat", type: "chat", flow: CHAT.id }] },
        },
      ],
      automations: [CHAT],
      agent: { ...BEFORE(), "GET api/agent/chats/:id": [{ chat: CHAT_VIEW }] },
      language: "en",
    });
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Pages/ })
      .tap();
    await page.getByText("Gastos", { exact: true }).first().tap();
    const block = page.locator('.blk[data-block="b_chat"]');
    await expect(block.locator(".pchat-welcome")).toHaveText("Pregúntame por tus gastos.");
    await block.locator(".pchat-welcome").tap();
    await block.getByRole("button", { name: /^Move or/ }).tap();
    await page.getByRole("menuitem", { name: "Modify…" }).tap();
    const open = page
      .locator(".pchat-settings")
      .getByRole("button", { name: "Open the automation" });
    const box = await open.boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(390);
    await open.tap();
    await expect(page.locator(".auto-card")).toHaveCount(3);
    await expect(head(page)).toContainText(CHAT.name);
    // There to look at: no «Publish» and nothing that adds a step.
    await expect(page.getByRole("button", { name: "Publish", exact: true })).toHaveCount(0);
    await expect(page.locator(".auto-add-top, .auto-out-add")).toHaveCount(0);
  });
});
