/**
 * «Herramientas de código» of an «Agente» (docs/automatizaciones.md AU-58): functions the model may call, each folded
 * into a line (its name and how many inputs) and opened with its name, its inputs (a name and a type) and its code, in
 * the same editor as a «Código»'s (`SourceBox`), so what it marks is what validation says. What is wrong with a name is
 * said under it. One of «Funciones» (AU-147) is chosen from them and changed there. On the phone every tool is open and
 * nothing changes (AU-74).
 */
import {
  AGENT_PARAMS,
  AGENT_TOOLS,
  type NameProblem,
  type ParamValue,
  type Step,
  savedTool,
} from "@boni/automations";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { type ToolDraft, toolDrafts, toolNameProblem, toolSource } from "../automations/code.ts";
import { useLibrary } from "../automations/library.ts";
import { DO, KEY } from "../automations/words.ts";
import type { T } from "../i18n.ts";
import { SourceBox, type SourceBoxProps } from "./AutomationCode.tsx";
import { MenuRow, PopButton } from "./Popover.tsx";

export function AgentTools({
  step,
  label,
  set,
  ...box
}: Omit<SourceBoxProps, "setSource" | "failure"> & {
  step: Step;
  label: string;
  /** `typing`: what is typed in one place is one run (AU-68). */
  set: (tools: ParamValue, typing?: string) => void;
}) {
  const { t, readOnly } = box;
  const library = useLibrary() ?? [];
  // One of «Funciones» is shown as it is now, which is how it will run once published (AU-147).
  const tools = toolDrafts(step).map((x) => {
    const now = x.saved && library.find((f) => f.name === x.name);
    return now ? { ...x, inputs: now.inputs, code: now.code } : x;
  });
  const [open, setOpen] = useState<number | null>(null);
  const word = (key: string) => t(KEY.param(step.type, key));
  const save = (next: readonly ToolDraft[], typing?: string) =>
    set(next as unknown as ParamValue, typing);
  const put = (i: number, patch: Partial<ToolDraft>, typing?: string) =>
    save(
      tools.map((x, j) => (j === i ? { ...x, ...patch } : x)),
      typing && `${step.id}.${AGENT_PARAMS.tools}.${i}.${typing}`,
    );
  /** Those of «Funciones» not among its tools yet. */
  const offered = library.filter((f) => !tools.some((x) => x.name === f.name));
  return (
    <fieldset className="auto-list" aria-label={label}>
      {tools.map((tool, i) => {
        const shown = readOnly || open === i;
        const others = tools.filter((_, j) => j !== i).map((x) => x.name);
        const why = toolNameProblem(tool.name, others, true);
        const at = `${step.id}-tool-${i}`;
        const n = tool.inputs.length;
        // One of «Funciones» is changed there (AU-147): here it is looked at, and taken away.
        const fixed = readOnly || tool.saved === true;
        return (
          <div key={i} className={`auto-entry auto-tool${shown ? " open" : ""}`} data-tool={i}>
            <div className="auto-entry-head">
              <button
                type="button"
                className="auto-entry-line"
                aria-expanded={shown}
                onClick={() => setOpen(open === i ? null : i)}
              >
                {[
                  tool.name || t("auto.agent.tool.new"),
                  n === 0
                    ? t("auto.agent.tool.inputs.none")
                    : n === 1
                      ? t("auto.agent.tool.inputs.one")
                      : t("auto.agent.tool.inputs", { n }),
                  ...(tool.saved ? [t("auto.fn.title")] : []),
                ].join(" · ")}
              </button>
              {!readOnly && (
                <button
                  type="button"
                  className="btn ghost small"
                  data-boni-action="automations.edit"
                  onClick={() => {
                    setOpen(null);
                    save(tools.filter((_, j) => j !== i));
                  }}
                >
                  {t(DO.eraseRow)}
                </button>
              )}
            </div>
            {shown && (
              <div className="auto-entry-body">
                <div className="auto-entry-field">
                  <span className="auto-param-name">{word("name")}</span>
                  <div className="auto-param-control">
                    <input
                      className="input auto-input"
                      aria-label={word("name")}
                      readOnly={tool.saved}
                      aria-invalid={why !== null || undefined}
                      aria-describedby={why ? `${at}-name` : undefined}
                      spellCheck={false}
                      autoCapitalize="none"
                      maxLength={40}
                      value={tool.name}
                      onChange={(e) => put(i, { name: e.target.value }, "name")}
                    />
                    <WrongName t={t} id={`${at}-name`} why={why} />
                  </div>
                </div>
                <div className="auto-entry-field">
                  <span className="auto-param-name">{word("inputs")}</span>
                  <InputRows
                    t={t}
                    label={word("inputs")}
                    at={at}
                    inputs={tool.inputs}
                    readOnly={fixed}
                    set={(inputs, run) => put(i, { inputs }, run)}
                  />
                </div>
                <div className="auto-tool-code">
                  <span className="auto-param-name">{word("code")}</span>
                  <SourceBox
                    {...box}
                    readOnly={fixed}
                    source={toolSource(step, tool)}
                    label={[word("code"), tool.name].filter(Boolean).join(" · ")}
                    setSource={(code) => put(i, { code }, "code")}
                  />
                </div>
              </div>
            )}
          </div>
        );
      })}
      {!readOnly && tools.length < AGENT_TOOLS.max && (
        <button
          type="button"
          className="btn ghost small"
          data-boni-action="automations.edit"
          onClick={() => {
            save([...tools, { name: "", inputs: [], code: "" }]);
            setOpen(tools.length);
          }}
        >
          {t("auto.agent.tool.add")}
        </button>
      )}
      {!readOnly && tools.length < AGENT_TOOLS.max && offered.length > 0 && (
        <PopButton
          label={t("auto.fn.asTool")}
          title={t("auto.fn.asTool")}
          className="btn ghost small"
          align="start"
        >
          {(done) => (
            <div className="menu-list" role="menu">
              {offered.map((f) => (
                <MenuRow
                  key={f.name}
                  label={f.name}
                  boniAction="automations.edit"
                  onClick={() => {
                    done();
                    set([...(tools as unknown as ParamValue[]), savedTool(f)]);
                  }}
                />
              ))}
            </div>
          )}
        </PopButton>
      )}
    </fieldset>
  );
}

