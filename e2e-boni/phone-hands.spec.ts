import { mkdirSync } from "node:fs";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { answered, CHAT_CHOICE_ASK, MODELS, MODELS_LIST } from "./agent-scenarios.ts";
import { TESTED, withRuns } from "./automation-data.ts";
import { BEFORE } from "./automations-agent-kit.ts";
import { type FakePage, openApp, recorded } from "./fixtures.ts";

/**
 * Boni in the hand (task 273; docs/design-guide.md, «El móvil»): what a finger presses is 48 px, nothing that has to be
 * read is cut, and with the keyboard up, or the phone on its side, what is being written and its buttons are in sight.
 */
const SHOTS = "e2e-boni/screenshots";
mkdirSync(SHOTS, { recursive: true });
const TALL = { width: 390, height: 800 };
/** What the keyboard leaves of it. */
const TYPING = { width: 390, height: 480 };
test.use({ viewport: TALL, hasTouch: true, isMobile: true });

const tab = (page: Page, name: string) =>
  page
    .locator(".m-tabs")
    .getByRole("button", { name: new RegExp(`^${name}`) })
    .tap();
const rect = (l: Locator) =>
  l.evaluate((e) => {
    const r = e.getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, height: r.height };
  });
/** The controls lower than a finger needs, by their markup. */
const small = (controls: Locator) =>
  controls.evaluateAll((els) =>
    els
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.height > 0 && r.height < 47.5;
      })
      .map((e) => `${e.getBoundingClientRect().height} ${e.outerHTML.slice(0, 110)}`),
  );

const AUTOMATION = { ...TESTED, published: { versions: 1 } };
async function openAutomation(page: Page, automation: unknown = AUTOMATION) {
  await openApp(page, "/?still", { automations: [automation as never], agent: BEFORE() });
  await tab(page, "Páginas");
  await page.locator(".m-item-main", { hasText: "Automatizaciones" }).tap();
  const name = page.locator(".db-title-open", { hasText: TESTED.name }).first();
  await expect(name).toBeVisible();
  expect(await small(name)).toEqual([]);
  await name.tap();
  await expect(page.locator(".auto-head .auto-name")).toHaveText(TESTED.name);
}

test("«Probar» asks an automation's fields in a sheet that stays over the keyboard", async ({
  page,
}) => {
  await openAutomation(page);
  await page.locator(".auto-test-go").tap();
  const box = page.getByRole("dialog", { name: "Probar" });
  await box.getByLabel("Mínimo").tap();
  await page.setViewportSize(TYPING);
  await box.getByLabel("Mínimo").pressSequentially("250", { delay: 30 });
  const go = box.getByRole("button", { name: "Probar", exact: true });
  await expect(box.getByLabel("Mínimo")).toBeInViewport({ ratio: 1 });
  await expect(go).toBeInViewport({ ratio: 1 });
  expect(await small(go)).toEqual([]);
  await page.screenshot({ path: `${SHOTS}/phone-test-fields.png` });
  await go.tap();
  await expect(box).toHaveCount(0);
  await expect
    .poll(async () => (await recorded(page)).requests.filter((r) => r.includes("/test ")).join())
    .toContain("250");
});

