/**
 * What the server says of «Ajustes → Conexiones» (docs/internet.md §12, D-183): the automations that ask a web, and the
 * keys they ask with. Of a key, its name, its site and how it is sent: the key itself goes to the server once, as it is
 * written, and no answer brings it back (IN-30).
 */
import { AUTHORIZATION, type WebKeyInfo } from "@boni/entities";

/** A key as it is written here: kept in memory while the app is open, and nowhere else. */
export interface NewKey {
  /** Made here, so that sent twice it is one. */
  id: string;
  name: string;
  header: string;
  bearer: boolean;
  key: string;
}

/** What is sent of a key; without `key`, the one it had stays. */
export interface SentKey {
  name: string;
  site: string;
  header: string;
  bearer: boolean;
  key?: string;
}

/** An automation that asks a web, as it is now. */
export interface ConnectionView {
  id: string;
  name: string;
  hosts: string[];
  /** False: «Sin terminar», only its draft is there. */
  published: boolean;
  enabled: boolean;
  /** The keys it asks with, by id. */
  keys: string[];
  /** Its last run, and why it failed. */
  last: {
    at: number;
    state: string;
    why?: { code: string; detail?: Record<string, unknown> };
  } | null;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const texts = (v: unknown, max: number) =>
  (Array.isArray(v) ? v : []).flatMap((x) => text(x, max) || []);

/** Both, or null from a server that does not have them, or on a device that is not his own. */
export function parseConnections(
  b: Record<string, unknown>,
): { connections: ConnectionView[]; keys: WebKeyInfo[] } | null {
  if (!Array.isArray(b.connections) || !Array.isArray(b.keys)) return null;
  return {
    connections: b.connections.filter(isObj).flatMap((c) => {
      const id = text(c.id, 80);
      if (!id) return [];
      const { last } = c;
      return [
        {
          id,
          name: text(c.name, 200),
          hosts: texts(c.hosts, 253),
          published: c.published === true,
          enabled: c.enabled === true,
          keys: texts(c.keys, 80),
          last:
            isObj(last) && typeof last.at === "number"
              ? { at: last.at, state: text(last.state, 40), ...failureOf(last.why) }
              : null,
        },
      ];
    }),
    keys: b.keys.filter(isObj).flatMap((k) => {
      const id = text(k.id, 80);
      return id
        ? [
            {
              id,
              name: text(k.name, 200),
              site: text(k.site, 253),
              header: text(k.header, 100) || AUTHORIZATION,
              bearer: k.bearer === true,
            },
          ]
        : [];
    }),
  };
}
function failureOf(why: unknown) {
  const code = isObj(why) ? text(why.code, 80) : "";
  if (!isObj(why) || !code) return {};
  return { why: { code, ...(isObj(why.detail) ? { detail: why.detail } : {}) } };
}
