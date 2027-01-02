import { expect, type Page, test } from "@playwright/test";
import { v } from "./agent-scenarios.ts";
import { fault, grown, openApp, recorded } from "./fixtures.ts";

/**
 * «Cuándo estás libre» (task 372, docs/datos.md DT-55): the window of «Hoy» with the text he sends himself, and the same
 * text in the conversation. What the server works out is tested in apps/server/src/free.test.ts.
 */
/** A Wednesday: this week is what is left of it, and the next one begins on Monday 21. */
const NOW = new Date("2026-12-16T14:20:00+01:00");
const FREE = {
  aside: ["El lunes 21 de diciembre tienes todo el día «Viaje inventado», y no quita horas."],
  calendars: [
    { id: "agenda", name: "Agenda" },
    { id: "x1", name: "Partidos" },
  ],
};
const modal = (page: Page) => page.getByRole("dialog", { name: "Cuándo estás libre" });
const text = (page: Page) => modal(page).getByRole("textbox", { name: "Texto para enviar" });
const way = (page: Page) => page.getByRole("button", { name: "Cuándo estás libre" });
const puts = async (page: Page) =>
  (await recorded(page)).requests.filter((r) => r.startsWith("PUT api/data/free"));
/** What «Copiar» left for whoever pastes. */
async function watchCopy(page: Page) {
  await page.evaluate(() =>
    window.addEventListener("copy", (e) => {
      (window as unknown as { __copied?: string }).__copied =
        e.clipboardData?.getData("text/plain");
    }),
  );
  return () => page.evaluate(() => (window as unknown as { __copied?: string }).__copied);
}
async function openToday(page: Page) {
  await page.locator(".sidebar-places").getByRole("button", { name: "Hoy", exact: true }).click();
  await way(page).click();
}

