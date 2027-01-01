/**
 * A turn as a loop (loop.ts, D-176) with a model that is only given a text and only gives one back: no tools of the
 * provider's, as the owner's Claude plan (D-126, D-191). The tools and the conversation go to it as JSON, and it asks
 * for a tool by writing it. What it writes is read strictly: the whole answer is one object of a known shape, or words.
 * So a call is never taken out of the middle of a sentence, where it may be something that it quotes. As with any other
 * provider, asking is all it does: the agent makes each call a step, and the policy decides.
 */
import { ProviderError } from "./anthropic.ts";
import type {
  ChatAnswer,
  ChatCall,
  ChatMessage,
  ChatTool,
  ModelRequest,
  Usage,
} from "./providers.ts";

/** First of all, as a provider that has tools puts them. */
const LIST =
  "The tools there are, one a line: each with its name, what it does and the JSON Schema of its arguments.";
/** Last of all: the nearer to where it writes, the better it holds. */
const HOW = `How you talk and call, here. This is a plain exchange of text: a program reads your reply with JSON.parse, and there is
no other way to call a tool. Each time you are given the whole conversation until now: "he" is the user, "you" is what you
replied, with the calls you asked for, and "gave" is what each call gave, by its id. Your whole reply is one JSON object
that begins with { and ends with }, with no tag, fence or word around it:
- To look at something or to do something, its calls: {"calls": [{"name": "entities_search", "args": {"text": "gato"}}], "text": ""}
  Several go in the same list. You will then be given what they gave, and go on. Never write what a call gives.
- To answer him, once you have what you need: {"calls": [], "text": "the whole answer"}. That ends your turn.
Inside a string, a line break is \\n and a quote is \\".`;

/** The instructions and the conversation of a `chat` request, for a model with one text in and one out. */
export function chatAsText(
  system: string,
  messages: readonly ChatMessage[],
  chat: { tools: readonly ChatTool[]; end?: boolean },
): { system: string; input: object } {
  const conversation = messages.map((m) =>
    m.role === "user"
      ? { he: m.text }
      : m.role === "results"
        ? { gave: m.results }
        : {
            you: { calls: m.calls.map(({ id, name, args }) => ({ id, name, args })), text: m.text },
          },
  );
  return {
    // The same in every call of a turn, whatever it has been given: what does not change is kept by the provider.
    system: `${LIST}\n${chat.tools.map((t) => JSON.stringify(t)).join("\n")}\n\n${system}\n\n${HOW}`,
    input: {
      conversation,
      now: chat.end
        ? 'No more calls: answer him now with what you have: {"calls": [], "text": "…"}'
        : 'Your whole reply, nothing else: {"calls": […], "text": "…"}. What he asks for is done by a call, never by saying it.',
    },
  };
}

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x);
/** It may say an at sign as it was given it (`written`, apps/subscription): an escape inside an escape. */
const plain = (s: string) => s.replaceAll("\\u0040", "@");

/**
 * Words with the shape of a call in them: one that it asked for in another way (a model does it in the one it learnt), or
 * that it tells about. Neither is run, and neither is an answer that he should read.
 */
const CALL =
  /```|<\/?[\w:]*(?:invoke|parameter|function_call|tool_call|tool_use)|"(?:calls|args|arguments|input)"\s*:/i;

/**
 * The object and nothing else, but in a code fence, or in the tags that a model makes up for a call (`<invoke_json>`): it is
 * the whole answer all the same. No other tag, as a quote of something has its own.
 */
const WRAPPED =
  /^(?:```(?:json)?|<(?:invoke|function|tool|call|json)[\w:-]{0,40}>?)\s*(\{[\s\S]*\})\s*(?:```|<\/[\w:-]{0,60}>?)?$/;
/** Nothing but these: a name of its own for a call's arguments would leave them out without a word. */
const only = (x: object, ...keys: string[]) => Object.keys(x).every((k) => keys.includes(k));

/**
 * What it answered. Words alone are an answer; `null`: neither words nor the object, so nothing of it is taken. `next` is
 * what its calls' ids begin with: no other answer of the turn has the same.
 */
export function chatFromText(said: string, next: string, end = false): ChatAnswer | null {
  const text = said.trim().replace(WRAPPED, "$1");
  if (!text.startsWith("{"))
    return !text || CALL.test(text) ? null : { text: plain(text), calls: [] };
  let x: unknown;
  try {
    x = JSON.parse(text, (_, v) => (typeof v === "string" ? plain(v) : v));
  } catch {
    return null;
  }
  // One call by itself, without the list it goes in.
  if (isObj(x) && typeof x.name === "string" && isObj(x.args)) x = { calls: [x] };
  if (!isObj(x) || typeof (x.text ?? "") !== "string" || !Array.isArray(x.calls ?? [])) return null;
  if ((!("text" in x) && !("calls" in x)) || !only(x, "text", "calls")) return null;
  const calls: ChatCall[] = [];
  for (const c of end ? [] : ((x.calls ?? []) as unknown[])) {
    if (!isObj(c) || typeof c.name !== "string" || !isObj(c.args ?? {})) return null;
    if (!only(c, "id", "name", "args")) return null;
    calls.push({ id: `${next}${calls.length + 1}`, name: c.name, args: c.args ?? {} });
  }
  return { text: (x.text as string | undefined) ?? "", calls };
}

/** One text in and one out, with what it spent. */
export type TextCall = (
  system: string,
  input: unknown,
) => Promise<{ text: string; usage: Usage; model: string }>;

/** Asks it, and once more when what it wrote is not an answer, saying so; what both spent is told together. */
export async function chatByText(req: ModelRequest, ask: TextCall) {
  const messages = req.input as ChatMessage[];
  const chat = req.chat ?? { tools: [] };
  const { system, input } = chatAsText(req.system, messages, chat);
  const first = await ask(system, input);
  // By its place in the conversation, which only grows: after a wait of days too.
  const next = `t${messages.length}_`;
  const read = (r: { text: string }) => chatFromText(r.text, next, chat.end);
  const json = read(first);
  if (json) return { json, usage: first.usage, model: first.model };
  const spent = (u: Usage): Usage => ({
    input: first.usage.input + u.input,
    output: first.usage.output + u.output,
    ...(u.cost === undefined ? {} : { cost: (first.usage.cost ?? 0) + u.cost }),
  });
  const again = await ask(system, {
    ...input,
    last_reply:
      "was not one JSON object as it was asked for, so nothing of it was done. Write only the object.",
  }).catch((e) => {
    // The first was paid for too.
    if (e instanceof ProviderError) e.usage = spent(e.usage ?? { input: 0, output: 0, cost: 0 });
    throw e;
  });
  const json2 = read(again);
  const usage = spent(again.usage);
  if (json2) return { json: json2, usage, model: again.model };
  throw Object.assign(new ProviderError("not-json"), { usage });
}
