import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { fault, openApp, recorded } from "./fixtures.ts";

/**
 * Several who write at once (docs/datos.md DT-16, DT-17): the card of two values in the Bandeja, and «Deshacer lo que
 * hizo…» of «Auditoría».
 */
const SHOTS = "e2e-boni/screenshots";
mkdirSync(SHOTS, { recursive: true });
const requests = async (page: Page, prefix: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(prefix));

const row = (arg: string, value: string, more: object = {}) => ({
  arg,
  role: "content",
  value,
  integrity: "model",
  sources: [],
  marks: [],
  ...more,
});
const LONG = `${"Una frase inventada que alguien escribió en la ficha. ".repeat(8)}Fin.`;
const CLASH = {
  id: "p-choque",
  tool: "records.take_other",
  created: 1,
  sources: [],
  run: null,
  madeBy: null,
  view: {
    tool: "records.take_other",
    title: "Poner el otro valor",
    rows: [
      row("type", "libro", { role: "type", detail: "Libros" }),
      row("id", "r1", { role: "entity", detail: "Rayuela" }),
      row("values.leido", "2026-11-03", { name: "Leído" }),
      row("values.resumen", LONG, { name: "Resumen" }),
    ],
    clash: {
      who: "automation:a1",
      name: "Repaso de lecturas",
      kept: [row("values.leido", "2026-11-05", { name: "Leído" })],
    },
  },
  card: null,
};
const PROPOSALS = { "GET api/agent/proposals": [{ proposals: [CLASH] }] };
const bandeja = async (page: Page) => {
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  return page.locator(".inbox-panel").getByRole("region", { name: /^Dos valores a la vez/ });
};

test("DT-16 · the card says who wrote at once, both values, and «Dejar lo mío» or «Poner lo suyo», which «Deshacer» takes back", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      ...PROPOSALS,
      "POST api/agent/proposals/:id/accept": [{ run: "run-1", status: "done", replies: [] }],
      "POST api/agent/proposals/:id/reject": [{}],
      "POST api/agent/proposals/:id/restore": [{}],
    },
  });
  const card = await bandeja(page);
  await expect(card).toContainText(
    "Automatización · Repaso de lecturas escribió aquí a la vez que tú. Se ha quedado lo tuyo.",
  );
  const field = card.locator(".clash-field").first();
  await expect(field).toContainText(/Leído.*Lo tuyo.*5 nov.*Lo suyo.*3 nov/s);
  // A field the person left empty says so.
  await expect(card.locator(".clash-field").nth(1)).toContainText(/Lo tuyo\s*Vacío/);
  await page.screenshot({ path: `${SHOTS}/clash-card.png` });
  await card.getByRole("button", { name: "Dejar lo mío" }).click();
  await expect(card).toHaveCount(0);
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await card.getByRole("button", { name: "Poner lo suyo" }).click();
  await expect(card).toHaveCount(0);
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(card).toBeVisible();
  expect(await requests(page, "POST api/agent/proposals/p-choque")).toEqual([
    "POST api/agent/proposals/p-choque/reject",
    "POST api/agent/proposals/p-choque/restore {}",
    "POST api/agent/proposals/p-choque/accept",
    'POST api/agent/proposals/p-choque/restore {"run":"run-1"}',
  ]);
});

const NAMES = {
  types: { t_libro: "Libros" },
  fields: { f_t: "Título" },
  titles: { r1: "Rayuela" },
};
const ACTORS = {
  actors: [
    { who: "mcp:asistente", changes: 12, records: 5, last: 1 },
    { who: "automation:a1", name: "Repaso de lecturas", changes: 1, records: 1, last: 1 },
  ],
};
const WOULD = {
  changes: 12,
  records: 5,
  kept: [
    { target: "r1", type: "t_libro", field: "f_t", by: "user:portatil" },
    {
      target: "r1",
      type: "t_libro",
      field: "$body",
      by: "automation:a1",
      name: "Repaso de lecturas",
    },
  ],
  keptAll: 2,
  names: NAMES,
  run: null,
};
const audit = {
  "GET api/data/audit/actions": [
    { actions: [], changes: [], more: false, names: { types: {}, fields: {}, titles: {} } },
  ],
  "GET api/data/audit/undo-by": [ACTORS],
};
const open = async (page: Page) => {
  await page
    .locator(".sidebar")
    .getByRole("button", { name: /^Conversación/ })
    .click();
  await page.locator(".chat-tools").getByRole("button", { name: "Auditoría" }).click();
  await page.getByRole("button", { name: "Deshacer lo que hizo…" }).click();
  return page.getByRole("dialog", { name: "Deshacer lo que hizo alguien" });
};

