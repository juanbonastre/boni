import { expect, type Locator, type Page, test } from "@playwright/test";
import { FORMAT } from "../packages/automations/src/format.ts";
import { goTo, reload, row, toast, tree, type World, world } from "./windows-kit.ts";

/**
 * One test per family of faults, not per screen (D-150, task 398), over the real server: a window keeps the keyboard
 * and Esc closes only it; what is deleted is in «Papelera» and Ctrl+Z brings it back; a save that fails is said, and
 * the screen shows what there is. Something new of a family is a step here, or is in the register (families.ts).
 */
let w: World;
let p: Page;
/** An automation of his that does nothing. */
let repaso = "";
/** Another, published and on. */
let riego = "";

const automation = async (name: string, startFrom: string[]) => {
  const params = { fields: [], startFrom };
  const steps = [{ id: "s_inicio", name: "Inicio", type: "manual", params }];
  const made = await w.api("POST", "agent/automations", {
    automation: { format: FORMAT, id: "", version: 0, name, steps, arrows: [], settings: {} },
  });
  return made.id as string;
};

test.beforeAll(async () => {
  const fields = { lugar: "text" } as const;
  w = await world(
    [
      {
        key: "libro",
        name: "Libros",
        folder: "libros/",
        fields: { ...fields, estado: { type: "select", options: ["Pendiente", "Leído"] } },
      },
      { key: "apunte", name: "Apuntes", folder: "apuntes/", fields },
      { key: "secreto", name: "Secretos", folder: "secretos/", fields },
      { key: "vacia", name: "Vacía", folder: "vacia/", fields },
      { key: "casa", name: "Casa", folder: "casa/", fields },
      {
        key: "encargo",
        name: "Encargos",
        folder: "encargos/",
        fields: { ...fields, hecho: "checkbox" },
      },
    ],
    {
      "libros/a.md": "# Rayuela\n\nTexto.\n",
      "libros/b.md": "# Ficciones\n",
      "apuntes/a.md": "# Reunión\n",
      "secretos/a.md": "# Clave\n",
    },
  );
  p = w.one;
  await w.api("PUT", "data/types/t_secreto/protection", { level: "private" });
  await w.api("PUT", "agent/visibility/t_apunte", { level: "opaque" });
  await w.api("PUT", "data/types/t_libro/row-ui", {
    views: [
      { id: "v_1", name: "Tabla", layout: "table" },
      { id: "v_2", name: "Por leer", layout: "list" },
    ],
  });
  await w.api("POST", "pages", { title: "Viaje" });
  await w.api("PUT", "data/types/t_encargo/parent", { parent: "t_casa" });
  await w.api("PUT", "data/types/t_casa/row-ui", {
    views: [{ id: "v_d", name: "Diagrama", layout: "diagram" }],
  });
  repaso = await automation("Repaso", []);
  riego = await automation("Riego", ["automation"]);
  await w.api("POST", `agent/automations/${riego}/publish`, { rev: 1 });
  const fn = { name: "iva", about: "", inputs: [], code: "return 7;", tests: [] };
  await w.api("POST", "agent/automations/functions", { fn });
  await w.api("POST", "data/types/t_encargo/rules", {
    filter: [{ field: "f_lugar", op: "is", value: "Casa" }],
    level: "restricted",
  });
  const model = { connection: "anthropic", model: "claude-haiku-4-5", zdr: false };
  await w.api("POST", "agent/models/list", model);
  await reload(p);
  await expect(inTree("Viaje")).toBeVisible();
});
test.afterAll(() => w?.close());
test.afterEach(async () => {
  const info = test.info();
  if (info.status !== info.expectedStatus)
    await p.screenshot({ path: info.outputPath("window.png") }).catch(() => undefined);
  await p.unrouteAll();
  await closeAll();
});

