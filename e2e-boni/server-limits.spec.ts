// The stand-in server of these specs refuses what the real one does (T-28, task 237): the table that
// `apps/server/src/standIn.test.ts` asks of the real server, asked of it.
import { expect, test } from "@playwright/test";
import { elsewhere, openApp } from "./fixtures.ts";
import {
  AUTOMATION_NAME,
  CHILD,
  differs,
  FUTURE,
  FUTURE_SPEC,
  limitCases,
  MEMORY,
  MODEL_ADDED,
  PAGE,
  SAME_LABEL,
  SHARED,
} from "./limit-cases.ts";

const AUTOMATION = `a_${"0".repeat(22)}aut1`;

const OTHERS = [
  { id: "tag:otra000000000001", name: "Otra" },
  { id: "tag:otra000000000002", name: "Otra más" },
];
const ONE_MODEL = { models: [{ id: MODEL_ADDED, server: false }], tags: [] };

test("T-28 · the stand-in server takes and refuses what the real one does", async ({ page }) => {
  await openApp(page, "/", {
    pages: [
      { id: PAGE, title: "Casa", spec: { version: 1, blocks: [] } },
      { id: CHILD, title: "Dentro", parent: PAGE, spec: { version: 1, blocks: [] } },
      { id: FUTURE, title: "De mañana", spec: FUTURE_SPEC },
    ] as never,
    automations: [{ id: AUTOMATION, name: AUTOMATION_NAME }],
    webs: {},
    recorded: { series: [], known: ["location"] },
    shares: { people: [{ id: 2, name: "berta" }] },
    shared: [
      {
        collection: {
          owner: { id: 2, name: "berta" },
          id: SHARED,
          name: "Compras",
          level: "write",
          title: "f_que",
          text: false,
          fields: [
            { id: "f_que", name: "Qué", type: "text" },
            { id: "f_cuantos", name: "Cuántos", type: "number" },
          ],
        },
        rows: [{ id: "s1", values: { f_que: "Pan", f_cuantos: 7 } }],
      },
    ],
    memories: [
      { id: MEMORY, version: 1, text: "Los martes no puede", part: "fact", state: "used" },
    ],
    agent: {
      "POST api/agent/turn": [{ run: "r", status: "done", proposals: [] }],
      "POST api/agent/conversations": [{ conversation: { id: "c_1" } }],
      "POST api/agent/models/list": [ONE_MODEL],
      "PUT api/agent/models/order": [ONE_MODEL],
      "POST api/agent/models/tags": [
        { id: "tag:barato0000000001" },
        { id: OTHERS[0]?.id },
        { id: OTHERS[1]?.id },
      ],
      "PUT api/agent/visibility/:type": [{ id: "t_libro", level: "visible" }],
      "PUT api/agent/models/tagged": [{ ...ONE_MODEL, tags: OTHERS }],
    },
  });
  const wrong: string[] = [];
  for (const c of limitCases(AUTOMATION)) {
    const said = differs(c, await elsewhere(page, c.method, `api/${c.path}`, c.body));
    if (said) wrong.push(said);
  }
  expect(wrong).toEqual([]);
  // A label's id is each server's own, so a rename is asked apart: two labels on a model, one given the other's name.
  const tags: string[] = [];
  for (const name of ["Otra", "Otra más"]) {
    const made = await elsewhere(page, "POST", "api/agent/models/tags", { name });
    tags.push((made.body as { id: string }).id);
  }
  const put = await elsewhere(page, "PUT", "api/agent/models/tagged", { id: MODEL_ADDED, tags });
  expect(put.status).toBe(200);
  const renamed = await elsewhere(
    page,
    "PUT",
    `api/agent/models/tags/${tags[1]?.slice(4)}`,
    SAME_LABEL,
  );
  expect(renamed).toEqual({ status: 400, body: { error: "bad-request" } });
});
