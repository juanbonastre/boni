import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import type { TypeSpec } from "../apps/server/src/seed.test-util.ts";
import { HomeServer } from "./phone-shell.ts";

/**
 * D-134 · What the models may see: one level for all the collections, and in Settings only the ones that are different,
 * with an account of the size of a real one (52 collections, invented) over the real server.
 */
const SHOTS = "test-results/screens";
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const SOME = ["Diario", "Recetas", "Libros", "Salud", "Películas", "Plantas", "Viajes", "Ideas"];
const key = (i: number) => (i < SOME.length ? `una_${i}` : `lista_${i}`);
const TYPES: TypeSpec[] = Array.from({ length: 52 }, (_, i) => ({
  key: key(i),
  name: SOME[i] ?? `Lista de ejemplo ${i + 1}`,
  folder: `${key(i)}/`,
  ...(i === 0 ? { ai: "restricted" as const } : i === 3 ? { ai: "private" as const } : {}),
}));
const [DIARIO, RECETAS, LIBROS, , PELIS] = SOME.map((_, i) => `t_una_${i}`) as string[];

let server: HomeServer;
let other: string;
/** The server's own list, as another device reads it. */
type Seen = {
  all: string;
  types: { id: string; level: string; own: string | null; count: number }[];
};
const call = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`${server.url}/api/${path}`, {
    method,
    headers: { authorization: `Bearer ${other}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return r.json();
};
const kept = async () => (await call("GET", "agent/visibility")) as Seen;
const levelOf = async (id: string | undefined) => {
  const t = (await kept()).types.find((x) => x.id === id);
  return t && [t.level, t.own];
};

test.beforeEach(async () => {
  server = new HomeServer();
  const notes = Object.fromEntries(
    TYPES.flatMap((t, i) =>
      Array.from({ length: (i % 5) + 1 }, (_, n) => [
        `${t.folder}${n}.md`,
        `# ${t.name}, nota ${n + 1}\n`,
      ]),
    ),
  );
  await server.start(TYPES, notes);
  other = await server.login("otro");
});
test.afterEach(async ({ page }) => {
  // What the page still asks ends with it, not as a fault of the server that stops.
  await page.unrouteAll({ behavior: "ignoreErrors" });
  server.end();
});

/** What the page asks the server that fails, and how. */
type Way = { on: RegExp; status?: number; error?: string } | null;
async function open(page: Page, language: "es" | "en" = "es") {
  const token = await server.login("navegador");
  const state = { way: null as Way };
  await page.addInitScript(
    ([token, language]) => {
      if (location.protocol === "about:") return;
      localStorage.setItem("boni:token", token as string);
      localStorage.setItem(
        "boni:settings",
        JSON.stringify({
          serverUrl: location.origin,
          user: "ejemplo",
          device: "navegador",
          language,
        }),
      );
    },
    [token, language],
  );
  await page.route(/\/api\//, async (route) => {
    const r = route.request();
    const { pathname, search } = new URL(r.url());
    const way = state.way;
    if (way?.on.test(`${r.method()} ${pathname}`))
      return way.status
        ? route.fulfill({ status: way.status, json: { error: way.error } })
        : route.abort("internetdisconnected");
    // The live connection would never end here: what the page shows is what it asks.
    if (pathname.endsWith("/events")) return route.abort();
    return route.fulfill({ response: await route.fetch({ url: server.url + pathname + search }) });
  });
  await call("PUT", "data/language", { language });
  await page.goto("/?still");
  return state;
}
const modal = (page: Page) => page.locator(".modal");
async function privacy(page: Page, words = { settings: "Ajustes", tab: "Privacidad" }) {
  await page.getByRole("button", { name: words.settings, exact: true }).first().click();
  await modal(page).getByRole("tab", { name: words.tab, exact: true }).click();
  return modal(page);
}
const all = (m: Locator, name = "Todas las colecciones") =>
  m.getByRole("combobox", { name, exact: true });
const one = (m: Locator, name: string) => m.getByRole("combobox", { name, exact: true });
/** The collections it lists, by their name. */
const listed = (m: Locator) =>
  m.locator("[data-collection] > .setting .setting-label > span:first-child");
async function add(page: Page, m: Locator, name: string) {
  await m.getByRole("button", { name: "Otra colección" }).click();
  // Esc closes the search alone.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("textbox", { name: "Buscar colección" })).toHaveCount(0);
  await m.getByRole("button", { name: "Otra colección" }).click();
  await page.getByRole("textbox", { name: "Buscar colección" }).fill(name);
  await page.getByRole("menuitem", { name }).click();
}

