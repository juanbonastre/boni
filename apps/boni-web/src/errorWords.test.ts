// What a person reads when the server fails (D-159): words, never the code or the page that came instead.
import { expect, it } from "vitest";
import { AgentApi } from "./core/agent.ts";
import { BoniApi, type Transport } from "./core/api.ts";
import { translator } from "./i18n.ts";
import { errorText } from "./store.ts";

const answering = (status: number, body: string): Transport => ({
  request: async () => ({ ok: true, status, body }),
});
const FAILED = "No se ha podido: el servidor de Boni ha fallado";
const REFUSED = "No se ha podido: el servidor de Boni no lo ha aceptado";

it.each([
  ["the server's own failure", 500, '{"error":"server"}', FAILED],
  ["a proxy's page", 502, "<html><h1>502 Bad Gateway</h1></html>", FAILED],
  ["nothing at all", 500, "", FAILED],
  ["a refusal that is only a code", 400, '{"error":"bad-request"}', REFUSED],
  ["a proxy that does not let it through", 403, "<html>Forbidden</html>", REFUSED],
])("D-159 · %s is said in words, by both clients", async (_, status, body, says) => {
  const t = translator("es");
  const transport = answering(status, body);
  for (const asked of [new BoniApi(transport).charts(), new AgentApi(transport).dataTypes()])
    expect(errorText(t, await asked.catch((e) => e))).toBe(says);
});

it("D-159 · what the server says in words is what is read", async () => {
  const body = '{"error":{"code":"source_unavailable","message":"No se puede leer Movimientos"}}';
  const e = await new BoniApi(answering(503, body)).charts().catch((x) => x);
  expect(errorText(translator("es"), e)).toBe("No se puede leer Movimientos");
});

it("D-159 · a page of the network's own, sent as if all were well, is not read out", async () => {
  const e = await new BoniApi(answering(200, "<html>Entra en la red</html>"))
    .charts()
    .catch((x) => x);
  expect(errorText(translator("es"), e)).toBe(FAILED);
});
