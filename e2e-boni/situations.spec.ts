import { expect, type Page, test } from "@playwright/test";
import { ACCURACY, EXTENSIONS, MODELS, MODELS_LIST, VISIBILITY } from "./agent-scenarios.ts";
import { step } from "./automation-data.ts";
import {
  BEFORE,
  card,
  lastDraft,
  openCanvas,
  openStep,
  param,
  saved,
  serverDown,
  view,
} from "./automations-kit.ts";
import { elsewhere, fault, grown, openApp } from "./fixtures.ts";

/**
 * «Situaciones» from a computer (docs/llamadas.md §12, D-127): seen, renamed, begun and ended by hand, corrected and
 * deleted; one that a phone notices is made on it; and the trigger that waits for one. On the phone, android.spec.ts; what starts, apps/server/src/calls.test.ts.
 */
const AGENT = {
  "GET api/agent/models": [MODELS],
  "GET api/agent/models/list": [MODELS_LIST],
  "GET api/agent/visibility": [VISIBILITY],
  "GET api/agent/decisions": [ACCURACY],
  "GET api/agent/extensions": [EXTENSIONS],
  "GET api/mail": [{ mail: null }],
};
const situation = (n: number, name: string, more: object = {}) => ({
  id: `s_${n}`,
  name,
  on: null,
  since: null,
  by: null,
  until: null,
  waits: false,
  restless: false,
  every: false,
  starts: [],
  calls: null,
  signs: [
    {
      id: `g_${n}`,
      kind: "bluetooth" as const,
      on: null,
      device: "pixel",
      here: false,
      reached: true,
    },
  ],
  ...more,
});
const modal = (page: Page) => page.locator(".modal");
const its = (page: Page, name: string) => modal(page).getByRole("region", { name });

async function openSituations(page: Page, name = "Situaciones") {
  await page.locator(".topbar").waitFor();
  await page.keyboard.press("Control+,");
  await modal(page).getByRole("tab", { name, exact: true }).click();
}

test("D-127 · a situation is seen from a computer, renamed and deleted, and one begun by hand is made there too", async ({
  page,
}) => {
  const situations = [
    situation(1, "En el coche", { on: true, by: "sign", since: Date.now() - 60_000 }),
    situation(2, "En el gimnasio", {
      signs: [
        {
          id: "g_2",
          kind: "bluetooth",
          on: null,
          device: "otro móvil",
          here: false,
          reached: false,
        },
      ],
      starts: ["Repasar"],
    }),
  ];
  await openApp(page, "/?still", { agent: AGENT, situations });
  await openSituations(page);
  await expect(its(page, "En el coche")).toContainText("Lo nota «pixel»");
  await expect(its(page, "En el coche")).toContainText("Ahora sí. Desde: Hoy");
  await expect(its(page, "En el gimnasio")).toContainText("ya no tiene la sesión abierta");
  await modal(page).getByRole("button", { name: "Nueva situación" }).click();
  await expect(modal(page)).toContainText("se añade desde la aplicación del móvil");
  await modal(page).getByRole("textbox", { name: "Nombre" }).fill("Estudiando");
  await page.keyboard.press("Enter");
  await expect(its(page, "Estudiando")).toContainText("La empiezas y la acabas tú");
  await expect(its(page, "Estudiando")).toContainText("Ahora no");
  await expect(modal(page).getByRole("button", { name: "Nueva situación" })).toBeFocused();
  await grown(modal(page));
  await page.screenshot({ path: "e2e-boni/screenshots/situations.png" });
  await its(page, "En el coche").getByRole("button", { name: "Cambiar" }).click();
  const name = modal(page).getByRole("textbox", { name: "Nombre" });
  const save = modal(page).getByRole("button", { name: "Guardar" });
  // A name that another has: it is said, and what he wrote stays.
  await name.fill("En el gimnasio");
  await save.click();
  await expect(page.locator(".toast")).toContainText("Ya tienes una situación con ese nombre");
  await expect(name).toHaveValue("En el gimnasio");
  // Nor when it does not get there; asked again, it does.
  await name.fill("Conduciendo");
  await fault(page, { on: "PUT api/data/situations/s_1", status: 500 });
  await name.press("Enter");
  await expect(page.locator(".toast").last()).not.toContainText("con ese nombre");
  await expect(name).toHaveValue("Conduciendo");
  await expect(save).toBeEnabled();
  await fault(page, null);
  await name.press("Enter");
  await expect(its(page, "Conduciendo")).toBeVisible();
  // One that does not get there is said, and stays.
  await fault(page, { on: "DELETE api/data/situations/s_2", status: 500 });
  const gym = its(page, "En el gimnasio");
  await expect(gym).toContainText("Con ella empieza: «Repasar»");
  await gym.getByRole("button", { name: "Eliminar" }).click();
  await expect(gym).toContainText("Si la eliminas, ya no empezará: «Repasar»");
  await gym.getByRole("button", { name: "¿Eliminarla?" }).press("Enter");
  await expect(page.locator(".toast").last()).toBeVisible();
  await expect(gym).toBeVisible();
});