const OPEN = '[role="dialog"]:visible, [role="menu"]:visible';
async function closeAll() {
  for (let i = 0; i < 4 && (await p.locator(OPEN).count()); i++) await p.keyboard.press("Escape");
}
const inTree = (name: string) => tree(p).getByRole("button", { name, exact: true });
/** «Libros», by its table: a view of it may be the one open. */
const books = async () => {
  await goTo(p, "Libros");
  await p.getByRole("tab", { name: "Tabla", exact: true }).click();
};
const side = (name: string) =>
  p.locator(".sidebar").getByRole("button", { name, exact: true }).click();
const pick = (item: string | RegExp) => p.getByRole("menuitem", { name: item }).click();
const menuOf = async (at: Locator, item: string | RegExp) => {
  await at.click({ button: "right" });
  await pick(item);
};
const inAutomations = async (item: string) => {
  await side("Automatizaciones");
  await p.locator("main").getByRole("button", { name: "Más", exact: true }).click();
  await pick(item);
};
const openRepaso = () => openAutomation("Repaso");
const openAutomation = async (name: string) => {
  await side("Automatizaciones");
  await p.locator(".db-table tbody tr").getByText(name, { exact: true }).click();
  await expect(p.locator(".auto-card")).toHaveCount(1);
};
const privacyOf = async (collection: string, item: string | RegExp) => {
  await goTo(p, collection);
  await p.getByRole("button", { name: /^Privacidad: / }).click();
  await pick(item);
};
const columnOf = async (name: string, item: string) => {
  await books();
  await p.locator(".db-table thead").getByRole("button", { name, exact: true }).click();
  await p
    .getByRole("dialog", { name: `Columna «${name}»` })
    .getByRole("menuitem", { name: item })
    .click();
};

// ---------- windows ----------

/** Every window over the rest that this server can open: how he opens it. */
const WINDOWS: Record<string, { open: () => Promise<unknown> }> = {
  Buscar: {
    open: () =>
      p
        .locator(".sidebar")
        .getByRole("button", { name: /^Buscar/ })
        .click(),
  },
  Papelera: { open: () => side("Papelera") },
  Ajustes: { open: () => side("Ajustes") },
  Compartir: { open: () => menuOf(inTree("Libros"), "Compartir…") },
  "Mover a": { open: () => menuOf(inTree("Viaje"), "Mover a…") },
  "Una parte con otro nivel": { open: () => privacyOf("Libros", "Una parte con otro nivel…") },
  Desbloquear: { open: () => privacyOf("Secretos", "Desbloquear…") },
  "Cuándo estás libre": {
    open: async () => {
      await side("Hoy");
      await p.locator("main").getByRole("button", { name: "Cuándo estás libre" }).click();
    },
  },
  Funciones: { open: () => inAutomations("Funciones") },
  Paquetes: { open: () => inAutomations("Paquetes") },
  Eliminadas: { open: () => inAutomations("Eliminadas") },
  "Ajustes de una automatización": {
    open: async () => {
      await openRepaso();
      await p.locator(".auto-head").getByRole("button", { name: "Más", exact: true }).click();
      await pick("Ajustes");
    },
  },
  Publicar: {
    open: async () => {
      await openRepaso();
      await p.locator(".auto-head").getByRole("button", { name: "Publicar", exact: true }).click();
    },
  },
};

/** The windows open, and whether the top one covers the rest and has the focus. */
const onTop = () =>
  p.evaluate((open) => {
    const all = [...document.querySelectorAll(open.replaceAll(":visible", ""))].filter(
      (b) => b.getClientRects().length > 0 && !b.parentElement?.closest('[role="dialog"]'),
    );
    const top = all.at(-1);
    const at = document.activeElement;
    return {
      n: all.length,
      covers: top?.getAttribute("aria-modal") === "true",
      inside: !!top?.contains(at),
      nowhere: !at || at === document.body,
    };
  }, OPEN);

