import { devices, expect, type Page, test } from "@playwright/test";
import { openApp } from "./fixtures.ts";

/** «Buscar» (Ctrl+K, and the phone's whole screen): what it finds, in which order, and what each row says (task 221). */

const COFFEE = { amount: { amount: -2.4, currency: "EUR" }, words: "bebida/cafe" };
const titled = [
  {
    id: "mv1",
    type: "t_mov",
    collection: "Movimiento",
    title: "2025-12-27-03-303",
    updated: 1,
    says: { ...COFFEE, date: "2025-12-27" },
  },
  ...["2026-03-02", "2026-11-12"].map((date, i) => ({
    id: `cl${i}`,
    type: "t_agenda",
    collection: "Agenda",
    title: "Comida con Lucía",
    updated: 1,
    says: { date },
  })),
  { id: "lu", type: "t_persona", collection: "Personas", title: "Lucía", updated: 1 },
];
const names = (page: Page) => page.locator(".find-row .find-name");
const search = async (page: Page) => {
  await expect(page.locator(".sidebar .page-row").first()).toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(page.locator(".find-box")).toBeVisible();
};
const row = (page: Page, text: string) => page.locator(".find-row").filter({ hasText: text });

test("«Buscar» finds collections and Boni's screens, and Enter opens them (278)", async ({
  page,
}) => {
  await openApp(page, "/?still", { language: "es" });
  const open = async (typed: string) => {
    await search(page);
    await page.keyboard.type(typed, { delay: 30 });
    await page.keyboard.press("Enter");
    await expect(page.locator(".find-box")).toHaveCount(0);
  };
  await open("libros");
  await expect(page.locator(".cols-title")).toContainText("Libros");
  await open("mis datos");
  await expect(page.locator(".nav-row.active")).toContainText("Mis datos");
  await open("libros");
  await open("todas las paginas");
  await expect(page.locator(".nav-row.active")).toContainText("Mis datos");
  await open("conversacion");
  await expect(page.locator(".nav-row.active")).toContainText("Conversación");
  await open("automatizaciones");
  await expect(page.locator(".nav-row.active")).toContainText("Automatizaciones");
  await open("auditoria");
  await expect(page.getByRole("heading", { name: "Auditoría", exact: true })).toBeVisible();
  await open("ajustes");
  await expect(page.locator(".settings-layout")).toBeVisible();
});

test("the best first, each with its day; a record named by a code is told by its amount, last (279)", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    titled,
    pages: [{ id: "p1", title: "Regalos para Lucía", spec: { version: 1, blocks: [] } }],
  });
  await search(page);
  await page.keyboard.type("lucia", { delay: 30 });
  // Who is called that, then what has it in its name; one after another, the latest first.
  await expect(names(page)).toHaveText([
    "Lucía",
    "Regalos para Lucía",
    "Comida con Lucía",
    "Comida con Lucía",
  ]);
  await expect(page.locator(".find-row .find-path")).toHaveText([
    "Personas",
    /Agenda · 12 nov/,
    /Agenda · 2 mar/,
  ]);
  await page.locator(".find-input input").fill("");
  await page.keyboard.type("2025-12", { delay: 30 });
  await expect(names(page)).toHaveText(["−2,40 € · bebida/cafe"]);
  await expect(row(page, "bebida")).toContainText("Movimiento · 27 dic 2025");
});

test("what was chosen with the arrows stays chosen when the records come (279)", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    titled,
    searchMs: 600,
    pages: ["Regalos", "Cartas"].map((x) => ({
      id: x,
      title: `${x} para Lucía`,
      spec: { version: 1, blocks: [] },
    })),
  });
  await search(page);
  await page.keyboard.type("lucia", { delay: 30 });
  await page.keyboard.press("ArrowDown");
  const active = page.locator(".find-row.active");
  await expect(active).toHaveText("Cartas para Lucía");
  await expect(names(page).first()).toHaveText("Lucía");
  await expect(active).toHaveText("Cartas para Lucía");
});

test("a long path is cut, never the name (152)", async ({ page }) => {
  const long = "Curso de restauración de muebles antiguos con barnices naturales";
  const page1 = (id: string, title: string, parent?: string) => ({
    id,
    title,
    ...(parent ? { parent } : {}),
    spec: { version: 1 as const, blocks: [] },
  });
  await openApp(page, "/?still", {
    pages: [
      page1("a", `${long} ${long}`),
      page1("b", long, "a"),
      page1("c", "Nivel dos del taller de los sábados", "b"),
    ],
  });
  await search(page);
  await page.keyboard.type("nivel dos", { delay: 30 });
  const cut = (el: Element) => el.scrollWidth > el.clientWidth;
  expect(await names(page).first().evaluate(cut)).toBe(false);
  expect(await page.locator(".find-row .find-path").first().evaluate(cut)).toBe(true);
});

