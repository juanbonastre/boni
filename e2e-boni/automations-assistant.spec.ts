/**
 * The assistant running the owner's automations (docs/automatizaciones.md AU-142, phase F18), on the screen: «El
 * asistente» in «La pueden iniciar», the card he says yes on, the automation's question in the conversation, why one was
 * not run, and what a turn says that waits for it or that got no answer. What the server lets run, and what it gives
 * back, is apps/server/src/automations/assistantRuns.test.ts's; the whole way over the real server,
 * e2e-boni-desktop/automations-assistant.spec.ts.
 */
import { expect, type Page, test } from "@playwright/test";
import { step } from "./automation-data.ts";
import { BEFORE, lastDraft, openCanvas, openStep, param, press, SHOTS } from "./automations-kit.ts";
import { emit, fault, type Options, openApp, recorded } from "./fixtures.ts";

const ID = "a_01jx9cierre7n9q2r4t6v8w0y1";
/** Its name as someone may write it: painted letter by letter (A-01). */
const NAME =
  "<b>Cerrar</b> **el mes** con un nombre largo que no cabe en una línea de la conversación";
const OPENS = "El asistente";
const automation = (startFrom?: string[]) => ({
  id: ID,
  name: "Cerrar el mes",
  updated: 1761900000000,
  steps: [
    step("s_inicio", "Disparado por el usuario", "manual", startFrom ? { startFrom } : {}),
    step("s_01jfiltrar", "Filtrar", "filter"),
  ],
  arrows: [],
  places: [
    { step: "s_inicio", x: 0, y: 0 },
    { step: "s_01jfiltrar", x: 300, y: 0 },
  ],
});
const openPanel = async (page: Page, from: string[] | undefined, more: Partial<Options> = {}) => {
  await openApp(page, "/?still", { automations: [automation(from)], agent: BEFORE(), ...more });
  await openCanvas(page, "Cerrar el mes", 2);
  await openStep(page, "s_inicio");
};

const v = (value: unknown, integrity: string) => ({
  t: "v",
  value,
  integrity,
  confidentiality: "personal",
  sources: ["turn"],
});
const turn = (o: Record<string, unknown> = {}) => ({
  run: "r-1",
  status: "done",
  replies: [],
  pending: null,
  proposals: [],
  notices: [],
  error: null,
  ...o,
});
const text = (words: string) => ({ component: "text", data: { template: v(words, "own") } });
const CARD = {
  kind: "confirm",
  id: "c1",
  view: {
    tool: "automations.run",
    title: "Ejecutar automatización",
    rows: [
      {
        arg: "id",
        role: "option",
        value: ID,
        detail: NAME,
        integrity: "model",
        sources: ["model"],
        marks: [],
      },
      {
        arg: "fields.mes",
        role: "content",
        name: "Mes",
        value: "2026-11",
        integrity: "model",
        sources: ["model"],
        marks: [],
      },
      {
        arg: "fields.importe",
        role: "content",
        name: "Importe",
        value: "",
        empty: true,
        integrity: "own",
        sources: [],
        marks: [],
      },
    ],
  },
};
const QUESTION = {
  kind: "ask",
  id: "ar_1/s_01jpregunta:0",
  control: "choice",
  closed: true,
  prompt: v("¿Lo cierro ya?", "own"),
  options: [v("Sí, ciérralo", "own"), v("Todavía no", "own")],
};
const box = (page: Page) =>
  page.getByRole("textbox", { name: /^(Escribe a Boni|Write to Boni)…$/ });
async function ask(page: Page, words = "ejecuta el cierre de noviembre") {
  if (!(await box(page).isVisible()))
    await page
      .getByRole("button", { name: /^(Conversación|Conversation)/ })
      .first()
      .click();
  await box(page).fill(words);
  await box(page).press("Enter");
}
const last = (page: Page) => page.locator(".turn").last();
const asked = async (page: Page, on: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(on)).length;