for (const [name, { open }] of Object.entries(WINDOWS))
  test(`D-150 · the window «${name}» takes the focus and keeps Tab, Esc closes only it and gives the focus back`, async () => {
    await open();
    await expect.poll(onTop).toMatchObject({ n: 1, covers: true, inside: true });
    const under = await p.locator("main h1").first().textContent();
    // Backwards from its first control, and on past its last.
    const n = await p.locator('[role="dialog"]').last().locator("button, input, select, a").count();
    for (const key of ["Shift+Tab", ...Array(Math.min(n + 1, 15)).fill("Tab")]) {
      await p.keyboard.press(key);
      expect(await onTop(), `after ${key}`).toMatchObject({ inside: true });
    }
    await p.keyboard.press("Escape");
    await expect.poll(onTop).toMatchObject({ n: 0, nowhere: false });
    await expect(p.locator("main h1").first()).toHaveText(under ?? "");
  });

test("D-150 · every menu of the main screens closes with Esc, only it, and its button has the focus", async () => {
  const tried = new Set<string>();
  const tryAll = async () => {
    const buttons = p.locator("button[aria-haspopup]:visible:enabled");
    for (let i = 0; i < (await buttons.count()); i++) {
      const b = buttons.nth(i);
      const name = (await b.getAttribute("aria-label")) ?? (await b.innerText());
      // One of each: «Más opciones: Libros» and «Más opciones: Viaje» are the same menu.
      const kind = `${await b.getAttribute("class")} ${name.replace(/:.*/, "")}`;
      if (tried.has(kind)) continue;
      tried.add(kind);
      await b.click();
      await expect(b, name).toHaveAttribute("aria-expanded", "true");
      await expect.poll(async () => (await onTop()).n, name).toBe(1);
      await p.keyboard.press("Escape");
      await expect(b, name).toHaveAttribute("aria-expanded", "false");
      await expect(b, name).toBeFocused();
      expect((await onTop()).n, name).toBe(0);
    }
  };
  await books();
  await row(p, "Rayuela").locator(".db-title-open").click();
  await expect(p.locator(".row-doc .blk-input").first()).toBeVisible();
  await tryAll();
  await inTree("Viaje").click();
  await expect(p.getByRole("textbox", { name: "Nombre de la página" })).toHaveValue("Viaje");
  await tryAll();
  await side("Mis datos");
  await expect(p.locator(".db-table tbody tr").first()).toBeVisible();
  await tryAll();
  await openRepaso();
  await tryAll();
  expect(tried.size).toBeGreaterThan(10);
});

// ---------- deletions ----------

const types = async (): Promise<
  {
    id: string;
    name: string;
    rowUi: { views: { name: string }[] };
    fields: { name: string; options?: { name: string }[] }[];
  }[]
> => (await w.api("GET", "data/types")).types;
const libros = async () => (await types()).find((x) => x.id === "t_libro");

/** What he deletes from its menu: how, whether another device still sees it, and its name in «Papelera». */
const DELETIONS: Record<
  string,
  { route: string; act: () => Promise<unknown>; there: () => Promise<boolean>; trash?: string }