test("«Ejecutar» has its buttons at the foot, with the keyboard and without it", async ({
  page,
}) => {
  await openAutomation(page);
  expect(await small(page.locator(".auto-run-phone"))).toEqual([]);
  // At the end of the name's line, which is read whole; the switch and the tabs share the next one.
  const run = await rect(page.locator(".auto-run-phone"));
  const name = page.locator(".auto-head .auto-name");
  expect(run.top).toBeLessThan((await rect(name)).bottom);
  expect(await name.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  expect(run.bottom).toBeLessThanOrEqual((await rect(page.locator(".auto-switch"))).bottom);
  // Its switch is drawn 26 px high and takes the finger 48 px tall.
  const reach = await page.locator(".auto-switch .switch").evaluate((e) => {
    const r = e.getBoundingClientRect();
    const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
    return [-23, 23].every((d) => document.elementFromPoint(x, y + d) === e);
  });
  expect(reach).toBe(true);
  await page.locator(".auto-run-phone").tap();
  const box = page.locator(".auto-modal");
  const go = box.getByRole("button", { name: "Ejecutar", exact: true });
  await expect(go).toBeVisible();
  const under = async () => {
    const [b, r] = [await rect(go), await rect(box)];
    return r.bottom - b.bottom;
  };
  expect(await under()).toBeLessThanOrEqual(24);
  await box.getByLabel("Mínimo").tap();
  await page.setViewportSize(TYPING);
  await expect(go).toBeInViewport({ ratio: 1 });
  expect(await under()).toBeLessThanOrEqual(24);
});

test("a run's buttons and a step's tabs are for a finger", async ({ page }) => {
  await openAutomation(page, withRuns(Date.now()));
  await page.locator(".auto-head").getByRole("tab", { name: "Ejecuciones" }).tap();
  await page.locator(".auto-runs-item").nth(2).tap();
  const buttons = page.locator(".auto-run-bar button");
  await expect(buttons.first()).toBeVisible();
  expect(await small(buttons)).toEqual([]);
  await page.locator(".auto-head").getByRole("tab", { name: "Editor" }).tap();
  // The canvas opens on its middle: this step may be a finger away.
  await page.locator('.auto-card[data-step="s_01jbuscar"]').dispatchEvent("click");
  const tabs = page.locator(".auto-view .auto-tab");
  await expect(tabs.first()).toBeVisible();
  expect(await small(tabs)).toEqual([]);
});

const LONG = "Marcar como hechas todas las tareas atrasadas de esta semana";
const button = (id: string, label: string) => ({
  id,
  type: "action",
  label,
  does: "flow",
  flow: "resumen-del-mes-3fa9c1",
  inputs: {},
});
const PAGES: FakePage[] = [
  {
    id: "p_a",
    title: "Mi día",
    spec: {
      version: 1,
      blocks: [
        { id: "b_t", type: "text", text: "Una página con botones." },
        button("b_1", "Apuntar una lectura"),
        button("b_2", LONG),
        button("b_3", "Fallar"),
      ],
    },
  },
];
const PRESSED = {
  run: "run-b1",
  status: "done",
  replies: [],
  pending: null,
  proposals: [],
  notices: [],
  error: null,
};

test("two quick taps on an automation's canvas do not move it", async ({ page }) => {
  await openAutomation(page);
  const drawn = page.locator(".react-flow__viewport");
  // The canvas fits itself once its cards are measured.
  await expect(drawn).toHaveAttribute("style", /scale\(0\.8\)/);
  const before = await drawn.getAttribute("style");
  // A place of the canvas with nothing on it.
  const at = await page.locator(".auto-flow").evaluate((flow) => {
    const r = flow.getBoundingClientRect();
    for (let y = r.top + 20; y < r.bottom - 20; y += 10)
      for (let x = r.left + 20; x < r.right - 20; x += 10)
        if (document.elementFromPoint(x, y)?.classList.contains("react-flow__pane"))
          return { x, y };
    return null;
  });
  if (!at) throw new Error("no empty place on the canvas");
  await page.touchscreen.tap(at.x, at.y);
  await page.touchscreen.tap(at.x, at.y);
  // Longer than the canvas takes to zoom (250 ms).
  await page.waitForTimeout(400);
  expect(await drawn.getAttribute("style")).toBe(before);
});

test("a page's buttons are read whole, and one just pressed leaves nothing over the one before it", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    pages: PAGES,
    agent: { "POST api/agent/press": [PRESSED] },
  });
  await tab(page, "Páginas");
  await page.locator(".m-item-main", { hasText: "Mi día" }).tap();
  const long = page.getByRole("button", { name: LONG });
  await expect(long).toBeVisible();
  // «Añadir icono» and its empty line are the computer's.
  await expect(page.locator(".doc-add-icon")).toBeHidden();
  const label = long.locator(".decide-label");
  expect(await label.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  const [words, whole] = [await rect(label), await rect(long)];
  expect(words.right).toBeLessThanOrEqual(whole.right);
  expect(words.bottom).toBeLessThanOrEqual(whole.bottom);
  expect(whole.right).toBeLessThanOrEqual(TALL.width);

  // Pressed, it keeps what a pointer over it would show: its handle came up over the button before.
  await long.tap();
  await expect
    .poll(async () => (await recorded(page)).requests.join())
    .toContain("POST api/agent/press");
  // The whole of each button is its own: nothing invisible takes the finger at its corners.
  const taken = await page.locator(".doc-actions .btn").evaluateAll((els) =>
    els.flatMap((e) => {
      const r = e.getBoundingClientRect();
      const at = [
        [r.left + 8, r.top + 8],
        [r.left + 8, r.bottom - 8],
        [r.right - 8, r.bottom - 8],
      ] as const;
      return at
        .map(([x, y]) => document.elementFromPoint(x, y))
        .filter((hit) => !hit || !e.contains(hit))
        .map((hit) => `${e.textContent}: ${hit?.outerHTML.slice(0, 80)}`);
    }),
  );
  expect(taken).toEqual([]);
  // Held down, a button still opens its menu.
  await long.dispatchEvent("contextmenu", { bubbles: true });
  await expect(page.getByRole("menuitem", { name: /Eliminar|Borrar/ }).first()).toBeVisible();
});