test("D-127 · he begins one until an hour or until he ends it, and says «No es así» to one that its sign began; what does not get there is said, and stays", async ({
  page,
}) => {
  const situations = [
    situation(1, "En el coche", { on: true, by: "sign", since: Date.now() - 60_000 }),
    situation(2, "Estudiando", { on: false, signs: [] }),
  ];
  await openApp(page, "/?still", { agent: AGENT, situations });
  await openSituations(page);
  const car = its(page, "En el coche");
  const study = its(page, "Estudiando");
  const press = (row: typeof car, name: string) => row.getByRole("button", { name });
  await fault(page, { on: "PUT api/data/situations/s_1", status: 500 });
  await press(car, "No es así").click();
  await expect(page.locator(".toast")).toBeVisible();
  await expect(car).toContainText("Ahora sí");
  await fault(page, null);
  await press(car, "No es así").click();
  await expect(car).toContainText("Ahora no, como dijiste. Empezará otra vez cuando el Bluetooth");
  await expect(press(car, "Empezar")).toBeFocused();
  // By the keyboard alone; Esc leaves it and goes back to its button, and nothing began.
  await press(study, "Empezar").press("Enter");
  const until = study.getByRole("combobox", { name: "Hasta cuándo" });
  await expect(until).toBeFocused();
  await until.press("Escape");
  await expect(press(study, "Empezar")).toBeFocused();
  await expect(study).toContainText("Ahora no");
  await press(study, "Empezar").click();
  // Reloaded half chosen, nothing began.
  await until.selectOption({ label: "Durante una hora" });
  await page.reload();
  await openSituations(page);
  await expect(study).toContainText("Ahora no");
  await press(study, "Empezar").click();
  await page.keyboard.press("Tab");
  await expect(press(study, "Cancelar")).toBeFocused();
  await until.selectOption({ label: "Hasta una hora concreta" });
  await expect(press(study, "Empezar")).toBeDisabled();
  await study.getByLabel("Hora a la que acaba").fill("21:30");
  await grown(modal(page));
  await page.screenshot({ path: "e2e-boni/screenshots/situations-start.png" });
  await fault(page, { on: "PUT api/data/situations/s_2" });
  await press(study, "Empezar").click();
  await expect(page.locator(".toast").last()).toContainText(/conexión|conectar/i);
  await expect(study.getByLabel("Hora a la que acaba")).toHaveValue("21:30");
  await fault(page, null);
  await press(study, "Empezar").click();
  await expect(study).toContainText(/Ahora sí. La empezaste: Hoy.*Acaba: .*21:30/);
  // As the server has it, opened again; ended from another device meanwhile, it is seen on coming back.
  await press(study, "Acabar").press("Escape");
  await expect(modal(page)).toHaveCount(0);
  await openSituations(page);
  await expect(study).toContainText("Acaba:");
  await elsewhere(page, "PUT", "api/data/situations/s_2", { now: { on: false } });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(study).toContainText("Ahora no. Acabó: Hoy");
  await press(study, "Empezar").click();
  await press(study, "Empezar").click();
  await expect(study).toContainText("Sigue hasta que la acabes");
  await press(study, "Acabar").click();
  await expect(study).toContainText("Ahora no. Acabó: Hoy");
});

