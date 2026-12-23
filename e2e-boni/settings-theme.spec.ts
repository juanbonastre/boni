// Ajustes and the themes (task 221): the boxes of «Modelos» and a model's page on the same edges, an evaluation that
// failed, «Correo»'s form, the server's address in a browser, the first paint, and what is chosen apart from the focus.
import { expect, type Locator, type Page, test } from "@playwright/test";
import { GLM_ID, MODELS, MODELS_LIST } from "./agent-scenarios.ts";
import { grown, openApp, recorded } from "./fixtures.ts";

const LISTED = (list: unknown = MODELS_LIST) => ({
  "GET api/agent/models": [MODELS],
  "GET api/agent/models/list": [list],
});
async function openSettings(page: Page, tab: string) {
  await page.locator(".topbar").waitFor();
  await page.keyboard.press("Control+,");
  await page.locator(".modal").getByRole("tab", { name: tab }).click();
  // The window and its tab rise some px as they come in, and the boxes below are read one by one.
  await grown(page.locator(".modal"));
  await grown(page.locator(".settings-pane"));
}
const box = async (l: Locator) => {
  const b = await l.boundingBox();
  if (!b) throw new Error("not on the screen");
  return b;
};
/** Where the first text inside begins, from the box's left edge. */
const inset = (l: Locator) =>
  l.evaluate((el) => {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n = walk.nextNode();
    while (n && !n.textContent?.trim()) n = walk.nextNode();
    const range = document.createRange();
    range.selectNodeContents(n as Node);
    return Math.round(range.getBoundingClientRect().left - el.getBoundingClientRect().left);
  });

test("«Modelos»: every box one margin and one gap, the budget's text in its middle, «Añadir modelo» beside the title, «Gasto» once", async ({
  page,
}) => {
  for (const width of [1440, 800]) {
    await page.setViewportSize({ width, height: 1000 });
    await openApp(page, "/?still", { agent: LISTED() });
    await openSettings(page, "Modelos");
    const tab = page.locator(".models-settings");
    const boxes = tab.locator(
      ".models-account, .models-items, .kpi, .models-spend, .models-card:not(.models-spend)",
    );
    await expect(boxes).toHaveCount(5);
    const all = await boxes.all();
    expect(await Promise.all(all.map(inset))).toEqual([15, 15, 15, 15, 15]);
    // A row that moves (its handle is in the margin) and the server's, which does not.
    const rows = await tab.locator(".models-item").all();
    expect(await Promise.all(rows.map(inset))).toEqual([14, 14, 14, 14]);
    const at = await Promise.all(all.map(box));
    expect(
      at.slice(1).map((b, i) => Math.round(b.y - ((at[i]?.y ?? 0) + (at[i]?.height ?? 0)))),
    ).toEqual([18, 18, 18, 18]);
    const [line, spend] = [await box(tab.locator(".models-spend .models-line")), at[3]];
    const middle = (b?: { y: number; height: number }) => (b ? b.y + b.height / 2 : 0);
    expect(Math.abs(middle(line) - middle(spend))).toBeLessThanOrEqual(1);
    const [title, add] = [
      await box(tab.getByRole("heading", { name: "Modelos" })),
      await box(tab.getByRole("button", { name: "Añadir modelo" })),
    ];
    expect(Math.abs(middle(title) - middle(add))).toBeLessThanOrEqual(1);
    await expect(tab.getByText("Gasto", { exact: true })).toHaveCount(1);
    // Open, the budget's fields begin where its line did.
    await tab.getByRole("button", { name: "Cambiar el presupuesto" }).click();
    expect(await inset(tab.locator(".models-spend"))).toBe(15);
  }
});

