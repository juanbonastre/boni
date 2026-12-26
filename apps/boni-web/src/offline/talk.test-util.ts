/**
 * The conversation with Boni on several devices at once, for its tests (task 324): the real devices of
 * devices.test-util.ts over the real server, and a false model whose plan is what the message says («crea X», «pregunta»,
 * «borra X», «lento …»), so no real one is ever called.
 */
import { type Any, type Device, type World, world } from "./devices.test-util.ts";

const lit = (v: unknown) => ({ lit: v });
const say = (text: string) => ({
  id: "r",
  op: "reply",
  component: "text",
  data: { template: lit(text) },
});
const make = (title: string) => ({
  id: "c",
  op: "call",
  tool: "entities.create",
  args: { type: lit("tarea"), values: { fn: "obj", args: [lit("titulo"), lit(title)] } },
});
/** What the false model plans for a message: its first word says it, the rest is what it is about. */
function planOf(request: string): Any[] {
  const [first, ...rest] = request.replace(/^lento /, "").split(" ");
  const what = rest.join(" ");
  if (first === "crea") return [make(what), say(`hecho ${what}`)];
  if (first === "pregunta")
    return [
      { id: "k", op: "ask", control: "yesno", prompt: lit(`go on with ${what}`) },
      { ...make(what), when: { fn: "eq", args: [{ ref: "$k" }, lit(true)] } },
      say(`hecho ${what}`),
    ];
  if (first === "borra")
    return [
      {
        id: "q",
        op: "call",
        tool: "entities.query",
        args: { type: lit("tarea"), field: lit("titulo"), equals: lit(what) },
      },
      {
        id: "d",
        op: "call",
        tool: "entities.delete",
        args: { id: { ref: "$item.id" } },
        each: { ref: "$q" },
      },
      say(`borrado ${what}`),
    ];
  return [say(`dicho ${request}`)];
}

export interface Talk {
  w: World;
  /** Every message the model was asked about, in order. */
  asked: string[];
  /** A message that begins with «lento» waits here until it is let go (all of them). */
  go(): void;
  /** How many wait. */
  held(): number;
  /** What the server keeps of a conversation: each message with its answer's text. */
  kept(id: string): Promise<{ request: string; status: string; said: string }[]>;
  /** The conversations of the list. */
  list(): Promise<Any[]>;
}

export async function talk(): Promise<Talk> {
  const asked: string[] = [];
  let waiting: (() => void)[] = [];
  const model = {
    id: "falso",
    privacy: "local",
    async complete(req: Any, call: { signal?: AbortSignal } = {}) {
      const request = String(req.input.request ?? req.input.text ?? "");
      asked.push(request);
      if (request.startsWith("lento"))
        await new Promise<void>((done, no) => {
          waiting.push(done);
          call.signal?.addEventListener("abort", () =>
            no(Object.assign(new Error("aborted"), { code: "aborted" })),
          );
        });
      return {
        json: { version: 1, steps: planOf(request) },
        usage: { input: 1, output: 1 },
        model: "falso",
      };
    },
  };
  const w = await world({ providers: { planner: model, reader: model } });
  return {
    w,
    asked,
    go() {
      for (const f of waiting) f();
      waiting = [];
    },
    held: () => waiting.length,
    async kept(id) {
      const r = await w.call("GET", `agent/conversations/${id}`);
      return (r.body.turns ?? []).map((t: Any) => ({
        request: t.request,
        status: t.status,
        said: textsOf(t.replies),
      }));
    },
    list: async () => (await w.call("GET", "agent/conversations")).body.conversations,
  };
}
const textsOf = (replies: Any[]) =>
  replies.map((r) => String(r.data?.template?.value ?? r.component)).join(" | ");

/** What a device shows of the open conversation: each message with its answer, or how it stands. */
export const shown = (d: Device) =>
  d.state.chat.map((e: Any) => ({
    request: e.request,
    status: e.error ? "error" : (e.result?.status ?? "going"),
    said: textsOf(e.result?.replies ?? []),
  }));
