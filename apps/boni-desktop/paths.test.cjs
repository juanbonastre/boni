const test = require("node:test");
const assert = require("node:assert/strict");
const { allowedPath, timeoutFor } = require("./paths.cjs");

test("the page reaches only Boni's APIs through the shell", () => {
  for (const p of [
    "api/v1/charts",
    "api/v1/charts/gasto/data?drill=comida",
    "api/agent/turn",
    // «Guardar como automatización» (AU-143): what a turn did, as a draft.
    "api/agent/runs/r_01m8ejemplo0turno/automation",
    "api/pages",
    "api/pages/e_01abc/restore",
    "api/pages-trash",
    // «Papelera» whole, a page at a time (task 211).
    "api/pages-trash/all?before=1766400000000.e_01abc",
    // The views he built (docs/vistas.md).
    "api/views",
    "api/views/e_01abc?base=3",
    "api/views/e_01abc/restore",
    "api/data/types/t_nota/rows",
    "api/data/copy?since=120&mark=0f3a&look=9c1d&whole=t_nota&after=t_a%2Fb",
    // The deleted columns «Papelera» lists.
    "api/data/fields-trash",
    // What is shared between two accounts, from each side (D-139).
    "api/shares",
    "api/shares/t_compras/2",
    "api/shared",
    "api/shared/2/t_compras/rows?after=1766400000000%2Ce_01abc",
    "api/shared/2/t_compras/rows?mark=nI4-x_0f3aQ",
    "api/shared/2/t_compras/rows/e_01abc/restore",
    "api/mail/guide",
    // What Boni records by itself (docs/datos.md §6.5): its section in Privacidad.
    "api/observations",
    "api/observations/location/count?from=1766400000000&to=1766486400000",
    "api/observations/cuts/2/restore",
    // A file dropped on Boni's window (A-24), its name escaped strictly (uploads.cjs).
    "api/data/files/upload?name=Factura%20FAC-2026-0142%20%28taller%29.pdf",
    // The records a mention `[[Título]]` names (task 110), its title escaped strictly (queryValue in agent.ts).
    "api/data/titled?title=Reuni%C3%B3n%20%28martes%29",
    // More of what points to a record than the first fifty (task 344).
    "api/data/rows/e_01abc/related?show=t_tarea%3Af_proyecto%3A200",
    // What the records its mentions named are called now (task 341).
    "api/data/named",
    // What «Buscar» (Ctrl+K) finds among the records (task 169), its words escaped as strictly.
    "api/data/search?q=ana%20ejemplo%20%28tfg%29",
  ])
    assert.equal(allowedPath(p), true, p);
  for (const p of [
    "api/login",
    "api/v1/../admin",
    "https://evil.example/api/v1/x",
    "/api/v1/x",
    "api/export",
    "api/datax",
    "api/sharedx",
    "boni/index.html",
    "api/data/files/upload?name=Factura (taller).pdf",
    "api/data/titled?title=Reunión (martes)",
    "api/data/search?q=ana ejemplo (tfg)",
    42,
  ])
    assert.equal(allowedPath(p), false, String(p));
});

test("a turn of the conversation and the server's measures may take minutes; anything else is cut after 30 s", () => {
  for (const p of [
    "api/agent/turn",
    "api/agent/answer",
    "api/agent/confirm",
    "api/agent/decline",
    // «Pedir a Boni» and «Escribir con IA» (AU-141, AU-39).
    "api/agent/automations/a_01m8ejemplo/ask",
    "api/data/server/measures",
    "api/data/audit/verify",
    "api/data/files",
  ])
    assert.equal(timeoutFor(p), 180_000, p);
  for (const p of ["api/agent/proposals", "api/agent/turnx", "api/data/server", "api/agent/turn/x"])
    assert.equal(timeoutFor(p), 30_000, p);
});
