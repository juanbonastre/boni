/**
 * «Lo que Boni recoge solo» in Privacidad (docs/datos.md §6.5): how much there is, off from any device, keeping less asks
 * first, and a stretch deleted and brought back. A phone turning it on: android.spec.ts.
 */
import { expect, type Page, test } from "@playwright/test";
import { VISIBILITY } from "./agent-scenarios.ts";
import { elsewhere, fault, openApp } from "./fixtures.ts";

const SHOTS = "test-results/shots-boni";
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 24, 12);
const LOCATION = {
  id: "location",
  name: "Dónde has estado",
  kind: "location",
  on: true,
  ai: "restricted",
  device: "pixel",
  keepMonths: null,
  rows: 12_345,
  bytes: 480_000,
  first: NOW - 40 * DAY,
  last: NOW,
  places: [],
  trash: [],
};
const reader = {
  types: [
    {
      id: "series:location",
      actors: [
        {
          actor: "mcp:lector",
          kind: "assistant",
          name: "lector",
          most: "read",
          set: null,
          level: "none",
          options: ["none"],
        },
      ],
    },
  ],
};
async function privacy(
  page: Page,
  recorded?: NonNullable<Parameters<typeof openApp>[2]>["recorded"],
  more: Pick<NonNullable<Parameters<typeof openApp>[2]>, "situations" | "named"> = {},
) {
  await openApp(page, "/?still", {
    ...more,
    ...(recorded ? { recorded } : {}),
    agent: { "GET api/agent/visibility": [VISIBILITY], "GET api/agent/access": [reader] },
  });
  await page.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  const modal = page.locator(".modal");
  await modal.getByRole("tab", { name: "Privacidad" }).click();
  await expect(modal.getByRole("combobox", { name: "Proyectos", exact: true })).toBeVisible();
  return modal;
}
const title = "Lo que Boni recoge solo";

test("DT-24: Privacidad says how much is kept of what Boni records, who sees it, and turns it off", async ({
  page,
}) => {
  const modal = await privacy(page, { series: [{ ...LOCATION }], known: ["location"] });
  const head = modal.getByRole("button", { name: title });
  await expect(head).toContainText("Dónde has estado");
  await head.click();
  await expect(modal).toContainText(/Lo recoge pixel · 12[.\s]345 apuntes, 468,8 KB · desde/);
  // The assistant's own level is under it: what the AI sees is its ceiling.
  await modal.getByRole("button", { name: "Quién llega: Dónde has estado" }).click();
  await expect(modal).toContainText("Ahora: Nada, por lo que ve la IA de esta colección");
  const seen = modal.getByRole("combobox", { name: "Qué ve la IA: Dónde has estado" });
  await expect(seen).toHaveValue("restricted");
  await seen.selectOption("visible");
  await expect(modal).toContainText(
    "La IA y tus asistentes pueden leer dónde has estado y cuándo.",
  );
  await page.screenshot({ path: `${SHOTS}/recorded.png` });
  // Off from here; on again only from a phone.
  const on = modal.getByRole("checkbox", { name: "Dónde has estado" });
  await on.click();
  await expect(on).not.toBeChecked();
  await expect(on).toBeDisabled();
  await expect(modal).toContainText("Parado: se enciende desde Boni en el móvil");
});

test("DT-29: keeping fewer months deletes points for good, so it asks first; keeping more does not", async ({
  page,
}) => {
  const modal = await privacy(page, {
    series: [{ ...LOCATION, keepMonths: 12 }],
    known: ["location"],
  });
  await modal.getByRole("button", { name: title }).click();
  const keep = modal.getByRole("combobox", { name: "Cuánto se guarda: Dónde has estado" });
  await expect(keep.locator("option")).toHaveText(["Todo", "24 meses", "12 meses", "3 meses"]);
  await keep.selectOption("3");
  await expect(modal).toContainText("Los apuntes de antes se borrarán para siempre");
  await modal.getByRole("button", { name: "Guardar menos" }).click();
  await modal.getByRole("button", { name: "¿Para siempre? Pulsa otra vez" }).click();
  await expect(modal.getByRole("button", { name: "Guardar menos" })).toHaveCount(0);
  await expect(keep).toHaveValue("3");
  await keep.selectOption("");
  await expect(keep).toHaveValue("");
  await expect(modal.getByRole("button", { name: "Guardar menos" })).toHaveCount(0);
});

