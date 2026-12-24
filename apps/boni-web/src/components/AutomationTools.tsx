/**
 * «Herramientas de código» of an «Agente» (docs/automatizaciones.md AU-58): functions the model may call, each folded
 * into a line (its name and how many inputs) and opened with its name, its inputs (a name and a type) and its code, in
 * the same editor as a «Código»'s (`SourceBox`), so what it marks is what validation says. What is wrong with a name is
 * said under it. On the phone every tool is open and nothing changes (AU-74).
 */
import { AGENT_PARAMS, AGENT_TOOLS, type ParamValue, type Step } from "@boni/automations";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { type ToolDraft, toolDrafts, toolNameProblem, toolSource } from "../automations/code.ts";
import { DO, KEY } from "../automations/words.ts";
import { SourceBox, type SourceBoxProps } from "./AutomationCode.tsx";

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
  const tools = toolDrafts(step);
  const [open, setOpen] = useState<number | null>(null);
  const word = (key: string) => t(KEY.param(step.type, key));
  const save = (next: readonly ToolDraft[], typing?: string) =>
    set(next as unknown as ParamValue, typing);
  const put = (i: number, patch: Partial<ToolDraft>, typing?: string) =>
    save(
      tools.map((x, j) => (j === i ? { ...x, ...patch } : x)),
      typing && `${step.id}.${AGENT_PARAMS.tools}.${i}.${typing}`,
    );
  /** What is wrong with a name, under its field. */
  const wrongName = (id: string, why: ReturnType<typeof toolNameProblem>) =>
    why && (
      <p id={id} className="auto-param-lost">
        {t(`auto.agent.tool.name.${why}`)}
      </p>
    );
  return (
    <fieldset className="auto-list" aria-label={label}>
      {tools.map((tool, i) => {
        const shown = readOnly || open === i;
        const others = tools.filter((_, j) => j !== i).map((x) => x.name);
        const why = toolNameProblem(tool.name, others, true);
        const at = `${step.id}-tool-${i}`;
        const n = tool.inputs.length;
        const putInput = (k: number, patch: Partial<ToolDraft["inputs"][number]>, run?: string) =>
          put(i, { inputs: tool.inputs.map((x, j) => (j === k ? { ...x, ...patch } : x)) }, run);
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
                      aria-invalid={why !== null || undefined}
                      aria-describedby={why ? `${at}-name` : undefined}
                      spellCheck={false}
                      autoCapitalize="none"
                      maxLength={40}
                      value={tool.name}
                      onChange={(e) => put(i, { name: e.target.value }, "name")}
                    />
                    {wrongName(`${at}-name`, why)}
                  </div>
                </div>
                <div className="auto-entry-field">
                  <span className="auto-param-name">{word("inputs")}</span>
                  <fieldset className="auto-list" aria-label={word("inputs")}>
                    {tool.inputs.map((input, k) => {
                      const rest = tool.inputs.filter((_, j) => j !== k).map((x) => x.name);
                      const bad = toolNameProblem(input.name, rest, false);
                      return (
                        <div key={k} className="auto-tool-input">
                          <input
                            className="input auto-input"
                            aria-label={t("auto.agent.tool.input.name", { n: k + 1 })}
                            aria-invalid={bad !== null || undefined}
                            aria-describedby={bad ? `${at}-in-${k}` : undefined}
                            spellCheck={false}
                            autoCapitalize="none"
                            maxLength={40}
                            value={input.name}
                            onChange={(e) =>
                              putInput(k, { name: e.target.value }, `inputs.${k}.name`)
                            }
                          />
                          <select
                            className="input"
                            aria-label={t("auto.agent.tool.input.type", { n: k + 1 })}
                            value={input.type}
                            onChange={(e) => putInput(k, { type: e.target.value })}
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
                              onClick={() =>
                                put(i, { inputs: tool.inputs.filter((_, j) => j !== k) })
                              }
                            >
                              <Trash2 size={13} strokeWidth={1.8} />
                            </button>
                          )}
                          {wrongName(`${at}-in-${k}`, bad)}
                        </div>
                      );
                    })}
                    {!readOnly && n < AGENT_TOOLS.inputs && (
                      <button
                        type="button"
                        className="btn ghost small"
                        data-boni-action="automations.edit"
                        onClick={() =>
                          put(i, {
                            inputs: [...tool.inputs, { name: "", type: AGENT_TOOLS.types[0] }],
                          })
                        }
                      >
                        {t("auto.agent.tool.input.add")}
                      </button>
                    )}
                  </fieldset>
                </div>
                <div className="auto-tool-code">
                  <span className="auto-param-name">{word("code")}</span>
                  <SourceBox
                    {...box}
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
    </fieldset>
  );
}
