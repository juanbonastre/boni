import { expect, type Page, test } from "@playwright/test";
import {
  AUTOMATIONS,
  asked,
  BEFORE,
  CHAIN,
  cardNames,
  head,
  lastName,
  list,
  nameBox,
  openCanvas,
  SHOTS,
  saved,
  sent,
  serverDown,
} from "./automations-kit.ts";
import { openApp } from "./fixtures.ts";

/**
 * The same automation open in two tabs (docs/automatizaciones.md, AU-62; task 211, problem 27): a save never goes over
 * a version its tab has not seen. The other tab is a save of its own to the mocked server, over the draft it has.
 */

const PUT = `PUT api/agent/automations/${CHAIN.id}/draft `;
const PATH = `api/agent/automations/${CHAIN.id}`;
const THEIRS = "Libros de la otra pestaña";
const MINE = "Libros por leer aquí";

/** The automation as the server has it now. */
const onServer = (page: Page) =>
  page.evaluate(async (path) => {
    const app = window as unknown as {
      boniDesktop: { request(m: string, p: string, b?: unknown): Promise<{ body: string }> };
    };
    return JSON.parse((await app.boniDesktop.request("GET", path)).body) as {
      rev: number;
      automation: { name: string; steps: { name: string }[] };
    };
  }, PATH);

/** Another tab renames it, and its last step, behind the app's back. */
const otherTab = (page: Page, name = THEIRS) =>
  page.evaluate(
    async ([path, to]) => {
      const app = window as unknown as {
        boniDesktop: {
          request(m: string, p: string, b?: unknown): Promise<{ status: number; body: string }>;
        };
      };
      const { rev, automation } = JSON.parse((await app.boniDesktop.request("GET", path)).body);
      const steps = automation.steps.map((s: { name: string }, i: number) =>
        i === automation.steps.length - 1 ? { ...s, name: "Ordenar por páginas" } : s,
      );
      const r = await app.boniDesktop.request("PUT", `${path}/draft`, {
        automation: { ...automation, name: to, steps },
        rev,
      });
      if (r.status !== 200) throw new Error(`the other tab could not save: ${r.status}`);
    },
    [PATH, name] as const,
  );

/** The window looked at again. */
const lookAgain = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));
const action = (page: Page, name: string) => saved(page).getByRole("button", { name, exact: true });

async function opened(page: Page) {
  await openApp(page, "/?still", { automations: [...AUTOMATIONS, CHAIN], agent: BEFORE() });
  await openCanvas(page, CHAIN.name, 4);
  await expect(saved(page)).toHaveText("Guardado");
}
/** Opened, changed by the other tab, renamed here: the save is refused. */
async function refused(page: Page) {
  await opened(page);
  await otherTab(page);
  await nameBox(page).fill(MINE);
  await expect(saved(page)).toContainText("Cambiada en otro sitio");
}

test("problem 27 · a save over a version saved in another tab is refused: this tab keeps its edits and says «Cambiada en otro sitio», and «Recargar» shows the other version", async ({
  page,
}) => {
  await refused(page);
  await expect(saved(page)).not.toContainText("Guardado");
  await expect(nameBox(page)).toHaveValue(MINE);
  expect((await onServer(page)).automation.name).toBe(THEIRS);
  await page.screenshot({ path: `${SHOTS}/automation-two-tabs.png` });
  // Edited on: still said, and nothing sent on top.
  const before = (await sent(page, PUT)).length;
  await nameBox(page).fill(`${MINE} 2`);
  await nameBox(page).blur();
  await head(page).getByRole("button", { name: "Publicar", exact: true }).click();
  await expect(page.locator(".toast")).toContainText("Cambiada en otro sitio");
  await expect(page.locator(".auto-modal")).toHaveCount(0);
  expect(await sent(page, PUT)).toHaveLength(before);

  await action(page, "Recargar").click();
  await expect(nameBox(page)).toHaveValue(THEIRS);
  await expect(saved(page)).toHaveText("Guardado");
  expect(await cardNames(page)).toContain("Ordenar por páginas");
  // From here on it saves over what it has seen.
  await nameBox(page).fill("Libros de las dos");
  await expect.poll(async () => (await onServer(page)).automation.name).toBe("Libros de las dos");
  await expect(saved(page)).toHaveText("Guardado");
  expect((await onServer(page)).automation.steps.at(-1)?.name).toBe("Ordenar por páginas");
});

