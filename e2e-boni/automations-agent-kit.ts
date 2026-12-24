/**
 * What the specs of an automation's AI steps share (automations-ai.spec.ts, automations-agent.spec.ts): «Ordenar
 * tareas», with its «Agente» «Analista», what «Modelo» offers, and the ways to its view, its connections and the drafts
 * the app saved. Not a spec: Playwright runs none of it.
 */
import { expect, type Page } from "@playwright/test";
import { FLOW_CATALOG, FLOW_CHECK, FLOW_DETAIL, FLOWS, MAP, MODELS } from "./agent-scenarios.ts";
import { TESTED } from "./automation-data.ts";
import { openApp } from "./fixtures.ts";

/** What the flows of before need to be listed and opened (agent-scenarios.ts). */
export const BEFORE = () => ({
  "GET api/agent/models": [MODELS],
  "GET api/agent/map": [MAP],
  "GET api/agent/flows": [FLOWS],
  "GET api/agent/flows/:id": [{ ...FLOW_DETAIL, enabled: true }],
  "GET api/agent/flows/catalog": [FLOW_CATALOG],
  "POST api/agent/flows/check": [FLOW_CHECK],
  "PUT api/agent/flows/:id/enabled": [{ ...FLOW_DETAIL, enabled: false }],
});
/**
 * «Modelo»'s choices for an «Agente» (`GET api/agent/models/choices?kind=agent`, §5.16): the account's, his tags each
 * with the model it would take (one without a model, one expired), then the models offered for its kind.
 */
export const GRANDE = "anthropic:claude-ejemplo-grande";
export const RAPIDO = "anthropic:claude-ejemplo-rapido";
export const ABIERTO = "openrouter:ejemplo/modelo-abierto:zdr";
export const choiceOf = (id: string, model: string, connection: string, zdr = false) => ({
  id,
  model,
  connection,
  zdr,
  privacy: zdr ? "keeps-nothing" : "deletes-in-30-days",
  server: false,
});
export const CHOICES = {
  kind: "agent",
  account: { value: null, answers: GRANDE },
  tags: [
    { id: "tag:rapido0000000001", name: "Rápido", answers: RAPIDO, state: "ok" },
    { id: "tag:vacia000000000001", name: "Para revisar", answers: null, state: "no-model" },
    { id: "tag:vieja000000000001", name: "De antes", answers: GRANDE, state: "expired" },
  ],
  models: [
    choiceOf(GRANDE, "claude-ejemplo-grande", "anthropic"),
    choiceOf(RAPIDO, "claude-ejemplo-rapido", "anthropic"),
    choiceOf(ABIERTO, "ejemplo/modelo-abierto", "openrouter", true),
  ],
  personal: true,
};
export const AGENT = () => ({ ...BEFORE(), "GET api/agent/models/choices": [CHOICES] });
export const FIVE_MIN = 5 * 60_000;
export const AGENT_ID = "s_01janalista";
/** «Tareas» read and its creations asked, «Como mucho 20» as a hand takes it out of «No» (AU-196). */
export const TAREAS = (more: Record<string, unknown> = {}) => ({
  collection: "tareas",
  read: {},
  create: { mode: "ask", limit: 20 },
  update: false,
  remove: false,
  ...more,
});
/** «Ordenar tareas»: the trigger and an «Agente» «Analista» with `connections` and `params`. */
export const ordering = (
  id: string,
  connections: unknown[] = [TAREAS()],
  params: Record<string, unknown> = {},
) => ({
  id,
  name: "Ordenar tareas",
  updated: 1761990000000,
  steps: [
    TESTED.steps[0],
    {
      id: AGENT_ID,
      name: "Analista",
      type: "agent",
      params: { instructions: "Ordena las tareas abiertas por día", ...params },
      ...(connections.length ? { connections } : {}),
    },
  ],
  arrows: [{ from: { step: "s_inicio", output: "main" }, to: { step: AGENT_ID, input: "main" } }],
  places: [
    { step: "s_inicio", x: 0, y: 0 },
    { step: AGENT_ID, x: 300, y: 0 },
  ],
});

export const card = (page: Page, id: string) => page.locator(`.auto-card[data-step="${id}"]`);
export const view = (page: Page) => page.locator(".auto-view");
export const param = (page: Page, key: string) =>
  view(page).locator(`.auto-param[data-param="${key}"]`);
export const table = (page: Page) => param(page, "connections");
export const rowOf = (page: Page, key: string) =>
  table(page).locator(`tr[data-collection="${key}"]`);
export const cellOf = (page: Page, key: string, action: string) =>
  rowOf(page, key).locator(`.auto-conn-cell[data-action="${action}"]`);
export const limitsOf = (page: Page, key: string) =>
  table(page).locator(`.auto-conn-limits[data-collection="${key}"]`);
export const salida = (page: Page) => view(page).getByRole("region", { name: "Salida" });
/** The list of «Automatizaciones», opened from the sidebar, and `name` opened from it with its `steps` boxes. */
export async function openCanvas(page: Page, name: string, steps: number) {
  await page
    .locator(".sidebar")
    .getByRole("button", { name: "Automatizaciones", exact: true })
    .click();
  await page.locator(".db-table tbody tr").getByText(name, { exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Nombre de la automatización" })).toHaveValue(
    name,
  );
  await expect(page.locator(".auto-card")).toHaveCount(steps);
}
export async function openStep(page: Page, id: string) {
  await card(page, id).dblclick();
  await expect(view(page)).toHaveAttribute("data-step", id);
}
/** «Ordenar tareas» opened, with its «Agente» open; the agenda's collections are there. */
export async function openAgent(page: Page, automation: unknown) {
  await openApp(page, "/?still", {
    automations: [automation as never],
    agent: AGENT(),
    agenda: true,
  });
  await openCanvas(page, "Ordenar tareas", 2);
  await openStep(page, AGENT_ID);
}
/** The drafts the app saved of `id`, as the mock received them. */
export const drafts = (page: Page, id: string) =>
  page.evaluate(
    (st) =>
      ((window as unknown as { __bodies?: string[] }).__bodies ?? [])
        .filter((b) => b.startsWith(st))
        .map(
          (b) =>
            JSON.parse(b.slice(st.length)).automation as {
              steps: {
                id: string;
                params: Record<string, unknown>;
                connections?: Record<string, unknown>[];
              }[];
            },
        ),
    `PUT api/agent/automations/${id}/draft `,
  );
export const lastAgent = async (page: Page, id: string) =>
  (await drafts(page, id)).at(-1)?.steps.find((s) => s.id === AGENT_ID) ?? null;
export const lastConnection = async (page: Page, id: string, key: string) =>
  (await lastAgent(page, id))?.connections?.find((c) => c.collection === key) ?? null;