test("DT-26: a stretch deleted waits in the trash: brought back, or deleted for good pressing twice", async ({
  page,
}) => {
  const modal = await privacy(page, { series: [{ ...LOCATION }], known: ["location"] });
  await modal.getByRole("button", { name: title }).click();
  await modal.getByRole("button", { name: "Borrar un tramo: Dónde has estado" }).click();
  const [from, to] = [modal.getByLabel("Desde"), modal.getByLabel("Hasta")];
  const doIt = modal.getByRole("button", { name: "Borrar", exact: true });
  await to.fill("2026-12-01T10:00");
  await from.fill("2026-12-01T11:00");
  await expect(modal).toContainText("El final tiene que ir después del principio.");
  await expect(doIt).toBeDisabled();
  await from.fill("2020-01-01T10:00");
  await to.fill("2020-01-02T10:00");
  await expect(modal).toContainText("No hay nada en ese tramo.");
  await expect(doIt).toBeDisabled();
  await from.fill("2026-12-01T10:00");
  await to.fill("2026-12-01T12:00");
  await expect(modal).toContainText("Hay 10 apuntes en ese tramo.");
  await doIt.click();
  await expect(modal).toContainText(/12[.\s]335 apuntes/);
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(modal).toContainText(/12[.\s]345 apuntes/);
  await expect(modal.getByRole("button", { name: /Tramos borrados/ })).toHaveCount(0);
  await expect(doIt).toBeEnabled();
  await doIt.click();
  await modal.getByRole("button", { name: "Tramos borrados: Dónde has estado" }).click();
  await expect(modal).toContainText("Se borra para siempre en 30 días");
  await page.screenshot({ path: `${SHOTS}/recorded-trash.png` });
  await modal.getByRole("button", { name: "Borrar para siempre" }).click();
  await modal.getByRole("button", { name: "¿Para siempre? Pulsa otra vez" }).click();
  await expect(modal.getByRole("button", { name: /Tramos borrados/ })).toHaveCount(0);
  await expect(modal).toContainText(/12[.\s]335 apuntes/);
});

for (const [how, broken, words] of [
  ["with no connection", { on: "" }, "Sin conexión"],
  ["never answered", { on: "", cutAfter: 200 }, /\S/],
  ["refused by the server", { on: "", status: 500, error: "server" }, /\S/],
] as const)
  test(`«Deshacer» of a stretch deleted, ${how}: said, and the stretch waits in the trash`, async ({
    page,
  }) => {
    const modal = await privacy(page, { series: [{ ...LOCATION }], known: ["location"] });
    await modal.getByRole("button", { name: title }).click();
    await modal.getByRole("button", { name: "Borrar un tramo: Dónde has estado" }).click();
    await modal.getByLabel("Desde").fill("2026-12-01T10:00");
    await modal.getByLabel("Hasta").fill("2026-12-01T12:00");
    await modal.getByRole("button", { name: "Borrar", exact: true }).click();
    const back = page.locator(".toast").getByRole("button", { name: "Deshacer" });
    await expect(back).toBeVisible();
    await fault(page, broken);
    await back.click();
    await expect(back).toHaveCount(0);
    await expect(page.locator(".toast")).toContainText(words);
    await fault(page, null);
    await modal.getByRole("button", { name: "Tramos borrados: Dónde has estado" }).click();
    await modal.getByRole("button", { name: "Recuperar" }).click();
    await expect(modal).toContainText(/12[.\s]345 apuntes/);
  });