test("a model's page and «Añadir modelo» keep the tab's edges, with one way back and no empty title", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: LISTED() });
  await openSettings(page, "Modelos");
  const edges = async (l: Locator) => {
    const b = await box(l);
    return [Math.round(b.x), Math.round(b.x + b.width)];
  };
  const tab = await edges(page.locator(".models-settings"));
  const panel = page.locator(".models-panel");
  // The server's model, with no tags of its own and none to put.
  await page.locator(".models-item-main").nth(2).click();
  await expect(panel.locator("h3").first()).toHaveText("Claude Opus 5.5");
  expect(await edges(panel)).toEqual(tab);
  for (const part of await panel.locator(".models-panel-body > *").all())
    expect(await edges(part)).toEqual(tab);
  await expect(panel.getByText("Etiquetas")).toHaveCount(0);
  await expect(page.locator(".modal").getByRole("button", { name: "Cerrar" })).toHaveCount(1);
  await panel.getByRole("button", { name: "Volver" }).click();
  await page.getByRole("button", { name: "Añadir modelo" }).click();
  expect(await edges(panel)).toEqual(tab);
  await expect(page.locator(".modal").getByRole("button", { name: "Cerrar" })).toHaveCount(1);
  await panel.getByRole("button", { name: "Volver" }).click();
  await expect(panel).toHaveCount(0);
});

test("an evaluation that could not connect is said as failed, and one refused says why under its button", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1000, height: 560 });
  const failed = {
    ...MODELS_LIST,
    models: MODELS_LIST.models.map((m, i) => (i < 2 ? { ...m, failed: "network" } : m)),
  };
  await openApp(page, "/?still", {
    agent: {
      ...LISTED(failed),
      "POST api/agent/models/list/evaluate": [{ __status: 409, error: "no-key" }],
    },
  });
  await openSettings(page, "Modelos");
  const marks = page.locator(".models-item .models-mark");
  await expect(marks.nth(0)).toHaveText("22 de 24 · La última falló");
  await expect(marks.nth(1)).toHaveText("Fallida");
  await page.locator(".models-item-main").nth(1).click();
  const evaluation = page.getByRole("region", { name: "Evaluación" });
  await expect(evaluation).toContainText("Proveedor: ");
  await evaluation.getByRole("button", { name: "Evaluar" }).click();
  const why = evaluation.getByRole("alert");
  await expect(why).toHaveText("Falta la clave de OpenRouter en Claves.");
  await expect(why).toBeInViewport();
  expect((await recorded(page)).requests).toContain(
    `POST api/agent/models/list/evaluate {"id":"${GLM_ID}"}`,
  );
});

test("«Correo» starts empty, with invented examples, and keeps what was typed until it connects or is cancelled", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "GET api/mail": [{ mail: null }],
      "PUT api/mail": [{ __status: 400, error: "network" }],
    },
  });
  await openSettings(page, "Correo");
  const form = page.locator(".server-form");
  const host = form.getByLabel("Servidor IMAP");
  await expect(host).toHaveValue("");
  await expect(host).toHaveAttribute("placeholder", "imap.example.com");
  await expect(form).not.toContainText(/google/i);
  // Its box, as those of «Modelos» (130).
  expect(await inset(form)).toBe(15);
  await host.fill("imap.ejemplo.example.com");
  await form.getByLabel("Usuario").fill("ejemplo@example.com");
  await form.getByLabel("Contraseña de aplicación").fill("clave-inventada");
  await form.getByRole("button", { name: "Conectar" }).click();
  await expect(form.locator(".form-error")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".modal")).toHaveCount(0);
  await openSettings(page, "Correo");
  await expect(host).toHaveValue("imap.ejemplo.example.com");
  await expect(form.getByLabel("Usuario")).toHaveValue("ejemplo@example.com");
  await expect(form.getByLabel("Contraseña de aplicación")).toHaveValue("clave-inventada");
  // In memory only: nothing of it is kept on the device.
  const kept = await page.evaluate(() =>
    JSON.stringify([{ ...localStorage }, { ...sessionStorage }]),
  );
  expect(kept).not.toContain("clave-inventada");
  await form.getByRole("button", { name: "Cancelar" }).click();
  await expect(host).toHaveValue("");
  await expect(form.getByLabel("Contraseña de aplicación")).toHaveValue("");
});