test("the options of a question are read whole", async ({ page }) => {
  const option = "La primera de las opciones, con un nombre que en una línea no cabe en el móvil";
  const asked = JSON.parse(JSON.stringify(CHAT_CHOICE_ASK).replaceAll("Octubre", () => option));
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/turn": [asked],
      "POST api/agent/answer": [answered("r-chat-1", "¿Qué mes miro?", null as never, "choice")],
    },
  });
  await tab(page, "Boni");
  const box = page.getByRole("textbox", { name: "Escribe a Boni…" });
  await box.fill("¿cuánto llevo?");
  await box.press("Enter");
  const pill = page.locator(".ask-options .pill").first();
  await expect(pill).toHaveText(option);
  const cut = await pill.evaluate((e) =>
    [e, ...e.querySelectorAll("*")]
      .filter((x) => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).display !== "inline")
      .map((x) => x.className),
  );
  expect(cut).toEqual([]);
  expect((await rect(pill)).height).toBeGreaterThan(48);
  expect((await rect(pill)).right).toBeLessThanOrEqual(TALL.width);
  await page.screenshot({ path: `${SHOTS}/phone-question-long.png` });
});

test("in the expense form, a list opened with the keyboard up is seen", async ({ page }) => {
  await openApp(page, "/?still");
  await page.locator(".m-fab").tap();
  await page.locator(".m-bottom-sheet .m-capture").tap();
  const form = page.locator(".m-sheet");
  const category = form.locator(".field", { hasText: "Categor" }).locator("input");
  await category.tap();
  // The keyboard comes after the focus.
  await page.setViewportSize(TYPING);
  const options = form.getByRole("option");
  await expect(options.first()).toBeVisible();
  await expect(category).toBeInViewport({ ratio: 1 });
  await expect(options.first()).toBeInViewport({ ratio: 1 });
  const list = await rect(form.getByRole("listbox"));
  expect(list.bottom).toBeLessThanOrEqual(TYPING.height);

  // On its side, with the keyboard, a field is still seen: its buttons go down with the rest.
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 800, height: 170 });
  await form.getByLabel("Importe").tap();
  await page.keyboard.type("12,5", { delay: 30 });
  await expect(form.getByLabel("Importe")).toHaveValue("12,5");
  await expect(form.getByLabel("Importe")).toBeInViewport({ ratio: 1 });
  const amount = await rect(form.getByLabel("Importe"));
  expect(
    await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName, [
      amount.left + 20,
      amount.bottom - 6,
    ] as const),
  ).toBe("INPUT");
});

test("a row that slides shows its actions' colours only while it slides", async ({ page }) => {
  await openApp(page, "/?still");
  await tab(page, "Páginas");
  await page.locator(".m-item-main", { hasText: "Libros" }).tap();
  const actions = page.locator(".m-swipe-actions").first();
  await expect(actions).toBeAttached();
  await expect(actions).toHaveCSS("visibility", "hidden");
});

