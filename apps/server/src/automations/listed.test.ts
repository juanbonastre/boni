// What a run reads again and again of a collection (listed.ts, A-15), and what «Crear o modificar» writes of rows that
// come every hour as they were.
import type { ParamValue } from "@boni/automations";
import { webPrint } from "@boni/automations";
import type { WebAnswer } from "@boni/net";
import { afterAll, expect, it, vi } from "vitest";
import { listed } from "./listed.ts";
import { cite, folder, made, OUTSIDE, PEDIDO, ran } from "./run.test-util.ts";
import { setWebTools } from "./web.ts";

const f = folder("listed");
afterAll(() => f.done());
const BY = { actor: "user" as const, device: "d_portatil" };
const note = (value: string) => ({ f_nota: { value, label: OUTSIDE } });

it("A-15 · what a run reads again is what the store has, and it is read whole once", () => {
  const s = f.store();
  let now = 0;
  const all = vi.spyOn(s, "list");
  const read = listed(s, () => now);
  const same = () => {
    const got = read(PEDIDO);
    const times = all.mock.calls.length;
    expect(got).toEqual(s.list(PEDIDO, { body: false }));
    all.mockClear();
    return times;
  };
  const [first] = s.list(PEDIDO);
  const id = first?.entity.id as string;
  all.mockClear();
  expect(same()).toBe(1);
  expect(same()).toBe(0);
  const made = s.create(PEDIDO, note("tercero"), BY);
  expect(same()).toBe(0);
  s.update(id, note("otra"), BY);
  s.update(made.entity.id, note("tercero, cambiado"), BY);
  expect(same()).toBe(0);
  s.remove(id, BY);
  expect(same()).toBe(0);
  // What the list of changes does not tell whole is read again: one back in its place, the schema, one gone for good.
  s.restore(id, BY);
  expect(same()).toBe(1);
  s.applySchema(
    { op: "rename_type", type: PEDIDO, key: "pedido", name: "Encargo", label: OUTSIDE },
    BY,
  );
  expect(same()).toBe(1);
  s.remove(made.entity.id, BY);
  s.purge([made.entity.id], BY);
  same();
  s.batch(() => {
    for (let i = 0; i < 101; i++) s.create(PEDIDO, note(`n${i}`), BY);
  });
  expect(same()).toBe(1);
  // And from time to time, as what may be read changes with no change of a record.
  now += 2_000;
  expect(same()).toBe(1);
});

it("A-15 · D-112 · what the owner closes while a run goes on is not given by what it had read", () => {
  const s = f.store();
  const who = "automation:a_lector";
  const close = (than: number) =>
    s.access.setPart(
      {
        actor: who,
        type: PEDIDO,
        level: "none",
        filter: [{ field: "f_importe", op: "gt", value: than }],
      } as never,
      "user:p",
    );
  close(1_000_000);
  const reader = s.access.as([who]);
  const read = listed(reader, () => 0);
  expect(read(PEDIDO).length).toBeGreaterThan(0);
  close(-1_000_000);
  expect(read(PEDIDO)).toEqual(reader.list(PEDIDO, { body: false }));
  expect(read(PEDIDO)).toHaveLength(0);
});

it("A-15 · IN-38 · the rows of a web that come again as they were write nothing, and a run of many lets the server go on", async () => {
  const s = f.store();
  const address = ["https://api.example.org/lecturas"];
  let plus = 0;
  setWebTools(s, {
    ask: async () => {
      const rows = Array.from({ length: 400 }, (_, i) => ({
        id: i ? `n${i}` : " con espacios ",
        v: i < 3 ? i + plus : i,
      }));
      const body = Buffer.from(JSON.stringify(rows));
      return { status: 200, type: "application/json", body } as WebAnswer;
    },
  });
  const a = made(s, [
    ["Inicio", "manual", {}],
    ["Web", "web", { address: address as ParamValue, allowed: webPrint(address), list: "$" }],
    [
      "Guardar",
      "collection",
      {
        collection: "pedido",
        action: "upsert",
        match: [{ field: "nota" }],
        fields: [
          { field: "nota", value: cite("$json.id") },
          { field: "importe", value: cite("$json.v") },
        ],
        permission: "yes",
      },
    ],
  ]);
  a.publish();
  let others = 0;
  const other = setInterval(() => others++, 1);
  const wrote = async () => (await ran(s, a.id, a.step("Inicio"))).line?.writes;
  try {
    expect(await wrote()).toMatchObject([{ action: "create", n: 400 }]);
    expect(others).toBeGreaterThan(5);
    const before = s.version();
    expect(await wrote()).toEqual([]);
    expect(s.version()).toBe(before);
    plus = 100;
    expect(await wrote()).toMatchObject([{ action: "update", n: 3 }]);
  } finally {
    clearInterval(other);
  }
});