test("D-134 · Settings has one level for all and only the different ones; another is found by its name, and goes back to be as all", async ({
  page,
}) => {
  await open(page);
  const m = await privacy(page);
  await expect(all(m)).toHaveValue("visible");
  await expect(all(m).locator("option")).toHaveText(["Visible", "Opaca", "Restringida"]);
  await expect(listed(m)).toHaveText(["Diario", "Salud"]);
  // «IA» heads its list, beside «Lo que Boni recoge solo», which stays out of it.
  await expect(m.getByRole("heading")).toHaveText(["Ajustes", "Privacidad", "IA", "Distintas"]);
  const top = async (l: Locator) => (await l.boundingBox())?.y ?? 0;
  const title = await top(m.getByRole("heading", { name: "IA", exact: true }));
  expect(await top(m.getByText("Lo que Boni recoge solo"))).toBeLessThan(title);
  expect(await top(all(m))).toBeGreaterThan(title);
  await page.screenshot({ path: `${SHOTS}/levels-for-all.png` });

  // Found without its accent.
  await add(page, m, "Películas");
  await expect(listed(m)).toHaveText(["Diario", "Películas", "Salud"]);
  await expect(one(m, "Películas").locator("option:checked")).toHaveText("Como todas (Visible)");
  await one(m, "Películas").selectOption("opaque");
  await expect.poll(() => levelOf(PELIS)).toEqual(["opaque", "opaque"]);
  await page.keyboard.press("Escape");
  await privacy(page);
  await expect(one(m, "Películas")).toHaveValue("opaque");

  // As all again: it stays in sight while he looks, and is out of the list the next time.
  await one(m, "Películas").selectOption("");
  await expect.poll(() => levelOf(PELIS)).toEqual(["visible", null]);
  await expect(one(m, "Películas").locator("option:checked")).toHaveText("Como todas (Visible)");
  await page.keyboard.press("Escape");
  await privacy(page);
  await expect(listed(m)).toHaveText(["Diario", "Salud"]);
});

test("D-134 · closing all is one choice, with «Deshacer»; opening says how many first, and leaves alone those with their own", async ({
  page,
}) => {
  await open(page);
  // «Libros», chosen visible: it stays so.
  await call("PUT", `agent/visibility/${LIBROS}`, { level: "visible" });
  const m = await privacy(page);
  await all(m).selectOption("restricted");
  const toast = page.locator(".toast");
  await expect(toast).toContainText("Todas las colecciones: Restringida");
  await expect(listed(m)).toHaveText(["Libros", "Salud"]);
  await expect.poll(() => levelOf(RECETAS)).toEqual(["restricted", null]);
  expect(await levelOf(LIBROS)).toEqual(["visible", "visible"]);
  await toast.getByRole("button", { name: "Deshacer" }).click();
  await expect(all(m)).toHaveValue("visible");
  await expect.poll(() => levelOf(RECETAS)).toEqual(["visible", null]);

  // «Deshacer» opens by itself only those it closed: one that follows the rest since then is asked first.
  await all(m).selectOption("restricted");
  await expect.poll(() => levelOf(RECETAS)).toEqual(["restricted", null]);
  // A new collection is as all.
  const made = (await call("POST", "data/types", { name: "Colección nueva" })) as { id: string };
  expect(await levelOf(made.id)).toEqual(["restricted", null]);
  await call("PUT", `agent/visibility/${DIARIO}`, { level: null });
  await expect.poll(() => levelOf(DIARIO)).toEqual(["restricted", null]);
  await toast.getByRole("button", { name: "Deshacer" }).click();
  await expect(toast).toContainText("Se abren 51 colecciones a la IA");
  expect(await levelOf(DIARIO)).toEqual(["restricted", null]);
  await toast.getByRole("button", { name: "Abrir" }).click();
  await expect.poll(() => levelOf(DIARIO)).toEqual(["visible", null]);
  await expect(all(m)).toHaveValue("visible");
  await call("PUT", `agent/visibility/${DIARIO}`, { level: "restricted" });
  await page.keyboard.press("Escape");
  await privacy(page);

  await all(m).selectOption("opaque");
  await expect(all(m)).toHaveValue("opaque");
  await expect.poll(() => levelOf(RECETAS)).toEqual(["opaque", null]);
  await all(m).selectOption("visible");
  const asked = m.getByRole("alert");
  await expect(asked).toContainText("Se abren 50 colecciones a la IA");
  expect(await levelOf(RECETAS)).toEqual(["opaque", null]);
  await page.screenshot({ path: `${SHOTS}/levels-for-all-opens.png` });
  await asked.getByRole("button", { name: "Cancelar" }).click();
  await expect(asked).toHaveCount(0);
  await expect(all(m)).toHaveValue("opaque");
  await all(m).selectOption("visible");
  // Another device makes one more meanwhile: the number he read is not the one, so it is asked again.
  await expect(asked).toContainText("50 colecciones");
  await call("POST", "data/types", { name: "Otra nueva" });
  await asked.getByRole("button", { name: "Abrir" }).click();
  await expect(asked).toContainText("51 colecciones");
  expect((await kept()).all).toBe("opaque");
  await asked.getByRole("button", { name: "Abrir" }).click();
  await expect(asked).toHaveCount(0);
  await expect.poll(() => levelOf(RECETAS)).toEqual(["visible", null]);
  expect(await levelOf(DIARIO)).toEqual(["restricted", "restricted"]);
});