test("DT-17 · «Deshacer lo que hizo…»: since yesterday, who, what it would undo and what stays; done, it says it again and can be taken back", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      ...audit,
      "POST api/data/audit/undo-by": [WOULD, { ...WOULD, run: "undo-by-1" }, { undone: 12 }],
    },
  });
  const box = await open(page);
  await expect(box.getByRole("combobox", { name: "Desde" })).toHaveValue("yesterday");
  const undo = box.getByRole("button", { name: "Deshacer todo" });
  await expect(undo).toBeDisabled();
  await box
    .getByRole("combobox", { name: "Quién" })
    .selectOption({ label: "MCP · asistente · 12 cambios" });
  await expect(box).toContainText("Se deshacen 12 cambios en 5 registros.");
  await expect(box).toContainText("2 se quedan como están, porque se cambiaron después:");
  await expect(box.locator(".undo-by-kept li")).toHaveText([
    "Rayuela · Título · Tú · portatil",
    // By its name (task 335), not «Una automatización».
    "Rayuela · el texto · Automatización · Repaso de lecturas",
  ]);
  await page.screenshot({ path: `${SHOTS}/undo-by.png` });
  await undo.click();
  await expect(box).toContainText("Deshecho: 12 cambios en 5 registros.");
  await box.getByRole("button", { name: "Deshacer", exact: true }).click();
  await expect(box).toHaveCount(0);
  const sent = (await requests(page, "POST api/data/audit/undo-by")).map((r) =>
    JSON.parse(r.slice(r.indexOf("{"))),
  );
  expect(sent).toEqual([
    { by: "mcp:asistente", since: expect.any(Number), dry: true },
    { by: "mcp:asistente", since: sent[0].since, dry: false },
    { back: "undo-by-1" },
  ]);
});

test("DT-17 · too many changes, no network and nobody: each is said in the window, and Esc closes it with nothing done", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      ...audit,
      "GET api/data/audit/undo-by": [ACTORS, { actors: [] }, ACTORS],
      "POST api/data/audit/undo-by": [
        { __status: 400, error: "too-many", max: 2000 },
        WOULD,
        { __status: 409, error: "cannot-undo" },
      ],
    },
  });
  const box = await open(page);
  const who = box.getByRole("combobox", { name: "Quién" });
  await who.selectOption("mcp:asistente");
  await expect(box.getByRole("alert")).toHaveText(
    "Son más de 2000 cambios. Elige un momento más reciente.",
  );
  await expect(box.getByRole("button", { name: "Deshacer todo" })).toBeDisabled();
  await box.getByRole("combobox", { name: "Desde" }).selectOption("hour");
  await expect(who).toBeDisabled();
  await expect(who).toContainText("Nadie ha cambiado nada desde entonces");
  await box.getByRole("combobox", { name: "Desde" }).selectOption("other");
  await expect(box.getByLabel("Día y hora")).toBeVisible();
  await who.selectOption("mcp:asistente");
  await expect(box).toContainText("Se deshacen 12 cambios");
  // Refused, then the network gone: nothing done, and it can be pressed again.
  await box.getByRole("button", { name: "Deshacer todo" }).click();
  await expect(box.getByRole("alert")).toContainText("No se puede deshacer");
  await fault(page, { on: "POST api/data/audit/undo-by" });
  await box.getByRole("button", { name: "Deshacer todo" }).click();
  await expect(box.getByRole("alert")).toContainText("Sin conexión");
  await expect(box.getByRole("button", { name: "Deshacer todo" })).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Deshacer lo que hizo…" })).toBeFocused();
});

test.describe("on a phone, in English", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("DT-16 · refused as no longer valid, the card stays and says why; on a phone and in English it fits", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      language: "en",
      agent: {
        ...PROPOSALS,
        "POST api/agent/proposals/:id/accept": [{ __status: 409, error: "stale" }],
      },
    });
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Inbox/ })
      .click();
    const card = page.getByRole("region", { name: /^Two values at once/ });
    await expect(card).toContainText("Yours has stayed.");
    await page.screenshot({ path: `${SHOTS}/clash-card-phone.png` });
    const box = await card.evaluate((e) => [e.scrollWidth, e.clientWidth]);
    expect(box[0]).toBeLessThanOrEqual(box[1] as number);
    await card.getByRole("button", { name: "Use theirs" }).click();
    await expect(card.getByRole("alert")).toBeVisible();
  });

  test("DT-17 · «Undo what someone did…» fits the phone, from «Conversations»", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      language: "en",
      agent: { ...audit, "POST api/data/audit/undo-by": [WOULD] },
    });
    await page.locator(".m-tabs").getByRole("button", { name: "Boni" }).tap();
    await page.locator(".m-top").getByRole("button", { name: "Conversations" }).tap();
    await page
      .getByRole("dialog", { name: "Conversations" })
      .getByRole("button", { name: "Audit" })
      .tap();
    await page.getByRole("button", { name: "Undo what someone did…" }).tap();
    const box = page.getByRole("dialog", { name: "Undo what someone did" });
    await box.getByRole("combobox", { name: "Who" }).selectOption("mcp:asistente");
    await expect(box).toContainText("12 changes");
    await expect(box.getByRole("button", { name: "Undo all" })).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: `${SHOTS}/undo-by-phone.png` });
    const wide = await box.evaluate((e) => [e.scrollWidth, e.clientWidth]);
    expect(wide[0]).toBeLessThanOrEqual(wide[1] as number);
  });
});