test("D-99 · a stretch with named places asks which are forgotten with it, none ticked, and «Deshacer» brings them back; what does not get there stays ticked", async ({
  page,
}) => {
  const named = [
    { id: "p_1", name: "Oficina", lat: 40, lon: -3, used: false },
    { id: "p_2", name: "Consulta", lat: 41, lon: -3, used: false },
  ];
  const series = { series: [{ ...LOCATION }], known: ["location"] };
  const modal = await privacy(page, series, { situations: [], named });
  await modal.getByRole("button", { name: title }).click();
  await modal.getByRole("button", { name: "Borrar un tramo: Dónde has estado" }).click();
  await expect(modal).toContainText("Marca los que quieres olvidar también");
  await expect(modal.getByRole("checkbox", { name: "Oficina" })).not.toBeChecked();
  await modal.getByRole("checkbox", { name: "Consulta" }).check();
  await page.screenshot({ path: `${SHOTS}/recorded-places.png` });
  const cut = modal.getByRole("button", { name: "Borrar", exact: true });
  await fault(page, { on: "POST api/observations/location/cuts" });
  await cut.click();
  await expect(page.locator(".toast").last()).toContainText(/conexión|conectar/i);
  await expect(modal.getByRole("checkbox", { name: "Consulta" })).toBeChecked();
  await fault(page, null);
  await cut.click();
  await expect(page.locator(".toast").last()).toContainText("Tramo borrado");
  const undo = page.locator(".toast").last().getByRole("button", { name: "Deshacer" });
  await modal.getByRole("tab", { name: "Situaciones" }).click();
  await modal.getByRole("button", { name: "Sitios" }).click();
  await expect(modal.getByRole("region", { name: "Oficina" })).toBeVisible();
  await expect(modal.getByRole("region", { name: "Consulta" })).toHaveCount(0);
  await undo.click();
  await modal.getByRole("tab", { name: "Privacidad" }).click();
  await modal.getByRole("tab", { name: "Situaciones" }).click();
  await modal.getByRole("button", { name: "Sitios" }).click();
  await expect(modal.getByRole("region", { name: "Consulta" })).toBeVisible();
});

test("D-99 · a server with no situations asks of no place, and the stretch goes as before", async ({
  page,
}) => {
  const modal = await privacy(page, { series: [{ ...LOCATION }], known: ["location"] });
  await modal.getByRole("button", { name: title }).click();
  await modal.getByRole("button", { name: "Borrar un tramo: Dónde has estado" }).click();
  await expect(modal).toContainText("Hay 10 apuntes");
  await expect(modal).not.toContainText("Marca los que quieres olvidar también");
  await modal.getByRole("button", { name: "Borrar", exact: true }).click();
  await expect(page.locator(".toast")).toContainText("Tramo borrado");
});

test("«Deshacer» of a stretch that another device deleted for good meanwhile says it is gone", async ({
  page,
}) => {
  const modal = await privacy(page, { series: [{ ...LOCATION }], known: ["location"] });
  await modal.getByRole("button", { name: title }).click();
  await modal.getByRole("button", { name: "Borrar un tramo: Dónde has estado" }).click();
  await modal.getByLabel("Desde").fill("2026-12-01T10:00");
  await modal.getByLabel("Hasta").fill("2026-12-01T12:00");
  await modal.getByRole("button", { name: "Borrar", exact: true }).click();
  await expect(page.locator(".toast").getByRole("button", { name: "Deshacer" })).toBeVisible();
  const now = await elsewhere(page, "GET", "api/observations");
  const cut = now.body.series[0].trash[0].id as number;
  expect((await elsewhere(page, "DELETE", `api/observations/cuts/${cut}`)).status).toBe(200);
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(page.locator(".toast")).toContainText("Ya no está: se quitó en otro sitio.");
  await expect(modal.getByRole("button", { name: /Tramos borrados/ })).toHaveCount(0);
});