test("D-127 · with no connection what he wrote stays; Esc leaves the form and then Ajustes; one deleted elsewhere is said, and a reload loses only what was not saved", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: AGENT, situations: [situation(1, "En el coche")] });
  await openSituations(page);
  const change = its(page, "En el coche").getByRole("button", { name: "Cambiar" });
  const name = modal(page).getByRole("textbox", { name: "Nombre" });
  await change.click();
  await expect(name).toBeFocused();
  await name.fill("Conduciendo");
  // What says it can be taken away, and another added, before the two buttons.
  await page.keyboard.press("Tab");
  await expect(modal(page).getByRole("button", { name: /^Quitar/ })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(modal(page).getByRole("combobox", { name: /^Añadir otra/ })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(modal(page).getByRole("button", { name: "Cancelar" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(modal(page).getByRole("button", { name: "Guardar" })).toBeFocused();
  await fault(page, { on: "PUT api/data/situations/s_1" });
  await page.keyboard.press("Enter");
  await expect(page.locator(".toast")).toContainText(/conexión|conectar/i);
  await expect(name).toHaveValue("Conduciendo");
  await fault(page, null);
  await name.press("Escape");
  await expect(name).toHaveCount(0);
  await expect(change).toBeFocused();
  await change.press("Escape");
  await expect(modal(page)).toHaveCount(0);
  // Half written and reloaded: as the server has it.
  await openSituations(page);
  await change.click();
  await name.fill("Conduciendo");
  await page.reload();
  await openSituations(page);
  await expect(change).toBeVisible();
  // Deleted from another device while it was being changed.
  await change.click();
  await name.fill("Conduciendo");
  await elsewhere(page, "DELETE", "api/data/situations/s_1");
  await name.press("Enter");
  await expect(page.locator(".toast")).toContainText("Ya no existe");
  await expect(modal(page).getByRole("region")).toHaveCount(0);
});

test.describe("on a phone", () => {
  test("D-127 · in English at a phone's width, a situation and its form are read whole", async ({
    page,
  }) => {
    const situations = [
      situation(1, "In the car", {
        on: true,
        by: "sign",
        since: Date.now(),
        starts: ["Going over the day"],
      }),
    ];
    const LONG = "The invented reading room of the old school of ".padEnd(60, "x");
    const named = [place(1, LONG)];
    await openApp(page, "/?still", { agent: AGENT, language: "en", situations, named });
    await openSituations(page, "Situations");
    // The phone's own Ajustes: drawn again, from its first section.
    await page.setViewportSize({ width: 360, height: 740 });
    await modal(page).getByRole("tab", { name: "Situations" }).click();
    const car = its(page, "In the car");
    await expect(car).toContainText("“pixel” notices it");
    await expect(car).toContainText("It starts: «Going over the day»");
    await car.getByRole("button", { name: "That's not so" }).click();
    await expect(car).toContainText("Not now, as you said");
    await car.getByRole("button", { name: "Begin" }).click();
    await car.getByLabel("Until when").selectOption({ label: "Until a set time" });
    expect(await modal(page).evaluate((m) => m.scrollWidth - m.clientWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: "e2e-boni/screenshots/situations-start-phone.png" });
    await car.getByRole("button", { name: "Cancel" }).click();
    await car.getByRole("button", { name: "Delete" }).click();
    await expect(car).toContainText("Once deleted, this no longer starts");
    await car.getByRole("button", { name: "Change" }).click();
    await expect(modal(page).getByRole("button", { name: "Save" })).toBeInViewport();
    const wide = await modal(page).evaluate((m) => m.scrollWidth - m.clientWidth);
    expect(wide).toBeLessThanOrEqual(0);
    await page.screenshot({ path: "e2e-boni/screenshots/situations-phone.png" });
    // Its signs, whole at that width too.
    await modal(page)
      .getByRole("combobox", { name: "Add something else that says so" })
      .selectOption({ label: "Some days, between two times" });
    await expect(modal(page).getByRole("combobox", { name: "When it counts" })).toBeVisible();
    const signs = await modal(page).evaluate((m) => m.scrollWidth - m.clientWidth);
    expect(signs).toBeLessThanOrEqual(0);
    await page.screenshot({ path: "e2e-boni/screenshots/situations-signs-phone.png" });
    // With five, no other is offered.
    const more = modal(page).getByRole("combobox", { name: "Add something else that says so" });
    for (let i = 0; i < 3; i++) await more.selectOption({ label: "Some days, between two times" });
    await expect(more).toHaveCount(0);
    await modal(page).getByRole("button", { name: "Cancel" }).click();
    // Its places, the longest name too.
    await modal(page).getByRole("button", { name: "Places" }).click();
    await its(page, LONG).getByRole("button", { name: "Forget" }).click();
    await expect(its(page, LONG)).toContainText("This cannot be undone");
    const places = await modal(page).evaluate((m) => m.scrollWidth - m.clientWidth);
    expect(places).toBeLessThanOrEqual(0);
    await page.screenshot({ path: "e2e-boni/screenshots/situations-places-phone.png" });
  });
});

const place = (n: number, name: string, used = false) => ({
  id: `p_${n}`,
  name,
  lat: 40 + n,
  lon: -3,
  used,
});
const CALENDARS = {
  free: {
    calendars: [
      { id: "cal", name: "Clases" },
      { id: "x1", name: "Facultad" },
    ],
  },
};

test("D-179 · from a computer, one that begins by the calendar and by some hours, both at once; what a phone notices is seen there and taken away, and what does not get there stays written", async ({
  page,
}) => {
  const situations = [
    situation(1, "Saliendo", {
      on: false,
      every: true,
      signs: [
        {
          id: "g_1",
          kind: "place",
          on: true,
          device: "pixel",
          here: false,
          reached: true,
          place: place(1, "Oficina"),
        },
        { id: "g_2", kind: "bluetooth", on: null, device: "pixel", here: false, reached: false },
        { id: "g_3", kind: "other", on: null },
      ],
    }),
    situation(2, "En el coche", { on: true, by: "sign", since: null, restless: true }),
  ];
  await openApp(page, "/?still", { agent: AGENT, situations, ...CALENDARS });
  await openSituations(page);
  const leaving = its(page, "Saliendo");
  await expect(leaving).toContainText("Tienen que darse todas a la vez");
  await expect(leaving).toContainText("Al estar en: Oficina · Lo nota «pixel» · ahora sí");
  await expect(leaving).toContainText("ya no tiene la sesión abierta");
  await expect(leaving).toContainText("esta versión de la aplicación no conoce · no se sabe");
  await expect(its(page, "En el coche")).toContainText("más de seis veces en una hora");
  await expect(its(page, "En el coche")).toContainText("Ahora sí");
  await modal(page).getByRole("button", { name: "Nueva situación" }).click();
  await modal(page).getByRole("textbox", { name: "Nombre" }).fill("Dando clase");
  const create = modal(page).getByRole("button", { name: "Crear" });
  const add = modal(page).getByRole("combobox", { name: /Qué dice|Añadir otra/ });
  // Of a computer, only what the server knows by itself.
  await expect(add.locator("option")).toHaveText([
    "Elegir…",
    "Hay algo en tu calendario",
    "Unos días, entre dos horas",
  ]);
  await add.selectOption({ label: "Hay algo en tu calendario" });
  await expect(create).toBeDisabled();
  await modal(page).getByRole("checkbox", { name: "Clases" }).check();
  await modal(page).getByRole("textbox", { name: "Solo si el título lleva" }).fill("Tutoría");
  await expect(modal(page)).toContainText("no puede hacer que el móvil suene con una llamada");
  await add.selectOption({ label: "Unos días, entre dos horas" });
  await modal(page).getByRole("button", { name: "Viernes" }).click();
  await modal(page).getByLabel("Desde").fill("22:00");
  await expect(modal(page)).toContainText("Acaba al día siguiente");
  await modal(page).getByRole("combobox", { name: "Cuándo cuenta" }).selectOption("every");
  await grown(modal(page));
  await page.screenshot({ path: "e2e-boni/screenshots/situations-signs.png" });
  await fault(page, { on: "POST api/data/situations" });
  await create.click();
  await expect(page.locator(".toast")).toContainText(/conexión|conectar/i);
  await expect(modal(page).getByRole("checkbox", { name: "Clases" })).toBeChecked();
  await fault(page, null);
  await create.click();
  const lesson = its(page, "Dando clase");
  await expect(lesson).toContainText(
    "Mientras hay algo con hora en: Clases, con «Tutoría» en el título",
  );
  await expect(lesson).toContainText("Los lunes, martes, miércoles, jueves, de 22:00 a 14:00");
  // Reloaded halfway through a change, it is as the server has it.
  const taken = modal(page).getByRole("button", { name: "Quitar: Este móvil está en un sitio" });
  await leaving.getByRole("button", { name: "Cambiar" }).click();
  await taken.click();
  await page.reload();
  await openSituations(page);
  await expect(leaving).toContainText("Oficina");
  // The phone's sign, taken away from here: the other two stay as they were.
  await leaving.getByRole("button", { name: "Cambiar" }).click();
  await taken.focus();
  await page.keyboard.press("Enter");
  await expect(add).toBeFocused();
  await modal(page).getByRole("button", { name: "Guardar" }).click();
  await expect(leaving).not.toContainText("Oficina");
  await expect(leaving).toContainText("ya no tiene la sesión abierta");
});

test("D-179 · «Sitios»: one is renamed and forgotten from anywhere, said first when a situation is of it, and added only on the phone", async ({
  page,
}) => {
  const signs = [
    {
      id: "g_1",
      kind: "place",
      on: true,
      device: "pixel",
      here: false,
      reached: true,
      place: place(1, "Oficina"),
    },
  ];
  await openApp(page, "/?still", {
    agent: AGENT,
    situations: [situation(1, "Trabajando", { on: true, by: "sign", since: Date.now(), signs })],
    named: [place(1, "Oficina", true), place(2, "Biblioteca")],
  });
  await openSituations(page);
  await modal(page).getByRole("button", { name: "Sitios" }).click();
  await expect(modal(page)).toContainText("se añaden desde la aplicación del móvil");
  const library = its(page, "Biblioteca");
  await library.getByRole("button", { name: "Cambiar el nombre" }).click();
  const name = modal(page).getByRole("textbox", { name: "Nombre del sitio" });
  await name.fill("Oficina");
  await name.press("Enter");
  await expect(page.locator(".toast")).toContainText("Ya tienes un sitio con ese nombre");
  await expect(name).toHaveValue("Oficina");
  await fault(page, { on: "PUT api/data/places/p_2", status: 500 });
  await name.fill("Sala de estudio");
  await name.press("Enter");
  await expect(page.locator(".toast").last()).not.toContainText("con ese nombre");
  await expect(name).toHaveValue("Sala de estudio");
  await fault(page, null);
  // Esc leaves the name alone, Ajustes stays, and he is where he was; half written and reloaded, as the server has it.
  const rename = library.getByRole("button", { name: "Cambiar el nombre" });
  await name.press("Escape");
  await expect(rename).toBeFocused();
  await rename.press("Enter");
  await name.fill("Sala de estudio");
  await page.reload();
  await openSituations(page);
  await modal(page).getByRole("button", { name: "Sitios" }).click();
  await rename.click();
  await name.fill("Sala de estudio");
  await name.press("Tab");
  await expect(modal(page).getByRole("button", { name: "Cancelar" })).toBeFocused();
  // One that never answers: it is let go, with what he wrote.
  await fault(page, { on: "PUT api/data/places/p_2", cutAfter: 300 });
  await name.press("Enter");
  await expect(modal(page).getByRole("button", { name: "Guardar" })).toBeDisabled();
  await expect(modal(page).getByRole("button", { name: "Guardar" })).toBeEnabled();
  await expect(name).toHaveValue("Sala de estudio");
  await fault(page, null);
  await name.press("Enter");
  const renamed = its(page, "Sala de estudio");
  await expect(renamed.getByRole("button", { name: "Cambiar el nombre" })).toBeFocused();
  const office = its(page, "Oficina");
  await office.getByRole("button", { name: "Olvidar" }).click();
  await expect(office).toContainText("Una de tus situaciones lo usa");
  await grown(modal(page));
  await page.screenshot({ path: "e2e-boni/screenshots/situations-places.png" });
  const sure = office.getByRole("button", { name: "¿Olvidarlo?" });
  await fault(page, { on: "DELETE api/data/places/p_1" });
  await sure.press("Enter");
  await expect(page.locator(".toast").last()).toContainText(/conexión|conectar/i);
  await expect(office).toBeVisible();
  await fault(page, null);
  await office.getByRole("button", { name: "Olvidar" }).click();
  await sure.press("Enter");
  await expect(office).toHaveCount(0);
  await expect(its(page, "Trabajando")).toContainText("un sitio que has olvidado");
  // Forgotten elsewhere meanwhile: said, and shown as it is.
  const study = its(page, "Sala de estudio");
  await elsewhere(page, "DELETE", "api/data/places/p_2");
  await study.getByRole("button", { name: "Cambiar el nombre" }).click();
  await name.fill("Otra");
  await name.press("Enter");
  await expect(page.locator(".toast").last()).toContainText("Ya no existe");
});

test("D-127 · one more than thirty is said, and its name stays", async ({ page }) => {
  const situations = Array.from({ length: 30 }, (_, i) => situation(i + 1, `Situación ${i + 1}`));
  await openApp(page, "/?still", { agent: AGENT, situations });
  await openSituations(page);
  await modal(page).getByRole("button", { name: "Nueva situación" }).click();
  await modal(page).getByRole("textbox", { name: "Nombre" }).fill("Una más");
  await page.keyboard.press("Enter");
  await expect(page.locator(".toast")).toContainText("Ya tienes 30 situaciones");
  await expect(modal(page).getByRole("textbox", { name: "Nombre" })).toHaveValue("Una más");
});

test("D-127 · with a server that has no situations, or has them turned off, nothing shows them", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: AGENT });
  await page.locator(".topbar").waitFor();
  await page.keyboard.press("Control+,");
  await expect(modal(page).getByRole("tab", { name: "Avisos" })).toBeVisible();
  await expect(modal(page).getByRole("tab", { name: "Situaciones" })).toHaveCount(0);
});

