/**
 * The register of the three families of faults that came back most (D-150, task 398): a window that lets the keyboard
 * out, something deleted that does not come back, and a save that fails in silence. Each family has one test over the
 * real server (families.spec.ts) that goes through its steps; a unit test of Boni's web app reads this file and the
 * code, and fails when a new window or a new route that saves or deletes is in none of them. Only data: no imports.
 *
 * What to do with a new one: a step in that spec, or a spec that breaks its route on purpose (`fault`, `__status`),
 * which is found by itself. Only what cannot be tested so is written here, saying why. It looks at the routes that say
 * what they do (`PUT`, `DELETE`): one that saves or deletes with a `POST` is for who writes it to remember.
 */

/** All of «Ajustes → Bancos» goes through one function, which that test breaks. */
const BANKS = "banks-settings.spec.ts › said, and nothing on screen changes";

/**
 * The routes that save or delete with no step and no broken answer in a spec: where they are looked at, or why not.
 * Several that one function of the screen sends have the test of that function. `nobody`: no app asks for it yet, by that
 * method of the client or that path; the screen that begins to is the one that breaks it.
 */
export const ELSEWHERE: Record<string, { test: string } | { why: string } | { nobody: string }> = {
  "PUT /api/agent/automations/:id/layout": {
    test: "automations.spec.ts › one that does not arrive says «Sin guardar · Reintentar» and is saved",
  },
  "DELETE /api/agent/automations/packages/:pack": {
    test: "automations-packages.spec.ts › «Quitar» says what stays and why, and «Deshacer» brings it back",
  },
  "DELETE /api/agent/banks/:id": {
    test: "banks-settings.spec.ts › disconnecting asks first, Esc closes without doing it",
  },
  "DELETE /api/push": {
    why: "The phone's own subscription to the notices, which no person deletes",
  },
  "PUT /api/push": { why: "The phone's own subscription to the notices, which no person writes" },
  "DELETE /api/shared/:owner/:type/rows/:id": {
    test: "shared.spec.ts › added by its name, ticked, changed, deleted and each undone",
  },
  "DELETE /api/v1/shortcuts/:id": {
    test: "mobile.spec.ts › edit from their menu (or a long press); deleting waits for Undo",
  },
  "DELETE /api/agent/banks/app": { test: BANKS },
  "PUT /api/agent/banks/alone": { test: BANKS },
  "PUT /api/agent/banks/accounts/:key": {
    test: "banks-settings.spec.ts › one refused stays to be mended",
  },
  "DELETE /api/observations/cuts/:cut": {
    test: "recorded.spec.ts › what the server refuses is said and nothing changes",
  },
  "PUT /api/observations/:series/place": { why: "Boni Calendar's: e2e/where.spec.ts breaks it" },
  // The phone's app sends them, not the page (CallTrialsTest.kt tries them refused): what it says of it then.
  "PUT /api/data/calls/trials": {
    test: "android.spec.ts › what fails with a call he tried is said",
  },
  "PUT /api/data/calls/trials/:id/sound": {
    test: "android.spec.ts › what fails with a call he tried is said",
  },
  "PUT /api/data/memories/:id": {
    test: "memory.spec.ts › is said on it, and what was written stays",
  },
  "PUT /api/shared/:owner/:type/rows/:id": {
    test: "shared.spec.ts › refused, with no network or with no answer, what was written stays",
  },
  "PUT /api/agent/models/roles/:role": { nobody: "models/roles" },
  "PUT /api/agent/models/tags/:tag": { nobody: "renameTag" },
  "PUT /api/data/audit/settings": { nobody: "audit/settings" },
  "PUT /api/v1/charts/order": { nobody: "orderCharts" },
  "PUT /api/v1/shortcuts/order": { nobody: "orderShortcuts" },
  "PUT /api/v1/widgets/:id": { nobody: "updateWidget" },
  "PUT /api/account/externals": { why: "Boni Calendar's, with its own suite" },
  "PUT /api/account/prefs": { why: "Boni Calendar's, with its own suite" },
  "PUT /api/collections/reminders": { why: "Boni Calendar's, with its own suite" },
};

/**
 * The files that draw a window, a menu or a sheet of their own (`role="dialog"`), with how many and where their keys are
 * tried: the steps of the spec, or a test. One made with `Modal`, `BottomSheet`, `PopButton` or `AnchoredBox` has the
 * keys of those and needs nothing here: a new window is made with them.
 */
export const WINDOWS: Record<string, { n: number; steps?: string[]; test?: string }> = {
  "MobileApp.tsx": {
    n: 1,
    test: "mobile.spec.ts › is a sheet over the whole screen: it scrolls to its end, Back and Esc put it away",
  },
  "components/AutomationModal.tsx": { n: 1, steps: ["Funciones", "Publicar"] },
  "components/AutomationStepView.tsx": {
    n: 1,
    test: "automations.spec.ts › its view opens as it is added, and Esc leaves it selected on the canvas",
  },
  "components/Chat.tsx": {
    n: 2,
    test: "mobile.spec.ts › its conversations in a drawer, Back closes it",
  },
  "components/History.tsx": {
    n: 1,
    test: "mobile.spec.ts › is a sheet over the whole screen: it scrolls to its end, Back and Esc put it away",
  },
  "components/Images.tsx": {
    n: 2,
    test: "low-files.spec.ts › a large image closed with Esc gives the keyboard back to the image",
  },
  "components/MobileParts.tsx": {
    n: 1,
    test: "focus.spec.ts › a sheet takes the focus and keeps Tab",
  },
  "components/MovePage.tsx": { n: 1, steps: ["Mover a"] },
  "components/PageView.tsx": {
    n: 1,
    test: "mediums-slash-images.spec.ts › the question of where a file goes takes the keys",
  },
  "components/Popover.tsx": {
    n: 3,
    test: "families.spec.ts › every menu of the main screens closes with Esc, only it",
  },
  "components/Protection.tsx": { n: 2, steps: ["Una parte con otro nivel", "Desbloquear"] },
  "components/QuickFind.tsx": { n: 2, steps: ["Buscar", "Papelera"] },
  "components/SettingsModal.tsx": { n: 1, steps: ["Ajustes"] },
};