test("with no connection nothing changes and it is said; with a server from before it, or nothing recorded, nothing is offered", async ({
  page,
}) => {
  const modal = await privacy(page, { series: [{ ...LOCATION }], known: ["location"] });
  await modal.getByRole("button", { name: title }).click();
  await fault(page, { on: "" });
  const on = modal.getByRole("checkbox", { name: "Dónde has estado" });
  await on.click();
  await expect(page.locator(".toast")).toBeVisible();
  await expect(on).toBeChecked();
  await fault(page, null);

  const before = await page.context().newPage();
  const old = await privacy(before);
  await expect(old.getByRole("button", { name: title })).toHaveCount(0);
  await expect(old.locator(".load-failed")).toHaveCount(0);
  await before.close();

  const none = await page.context().newPage();
  const empty = await privacy(none, { series: [], known: ["location"] });
  await expect(empty.getByRole("button", { name: title })).toContainText("Nada ahora");
  await empty.getByRole("button", { name: title }).click();
  await expect(empty).toContainText("se enciende desde Boni en el móvil");
  await expect(empty.getByRole("checkbox")).toHaveCount(0);
  await none.close();
});

test("what the server refuses is said and nothing changes; what another device changed comes when Boni is back in front; Tab goes on and Esc closes", async ({
  page,
}) => {
  const modal = await privacy(page, { series: [{ ...LOCATION }], known: ["location"] });
  await modal.getByRole("button", { name: title }).click();
  const on = modal.getByRole("checkbox", { name: "Dónde has estado" });
  await expect(modal).toContainText(/· desde .+ · último, /);
  // A closed month that could not be read this time is said as such.
  await fault(page, { on: "PUT api/observations/location", status: 503, error: "analysis" });
  await on.click();
  const toast = page.locator(".toast");
  await expect(toast).toContainText("Ahora no se ha podido leer lo guardado. Inténtalo de nuevo.");
  await expect(on).toBeChecked();
  await fault(page, { on: "PUT api/observations/location", status: 400, error: "invalid" });
  const seen = modal.getByRole("combobox", { name: "Qué ve la IA: Dónde has estado" });
  await seen.selectOption("visible");
  await expect(toast).not.toContainText("leer lo guardado");
  await expect(seen).toHaveValue("restricted");
  await fault(page, null);

  expect((await elsewhere(page, "PUT", "api/observations/location", { on: false })).status).toBe(
    200,
  );
  await expect(on).toBeChecked();
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(on).not.toBeChecked();
  await expect(modal).toContainText("Parado: se enciende desde Boni en el móvil");

  await seen.focus();
  await page.keyboard.press("Tab");
  await expect(modal.getByRole("button", { name: "Quién llega: Dónde has estado" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 360, height: 760 }, hasTouch: true, isMobile: true });
  test("in English, its texts and controls fit", async ({ page }) => {
    await openApp(page, "/?still", {
      language: "en",
      recorded: {
        series: [{ ...LOCATION, trash: [{ id: 1, from: NOW - DAY, to: NOW, at: NOW, left: DAY }] }],
        known: ["location"],
      },
      agent: { "GET api/agent/visibility": [VISIBILITY], "GET api/agent/access": [reader] },
    });
    await page.getByRole("button", { name: "Settings" }).first().tap();
    await page.locator(".modal").getByRole("tab", { name: "Privacy" }).click();
    const modal = page.locator(".modal");
    await modal.getByRole("button", { name: "What Boni records by itself" }).click();
    await modal.getByRole("button", { name: "Delete a stretch: Where you have been" }).click();
    await modal.getByRole("button", { name: "Deleted stretches: Where you have been" }).click();
    await expect(modal).toContainText("Deleted forever in 1 day");
    await page.screenshot({ path: `${SHOTS}/recorded-phone.png` });
    const wide = await modal.evaluate((m) => {
      const box = m.getBoundingClientRect();
      return [...m.querySelectorAll("button, select, input")]
        .filter((x) => x.checkVisibility() && !x.closest("[role=tablist]"))
        .filter((x) => x.getBoundingClientRect().right > box.right + 1)
        .map((x) => x.outerHTML.slice(0, 80));
    });
    expect(wide).toEqual([]);
  });
});
