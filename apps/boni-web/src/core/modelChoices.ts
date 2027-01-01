// What «Modelo» offers and what «Modelos» says of a model, as plain data (docs/automatizaciones.md §5.16, AU-232 to
// AU-242): the step's dropdown, a row «De la cuenta», the chat's chip and the list's words. No React, no fetching.
import type { MapNode, ModelChoices, ModelKind, ModelMark, ModelUses } from "./agent.ts";

/** `claude-opus-5-5`, `anthropic/claude-opus-5.5`, `claude-haiku-4-5-20251001`: the family and its version. */
const CLAUDE = /^(?:[a-z0-9._-]+\/)*claude-([a-z]+)-(\d{1,2})(?:[.-](\d{1,2}))?(?:-\d{8})?$/;
/** A model as it is called, when its id says it («Claude Opus 5.5»); any other id, and what is no id, as it is. */
export function calledModel(id: string): string {
  const [, family = "", major, minor] = CLAUDE.exec(id) ?? [];
  if (!family) return id;
  return `Claude ${family[0]?.toUpperCase()}${family.slice(1)} ${major}${minor ? `.${minor}` : ""}`;
}

/**
 * How a model's id is shown, everywhere: by its name, else without its provider (`z-ai/glm-5.2` → `glm-5.2`). The
 * server's text, painted as plain text.
 */
export const modelName = (model: string) => {
  const name = calledModel(model);
  return name === model ? model.replace(/^(?:[a-z0-9._-]+\/)+/i, "") : name;
};

/**
 * A model that answered in place of another (task 133), both as they are shown. The same model through two connections
 * has one name: then the one through OpenRouter, whose ids are the only ones with their maker before them, says so.
 */
export function standInNames(model: string, of: string, name = modelName): [string, string] {
  const [a, b] = [name(model), name(of)];
  const via = (id: string) => (id.includes("/") ? " (OpenRouter)" : "");
  return a === b ? [a + via(model), b + via(of)] : [a, b];
}

/** The model of an id (`connection:model[:zdr]`). */
const modelOfId = (id: string) => id.slice(id.indexOf(":") + 1).replace(/:zdr$/, "");
/** The same, as `modelName` says it. */
export const nameOfId = (id: string) => modelName(modelOfId(id));

/** The row «De la cuenta» each use of before answers with (AU-236, AU-244); the reviewer's, `modelsByUse` says it. */
const KIND_OF_USE: Record<string, ModelKind> = {
  planner: "agent",
  reader: "reading",
  decider: "decision",
};
/**
 * The model that answers each use now, for the map: what «De la cuenta» answers for its kind, none where it is «Sin
 * modelo»; `uses`, what each was set to before, for a kind (or a reviewer) the server has not said.
 */
export function modelsByUse(
  uses: Readonly<Record<string, string>>,
  choices: Partial<Record<ModelKind, ModelChoices>>,
): Record<string, string> {
  const out = { ...uses };
  for (const [use, kind] of Object.entries(KIND_OF_USE)) {
    const c = choices[kind];
    if (!c) continue;
    if (c.account.answers) out[use] = modelOfId(c.account.answers);
    else delete out[use];
  }
  // The one that reviews is the reading's unless he chose another before: the server says which (AU-245).
  const reviewer = choices.reading?.reviewer;
  if (reviewer) out.reviewer = modelOfId(reviewer);
  else if (reviewer === null) delete out.reviewer;
  return out;
}

/**
 * The models a node of the map uses: those that answered in the period; else those that would answer its roles now, or,
 * with no role, the one the server says («Revisar instrucciones», the model that reviews: AU-245).
 */
export function nodeModels(
  n: Pick<MapNode, "models" | "roles" | "answers">,
  byRole: Readonly<Record<string, string>>,
): string[] {
  if (n.models.length) return n.models;
  if (!n.roles.length) return (n.answers ?? []).map(modelOfId);
  return [...new Set(n.roles.flatMap((r) => byRole[r] ?? []))];
}

export interface TagOption {
  value: string;
  name: string;
  /** The model that would answer now (AU-238), by name; null: «Sin modelo». */
  answers: string | null;
  /** Why it cannot be chosen: «Sin modelo» or «Caducada» (AU-241). Null: it can. */
  off: "no-model" | "expired" | null;
}
export interface ModelOptions {
  /** «El de la cuenta» and the model that answers it now, by name; null: «Sin modelo». */
  account: string | null;
  tags: TagOption[];
  /** `plan`: it is of the owner's own Claude plan, offered in the chat alone (D-126); `gpt`, of his ChatGPT one (D-185). */
  models: { value: string; name: string; plan?: "claude" | "gpt" }[];
  /** The stored value is no longer offered (a model gone, a tag deleted): it is said in the list itself. */
  gone: string | null;
}

/**
 * The dropdown «Modelo» of a step (AU-238): «El de la cuenta» with what answers, the tags with the model each would
 * take (apagada with its reason), the models of the step's kind. `value` is what the step keeps: "" for nothing.
 * `tags: false` is the chat's (AU-242: in the chat a model is chosen, never a tag). `reviewer`: the «Revisora»'s, whose
 * «El de la cuenta» may be another model than the row's (AU-245); unnamed when the server does not say which.
 */
export function modelOptions(
  c: ModelChoices | undefined,
  value: string,
  o: { tags?: boolean; reviewer?: boolean } = {},
): ModelOptions {
  const answers = o.reviewer ? c?.reviewer : c?.account.answers;
  const tags =
    o.tags === false
      ? []
      : (c?.tags ?? []).map((t) => ({
          value: t.id,
          name: t.name,
          answers: t.answers ? nameOfId(t.answers) : null,
          off: t.state === "ok" ? null : t.state,
        }));
  const models: ModelOptions["models"] = (c?.models ?? []).map((m) => ({
    value: m.id,
    name: modelName(m.model),
  }));
  // A step's dropdown has the tags; the chat's does not, and it alone has the plan's.
  if (o.tags === false)
    for (const m of c?.chat ?? [])
      models.push({
        value: m.id,
        name: m.name || modelName(m.model),
        plan: m.id.startsWith("chatgpt:") ? "gpt" : "claude",
      });
  const known =
    value === "" || tags.some((t) => t.value === value) || models.some((m) => m.value === value);
  return {
    account: answers ? nameOfId(answers) : null,
    tags,
    models,
    // Without the choices yet (an older server, or still asking), nothing is said gone.
    gone: !c || known ? null : value.startsWith("tag:") ? value : nameOfId(value),
  };
}

/** A model's evaluation as the list says it (AU-234): «22 de 24», with «Caducada» or «Parcial»; null: «Sin evaluar». */
export function markParts(m: ModelMark | null): {
  right: number;
  total: number;
  expired: boolean;
  partial: boolean;
} | null {
  return m && m.total > 0
    ? { right: m.right, total: m.total, expired: m.expired, partial: m.partial }
    : null;
}

/** Whether anything uses it: its rows «De la cuenta», an automation, a conversation. */
export const used = (u: ModelUses) => u.rows.length > 0 || u.automations > 0 || u.conversations > 0;

/** The list after a model moves (AU-232): `from` taken out and put where `to` was; the same models, each once. */
export function moved(ids: readonly string[], from: string, to: string): string[] {
  const i = ids.indexOf(from);
  const j = ids.indexOf(to);
  if (i < 0 || j < 0 || i === j) return [...ids];
  const out = ids.filter((x) => x !== from);
  out.splice(j, 0, from);
  return out;
}
