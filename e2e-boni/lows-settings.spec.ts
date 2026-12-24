import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  ACCURACY,
  AUDIT_ACTIONS,
  AUDIT_DETAIL,
  AUDIT_SUMMARY,
  EXTENSIONS,
  MAIL,
  MODELS,
  MODELS_LIST,
  RUNS_EXPLAINED,
  VISIBILITY,
} from "./agent-scenarios.ts";
import { inBrowser, openApp, recorded } from "./fixtures.ts";

/**
 * «Ajustes», the account and what goes with them (task 225; the numbers are the test campaign's problems): what each
 * tab says and how the keyboard goes through it, the models, the dates, the language, and the parts of the app that
 * come after its first load.
 */

const AGENT = {
  "GET api/agent/models": [MODELS],
  "GET api/agent/models/list": [MODELS_LIST],
  "GET api/agent/visibility": [VISIBILITY],
  "GET api/agent/decisions": [ACCURACY],
  "GET api/agent/extensions": [EXTENSIONS],
  "GET api/mail": [{ mail: null }],
};
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const modal = (page: Page) => page.locator(".modal");
const tab = (page: Page, name: string) => modal(page).getByRole("tab", { name, exact: true });
async function openTab(page: Page, name: string) {
  await page.locator(".topbar").waitFor();
  await page.keyboard.press("Control+,");
  await tab(page, name).click();
}
const requests = async (page: Page, start: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(start));

test("problem 443 · the arrows go through the tabs, Tab stops at the one open, and what is chosen in «Apariencia» is said", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: AGENT });
  await openTab(page, "Cuenta");
  await tab(page, "Cuenta").focus();
  await page.keyboard.press("ArrowDown");
  await expect(tab(page, "Modelos")).toBeFocused();
  await expect(tab(page, "Modelos")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(tab(page, "Escritorio")).toBeFocused();
  await page.keyboard.press("Home");
  await expect(tab(page, "Cuenta")).toBeFocused();
  // One stop of Tab: the next is in the tab itself.
  await tab(page, "Apariencia").click();
  await page.keyboard.press("Tab");
  const theme = modal(page).getByRole("group", { name: "Tema" });
  await expect(theme.getByRole("button", { name: "Oscuro" })).toBeFocused();
  await expect(theme.getByRole("button", { pressed: true })).toHaveText("Oscuro");
  await theme.getByRole("button", { name: "Claro" }).click();
  await expect(theme.getByRole("button", { pressed: true })).toHaveText("Claro");
  await expect(
    modal(page).getByRole("group", { name: "Idioma" }).getByRole("button", { pressed: true }),
  ).toHaveText("Español");
  await page.keyboard.press("Escape");
  await expect(modal(page)).toHaveCount(0);
});

test("problem 442 · each failed «Entrar» is said again, empties the password and leaves the cursor in it", async ({
  page,
}) => {
  await openApp(page, "/?still", { legacy: true });
  await page.getByRole("button", { name: "Entra con tu usuario" }).click();
  const password = modal(page).getByLabel("Contraseña");
  await modal(page).getByLabel("Usuario").fill("ejemplo");
  for (const wrong of ["no-es-la-buena", "tampoco-es-esta"]) {
    await password.fill(wrong);
    await modal(page).getByRole("button", { name: "Entrar" }).click();
    await expect(modal(page).getByRole("alert")).toHaveText("Usuario o contraseña incorrectos");
    await expect(password).toHaveValue("");
    await expect(password).toBeFocused();
  }
  await page.keyboard.type("una-contrasena-larga");
  await page.keyboard.press("Enter");
  await expect(modal(page)).toContainText("Conectado como ejemplo");
});

const area = (over: object) => ({ ...ACCURACY.areas[2], ...over });
test("problem 444 · «Decisiones» counts as the Registro does and says when «Solo» can be turned on", async ({
  page,
}) => {
  const few = area({ total: 2, asked: 2, judged: 2, right: 2, earned: false });
  await openApp(page, "/?still", {
    agent: { ...AGENT, "GET api/agent/decisions": [{ ...ACCURACY, areas: [few] }] },
  });
  await openTab(page, "Decisiones");
  const row = modal(page).locator(".setting", { hasText: "Aceptar propuestas" });
  await expect(row).toContainText("2 decisiones");
  await expect(row).not.toContainText("de 20");
  const solo = row.getByRole("checkbox", { name: "Solo · Aceptar propuestas" });
  await expect(solo).toBeDisabled();
  await expect(solo).toHaveAccessibleDescription(
    "«Solo» se activa con 20 juzgadas y un acierto del 95 %",
  );
});