test("AU-142 · AU-111 · «El asistente» in «La pueden iniciar», by the keyboard: ticked and unticked, Ctrl+Z takes it back, Esc closes, and it is kept", async ({
  page,
}) => {
  await openPanel(page, undefined);
  const mine = param(page, "startFrom").getByRole("checkbox", { name: OPENS });
  await expect(mine).not.toBeChecked();
  // From the box before it, with Tab.
  await param(page, "startFrom").getByRole("checkbox", { name: "Otras automatizaciones" }).focus();
  await page.keyboard.press("Tab");
  await expect(mine).toBeFocused();
  await page.keyboard.press("Space");
  const kept = async () => (await lastDraft(page, ID))?.steps[0]?.params?.startFrom;
  await expect.poll(kept).toEqual(["assistant"]);
  await page.screenshot({ path: `${SHOTS}/asistente-opcion.png` });
  // The first Esc leaves the field and the second closes the step (AU-68), as in any other field of it.
  await press(page, "Escape");
  await press(page, "Escape");
  await expect(param(page, "startFrom")).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect.poll(kept).toBeUndefined();
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(kept).toEqual(["assistant"]);
  await openStep(page, "s_inicio");
  await expect(mine).toBeChecked();
});

test("AU-142 · with a server of before it is not offered; one that has it ticked keeps it in sight", async ({
  page,
  context,
}) => {
  await openPanel(page, undefined, { beforeAssistant: true });
  await expect(param(page, "startFrom")).toContainText("Páginas");
  await expect(param(page, "startFrom")).not.toContainText(OPENS);
  const other = await context.newPage();
  await openPanel(other, ["assistant"], { beforeAssistant: true });
  await expect(param(other, "startFrom").getByRole("checkbox", { name: OPENS })).toBeChecked();
});

test("AU-142 · AU-222 · his yes on a card that names it and each field, its question in the conversation with only its own answers, and its answer there; reloaded meanwhile, the question is still there", async ({
  page,
  context,
}) => {
  const waiting = turn({ status: "waiting", pending: QUESTION });
  const agent = {
    ...BEFORE(),
    "POST api/agent/turn": [turn({ status: "waiting", pending: CARD })],
    "POST api/agent/confirm": [waiting],
    "POST api/agent/answer": [turn({ replies: [text("Cerrado con 12 movimientos.")] })],
  };
  await openApp(page, "/?still", { agent });
  await ask(page);
  const card = page.locator(".confirm-card");
  await expect(card).toContainText("Automatización");
  await expect(card).toContainText(NAME);
  await expect(card).not.toContainText(ID);
  await expect(card.locator(".confirm-row").nth(1)).toContainText("Mes");
  await expect(card.locator(".confirm-row").nth(1)).toContainText("2026-11");
  // What it asks for and the plan gave no value is there too, said as such.
  await expect(card.locator(".confirm-row").nth(2)).toHaveText("ImporteSin valor");
  await page.screenshot({ path: `${SHOTS}/asistente-tarjeta.png` });
  await card.getByRole("button", { name: /^Sí/ }).click();
  const question = page.locator(".ask");
  await expect(question).toContainText("¿Lo cierro ya?");
  await expect(question.getByRole("button", { name: "Otra…" })).toHaveCount(0);
  await question.getByRole("button", { name: "Sí, ciérralo" }).click();
  await expect(last(page)).toContainText("Cerrado con 12 movimientos.");
  const answers = (await recorded(page)).requests.filter((r) =>
    r.startsWith("POST api/agent/answer "),
  );
  expect(answers).toHaveLength(1);
  expect(answers[0]).toContain('"ask":"ar_1/s_01jpregunta:0"');
  expect(answers[0]).toContain('"choice":0');

  // Read back from the server, as after a reload.
  const again = await context.newPage();
  await openApp(again, "/?still", {
    files: {
      "boni-window.json": JSON.stringify({ mode: "float", conversation: "k_1", drafts: {} }),
    },
    agent: {
      ...agent,
      "GET api/agent/conversations/k_1": [
        {
          conversation: { id: "k_1", title: "Cierre", model: "", last: 1761900000000 },
          turns: [{ id: "t_1", request: "ejecuta el cierre", at: 1761900000000, ...waiting }],
        },
      ],
    },
  });
  await again.locator(".ask").getByRole("button", { name: "Sí, ciérralo" }).click();
  await expect(last(again)).toContainText("Cerrado con 12 movimientos.");
});