test.describe("on the phone", () => {
  const { viewport: _, defaultBrowserType: __, ...pixel } = devices["Pixel 7"];
  test.use({ ...pixel, viewport: { width: 390, height: 844 } });

  test("«Buscar» is the whole screen: rows for a thumb with their day, its cross, and a notice over none of them (329)", async ({
    page,
  }) => {
    const many = Array.from({ length: 14 }, (_, i) => ({
      ...titled[1],
      id: `m${i}`,
      says: { date: `2026-11-${10 + i}` },
    })) as typeof titled;
    await openApp(page, "/?still", { titled: many });
    await page.locator(".m-tabs").getByRole("button", { name: "Páginas" }).tap();
    await page.locator(".m-searchbar").tap();
    const box = page.getByRole("dialog", { name: "Buscar" });
    await expect.poll(() => box.boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 844 });
    await page.keyboard.type("lucia", { delay: 40 });
    const rows = page.locator(".find-row");
    await expect(rows).toHaveCount(14);
    await expect(rows.first()).toContainText("Agenda · 23 nov");
    expect((await rows.first().boundingBox())?.height).toBeGreaterThanOrEqual(48);
    // A notice there already: the list ends over it.
    await page.evaluate(() => {
      const el = document.createElement("div");
      el.className = "toast over-tabs";
      el.textContent = "Guardado";
      document.querySelector(".m-app")?.append(el);
    });
    await rows.last().scrollIntoViewIfNeeded();
    const last = await rows.last().boundingBox();
    const toast = await page.locator(".toast").boundingBox();
    expect((last?.y ?? 0) + (last?.height ?? 0)).toBeLessThanOrEqual(toast?.y ?? 0);
    await box.getByRole("button", { name: "Cerrar" }).tap();
    await expect(box).toHaveCount(0);
  });

  test("a screen found on the phone opens in its place (278)", async ({ page }) => {
    await openApp(page, "/?still");
    const open = async (typed: string) => {
      await page.locator(".m-tabs").getByRole("button", { name: "Páginas" }).tap();
      await page.locator(".m-searchbar").tap();
      await page.keyboard.type(typed, { delay: 30 });
      await page.keyboard.press("Enter");
      await expect(page.locator(".find-box")).toHaveCount(0);
    };
    await open("auditoria");
    await expect(page.getByRole("heading", { name: "Auditoría", exact: true })).toBeVisible();
    await open("abrir la bandeja");
    await expect(page.locator(".m-large h1")).toHaveText("Bandeja");
    await open("libros");
    await expect(page.locator(".m-large h1")).toHaveText("Libros");
    await open("papelera");
    await expect(page.getByRole("dialog", { name: "Papelera" })).toBeVisible();
  });
});

test("D-194 · with a window open over everything, Ctrl+K opens no search behind it and Ctrl+E no Boni: what is typed is never lost in what cannot be seen", async ({
  page,
}) => {
  await openApp(page, "/?still", { language: "es" });
  await expect(page.locator(".sidebar .page-row").first()).toBeVisible();
  await page.keyboard.press("Control+,");
  const settings = page.locator(".settings-layout");
  await expect(settings).toBeVisible();
  const behind = await page.locator(".nav-row.active, .page-row.active").allTextContents();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("libros");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Control+e");
  await expect(page.locator(".find-box, .boni-window")).toHaveCount(0);
  await expect(settings).toBeVisible();
  expect(await page.locator(".nav-row.active, .page-row.active").allTextContents()).toEqual(behind);
  // Closed, the keys are the page's again.
  await page.keyboard.press("Escape");
  await expect(settings).toHaveCount(0);
  await search(page);
});

test("D-194 · the Papelera over a text keeps the keyboard: Ctrl+K opens no search behind it, and Boni's panel closed gives it back to the Papelera", async ({
  page,
}) => {
  await openApp(page, "/?still", { language: "es" });
  await page.locator(".sidebar").getByRole("button", { name: "Nueva página" }).click();
  await page.keyboard.press("Enter");
  const text = page.locator(".doc-run").first();
  await expect(text).toBeFocused();
  await page.keyboard.press("Control+e");
  await expect(page.locator(".boni-window textarea")).toBeFocused();
  await page.getByRole("button", { name: "Papelera" }).click();
  const bin = page.getByRole("dialog", { name: "Papelera" });
  await expect(bin).toBeFocused();
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog", { name: "Buscar" })).toHaveCount(0);
  await expect(bin).toBeFocused();
  // Boni's window stays over it: used and closed from the keyboard, the text behind does not take what is typed.
  await page.getByRole("button", { name: "Llevar a la derecha" }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".boni-docked")).toHaveCount(0);
  await expect(bin).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(bin).toHaveCount(0);
  await search(page);
});