test("problem 445 · the tabs open with what they hold, and what a level means is on its control", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: { ...AGENT, "GET api/mail": [MAIL] } });
  await openTab(page, "Privacidad");
  const pane = modal(page).locator(".settings-pane");
  await expect(pane.getByRole("combobox", { name: "Diario" })).toHaveAttribute("title", /\S/);
  await expect(pane.locator("p")).toHaveCount(0);
  await tab(page, "Extensiones").click();
  await expect(pane.locator(".setting").first()).toBeVisible();
  await expect(pane.locator("h3 + p")).toHaveCount(0);
  // What is under a setting is one short line.
  await tab(page, "Correo").click();
  await expect(pane.locator(".setting").first()).toBeVisible();
  await expect(pane.locator("h3 + p")).toHaveCount(0);
  const long = await pane
    .locator("p.muted, .setting-label .muted")
    .evaluateAll((els) => els.map((e) => e.textContent ?? "").filter((x) => x.length > 90));
  expect(long).toEqual([]);
});

test("problems 446 and 468 · «Cambiar el presupuesto» and «Poner tu clave» put the cursor in their field, drawn as every field; «Cancelar» gives it back", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: AGENT });
  await openTab(page, "Modelos");
  const change = modal(page).getByRole("button", { name: "Cambiar el presupuesto" });
  await change.click();
  const monthly = modal(page).getByLabel("Al mes (€)");
  await expect(monthly).toBeFocused();
  const drawn = (l: Locator) =>
    l.evaluate((el) => {
      const s = getComputedStyle(el);
      return [s.height, s.borderRadius, s.backgroundColor, s.borderColor, s.fontSize];
    });
  // The focus draws its own border: looked at without it.
  await modal(page).getByLabel("Avisar al (%)").focus();
  const budget = await drawn(monthly);
  await modal(page).getByRole("button", { name: "Cancelar" }).click();
  await expect(change).toBeFocused();
  await modal(page)
    .getByRole("button", { name: /^Claves/ })
    .click();
  const put = modal(page).locator(".models-conn", { hasText: "TypeSafe" }).getByRole("button");
  await put.click();
  const key = modal(page).getByLabel(/TypeSafe/);
  await expect(key).toBeFocused();
  await modal(page).getByRole("button", { name: "Cancelar" }).focus();
  expect(await drawn(key)).toEqual(budget);
  await tab(page, "Correo").click();
  expect(await drawn(modal(page).getByLabel("Servidor IMAP"))).toEqual(budget);
});