> = {
  "a page": {
    route: "DELETE /api/pages/:id",
    act: () => menuOf(inTree("Viaje"), "Borrar página"),
    there: async () =>
      (await w.api("GET", "pages")).pages.some((x: { title: string }) => x.title === "Viaje"),
    trash: "Viaje",
  },
  "a row": {
    route: "DELETE /api/data/rows/:id",
    act: async () => {
      await books();
      await menuOf(row(p, "Ficciones"), "Borrar");
    },
    there: async () => (await w.api("GET", "data/types/t_libro/rows")).rows.length === 2,
    trash: "Ficciones",
  },
  "a column": {
    route: "DELETE /api/data/types/:type/fields/:field",
    act: () => columnOf("lugar", "Borrar"),
    there: async () => !!(await libros())?.fields.some((f) => f.name === "lugar"),
    trash: "lugar",
  },
  "a value of a list": {
    route: "PUT /api/data/types/:type/fields/:field",
    act: async () => {
      await columnOf("estado", "Editar propiedad");
      await pick(/^Valores/);
      await p.getByRole("button", { name: /^(Quitar|Borrar|Eliminar).*Leído/ }).click();
      await expect(p.getByRole("textbox", { name: "Valor «Leído»" })).toHaveCount(0);
    },
    there: async () =>
      !!(await libros())?.fields.some((f) => f.options?.some((o) => o.name === "Leído")),
  },
  "a view": {
    route: "PUT /api/data/types/:type/row-ui",
    act: async () => {
      await books();
      await menuOf(p.getByRole("tab", { name: "Por leer" }), "Eliminar vista");
    },
    there: async () => !!(await libros())?.rowUi.views.some((v) => v.name === "Por leer"),
  },
  "a collection": {
    route: "DELETE /api/data/types/:type",
    act: () => menuOf(inTree("Vacía"), /^Borrar colección/),
    there: async () => (await types()).some((x) => x.name === "Vacía"),
    trash: "Vacía",
  },
  "an automation": {
    route: "DELETE /api/agent/automations/:id",
    act: async () => {
      await side("Automatizaciones");
      await menuOf(p.locator(".db-table tbody tr").filter({ hasText: "Repaso" }), "Borrar");
    },
    there: () => w.has(`agent/automations/${repaso}`),
    trash: "Repaso",
  },
};

for (const [name, d] of Object.entries(DELETIONS))
  test(`D-150 · ${name} deleted ${d.trash ? "is in «Papelera», and " : ""}comes back with Ctrl+Z`, async () => {
    await books();
    expect(await d.there()).toBe(true);
    await d.act();
    await expect.poll(d.there).toBe(false);
    await closeAll();
    if (d.trash) {
      await side("Papelera");
      await expect(p.getByRole("dialog")).toContainText(d.trash);
      await closeAll();
    }
    await p.keyboard.press("Control+z");
    await expect.poll(d.there).toBe(true);
  });

// ---------- saves ----------

const setting = async (tab: string) => {
  await side("Ajustes");
  await p.getByRole("tab", { name: tab, exact: true }).click();
};
const level = (name: string) => p.getByRole("tabpanel").getByRole("combobox", { name });
const typeOf = async (id: string) =>
  (await w.api("GET", "data/types")).types.find((x: { id: string }) => x.id === id);
const treeSays = async (id: string) =>
  (await w.api("GET", "data/tree")).collections.find((x: { id: string }) => x.id === id);

const reading = () => p.locator(".models-account > li", { hasText: "Lectura" });
const key = () => p.locator(".models-conn", { hasText: "TypeSafe" });

/** What he changes in one go: how, what another device sees of it, and what this window shows with it saved or not. */
const SAVES: Record<
  string,
  {
    route: string;
    act: () => Promise<unknown>;
    seen: () => Promise<unknown>;
    shows: (saved: boolean) => Promise<unknown>;
    /** Where it is said, when not in a notice. */
    said?: string;
  }