const DRIVING = {
  id: "a_01jx8x0t2v4x6z8b0d2f4h6ca2",
  name: "Repasar en el coche",
  updated: 1761960000000,
  steps: [
    step("s_situacion", "Cuando empieza o acaba una situación", "situation", {
      when: "began",
      from: "09:00",
      to: "21:00",
    }),
  ],
  arrows: [],
  places: [{ step: "s_situacion", x: 0, y: 0 }],
};

test("D-127 · «Cuando empieza o acaba una situación» waits for one of his, on his days and hours; with none, it says where to make it", async ({
  page,
  browser,
}) => {
  const situations = [situation(1, "En el coche"), situation(2, "En el gimnasio")];
  await openApp(page, "/?still", { automations: [DRIVING as never], agent: BEFORE(), situations });
  await openCanvas(page, DRIVING.name, 1);
  await openStep(page, "s_situacion");
  await param(page, "situation").getByRole("combobox").selectOption({ label: "En el coche" });
  await param(page, "when").getByRole("combobox").selectOption({ label: "Al acabar" });
  await param(page, "days").getByRole("checkbox", { name: "Lunes" }).check();
  await expect(view(page)).toContainText("Solo la primera vez de cada día");
  await expect
    .poll(async () => (await lastDraft(page, DRIVING.id))?.steps[0]?.params)
    .toMatchObject({ situation: "s_1", when: "ended", days: ["monday"] });
  await grown(view(page));
  await page.screenshot({ path: "e2e-boni/screenshots/situations-step.png" });

  const none = await browser.newPage();
  await openApp(none, "/?still", {
    automations: [DRIVING as never],
    agent: BEFORE(),
    situations: [],
  });
  await openCanvas(none, DRIVING.name, 1);
  await openStep(none, "s_situacion");
  await expect(param(none, "situation")).toContainText("Aún no tienes ninguna situación");
  await param(none, "situation").getByRole("button", { name: "Crear en Ajustes" }).click();
  await expect(modal(none).getByRole("tab", { name: "Situaciones" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await none.close();
});

test("D-179 · the trigger starts «Solo si también está en curso» another of his, chosen by its name, and «Siempre» takes that away", async ({
  page,
}) => {
  const situations = [situation(1, "En la oficina"), situation(2, "En el coche")];
  await openApp(page, "/?still", {
    automations: [withSituation("s_1")],
    agent: BEFORE(),
    situations,
  });
  await openCanvas(page, DRIVING.name, 1);
  await openStep(page, "s_situacion");
  const only = param(page, "only").getByRole("combobox");
  await expect(only).toHaveValue("");
  await only.selectOption({ label: "En el coche" });
  await expect(view(page)).toContainText("si acabó hace menos de media hora");
  const kept = async () => (await lastDraft(page, DRIVING.id))?.steps[0]?.params.only;
  await expect.poll(kept).toBe("s_2");
  await grown(view(page));
  await page.screenshot({ path: "e2e-boni/screenshots/situations-only.png" });
  await only.selectOption({ label: "Siempre" });
  await expect.poll(async () => (await kept()) || null).toBeNull();
});

const withSituation = (id: string, publish: object = {}) =>
  ({
    ...DRIVING,
    steps: [{ ...DRIVING.steps[0], params: { ...DRIVING.steps[0]?.params, situation: id } }],
    ...publish,
  }) as never;

test("D-127 · the trigger's situation chosen with the server down stays and is saved after; Esc closes the step with it, Ctrl+Z takes it away, and changed in another tab it is his to decide", async ({
  page,
}) => {
  const situations = [situation(1, "En el coche"), situation(2, "En el gimnasio")];
  await openApp(page, "/?still", {
    automations: [withSituation("s_1")],
    agent: BEFORE(),
    situations,
  });
  await openCanvas(page, DRIVING.name, 1);
  await openStep(page, "s_situacion");
  const pick = param(page, "situation").getByRole("combobox");
  const kept = async () => (await lastDraft(page, DRIVING.id))?.steps[0]?.params.situation ?? "s_1";
  // From the list to «Ver en Ajustes», and to the next.
  await pick.focus();
  await page.keyboard.press("Tab");
  await expect(
    param(page, "situation").getByRole("button", { name: "Ver en Ajustes" }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(param(page, "when").getByRole("combobox")).toBeFocused();
  await serverDown(page, true);
  await pick.selectOption({ label: "En el gimnasio" });
  await expect(saved(page)).toContainText("Sin guardar");
  await serverDown(page, false);
  await pick.press("Escape");
  await page.keyboard.press("Escape");
  await expect(view(page)).toHaveCount(0);
  await saved(page).getByRole("button", { name: "Reintentar" }).click();
  await expect(saved(page)).toHaveText("Guardado");
  expect(await kept()).toBe("s_2");
  await page.keyboard.press("Control+z");
  await expect.poll(kept).toBe("s_1");
  await expect(saved(page)).toHaveText("Guardado");
  await openStep(page, "s_situacion");
  await expect(pick).toHaveValue("s_1");
  // Another tab renames the automation meanwhile: this one's change is refused and kept.
  const path = `api/agent/automations/${DRIVING.id}`;
  const { rev, automation } = (await elsewhere(page, "GET", path)).body;
  const renamed = { ...automation, name: "Otra cosa" };
  await elsewhere(page, "PUT", `${path}/draft`, { automation: renamed, rev });
  await pick.selectOption({ label: "En el gimnasio" });
  await expect(saved(page)).toContainText("Cambiada en otro sitio");
  await expect(pick).toHaveValue("s_2");
});

test("D-127 · a trigger whose situation is gone says so in its step, and cannot be published", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    automations: [
      withSituation("s_9", {
        publish: {
          blocks: [
            {
              code: "situation.unknown",
              step: "s_situacion",
              param: "situation",
              severity: "error",
            },
          ],
        },
      }),
    ],
    agent: BEFORE(),
    situations: [situation(1, "En el coche")],
  });
  await openCanvas(page, DRIVING.name, 1);
  await openStep(page, "s_situacion");
  const pick = param(page, "situation").getByRole("combobox");
  await expect(pick.locator("option:checked")).toHaveText("Ya no existe");
  await expect(pick).toHaveAttribute("aria-invalid", "true");
  await page.keyboard.press("Escape");
  await page.locator(".auto-head").getByRole("button", { name: "Publicar", exact: true }).click();
  const screen = page.locator(".auto-modal");
  await expect(screen.locator("li.bad")).toContainText("Esa situación ya no existe: elige otra");
  await expect(screen.getByRole("button", { name: "Publicar versión 1" })).toBeDisabled();
});

test("D-127 · in English at a phone's width, the trigger is read whole", async ({ browser }) => {
  const page = await browser.newPage({
    viewport: { width: 360, height: 740 },
    hasTouch: true,
    isMobile: true,
  });
  await openApp(page, "/?still", {
    automations: [withSituation("s_1")],
    agent: BEFORE(),
    language: "en",
    situations: [situation(1, "In the car"), situation(2, "At the office")],
  });
  await page
    .locator(".m-tabs")
    .getByRole("button", { name: /^Pages/ })
    .tap();
  await page.locator(".m-item-main", { hasText: "Automations" }).tap();
  await page.getByText(DRIVING.name, { exact: true }).first().tap();
  await card(page, "s_situacion").tap();
  await expect(view(page)).toContainText("When it begins");
  await expect(param(page, "situation").getByRole("combobox")).toHaveValue("s_1");
  await expect(view(page)).toContainText("the first time each day");
  await expect(param(page, "only")).toContainText("Only if this is going on too");
  expect(await view(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await page.close();
});