test("problem 469 · the first thing under each tab's title is at one height, and rows of one kind are as tall", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: AGENT });
  await openTab(page, "Cuenta");
  const at: Record<string, number> = {};
  const firsts: Record<string, number> = {};
  for (const name of ["Modelos", "Privacidad", "Decisiones", "Extensiones", "Apariencia"]) {
    await tab(page, name).click();
    const pane = modal(page).locator(".settings-pane");
    await expect(pane.getByRole("heading", { level: 3, name, exact: true })).toBeVisible();
    await expect(pane.locator(".setting, .models-item").first()).toBeVisible();
    // From the pane's own edge, all at once: it rises as it opens. «Modelos» has its title in a line with its button.
    const [middle, first] = await pane.evaluate((el) => {
      const from = el.getBoundingClientRect().top;
      const title = el.querySelector("h3") as HTMLElement;
      const box = title.getBoundingClientRect();
      const next = (title.closest(".models-head") ?? title).nextElementSibling as HTMLElement;
      return [box.top + box.height / 2 - from, next.getBoundingClientRect().top - from];
    });
    at[name] = Math.round(middle ?? 0);
    firsts[name] = Math.round(first ?? 0);
  }
  expect(new Set(Object.values(at)).size, JSON.stringify(at)).toBe(1);
  expect(new Set(Object.values(firsts)).size, JSON.stringify(firsts)).toBe(1);
  await tab(page, "Privacidad").click();
  const rows = modal(page).locator(".settings-pane .setting");
  await expect(rows).toHaveCount(VISIBILITY.types.length);
  const tall = await rows.evaluateAll((els) => els.map((e) => Math.round(e.clientHeight)));
  expect(tall.length).toBeGreaterThan(2);
  expect(new Set(tall).size, JSON.stringify(tall)).toBe(1);
  // Narrow, a model's name, its facts and its amount keep their places.
  await page.setViewportSize({ width: 800, height: 900 });
  await tab(page, "Modelos").click();
  const items = modal(page).locator(".models-item-main");
  await expect(items).toHaveCount(MODELS_LIST.models.length);
  // How far the amount is from its name's line, and where the name begins.
  const rowsAt = await items.evaluateAll((els) =>
    els.map((el) => {
      const [name, amount] = [".models-name", ".models-amount"].map((c) =>
        (el.querySelector(c) as HTMLElement).getBoundingClientRect(),
      );
      return { off: Math.abs((name?.top ?? 0) - (amount?.top ?? 99)), left: name?.left };
    }),
  );
  expect(Math.max(...rowsAt.map((r) => r.off))).toBeLessThanOrEqual(3);
  expect(new Set(rowsAt.map((r) => r.left)).size).toBe(1);
});

test.describe("on the phone", () => {
  test.use(PHONE);
  test("problems 548 and 549 · every tab of «Ajustes» is on the screen; «Usuario» asks for the address keyboard and each field has its row", async ({
    page,
  }) => {
    await openApp(page, "/?still", { agent: AGENT });
    await page.getByRole("button", { name: "Ajustes" }).first().tap();
    const tabs = modal(page).getByRole("tab");
    await expect(tabs.first()).toBeVisible();
    expect(await tabs.count()).toBeGreaterThan(6);
    for (const t of await tabs.all()) await expect(t).toBeInViewport({ ratio: 1 });
    await tab(page, "Correo").tap();
    const user = modal(page).getByLabel("Usuario");
    await expect(user).toHaveAttribute("inputmode", "email");
    await expect(user).toHaveAttribute("autocapitalize", "none");
    const fields = await modal(page)
      .locator(".server-form input")
      .evaluateAll((els) => els.map((e) => e.getBoundingClientRect()));
    const tops = fields.map((b) => Math.round(b.top));
    expect(new Set(tops).size).toBe(tops.length);
    expect(new Set(fields.map((b) => Math.round(b.width))).size).toBe(1);
  });

  test("problem 519 · «Auditoría» opens with its list, and its button says what it does", async ({
    page,
  }) => {
    await openApp(page, "/?still", { agent: AUDIT });
    await page.getByRole("button", { name: "Boni" }).tap();
    await page.locator(".m-top").getByRole("button", { name: "Conversaciones" }).tap();
    await page
      .getByRole("dialog", { name: "Conversaciones" })
      .getByRole("button", { name: "Auditoría" })
      .tap();
    await expect(page.locator(".audit p.muted")).toHaveCount(0);
    await page.getByRole("button", { name: "Comprobar registro" }).tap();
    await expect(page.locator(".audit-chain.ok")).toHaveText("Registro intacto");
  });
});