test("a page reaches the tab bar, and «Auditoría» has the phone's margins", async ({ page }) => {
  const blocks = Array.from({ length: 40 }, (_, i) => ({
    id: `b_${i}`,
    type: "text",
    text: `Línea ${i + 1} de una página larga.`,
  }));
  await openApp(page, "/?still", {
    pages: [{ id: "p_l", title: "Larga", spec: { version: 1, blocks } }],
    agent: { "GET api/agent/audit": [{ actions: [], next: null }] },
  });
  await tab(page, "Páginas");
  await page.locator(".m-item-main", { hasText: "Larga" }).tap();
  const content = page.locator(".m-row > .content");
  await expect(content).toBeVisible();
  const bar = await rect(page.locator(".m-tabs"));
  await expect.poll(async () => (await rect(content)).bottom).toBeGreaterThanOrEqual(bar.top - 1);
  await tab(page, "Boni");
  await page.locator(".m-top").getByRole("button", { name: "Conversaciones" }).tap();
  await page
    .getByRole("dialog", { name: "Conversaciones" })
    .getByRole("button", { name: "Auditoría" })
    .tap();
  const filters = page.locator(".audit-filters");
  await expect(filters).toBeVisible();
  expect((await rect(filters)).left).toBeLessThanOrEqual(17);
});

test("the settings' tabs are for a finger", async ({ page }) => {
  await openApp(page, "/?still");
  await page.locator(".m-large button").first().tap();
  const tabs = page.locator(".settings-nav button");
  await expect(tabs.first()).toBeVisible();
  expect(await small(tabs)).toEqual([]);
});

test("a collection's view and its filter open as sheets, a rule's parts read whole", async ({
  page,
}) => {
  const view = { layout: "table", filter: [{ field: "f_titulo", op: "contains", value: "ray" }] };
  await openApp(page, "/?still", {
    pages: [
      {
        id: "lecturas",
        title: "Lecturas",
        spec: { version: 1, blocks: [{ id: "db1", type: "database", source: "t_libro", view }] },
      },
    ],
  });
  await tab(page, "Páginas");
  await page.locator(".m-item-main", { hasText: "Lecturas" }).tap();
  /** At the foot of the screen, as wide as it, with its close button. */
  const asSheet = async (box: Locator) => {
    await expect
      .poll(async () => {
        const r = await rect(box);
        return [r.left, r.right, Math.round(r.bottom)];
      })
      .toEqual([0, TALL.width, TALL.height]);
    await expect(box.getByRole("button", { name: "Cerrar" })).toBeVisible();
  };
  await page.getByRole("button", { name: "Ajustes de la vista" }).tap();
  const settings = page.getByRole("dialog", { name: "Ajustes de la vista" });
  await asSheet(settings);
  // What a row opens stays in the sheet.
  await settings.getByRole("menuitem", { name: /^Diseño/ }).tap();
  await expect(settings.getByText("Tablero")).toBeVisible();
  await asSheet(settings);
  await settings.getByRole("button", { name: "Cerrar" }).tap();
  await expect(settings).toHaveCount(0);

  await page.locator(".db-bar .db-chip.on").tap();
  const filter = page.locator(".pop-box.as-sheet");
  await asSheet(filter);
  const parts = filter.locator(".db-filter-row :is(select, input)");
  expect(await parts.count()).toBeGreaterThan(2);
  expect(
    await parts.evaluateAll((els) =>
      els.map((e) => e.getBoundingClientRect().width).filter((w) => w < 110),
    ),
  ).toEqual([]);
  expect(await small(parts)).toEqual([]);
  // The value, the longest, shares its line only with the button that removes the rule.
  const value = await rect(filter.locator(".db-filter-row .input").last());
  expect(value.right - value.left).toBeGreaterThan(TALL.width * 0.7);
  // The keyboard leaves the text being written in sight.
  const words = filter.locator(
    '.db-filter-row input[type="text"], .db-filter-row input:not([type])',
  );
  await words.first().tap();
  await page.setViewportSize(TYPING);
  await expect.poll(async () => (await rect(words.first())).bottom).toBeLessThan(TYPING.height);
});

test("the models' names are read whole in Ajustes", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openApp(page, "/?still", {
    agent: {
      ...BEFORE(),
      "GET api/agent/models": [MODELS],
      "GET api/agent/models/list": [MODELS_LIST],
    },
  });
  await page
    .getByRole("button", { name: /^Ajustes$/ })
    .first()
    .tap();
  await page.locator(".modal").getByRole("tab", { name: "Modelos" }).tap();
  const names = page.locator(".models-account-value, .models-name");
  await expect(names.first()).toBeVisible();
  expect(
    await names.evaluateAll((els) =>
      els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent),
    ),
  ).toEqual([]);
});