> = {
  "a collection's name": {
    route: "PUT /api/data/types/:type/name",
    act: async () => {
      await menuOf(inTree("Vacía"), "Cambiar nombre");
      const box = tree(p).getByRole("textbox");
      await box.fill("Sueltos");
      await box.press("Enter");
    },
    seen: async () => (await treeSays("t_vacia")).name,
    shows: (saved) => expect(inTree(saved ? "Sueltos" : "Vacía")).toBeVisible(),
  },
  "its notes in the sidebar": {
    route: "PUT /api/data/types/:type/tree",
    act: () => p.getByRole("button", { name: "Mostrar sus notas en la barra: Libros" }).click(),
    seen: async () => (await treeSays("t_libro")).notes,
    shows: (saved) =>
      expect(p.getByRole("button", { name: "Ocultar sus notas de la barra: Libros" })).toHaveCount(
        saved ? 1 : 0,
      ),
  },
  "a row to another collection": {
    route: "PUT /api/data/rows/:id/type",
    act: async () => {
      await books();
      await menuOf(row(p, "Ficciones"), "Mover a…");
      await p.locator(".pop-box").getByText("Apuntes", { exact: true }).click();
    },
    seen: async () => (await w.api("GET", "data/types/t_libro/rows")).rows.length,
    shows: (saved) => expect(row(p, "Ficciones")).toHaveCount(saved ? 0 : 1),
  },
  "«Aprender»": {
    route: "PUT /api/agent/learning",
    act: async () => {
      await setting("Decisiones");
      await p.getByRole("checkbox", { name: "Aprender" }).click();
    },
    seen: async () => (await w.api("GET", "agent/decisions")).learning,
    shows: (saved) =>
      expect(p.getByRole("checkbox", { name: "Aprender" })).toBeChecked({ checked: !saved }),
  },
  "a collection's level": {
    route: "PUT /api/agent/visibility/:type",
    act: async () => {
      await setting("Privacidad");
      await level("Apuntes").selectOption({ label: "Restringida" });
    },
    seen: async () =>
      (await w.api("GET", "agent/visibility")).types.find(
        (x: { id: string }) => x.id === "t_apunte",
      ).level,
    shows: (saved) => expect(level("Apuntes")).toHaveValue(saved ? "restricted" : "opaque"),
  },
  "a collection out of the one it is in": {
    route: "PUT /api/data/types/:type/parent",
    act: async () => {
      await goTo(p, "Casa");
      await menuOf(p.locator(".dg-name").getByText("Encargos", { exact: true }), "Sacar de Casa");
    },
    seen: async () => (await typeOf("t_encargo")).parent ?? null,
    shows: (saved) =>
      expect(p.locator(".dg-name").getByText("Encargos", { exact: true })).toHaveCount(
        saved ? 0 : 1,
      ),
  },
  "what a column is for": {
    route: "PUT /api/data/types/:type/roles",
    act: async () => {
      await goTo(p, "Encargos");
      await p.getByRole("button", { name: /^Tareas: / }).click();
      await pick(/^Hecha/);
      await p.getByRole("menuitemradio", { name: "hecho" }).click();
    },
    seen: async () => (await typeOf("t_encargo")).roles,
    shows: (saved) => expect(p.locator(".role-pill.on")).toHaveCount(saved ? 1 : 0),
  },
  "a part with a level of its own, taken away": {
    route: "DELETE /api/data/rules/:id",
    act: async () => {
      await privacyOf("Encargos", /^Partes con otro nivel/);
      await p.getByRole("button", { name: "Quitar regla" }).click();
    },
    seen: async () => (await typeOf("t_encargo")).rules.length,
    shows: (saved) => expect(p.locator(".rule-row")).toHaveCount(saved ? 0 : 1),
  },
  "an automation's switch": {
    route: "PUT /api/agent/automations/:id/enabled",
    act: async () => {
      await openAutomation("Riego");
      await p.locator(".auto-switch").getByRole("checkbox").click();
    },
    seen: async () => (await w.api("GET", `agent/automations/${riego}/versions`)).enabled,
    shows: (saved) =>
      expect(p.locator(".auto-switch").getByRole("checkbox")).toBeChecked({ checked: !saved }),
  },
  "a function, taken out": {
    route: "DELETE /api/agent/automations/functions/:fn",
    act: async () => {
      await inAutomations("Funciones");
      await p.getByRole("dialog").getByRole("button", { name: "Eliminar" }).click();
    },
    seen: async () => (await w.api("GET", "agent/automations/functions")).functions.length,
    shows: (saved) =>
      expect(p.getByRole("dialog").getByRole("textbox", { name: "Nombre" })).toHaveCount(
        saved ? 0 : 1,
      ),
  },
  "an extension's switch": {
    route: "PUT /api/agent/extensions/:id",
    act: async () => {
      await inAutomations("Paquetes");
      await p.getByRole("checkbox", { name: "Correo" }).click();
    },
    seen: async () =>
      (await w.api("GET", "agent/extensions")).extensions.map(
        (x: { enabled: boolean }) => x.enabled,
      ),
    shows: (saved) =>
      expect(p.getByRole("checkbox", { name: "Correo" })).toBeChecked({ checked: !saved }),
  },
  "the account's model": {
    route: "PUT /api/agent/models/account/:kind",
    act: async () => {
      await setting("Modelos");
      await p.getByRole("button", { name: "Cambiar · Lectura" }).click();
      await reading().getByRole("combobox").selectOption({ label: "Claude Haiku 4.5" });
      await reading().getByRole("button", { name: "Guardar" }).click();
    },
    seen: async () => (await w.api("GET", "agent/models/choices?kind=reading")).account.value,
    // Refused, what he chose is still there to send again.
    shows: (saved) => expect(reading().getByRole("combobox")).toHaveCount(saved ? 0 : 1),
  },
  "a model's tag": {
    route: "PUT /api/agent/models/tagged",
    said: ".models-panel [role=alert]",
    act: async () => {
      await setting("Modelos");
      await p.locator(".models-item-main", { hasText: "Haiku" }).last().click();
      await p.getByRole("combobox", { name: "Etiqueta" }).fill("Barato");
      await p.getByRole("button", { name: "Añadir etiqueta" }).click();
    },
    seen: async () =>
      (await w.api("GET", "agent/models/list")).models.map((m: { tags: unknown[] }) => m.tags),
    shows: (saved) => expect(p.locator(".models-panel .models-tag")).toHaveCount(saved ? 1 : 0),
  },
  "a key of his": {
    route: "PUT /api/agent/models/keys/:connection",
    act: async () => {
      await setting("Modelos");
      await p.getByRole("button", { name: /^Claves/ }).click();
      await key().getByRole("button", { name: "Poner tu clave" }).click();
      await key().getByRole("textbox").fill("sk-otra-inventada");
      await key().getByRole("button", { name: "Guardar" }).click();
    },
    seen: async () => (await w.api("GET", "agent/models")).connections,
    shows: async (saved) => {
      if (saved) await expect(key().getByRole("textbox")).toHaveCount(0);
      else await expect(key().getByRole("textbox")).toHaveValue("sk-otra-inventada");
    },
  },
  "the level of all": {
    route: "PUT /api/agent/visibility",
    act: async () => {
      await setting("Privacidad");
      await level("Todas las colecciones").selectOption({ label: "Opaca" });
    },
    seen: async () =>
      (await w.api("GET", "agent/visibility")).types.find((x: { id: string }) => x.id === "t_libro")
        .level,
    shows: (saved) =>
      expect(level("Todas las colecciones")).toHaveValue(saved ? "opaque" : "visible"),
  },
};