const AUDIT = {
  "GET api/data/audit/summary": [AUDIT_SUMMARY],
  "GET api/data/audit/actions": [AUDIT_ACTIONS],
  "GET api/data/audit/actions/:seq": [AUDIT_DETAIL],
  "GET api/data/audit/verify": [{ ok: true, ops: 10, actions: 9, broken: null }],
  "GET api/agent/runs": [RUNS_EXPLAINED],
};
test("problem 452 · the Registro and «Auditoría» write a moment alike: «Hoy, 21:40», or its day with the month in letters", async ({
  page,
}) => {
  const now = new Date("2026-12-22T21:50:00+01:00");
  const today = now.getTime() - 10 * 60_000;
  const before = new Date("2026-12-21T09:05:00+01:00").getTime();
  await page.clock.setFixedTime(now);
  const [run] = RUNS_EXPLAINED.runs;
  const [action] = AUDIT_ACTIONS.actions;
  await openApp(page, "/?still", {
    agent: {
      ...AUDIT,
      "GET api/agent/runs": [
        {
          ...RUNS_EXPLAINED,
          runs: [
            { ...run, id: "hoy", started: today, finished: today },
            { ...run, id: "ayer", started: before, finished: before },
          ],
        },
      ],
      "GET api/data/audit/actions": [
        {
          ...AUDIT_ACTIONS,
          actions: [
            { ...action, seq: 2, at: today, ts: today },
            { ...action, seq: 1, at: before, ts: before },
          ],
        },
      ],
    },
  });
  await page.locator(".sidebar").getByRole("button", { name: "Conversación" }).click();
  await page.locator(".chat-tools").getByRole("button", { name: "Registro" }).click();
  const log = page.locator(".log-head");
  await expect(log.nth(0)).toContainText("Hoy, 21:40");
  await expect(log.nth(1)).toContainText("21 dic, 09:05");
  await page
    .locator(".sidebar")
    .getByRole("button", { name: /^Conversación/ })
    .click();
  await page.locator(".chat-tools").getByRole("button", { name: "Auditoría" }).click();
  const rows = page.locator(".audit-tr:not(.audit-th)");
  await expect(rows.nth(0)).toContainText("Hoy, 21:40");
  await expect(rows.nth(1)).toContainText("21 dic, 09:05");
});

const OWN = MODELS_LIST.models.filter((m) => !m.server);
const [FLASH, GLM] = OWN as [(typeof OWN)[number], (typeof OWN)[number]];
const WITHOUT = { ...MODELS_LIST, models: MODELS_LIST.models.filter((m) => m !== FLASH) };
async function removeFirst(page: Page) {
  const items = modal(page).locator(".models-items .models-item");
  await items.first().locator(".models-item-main").click();
  await modal(page).getByRole("button", { name: "Quitar", exact: true }).click();
  await expect(items).toHaveCount(WITHOUT.models.length);
  await expect(page.locator(".toast")).toContainText("Modelo quitado");
  // One of his is left: there is nowhere to move it.
  await expect(modal(page).locator(".models-move")).toHaveCount(0);
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  return items;
}
test("problem 351 · one model has no «Mover», and «Quitar» offers «Deshacer», which brings it back with its tags and its place", async ({
  page,
}) => {
  // As the server answers each step: at the end and with no tag, with its tag, in its place.
  const last = [GLM, { ...FLASH, tags: [] }, ...MODELS_LIST.models.slice(2)];
  const tagged = [GLM, ...MODELS_LIST.models.filter((m) => m !== GLM)];
  await openApp(page, "/?still", {
    agent: {
      ...AGENT,
      "POST api/agent/models/list/remove": [WITHOUT],
      "POST api/agent/models/list": [{ ...MODELS_LIST, models: last }],
      "PUT api/agent/models/tagged": [{ ...MODELS_LIST, models: tagged }],
      "PUT api/agent/models/order": [MODELS_LIST],
    },
  });
  await openTab(page, "Modelos");
  await expect(modal(page).locator(".models-move")).toHaveCount(2);
  const items = await removeFirst(page);
  await expect(items.locator(".models-name")).toHaveText([
    "deepseek-v4.1-flash",
    "glm-5.2",
    "Claude Opus 5.5",
    "Claude Haiku 4.5",
  ]);
  await expect(items.first().locator(".models-tag")).toHaveText("Barato");
  await expect(modal(page).locator(".models-move")).toHaveCount(2);
  expect((await requests(page, "POST api/agent/models/list")).at(-1)).toContain(
    `"model":"${FLASH.model}"`,
  );
});

test("problem 351 · «Deshacer» refused by the server says so and leaves the list as the server has it", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      ...AGENT,
      "GET api/agent/models/list": [MODELS_LIST, WITHOUT],
      "POST api/agent/models/list/remove": [WITHOUT],
      "POST api/agent/models/list": [{ __status: 500, error: "boom" }],
    },
  });
  await openTab(page, "Modelos");
  const items = await removeFirst(page);
  await expect(page.locator(".toast")).toHaveText(/\S/);
  await expect(page.locator(".toast")).not.toContainText("Modelo quitado");
  await expect(items).toHaveCount(WITHOUT.models.length);
});