test("AU-142 · its card says a day, a moment and a box in words, never the number or the «true» the automation takes", async ({
  page,
}) => {
  const row = (key: string, name: string, value: string, more: object) => ({
    arg: `fields.${key}`,
    role: "content",
    name,
    value,
    integrity: "model",
    sources: ["model"],
    marks: [],
    ...more,
  });
  const rows = [
    CARD.view.rows[0],
    row("hora", "Hora", "1794909600000", { when: { day: "2026-11-17", start: "10:00" } }),
    row("dia", "Día", "2027-01-08", { when: { day: "2027-01-08" } }),
    row("ok", "Conforme", "true", { box: true }),
    row("copia", "Con copia", "false", { box: true }),
  ];
  const pending = { ...CARD, view: { ...CARD.view, rows } };
  await openApp(page, "/?still", {
    agent: { ...BEFORE(), "POST api/agent/turn": [turn({ status: "waiting", pending })] },
  });
  await ask(page);
  const value = (i: number) => page.locator(".confirm-card .confirm-row .confirm-value").nth(i);
  await expect(value(1)).toHaveText("mar, 17 nov 2026, 10:00");
  await expect(value(2)).toHaveText("vie, 8 ene 2027");
  await expect(value(3)).toHaveText("Sí");
  await expect(value(4)).toHaveText("No");
  await page.screenshot({ path: `${SHOTS}/asistente-tarjeta-fechas.png` });
});

test("AU-142 · why one was not run, or did not end, is said in words, never as a code; with no connection his yes is not lost", async ({
  page,
}) => {
  const stopped = (error: string) => turn({ status: "stopped", error });
  await openApp(page, "/?still", {
    agent: {
      ...BEFORE(),
      "POST api/agent/turn": [
        stopped("tool-automation-closed"),
        stopped("tool-automation-off"),
        stopped("tool-automation-unpublished"),
        stopped("tool-automation-running"),
        stopped("tool-automation-gone"),
        stopped("tool-automation-fields"),
        stopped("tool-flow-converted"),
        stopped("automation-failed"),
        stopped("automation-failed:model-no-credit"),
        stopped("automation-cancelled"),
        stopped("tool-automation-changed"),
        stopped("nothing-pending"),
        stopped("run-expired"),
        turn({ status: "waiting", pending: CARD }),
      ],
      "POST api/agent/confirm": [turn({ replies: [text("Cerrado.")] })],
    },
  });
  for (const words of [
    "marca «El asistente» en «La pueden iniciar»",
    "está desactivada",
    "no está publicada",
    "ya está en marcha",
    "ya no está",
    "no le vale uno de los datos",
    "marca «El asistente» en «La pueden iniciar»",
    "En sus ejecuciones se ve por qué",
    "La automatización no ha terminado.",
    "Has cancelado la automatización",
    "Se publicó otra versión de esa automatización",
    "Esa pregunta ya no espera respuesta: ya se contestó",
    "Esa pregunta ya no espera respuesta: ya se contestó",
  ]) {
    await ask(page);
    await expect(last(page).locator(".turn-error")).toContainText(words);
    await expect(last(page)).not.toContainText(/automation|flow-|model-|pending|expired/);
  }
  await ask(page);
  await fault(page, { on: "POST api/agent/confirm" });
  await last(page).locator(".confirm-card").getByRole("button", { name: /^Sí/ }).click();
  await expect(last(page).locator(".turn-error")).toBeVisible();
  await fault(page, null);
  await last(page).locator(".confirm-card").getByRole("button", { name: /^Sí/ }).click();
  await expect(last(page)).toContainText("Cerrado.");
});

test("AU-142 · AU-119 · a turn that waits with nothing to press takes the answer by itself, and asks the server for nothing more; one with no answer says «Hecho.»", async ({
  page,
}) => {
  const kept = (o: Record<string, unknown>) => ({
    conversation: { id: "k_1", title: "Cierre", model: "", last: 1761900000000 },
    turns: [{ id: "t_1", request: "ejecuta el cierre", at: 1761900000000, ...turn(o) }],
  });
  const READ = "GET api/agent/conversations/k_1";
  await openApp(page, "/?still", {
    files: {
      "boni-window.json": JSON.stringify({ mode: "float", conversation: "k_1", drafts: {} }),
    },
    agent: {
      ...BEFORE(),
      [READ]: [
        kept({ status: "waiting" }),
        kept({ status: "waiting" }),
        kept({ replies: [text("Cerrado tras una hora.")] }),
      ],
      "POST api/agent/turn": [turn()],
    },
  });
  const tick = (minute: number) => emit(page, { type: "tick", minute, queue: false });
  await expect(last(page)).toContainText("En espera: la respuesta saldrá aquí.");
  await tick(1);
  await expect.poll(() => asked(page, READ)).toBe(2);
  // Its run's own event, as the desktop passes it on.
  await emit(page, { type: "run", automation: ID, run: "ar_1", state: "done" });
  await expect(last(page)).toContainText("Cerrado tras una hora.");
  await expect(last(page)).not.toContainText("En espera");
  await tick(2);
  expect(await asked(page, READ)).toBe(3);
  await ask(page);
  await expect(last(page)).toContainText("Hecho.");
  expect(await asked(page, READ)).toBe(3);
});