test("in a browser the server's address is not asked for: it is the page's own", async ({
  page,
}) => {
  await page.route("**/api/**", (r) => r.fulfill({ status: 404, json: { error: "not-found" } }));
  await page.goto("/?still");
  await page.getByRole("button", { name: "Entrar" }).click();
  const modal = page.locator(".modal");
  await expect(modal.getByLabel("Usuario")).toBeVisible();
  await expect(modal.getByLabel("Dirección del servidor")).toHaveCount(0);
  await modal.getByLabel("Usuario").fill("ejemplo");
  await modal.getByLabel("Contraseña").fill("una-contrasena-larga");
  await expect(modal.getByRole("button", { name: "Entrar" })).toBeEnabled();
});

for (const [theme, colorScheme, background] of [
  ["light", "dark", "rgb(255, 255, 255)"],
  ["system", "light", "rgb(255, 255, 255)"],
  ["dark", "light", "rgb(22, 23, 26)"],
] as const)
  test(`the first thing painted is already the theme «${theme}» (the system's is ${colorScheme})`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await page.addInitScript((t) => localStorage.setItem("boni:theme", t), theme);
    // The app's own code never arrives: what is on the screen is what is painted before it runs.
    await page.route("**/assets/*.js", () => undefined);
    await page.goto("/?still", { waitUntil: "commit" });
    await expect(page.locator("body")).toHaveCSS("background-color", background);
  });

test("a chart's colour: the picker and the chart use the theme's tone, and what is kept is the same", async ({
  page,
}) => {
  await openApp(page, "/?still");
  const card = page.locator(".doc-charts .chart-card", { hasText: "Gasto por mes" }).first();
  const amber = page.getByRole("radio", { name: "Ámbar" });
  const dot = card.locator(".card-dot");
  await card.hover();
  await card.getByRole("button", { name: "Más" }).click();
  await page.getByRole("menuitem", { name: /^Editar…/ }).click();
  await amber.click();
  for (const [theme, tone] of [
    ["dark", "rgb(251, 191, 36)"],
    ["light", "rgb(178, 106, 0)"],
  ]) {
    await page.evaluate((t) => {
      document.documentElement.dataset.theme = t;
    }, theme);
    for (const painted of [amber, dot]) await expect(painted).toHaveCSS("background-color", tone);
  }
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect
    .poll(async () => (await recorded(page)).requests.filter((r) => r.includes("#fbbf24")).length)
    .toBeGreaterThan(0);
});

test("what is chosen is a tint and the keyboard's focus a frame, also when both are on one control", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await openSettings(page, "Apariencia");
  const group = page.locator(".segmented").first();
  const [chosen, other] = [
    group.getByRole("button", { name: "Oscuro" }),
    group.getByRole("button", { name: "Claro" }),
  ];
  const look = (l: Locator) =>
    l.evaluate((e) => {
      const c = getComputedStyle(e);
      return {
        tint: c.backgroundColor !== "rgba(0, 0, 0, 0)",
        frame: c.outlineStyle !== "none",
        ring: c.boxShadow !== "none",
        colour: c.outlineColor,
      };
    });
  await page.locator(".modal").getByRole("tab", { name: "Apariencia" }).press("Tab");
  while (!(await chosen.evaluate((e) => e === document.activeElement || !!e.closest(":focus"))))
    await page.keyboard.press("Tab");
  const both = await look(chosen);
  expect(both).toMatchObject({ tint: true, frame: true, ring: false });
  // The frame is the text's colour, never the accent's.
  expect(both.colour).toBe("rgb(233, 234, 237)");
  await page.keyboard.press("Tab");
  expect(await look(chosen)).toMatchObject({ tint: true, frame: false, ring: false });
  expect(await look(other)).toMatchObject({ tint: false, frame: true, ring: false });
});
