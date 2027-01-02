/**
 * What the evaluations of the chat share (`chat.ts`, `everyday.ts`): a real model whose calls are measured and paid up to a
 * cap, and a turn's answer as the words the chat shows.
 */
import {
  type AskAnswer,
  type AskView,
  chatByText,
  type ModelProvider,
  OpenAIProvider,
  type Reply,
} from "@boni/agent";
import { capped, type newSpend } from "@boni/agent/evals";

type Spend = ReturnType<typeof newSpend>;

/** One call to a model, as the wire saw it. */
export interface Call {
  role: string;
  first?: number;
  ms: number;
  input: number;
  cached: number;
  output: number;
  reasoning: number;
  cost: number;
  /** The messages it was sent, without the instructions. */
  sent: unknown[];
}

/** A model by OpenRouter, each of its calls told to `heard`; none starts once `maxCost` is spent. */
export function provider(
  role: "planner" | "reader",
  model: string,
  heard: (c: Call) => void,
  o: { key: string; effort?: string; byText?: boolean; maxCost: number; spend: Spend },
): ModelProvider {
  const { key, effort, maxCost, spend } = o;
  const measured: typeof fetch = async (url, init) => {
    const body = JSON.parse(String(init?.body));
    if (role === "planner" && effort)
      body.reasoning = effort === "off" ? { enabled: false } : { effort };
    const t0 = performance.now();
    const res = await fetch(url, { ...init, body: JSON.stringify(body) });
    // An answer told as it is written goes on as it comes, and is read apart for what it says of its cost at its end.
    const [on, apart] = res.body?.tee() ?? [null, null];
    const text = async () => {
      const all = await new Response(apart).text();
      const last = all.split("\n").findLast((l) => l.startsWith("data: ") && l.includes('"usage"'));
      try {
        return JSON.parse(last?.slice("data: ".length) ?? all).usage ?? {};
      } catch {
        return {};
      }
    };
    const told = (u: Awaited<ReturnType<typeof text>>) =>
      heard({
        role,
        ms: Math.round(performance.now() - t0),
        input: u.prompt_tokens ?? 0,
        cached: u.prompt_tokens_details?.cached_tokens ?? 0,
        output: u.completion_tokens ?? 0,
        reasoning: u.completion_tokens_details?.reasoning_tokens ?? 0,
        cost: u.cost ?? 0,
        sent: (body.messages ?? []).filter((m: { role: string }) => m.role !== "system"),
      });
    const read = text().then(told);
    if (!body.stream) await read;
    return new Response(on, { status: res.status, headers: res.headers });
  };
  const asked = capped(
    new OpenAIProvider({
      apiKey: key,
      model,
      baseURL: "https://openrouter.ai/api/v1",
      fetch: measured,
      ...(role === "reader" ? { reasoning: "off" as const } : {}),
    }),
    maxCost,
    spend,
  );
  if (role !== "planner" || !o.byText) return asked;
  // Only its words are asked for, with the request as the plan's box writes it.
  return {
    ...asked,
    complete: (req, call) =>
      req.chat
        ? chatByText(req, async (system, input) => {
            const text = JSON.stringify(input).replaceAll("@", "\\u0040");
            const r = await asked.complete(
              { ...req, system, input: [{ role: "user", text }], chat: { tools: [] } },
              { ...call, onText: () => {} },
            );
            const said = r.json as { text: string };
            return { text: said.text, usage: r.usage, model: r.model };
          })
        : asked.complete(req, call),
  };
}

export type Painted = Reply["data"][string];
export const cell = (p: Painted | undefined): string =>
  !p
    ? ""
    : p.t === "v"
      ? String(p.value ?? "")
      : p.t === "list"
        ? p.items.map(cell).join(", ")
        : Object.values(p.fields).map(cell).filter(Boolean).join(" · ");
/** A reply as the chat shows it: a text with its slots filled, a list or a table by the columns it names. */
export function shown(r: Reply): string {
  const d = r.data;
  const caption = d.caption ? `${cell(d.caption)}: ` : "";
  if (r.component === "text")
    return cell(d.template).replace(/\{([abcd])\}/g, (_, k: string) => cell(d[k]));
  if (r.component === "number") return `${caption}${cell(d.value)} ${cell(d.unit)}`;
  if (r.component === "list" || r.component === "table") {
    const rows = (d.items ?? d.rows) as Painted | undefined;
    const names =
      cell(d.fields)
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean) ?? [];
    const items = rows?.t === "list" ? rows.items : [];
    return [
      `${caption}[${r.component} of ${items.length}]`,
      ...items.map((i) =>
        i.t === "rec" && names.length
          ? `  - ${names.map((n) => cell(i.fields[n])).join(" · ")}`
          : `  - ${cell(i)}`,
      ),
    ].join("\n");
  }
  if (r.component === "chart") return `${caption}[chart] ${cell(d.labels)} / ${cell(d.values)}`;
  return `[${r.component}]`;
}

/** What a person answers when the script did not see the question coming: the first thing offered. */
export function answerOf(v: AskView): AskAnswer | null {
  switch (v.control) {
    case "choice":
      return v.options.length ? { choice: 0 } : null;
    case "several":
      return { choices: v.options.map((_, i) => i) };
    case "text":
      return { text: "Lo que tú veas" };
    case "number":
      return { number: 2 };
    case "yesno":
      return { yes: true };
    case "rehearsal":
      return { save: true };
    default:
      return null;
  }
}