test("DT-55 · from «Hoy»: the days he picks, the text whole and his to change, what only he sees apart, and copied", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.clock.setFixedTime(NOW);
  await openApp(page, "/?still", { today: [], free: FREE });
  const copied = await watchCopy(page);
  await openToday(page);
  await expect(text(page)).toHaveValue(
    "Puedo quedar:\n- 2026-12-16: de 09:00 a 12:00\n- 2026-12-20: de 16:00 a 21:00",
  );
  // D-199: asked for once, by its name alone.
  expect(await page.evaluate(() => localStorage.getItem("boni:uses"))).toContain(
    '"over.free_time":1',
  );
  await modal(page).getByRole("button", { name: "La que viene" }).click();
  await expect(text(page)).toHaveValue(/2026-12-21: .*\n- 2026-12-27/);
  await expect(modal(page).getByRole("note")).toContainText("Solo lo ves tú");
  await expect(modal(page).getByRole("note")).toContainText("Viaje inventado");
  await expect(text(page)).not.toHaveValue(/Viaje/);
  await grown(modal(page));
  await page.screenshot({ path: "e2e-boni/screenshots/free.png" });
  await text(page).fill("Hola, Marta. El lunes por la mañana.");
  await modal(page).getByRole("button", { name: "Copiar" }).click();
  await expect(page.locator(".toast")).toHaveText("Copiado");
  expect(await copied()).toBe("Hola, Marta. El lunes por la mañana.");
  // Other days: never before today, and the last one follows the first.
  await modal(page).getByRole("button", { name: "Otros días" }).click();
  await modal(page).getByLabel("Desde").fill("2027-01-04");
  await expect(text(page)).toHaveValue(/2027-01-04: .*\n- 2027-01-04/);
  await modal(page).getByLabel("Hasta").fill("2027-03-04");
  await expect(modal(page)).toContainText("Elige días que no hayan pasado, 31 como mucho.");
  await expect(modal(page).getByRole("button", { name: "Copiar" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(modal(page)).toHaveCount(0);
  await expect(way(page)).toBeFocused();
});

test("DT-55 · the hours, days and calendars it goes by are kept, and one that is not kept says so and goes back", async ({
  page,
}) => {
  await page.clock.setFixedTime(NOW);
  await openApp(page, "/?still", { today: [], free: FREE });
  await openToday(page);
  const choices = modal(page).getByRole("button", { name: /Horas, días y calendarios/ });
  await expect(choices).toContainText("09:00–21:00");
  await choices.click();
  await modal(page).getByRole("combobox", { name: "Desde las" }).selectOption("10:00");
  await expect(text(page)).toHaveValue(/de 10:00 a 12:00/);
  await modal(page).getByRole("button", { name: "domingo" }).click();
  await expect(modal(page).getByRole("button", { name: "domingo" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await modal(page).getByRole("checkbox", { name: "Partidos" }).click();
  await expect(choices).toContainText("1 calendario no cuenta");
  await grown(modal(page));
  await page.screenshot({ path: "e2e-boni/screenshots/free-choices.png" });
  expect(await puts(page)).toHaveLength(3);
  await modal(page).getByRole("combobox", { name: "Hasta las" }).selectOption("08:00");
  await expect(page.locator(".toast")).toHaveText("No queda ninguna hora así.");
  await expect(modal(page).getByRole("combobox", { name: "Hasta las" })).toHaveValue("21:00");
  // What he wrote stays when nothing changed under it: a change that was not kept, and the days already chosen.
  await text(page).fill("Hola, Marta.");
  await modal(page).getByRole("button", { name: "Esta semana" }).click();
  await fault(page, { on: "PUT api/data/free", status: 500 });
  await modal(page).getByRole("checkbox", { name: "Agenda" }).click();
  await expect(page.locator(".toast")).toHaveText("No se pudo cambiar");
  await expect(modal(page).getByRole("checkbox", { name: "Agenda" })).toBeChecked();
  await expect(text(page)).toHaveValue("Hola, Marta.");
  await expect(modal(page).getByRole("button", { name: "Copiar" })).toBeEnabled();
  // One that was kept though its answer was lost, and one made with days that are none: both as the server has them.
  await fault(page, { on: "PUT api/data/free", lost: true });
  await modal(page).getByRole("checkbox", { name: "Agenda" }).click();
  await expect(choices).toContainText("2 calendarios no cuentan");
  await fault(page, null);
  await modal(page).getByRole("button", { name: "Otros días" }).click();
  await modal(page).getByLabel("Hasta", { exact: true }).fill("2027-03-04");
  await expect(modal(page)).toContainText("Elige días que no hayan pasado");
  await modal(page).getByRole("combobox", { name: "Desde las" }).selectOption("11:00");
  await expect(choices).toContainText("11:00–21:00");
  await modal(page).getByRole("button", { name: "La que viene" }).click();
  await expect(text(page)).toHaveValue(/de 11:00 a 12:00/);
});

test("DT-55 · with no answer it says why and asks again; a server before it says so", async ({
  page,
}) => {
  await openApp(page, "/?still", { today: [], free: FREE });
  await fault(page, { on: "GET api/data/free", status: 500 });
  await openToday(page);
  await expect(modal(page).getByRole("button", { name: "Copiar" })).toBeDisabled();
  await fault(page, null);
  await modal(page).getByRole("button", { name: "Reintentar" }).click();
  await expect(text(page)).toHaveValue(/Puedo quedar/);
  await openApp(page, "/?still", { today: [], free: null });
  await openToday(page);
  await expect(modal(page)).toContainText("El servidor es de una versión anterior");
});

test("DT-55 · in the conversation, the text to send stands apart with its own «Copiar»", async ({
  page,
}) => {
  const words = "Puedo quedar:\n- lunes 21 de diciembre: de 9:00 a 12:00";
  await openApp(page, "/?still", {
    agent: {
      "POST api/agent/turn": [
        {
          run: "r9",
          status: "done",
          replies: [
            {
              component: "text",
              data: {
                template: v("Hola, Marta. {a}", "model"),
                a: v(words, "own", "personal"),
                copy: v(true, "model"),
              },
            },
            { component: "text", data: { template: v("El viaje no quita horas.", "model") } },
            {
              component: "text",
              data: { template: v("{a}", "model"), a: v("", "own", "personal") },
            },
          ],
          pending: null,
          proposals: [],
          notices: [],
          error: null,
        },
      ],
    },
  });
  const copied = await watchCopy(page);
  await page.getByRole("button", { name: /^Conversación/ }).click();
  const box = page.getByRole("textbox", { name: "Escribe a Boni…" });
  await box.fill("dile a Marta cuándo puedo quedar la semana que viene");
  await box.press("Enter");
  const send = page.locator(".reply-send");
  // With nothing to tell him apart, no empty line.
  await expect(page.locator(".reply-text")).toHaveCount(2);
  await expect(send).toHaveCount(1);
  await expect(send).toContainText("lunes 21 de diciembre: de 9:00 a 12:00");
  await send.getByRole("button", { name: "Copiar" }).click();
  await expect(page.locator(".toast")).toHaveText("Copiado");
  expect(await copied()).toBe(`Hola, Marta. ${words}`);
  await page.screenshot({ path: "e2e-boni/screenshots/free-chat.png" });
});

test.describe("on the phone", () => {
  test.use({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true });
  test("DT-55 · from Inicio, whole on the screen with its choices open", async ({ page }) => {
    await page.clock.setFixedTime(NOW);
    await openApp(page, "/?still", { today: [], free: FREE });
    await way(page).tap();
    await expect(text(page)).toHaveValue(/Puedo quedar/);
    await grown(modal(page));
    // The whole text is seen, with nothing to scroll inside its box.
    expect(await text(page).evaluate((x) => x.scrollHeight - x.clientHeight)).toBeLessThan(2);
    await page.screenshot({ path: "e2e-boni/screenshots/free-phone.png" });
    await modal(page)
      .getByRole("button", { name: /Horas, días y calendarios/ })
      .tap();
    await modal(page).getByRole("checkbox", { name: "Partidos" }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: "e2e-boni/screenshots/free-phone-choices.png" });
    const wide = await modal(page).evaluate((m) => m.scrollWidth - m.clientWidth);
    expect(wide).toBe(0);
    await expect(modal(page).getByRole("button", { name: "Copiar" })).toBeInViewport();
  });

  test("DT-55 · in English and with no network: it says so, keeps what it showed, and goes on once there is", async ({
    page,
  }) => {
    await page.clock.setFixedTime(NOW);
    await openApp(page, "/?still", { today: [], free: FREE, language: "en" });
    const offline = (is: boolean) =>
      page.evaluate((x) => {
        (window as unknown as { __offline: boolean }).__offline = x;
        window.dispatchEvent(new Event(x ? "offline" : "online"));
      }, is);
    await page.getByRole("button", { name: "When you are free" }).tap();
    const window_ = page.getByRole("dialog", { name: "When you are free" });
    const words = window_.getByRole("textbox", { name: "Text to send" });
    await expect(words).toHaveValue(/2026-12-16/);
    await expect(window_.getByRole("note")).toContainText("Only you see this");
    await window_.getByRole("button", { name: /Hours, days and calendars/ }).tap();
    const start = window_.getByRole("combobox", { name: "Not before" });
    await grown(window_);
    await page.screenshot({ path: "e2e-boni/screenshots/free-phone-en.png" });
    await offline(true);
    // A choice that did not get there goes back, and the text he had stays to be copied.
    await start.selectOption("10:00");
    await expect(page.locator(".toast")).toBeVisible();
    await expect(start).toHaveValue("09:00");
    await expect(words).toHaveValue(/2026-12-16: de 09:00/);
    await expect(window_.getByRole("button", { name: "Copy" })).toBeEnabled();
    // Other days cannot be worked out: it says so, and asks again by itself once there is network.
    await window_.getByRole("button", { name: "Next week" }).tap();
    await expect(window_.getByRole("button", { name: "Copy" })).toBeDisabled();
    await expect(words).toHaveCount(0);
    await expect(window_.getByRole("button", { name: "Try again" })).toBeVisible();
    await offline(false);
    await expect(words).toHaveValue(/2026-12-21/);
  });
});
