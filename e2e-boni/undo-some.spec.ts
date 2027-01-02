import { expect, type Page, test } from "@playwright/test";
import { DONE } from "./agent-scenarios.ts";
import { fault, openApp, recorded } from "./fixtures.ts";

/** «Elegir» beside «Deshacer lo que hizo» (D-195): only what he marks of a turn is taken back. */
const DID = {
  changes: [
    { id: "e_uno", action: "create", title: "Leche", collection: "Tareas" },
    { id: "e_dos", action: "update", title: "Llamar al banco", collection: "Tareas" },
    { id: "e_tres", action: "delete", title: "Pan", collection: "Tareas" },
  ],
  more: 0,
  later: 0,
};
const open = async (
  page: Page,
  agent: Record<string, unknown[]>,
  o: Record<string, unknown> = {},
) => {
  const app = await openApp(page, "/?still", {
    ...o,
    agent: {
      "POST api/agent/turn": [{ ...DONE, run: "r1", changed: true, several: true }],
      "GET api/agent/runs/:id/did": [DID],
      ...agent,
    },
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".m-tabs").getByRole("button", { name: /^Boni/ }).click();
  const box = page.getByRole("textbox", { name: /^(Escribe a|Write to) Boni…$/ });
  await box.fill("apunta leche, pasa el banco al lunes y quita el pan");
  await box.press("Enter");
  return app;
};

test("D-195 · «Elegir» lists what the turn did, none marked, and takes back only what he marks", async ({
  page,
}) => {
  await open(page, {
    "GET api/agent/runs/:id/did": [DID, { changes: DID.changes.slice(1, 2), more: 0, later: 1 }],
    "POST api/agent/runs/:id/undo-some": [{ undone: 2, several: false, changed: true }],
  });
  await expect(page.getByRole("button", { name: "Deshacer lo que hizo" })).toBeVisible();
  await page.getByRole("button", { name: "Elegir" }).click();
  const list = page.getByRole("group", { name: "Qué deshacer" });
  await expect(list.locator("label")).toHaveText([
    "Creó «Leche» en Tareas",
    "Cambió «Llamar al banco»",
    "Borró «Pan»",
  ]);
  await expect(list.getByRole("button")).toBeDisabled();
  await list.getByLabel("Creó «Leche» en Tareas").check();
  await list.getByLabel("Borró «Pan»").check();
  await page.screenshot({ path: "e2e-boni/screenshots/undo-some.png" });
  await list.getByRole("button", { name: "Deshacer 2" }).click();
  await expect(page.getByText("Deshecho (2 cambios)")).toBeVisible();
  const asked = (await recorded(page)).requests.filter((r) => r.includes("/undo"));
  expect(asked).toEqual(['POST api/agent/runs/r1/undo-some {"ids":["e_uno","e_tres"]}']);
  // One is left: there is nothing to choose, and the whole Undo is still there for it.
  await expect(page.getByRole("button", { name: "Elegir" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Deshacer lo que hizo" })).toBeVisible();
});

test("D-195 · refused, for something changed since: it says so, and the list is read again", async ({
  page,
}) => {
  await open(page, {
    "GET api/agent/runs/:id/did": [DID, { changes: DID.changes.slice(1), more: 0, later: 1 }],
    "POST api/agent/runs/:id/undo-some": [{ __status: 409, error: "cannot-undo" }],
  });
  await page.getByRole("button", { name: "Elegir" }).click();
  await page.getByLabel("Creó «Leche» en Tareas").check();
  await page.getByRole("button", { name: "Deshacer 1" }).click();
  await expect(
    page.getByText("No se puede deshacer: no hizo cambios o han cambiado después"),
  ).toBeVisible();
  await expect(page.locator(".turn-undo-list label")).toHaveCount(2);
  await expect(page.getByText("1 más ha cambiado después y se queda como está")).toBeVisible();
});

test("D-195 · without the network the list says why it does not open; Esc closes it and gives the focus back", async ({
  page,
}) => {
  await open(page, {});
  await fault(page, { on: "GET api/agent/runs/r1/did", cutAfter: 50 });
  await page.getByRole("button", { name: "Elegir" }).click();
  await expect(page.locator(".toast")).toBeVisible();
  await expect(page.locator(".turn-undo-list")).toHaveCount(0);
  await fault(page, null);
  await page.getByRole("button", { name: "Elegir" }).click();
  const first = page.getByLabel("Creó «Leche» en Tareas");
  await first.focus();
  await page.keyboard.press("Space");
  await expect(first).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(page.locator(".turn-undo-list")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Elegir" })).toBeFocused();
  // Wherever the focus is, as the phone's Back says it.
  await page.getByRole("button", { name: "Elegir" }).click();
  await expect(page.locator(".turn-undo-list")).toHaveCount(1);
  await page.getByRole("textbox", { name: "Escribe a Boni…" }).focus();
  await page.keyboard.press("Escape");
  await expect(page.locator(".turn-undo-list")).toHaveCount(0);
});

test("D-195 · in English; a turn that did one thing, or an older server, has nothing to choose", async ({
  page,
}) => {
  await open(
    page,
    {
      "POST api/agent/turn": [
        { ...DONE, run: "r1", changed: true, several: true },
        { ...DONE, run: "r2", changed: true },
      ],
    },
    { language: "en" },
  );
  await page.getByRole("button", { name: "Choose" }).click();
  await expect(
    page.getByRole("group", { name: "What to undo" }).locator("label").first(),
  ).toHaveText("Made “Leche” in Tareas");
  await page.getByLabel("Changed “Llamar al banco”").check();
  await expect(page.getByRole("button", { name: "Undo 1" })).toBeEnabled();
  const box = page.getByRole("textbox", { name: "Write to Boni…" });
  await box.fill("one more");
  await box.press("Enter");
  await expect(page.getByRole("button", { name: "Undo what it did" })).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Choose" })).toHaveCount(1);
});
