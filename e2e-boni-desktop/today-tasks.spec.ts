import { expect, type Page, test } from "@playwright/test";
import { cell, goTo, row, toast, type World, world, writeCell } from "./windows-kit.ts";

/**
 * «Hoy» over the real server in an account with no calendar (D-167, task 415): the tasks of today and the overdue ones of
 * a collection of any name with a day and a box are there, on the computer and on the phone, and a change in another
 * window shows by itself.
 */
let w: World;

const DAY = 86_400_000;
const iso = (days: number) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(Date.now() + days * DAY);
const plant = (title: string, more: string) => `---\n${more}---\n# ${title}\n`;

test.beforeAll(async () => {
  w = await world(
    [
      {
        key: "plantas",
        name: "Plantas",
        folder: "plantas/",
        fields: { cuando: "date", hora: "time", regada: "checkbox" },
      },
    ],
    {
      "plantas/a.md": plant("Helecho", `cuando: ${iso(0)}\nregada: false\n`),
      "plantas/b.md": plant("Ficus", `cuando: ${iso(0)}\nhora: "18:30"\n`),
      "plantas/c.md": plant("Cactus", `cuando: ${iso(-2)}\nregada: false\n`),
      "plantas/d.md": plant("Hiedra", `cuando: ${iso(3)}\nregada: false\n`),
    },
    (store) =>
      store.applySchema(
        {
          op: "set_roles",
          type: "t_plantas",
          roles: { date: "f_cuando", time: "f_hora", done: "f_regada" },
        },
        { actor: "user" },
      ),
  );
});
test.afterAll(async () => {
  await w?.close();
});

const goToday = (p: Page) =>
  p.locator(".sidebar-places").getByRole("button", { name: "Hoy", exact: true }).click();
const today = (p: Page) => p.getByRole("list", { name: "Hoy", exact: true }).getByRole("listitem");
const left = (p: Page) =>
  p.getByRole("list", { name: "Sin hacer de días anteriores" }).getByRole("listitem");

test("D-167 · with no calendar, «Hoy» has the tasks of today and the overdue ones: ticked, put on today and undone, on the computer and at a phone's size", async () => {
  const { one } = w;
  await goToday(one);
  await expect(today(one)).toHaveText([/Helecho/, /18:30.*Ficus/]);
  await expect(left(one)).toHaveText([/Cactus/]);
  await left(one).getByRole("button", { name: "Pasar a hoy: Cactus" }).click();
  await expect(today(one)).toHaveCount(3);
  await expect(left(one)).toHaveCount(0);
  await toast(one).getByRole("button", { name: "Deshacer" }).click();
  await expect(left(one)).toHaveText([/Cactus/]);
  await expect(today(one)).toHaveCount(2);

  await one.setViewportSize({ width: 390, height: 800 });
  await expect(one.locator(".m-item", { hasText: "Helecho" })).toBeVisible();
  await one.getByRole("button", { name: "Hecha: Cactus" }).click();
  await expect(one.locator(".m-left")).toHaveCount(0);
  await one.setViewportSize({ width: 1440, height: 900 });
});

test("D-167 · a day changed in another window shows in «Hoy» by itself", async () => {
  const { one, two } = w;
  await goToday(one);
  await expect(today(one)).toHaveCount(2);
  await goTo(two, "Plantas");
  await writeCell(two, cell(row(two, "Hiedra"), "cuando"), iso(0));
  await expect(today(one).filter({ hasText: "Hiedra" })).toHaveCount(1);
});
