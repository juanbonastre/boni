import type { T } from "../i18n.ts";
import type { AgentApi, DataRow } from "./agent.ts";
import { ownName, ownTypeOf, pageIn, rowsIn, typesIn } from "./ownNames.ts";

/**
 * The agent's API with Boni's own names said in the app's language as they arrive (ownNames.ts): one place,
 * so no screen has to remember it. `seen`: told the rows that came of a collection.
 */
export function inAppLanguage(
  agent: AgentApi,
  own: { t: () => T; seen: (type: string, rows: readonly DataRow[]) => void },
): AgentApi {
  const words = own.t;
  const { dataTypes, dataRows, dataRow, createRow, updateRow, deletedRows } = agent;
  const { blockRows } = agent;
  const { pages, page, createPage, updatePage, map } = agent;
  agent.dataTypes = async () => typesIn(words(), await dataTypes());
  agent.dataRows = async (type, after) => {
    const r = await dataRows(type, after);
    own.seen(type, r.rows);
    return { ...r, rows: rowsIn(words(), type, r.rows) };
  };
  agent.deletedRows = async (type) => rowsIn(words(), type, await deletedRows(type));
  agent.dataRow = async (id) => {
    const r = await dataRow(id);
    return r ? (rowsIn(words(), r.type ?? ownTypeOf(id), [r])[0] ?? r) : r;
  };
  agent.createRow = async (type, values) => {
    const r = await createRow(type, values);
    return r ? (rowsIn(words(), type, [r])[0] ?? r) : r;
  };
  agent.updateRow = async (id, ...rest) => {
    const r = await updateRow(id, ...rest);
    return r ? (rowsIn(words(), r.type ?? ownTypeOf(id), [r])[0] ?? r) : r;
  };
  agent.blockRows = async (block, drill, controls) => {
    const r = await blockRows(block, drill, controls);
    if ("rows" in r) own.seen(block.collection ?? "", r.rows);
    return "rows" in r ? { ...r, rows: rowsIn(words(), block.collection ?? "", r.rows) } : r;
  };
  agent.pages = async () => (await pages()).map((p) => pageIn(words(), p));
  agent.page = async (id) => {
    const p = await page(id);
    return p && pageIn(words(), p);
  };
  agent.createPage = async (input) => {
    const p = await createPage(input);
    return p && pageIn(words(), p);
  };
  agent.updatePage = async (id, input) => {
    const p = await updatePage(id, input);
    return p && pageIn(words(), p);
  };
  agent.map = async (days) => {
    const m = await map(days);
    const nodes = m?.nodes.map((n) =>
      n.boni && n.name ? { ...n, name: ownName(words(), n.name, "auto") } : n,
    );
    return m && nodes ? { ...m, nodes } : m;
  };
  return agent;
}
