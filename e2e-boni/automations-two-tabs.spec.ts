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

test.describe("his session ends with a save on its way (A-61, task 328)", () => {
  /** What the shell says as the session of `user` ends, or as `user` signs in. */
  const session = (page: Page, now: { user?: string; language?: string; sessionEnded: boolean }) =>
    page.evaluate(async (s) => {
      const app = window as unknown as {
        boniDesktop: { getSettings(): Promise<object> };
        __emit(e: unknown): void;
      };
      const settings = await app.boniDesktop.getSettings();
      app.__emit({ type: "settings", settings: { ...settings, ...s } });
    }, now);
  const isOver = async (page: Page) => {
    await session(page, { sessionEnded: true });
    await expect(page.locator(".empty-state")).toContainText("La sesión ha terminado");
    await expect(page.locator("body")).not.toContainText(MINE);
  };
  async function renamedWithNoAnswer(page: Page) {
    await opened(page);
    await serverDown(page, true);
    await nameBox(page).fill(MINE);
    await expect(saved(page)).toContainText("Sin guardar");
    await isOver(page);
    await serverDown(page, false);
  }

  test("what he changed is saved when he is back, and never as another account's", async ({
    page,
  }) => {
    await renamedWithNoAnswer(page);
    const before = (await sent(page, PUT)).length;
    await session(page, { user: "otra", sessionEnded: false });
    await expect(page.locator(".empty-state")).toHaveCount(0);
    await page.waitForTimeout(1500);
    await expect(page.locator(".app")).not.toContainText(MINE);
    expect((await sent(page, PUT)).length).toBe(before);
    await session(page, { user: "otra", sessionEnded: true });
    await session(page, { sessionEnded: false });
    // Another account was in meanwhile: he is at Inicio, told of it.
    const toast = page.locator(".toast");
    await expect(toast).toContainText(`«${MINE}» tiene cambios sin guardar`);
    await toast.getByRole("button", { name: "Abrir" }).click();
    await expect(nameBox(page)).toHaveValue(MINE);
    await expect(saved(page)).toHaveText("Guardado");
    expect((await onServer(page)).automation.name).toBe(MINE);
  });

  test("left before it was saved, it is kept as his session ends, also when the window closes at once", async ({
    page,
  }) => {
    await opened(page);
    await serverDown(page, true);
    await nameBox(page).fill(MINE);
    await expect(saved(page)).toContainText("Sin guardar");
    await list(page);
    // Looked at in the same instant: the window may close before the save is tried again.
    const kept = await page.evaluate(async () => {
      const app = window as unknown as {
        boniDesktop: { getSettings(): Promise<object> };
        __emit(e: unknown): void;
      };
      const settings = { ...(await app.boniDesktop.getSettings()), sessionEnded: true };
      app.__emit({ type: "settings", settings });
      return Object.keys(localStorage).filter((k) => k.startsWith("boni:automations:left"));
    });
    expect(kept).toHaveLength(1);
    // The page that knew of it is gone: it opens again, and he signs in.
    await page.reload();
    await isOver(page);
    await session(page, { sessionEnded: false });
    const toast = page.locator(".toast");
    await expect(toast).toContainText(`«${MINE}» tiene cambios sin guardar`);
    await toast.getByRole("button", { name: "Abrir" }).click();
    await expect(nameBox(page)).toHaveValue(MINE);
  });

  test("what he threw away after closing it is not kept as his session ends", async ({ page }) => {
    await refused(page);
    await head(page).getByRole("button", { name: "Volver a Automatizaciones" }).click();
    await page.locator(".toast").getByRole("button", { name: "Abrir" }).click();
    await expect(nameBox(page)).toHaveValue(MINE);
    await action(page, "Recargar").click();
    await expect(nameBox(page)).toHaveValue(THEIRS);
    await isOver(page);
    expect(await page.evaluate(() => Object.keys(localStorage).join())).not.toContain(
      "boni:automations:left",
    );
  });

  test("several of them, in English on a phone: one notice names the first and counts the rest, whole on the screen", async ({
    page,
  }) => {
    await renamedWithNoAnswer(page);
    // Another one, left as this one was.
    await page.evaluate(() => {
      const key =
        Object.keys(localStorage).find((k) => k.startsWith("boni:automations:left")) ?? "";
      const [one] = Object.values(JSON.parse(localStorage.getItem(key) ?? "{}"));
      localStorage.setItem(key, JSON.stringify({ a_first: one, a_second: one }));
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await isOver(page);
    await session(page, { sessionEnded: false, language: "en" });
    const toast = page.locator(".toast");
    await expect(toast).toContainText(`“${MINE}” and 1 more have unsaved changes`);
    await expect(toast.getByRole("button", { name: "Open" })).toBeInViewport({ ratio: 1 });
    const box = await toast.boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 999)).toBeLessThanOrEqual(390);
  });

  test("deleted elsewhere meanwhile, opening it says so, and it is not announced again", async ({
    page,
  }) => {
    await renamedWithNoAnswer(page);
    await page.evaluate(async (path) => {
      const app = window as unknown as {
        boniDesktop: { request(m: string, p: string): Promise<{ status: number }> };
      };
      await app.boniDesktop.request("DELETE", path);
    }, PATH);
    await session(page, { sessionEnded: false });
    await expect(page.locator(".app")).toContainText("Esta automatización ya no existe");
    const kept = () => page.evaluate(() => Object.keys(localStorage).join());
    await expect.poll(kept).not.toContain("boni:automations:left");
  });

  test("changed elsewhere meanwhile, it is his to decide, where he was", async ({ page }) => {
    await renamedWithNoAnswer(page);
    await otherTab(page);
    await session(page, { sessionEnded: false });
    await expect(nameBox(page)).toHaveValue(MINE);
    await expect(saved(page)).toContainText("Cambiada en otro sitio");
    await action(page, "Sobrescribir").click();
    await expect(saved(page)).toHaveText("Guardado");
    expect((await onServer(page)).automation.name).toBe(MINE);
  });
});