test("problem 525 · in English a block of the page is born with its English name", async ({
  page,
}) => {
  await openApp(page, "/?still", { language: "en", pages: [] });
  await page.locator(".welcome").getByRole("button", { name: "New page" }).click();
  await page.keyboard.type("Accounts", { delay: 10 });
  await page.keyboard.press("Enter");
  await page.keyboard.type("/num", { delay: 10 });
  await page.locator(".slash-menu").getByText("Number", { exact: true }).click();
  await expect
    .poll(async () => (await requests(page, "PUT api/pages/")).at(-1) ?? "")
    .toMatch(/"type":"number"/);
  const sent = (await requests(page, "PUT api/pages/")).at(-1) ?? "";
  expect(sent).toContain('"title":"Number"');
  expect(sent).not.toContain("Cifra");
});

test("problem 539 · «javascript:…» is not an address: said, and nothing written; Esc leaves the words as they were", async ({
  page,
}) => {
  const note = {
    id: "p",
    title: "Enlaces",
    spec: { version: 1 as const, blocks: [{ id: "b", type: "text", text: "Mira esto" }] },
  };
  await openApp(page, "/?still", { pages: [note] });
  // In the tree: «Recientes» may have it too by now.
  await page
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name: "Enlaces", exact: true })
    .click();
  await page.locator(".doc-blocks .blk-input").first().click();
  await page.keyboard.press("Home");
  for (let i = 0; i < 4; i++) await page.keyboard.press("Shift+ArrowRight");
  const bar = page.getByRole("toolbar", { name: "Formato" });
  await expect(bar).toBeVisible();
  await page.keyboard.press("Control+k");
  const field = bar.getByRole("textbox", { name: "Dirección del enlace" });
  for (const bad of ["javascript:alert(1)", "file:///etc/hosts", "data:text/html,x"]) {
    await field.fill(bad);
    await field.press("Enter");
    await expect(bar.getByRole("alert")).toHaveText("No es una dirección");
  }
  await page.keyboard.press("Escape");
  await expect(page.locator(".doc-blocks .blk-input").first()).toHaveText("Mira esto");
  expect(await requests(page, "PUT api/pages/")).toEqual([]);
});

test("problem 524 · another tab of the browser follows the language and the theme chosen in this one", async ({
  page,
}) => {
  const other = await page.context().newPage();
  for (const p of [page, other]) {
    await inBrowser(p);
    await openApp(p, "/?still", { agent: AGENT });
    await expect(p.locator(".sidebar").getByRole("button", { name: "Ajustes" })).toBeVisible();
  }
  await openTab(page, "Apariencia");
  await modal(page).getByRole("button", { name: "English" }).click();
  await modal(page).getByRole("button", { name: "Light" }).click();
  await expect(other.locator(".sidebar").getByRole("button", { name: "Settings" })).toBeVisible();
  await expect(other.locator("html")).toHaveAttribute("data-theme", "light");
});

test("problem 410 · the editors and the diagrams come after the first load; one that cannot be read is said, and «Reintentar» opens it", async ({
  page,
}) => {
  let refuse = true;
  await page.route(/\/assets\/workshop-[^/]*\.js$/, (r) => (refuse ? r.abort() : r.continue()));
  await openApp(page, "/?still");
  const open = page.locator(".sidebar").getByRole("button", { name: "Automatizaciones" });
  await open.click();
  const again = page.locator(".load-failed").getByRole("button", { name: "Reintentar" });
  await expect(again).toBeVisible();
  // The rest of the app goes on.
  await page.locator(".sidebar").getByRole("button", { name: "Libros", exact: true }).click();
  await expect(page.locator(".db-table tbody tr").first()).toBeVisible();
  await open.click();
  refuse = false;
  await again.click();
  await expect(page.getByRole("heading", { name: "Automatizaciones", level: 1 })).toBeVisible();
});