test("D-134 · one inside another goes by it, and both places count the same", async ({ page }) => {
  await open(page);
  await call("PUT", `data/types/${RECETAS}/parent`, { parent: DIARIO });
  const m = await privacy(page);
  // As «Diario», so it is no different one.
  await expect(listed(m)).toHaveText(["Diario", "Salud"]);
  await expect(m.locator(`[data-collection=${DIARIO}]`)).toContainText("3 elementos");
  await add(page, m, "Recetas");
  const its = one(m, "Recetas");
  await expect(its.locator("option:checked")).toHaveText("Como «Diario» (Restringida)");
  await expect(its.locator("option:disabled")).toHaveText(["Visible", "Opaca"]);
  await its.selectOption("private");
  await expect(its).toBeDisabled();
  // Locked by the one it is in, it is unlocked on that one's page.
  await call("PUT", `agent/visibility/${RECETAS}`, { level: null, unlock: true });
  await call("PUT", `agent/visibility/${DIARIO}`, { level: "private" });
  await page.keyboard.press("Escape");
  await privacy(page);
  await add(page, m, "Recetas");
  await m
    .locator(`[data-collection=${RECETAS}]`)
    .getByRole("button", { name: "Desbloquear" })
    .click();
  await expect(
    page
      .getByRole("textbox", { name: /Nombre/ })
      .or(page.locator("h1"))
      .first(),
  ).toContainText("Diario");
  await page.locator(".sidebar").getByRole("button", { name: "Mis datos", exact: true }).click();
  await expect(page.locator(".db-table tbody tr").filter({ hasText: /^Diario/ })).toContainText(
    "3",
  );
});

test("D-134 · a private one is unlocked on its page, which is one tap away; and the open page says a level changed in Settings", async ({
  page,
}) => {
  await open(page);
  const m = await privacy(page);
  await expect(one(m, "Salud")).toBeDisabled();
  await m.getByRole("button", { name: "Desbloquear" }).click();
  await expect(m).toHaveCount(0);
  const pill = page.locator(".protect-pill");
  await expect(pill).toHaveText("Privada");
  await pill.click();
  await page.getByRole("menuitem", { name: /Desbloquear/ }).click();
  const ask = page.getByRole("dialog", { name: /Salud/ });
  await ask.getByRole("textbox").fill("Salud");
  await ask.getByRole("button", { name: /Desbloquear/ }).click();
  // Unlocked to the level the dialog proposes, a closed one.
  await expect(pill).toHaveText("Restringida");
  // From Settings, with that page behind.
  await privacy(page);
  await one(m, "Salud").selectOption("opaque");
  await page.keyboard.press("Escape");
  await expect(pill).toHaveText("Opaca");
  // And from its own pill, back to be as all.
  await pill.click();
  await page.getByRole("menuitemradio", { name: "Como todas (Visible)" }).click();
  await expect(pill).toHaveText("Visible");
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(pill).toHaveText("Opaca");
});

test("D-134 · refused or with no connection, the level for all goes back and it is said", async ({
  page,
}) => {
  const state = await open(page);
  const m = await privacy(page);
  const toast = page.locator(".toast");
  state.way = { on: /^PUT .*visibility$/, status: 403, error: "personal-device-only" };
  await all(m).selectOption("restricted");
  await expect(toast).toContainText("Solo se puede cambiar desde un dispositivo personal");
  await expect(all(m)).toHaveValue("visible");
  state.way = { on: /^PUT / };
  await all(m).selectOption("opaque");
  await expect(toast).toContainText("No se pudo guardar");
  await expect(all(m)).toHaveValue("visible");
  await add(page, m, "Recetas");
  await one(m, "Recetas").selectOption("opaque");
  await expect(one(m, "Recetas").locator("option:checked")).toHaveText("Como todas (Visible)");
  state.way = null;
  expect((await kept()).all).toBe("visible");
  expect(await levelOf(RECETAS)).toEqual(["visible", null]);
});

const phone = async (browser: Browser) => (await browser.newContext(PHONE)).newPage();
test("D-134 · on the phone and in English, another is found and chosen by touch", async ({
  browser,
}) => {
  const page = await phone(browser);
  await open(page, "en");
  const m = await privacy(page, { settings: "Settings", tab: "Privacy" });
  await expect(m.getByRole("heading", { name: "AI", exact: true })).toBeVisible();
  await expect(all(m, "All collections")).toHaveValue("visible");
  await m.getByRole("button", { name: "Another collection" }).tap();
  await page.getByRole("textbox", { name: "Find a collection" }).fill("pelic");
  await page.screenshot({ path: `${SHOTS}/levels-for-all-find-phone.png` });
  await page.getByRole("menuitem", { name: "Películas" }).tap();
  await expect(one(m, "Películas").locator("option:checked")).toHaveText("Same as all (Visible)");
  await one(m, "Películas").selectOption("restricted");
  await expect.poll(() => levelOf(PELIS)).toEqual(["restricted", "restricted"]);
  await page.screenshot({ path: `${SHOTS}/levels-for-all-phone.png` });
  await page.context().close();
});