test("AU-142 · AU-222 · its question answered on another device goes from the conversation open here as its run ends; another run's end takes nothing away", async ({
  page,
}) => {
  const kept = (o: Record<string, unknown>) => ({
    conversation: { id: "k_1", title: "Cierre", model: "", last: 1761900000000 },
    turns: [{ id: "t_1", request: "ejecuta el cierre", at: 1761900000000, ...turn(o) }],
  });
  const before = (o: Record<string, unknown>) => {
    const k = kept(o);
    const first = { id: "t_0", request: "hola", at: 1761800000000 };
    return {
      ...k,
      turns: [{ ...first, ...turn({ run: "r-0", replies: [text("Dime.")] }) }, ...k.turns],
    };
  };
  const READ = "GET api/agent/conversations/k_1";
  await openApp(page, "/?still", {
    files: {
      "boni-window.json": JSON.stringify({ mode: "float", conversation: "k_1", drafts: {} }),
    },
    agent: {
      ...BEFORE(),
      [READ]: [
        before({ status: "waiting", pending: QUESTION }),
        before({ replies: [text("Cerrado desde el móvil.")] }),
      ],
    },
  });
  await expect(page.locator(".ask")).toContainText("¿Lo cierro ya?");
  // He is writing over another message meanwhile: nothing of it goes.
  await page.locator(".turn").first().getByRole("button", { name: "Editar" }).click();
  await page.locator(".turn-edit textarea").fill("hola, a medio escribir");
  await emit(page, { type: "run", automation: ID, run: "ar_otra", state: "done" });
  await emit(page, { type: "tick", minute: 1, queue: false });
  await expect(page.locator(".ask")).toBeVisible();
  expect(await asked(page, READ)).toBe(1);
  await emit(page, { type: "run", automation: ID, run: "ar_1", state: "done" });
  await expect(last(page)).toContainText("Cerrado desde el móvil.");
  await expect(page.locator(".ask")).toHaveCount(0);
  await expect(page.locator(".turn-edit textarea")).toHaveValue("hola, a medio escribir");
});

test("AU-142 · in English the option has its name, and on a phone the card and why one was not run fit the screen", async ({
  page,
  context,
}) => {
  await openApp(page, "/?still", {
    language: "en",
    automations: [automation()],
    agent: BEFORE(),
  });
  await page.locator(".sidebar").getByRole("button", { name: "Automations", exact: true }).click();
  await page.locator(".db-table tbody tr").getByText("Cerrar el mes", { exact: true }).click();
  await openStep(page, "s_inicio");
  await expect(param(page, "startFrom")).toContainText("The assistant");

  const phone = await context.newPage();
  await phone.setViewportSize({ width: 360, height: 740 });
  await openApp(phone, "/?still", {
    language: "en",
    agent: {
      ...BEFORE(),
      "POST api/agent/turn": [
        turn({ status: "waiting", pending: CARD }),
        turn({ status: "stopped", error: "tool-automation-closed" }),
      ],
      "POST api/agent/confirm": [turn({ status: "waiting", pending: QUESTION })],
      "POST api/agent/answer": [turn()],
    },
  });
  await phone.locator(".m-tabs").getByRole("button", { name: /^Boni/ }).click();
  const wide = () =>
    last(phone).evaluate(
      (el) =>
        [...el.querySelectorAll("*")].filter((x) => {
          const r = x.getBoundingClientRect();
          return r.width > 0 && (r.right > innerWidth + 0.5 || r.left < -0.5);
        }).length,
    );
  await ask(phone);
  await expect(phone.locator(".confirm-card")).toContainText(NAME);
  await expect(phone.locator(".confirm-card")).toContainText("Automation");
  expect(await wide()).toBe(0);
  await phone.screenshot({ path: `${SHOTS}/asistente-movil.png` });
  await phone.locator(".confirm-card .btn.primary").click();
  await expect(phone.locator(".ask")).toContainText("¿Lo cierro ya?");
  expect(await wide()).toBe(0);
  await phone.locator(".ask").getByRole("button", { name: "Todavía no" }).click();
  await expect(last(phone)).toContainText("Done.");
  await ask(phone);
  await expect(last(phone).locator(".turn-error")).toContainText("tick «The assistant»");
  expect(await wide()).toBe(0);
});