test("problem 27 · «Sobrescribir» saves this tab's version over the other", async ({ page }) => {
  await refused(page);
  await action(page, "Sobrescribir").click();
  await expect(saved(page)).toHaveText("Guardado");
  await expect(nameBox(page)).toHaveValue(MINE);
  const now = (await onServer(page)).automation;
  expect([now.name, now.steps.at(-1)?.name]).toEqual([MINE, "Ordenar"]);
});

test("problem 27 · left with a change the server refused, a notice says it and «Abrir» brings this tab's version back with the same choice", async ({
  page,
}) => {
  await opened(page);
  await otherTab(page);
  await nameBox(page).fill(MINE);
  await head(page).getByRole("button", { name: "Volver a Automatizaciones" }).click();
  await expect(page.locator(".toast")).toContainText(`«${MINE}» cambiada en otro sitio`);
  await page.locator(".toast").getByRole("button", { name: "Abrir" }).click();
  await expect(nameBox(page)).toHaveValue(MINE);
  await action(page, "Recargar").click();
  await expect(nameBox(page)).toHaveValue(THEIRS);
});

test("problem 27 · looked at again with nothing unsaved, the tab shows the current version with no notice; an unsaved change is not replaced", async ({
  page,
}) => {
  await opened(page);
  await otherTab(page);
  await lookAgain(page);
  await expect(nameBox(page)).toHaveValue(THEIRS);
  await expect(saved(page)).toHaveText("Guardado");
  expect(await cardNames(page)).toContain("Ordenar por páginas");
  // A change not sent yet is not replaced by a look.
  await serverDown(page, true);
  await nameBox(page).fill(MINE);
  await expect(saved(page)).toContainText("Sin guardar");
  await serverDown(page, false);
  await lookAgain(page);
  await action(page, "Reintentar").click();
  await expect(saved(page)).toHaveText("Guardado");
  await expect(nameBox(page)).toHaveValue(MINE);
  expect(await lastName(page, PUT)).toBe(MINE);
});

test("problem 27 · «Publicar» does not publish a version saved in another tab that this one has not shown: it is loaded and said", async ({
  page,
}) => {
  await opened(page);
  await otherTab(page);
  await head(page).getByRole("button", { name: "Publicar", exact: true }).click();
  await expect(page.locator(".toast")).toContainText("El borrador cambió en otro dispositivo");
  await expect(nameBox(page)).toHaveValue(THEIRS);
  await expect(page.locator(".auto-modal")).toHaveCount(0);
  expect(await asked(page)).not.toContain(`POST ${CHAIN.id}/publish`);
  await head(page).getByRole("button", { name: "Publicar", exact: true }).click();
  await expect(page.locator(".auto-modal")).toHaveAccessibleName(`Publicar «${THEIRS}»`);
});

test("problem 27 · a save whose answer was lost is this tab's own: the next one goes over it with no notice", async ({
  page,
}) => {
  await opened(page);
  // The next save reaches the server and its answer does not reach the app.
  await page.evaluate(() => {
    const app = window as unknown as {
      boniDesktop: { request(m: string, p: string, b?: unknown): Promise<unknown> };
    };
    const real = app.boniDesktop.request.bind(app.boniDesktop);
    let lost = false;
    app.boniDesktop.request = async (m, p, b) => {
      const r = await real(m, p, b);
      if (lost || m !== "PUT" || !p.endsWith("/draft")) return r;
      lost = true;
      return { ok: false, offline: true, message: "refused" };
    };
  });
  await nameBox(page).fill("Libros a medias");
  await expect(saved(page)).toContainText("Sin guardar");
  await nameBox(page).fill(MINE);
  await expect(saved(page)).toHaveText("Guardado");
  expect((await onServer(page)).automation.name).toBe(MINE);
});