/** What is wrong with a name, under its field. */
export function WrongName({ t, id, why }: { t: T; id: string; why: NameProblem | null }) {
  return (
    why && (
      <p id={id} className="auto-param-lost">
        {t(`auto.agent.tool.name.${why}`)}
      </p>
    )
  );
}

type InputRow = ToolDraft["inputs"][number];

/** The inputs a code tool or a saved function (AU-147) declares: a name and a type in each line. */
export function InputRows({
  t,
  label,
  at,
  inputs,
  readOnly,
  set,
}: {
  t: T;
  label: string;
  /** The start of the ids of what is wrong with each name. */
  at: string;
  inputs: readonly InputRow[];
  readOnly: boolean;
  /** `typing`: what is typed in one place is one run (AU-68); `was`: where each one was, when one is taken away. */
  set: (inputs: InputRow[], typing?: string, was?: number[]) => void;
}) {
  const put = (k: number, patch: Partial<InputRow>, typing?: string) =>
    set(
      inputs.map((x, j) => (j === k ? { ...x, ...patch } : x)),
      typing,
    );
  return (
    <fieldset className="auto-list" aria-label={label}>
      {inputs.map((input, k) => {
        const rest = inputs.filter((_, j) => j !== k).map((x) => x.name);
        const bad = toolNameProblem(input.name, rest, false);
        return (
          <div key={k} className="auto-tool-input">
            <input
              className="input auto-input"
              aria-label={t("auto.agent.tool.input.name", { n: k + 1 })}
              aria-invalid={bad !== null || undefined}
              aria-describedby={bad ? `${at}-in-${k}` : undefined}
              readOnly={readOnly}
              spellCheck={false}
              autoCapitalize="none"
              maxLength={40}
              value={input.name}
              onChange={(e) => put(k, { name: e.target.value }, `inputs.${k}.name`)}
            />
            <select
              className="input"
              aria-label={t("auto.agent.tool.input.type", { n: k + 1 })}
              disabled={readOnly}
              value={input.type}
              onChange={(e) => put(k, { type: e.target.value })}
            >
              {AGENT_TOOLS.types.map((x) => (
                <option key={x} value={x}>
                  {t(`auto.agent.tool.type.${x}`)}
                </option>
              ))}
            </select>
            {!readOnly && (
              <button
                type="button"
                className="icon-btn tiny"
                aria-label={t("auto.agent.tool.input.remove", { n: k + 1 })}
                title={t("auto.agent.tool.input.remove", { n: k + 1 })}
                data-boni-action="automations.edit"
                onClick={() => {
                  const was = inputs.map((_, j) => j).filter((j) => j !== k);
                  set(
                    was.map((j) => inputs[j] as InputRow),
                    undefined,
                    was,
                  );
                }}
              >
                <Trash2 size={13} strokeWidth={1.8} />
              </button>
            )}
            <WrongName t={t} id={`${at}-in-${k}`} why={bad} />
          </div>
        );
      })}
      {!readOnly && inputs.length < AGENT_TOOLS.inputs && (
        <button
          type="button"
          className="btn ghost small"
          data-boni-action="automations.edit"
          onClick={() => set([...inputs, { name: "", type: AGENT_TOOLS.types[0] }])}
        >
          {t("auto.agent.tool.input.add")}
        </button>
      )}
    </fieldset>
  );
}