for (const [name, s] of Object.entries(SAVES))
  test(`D-150 · ${name} not saved, refused or with no network, is said and shown as it was; then it is`, async () => {
    const was = await s.seen();
    const [method, path = ""] = s.route.split(" ");
    let broken: "refused" | "cut" | null = "refused";
    let asked = 0;
    await p.route(
      (url) => new RegExp(`^${path.replace(/:\w+/g, "[^/]+")}$`).test(url.pathname),
      (r) => {
        if (r.request().method() !== method || !broken) return r.continue();
        asked++;
        return broken === "cut"
          ? r.abort("connectionrefused")
          : r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"disk"}' });
      },
    );
    for (broken of ["refused", "cut"] as const) {
      asked = 0;
      await toast(p).evaluateAll((all) => {
        for (const x of all) x.setAttribute("data-before", "");
      });
      await s.act();
      await expect.poll(() => asked).toBeGreaterThan(0);
      await expect(p.locator(s.said ?? ".toast:not([data-before])")).toContainText(
        broken === "cut" ? /^No se |^Sin conexión/ : /^No se /,
      );
      await s.shows(false);
      expect(await s.seen()).toEqual(was);
      await closeAll();
    }
    broken = null;
    await s.act();
    await expect.poll(s.seen).not.toEqual(was);
    await s.shows(true);
  });
