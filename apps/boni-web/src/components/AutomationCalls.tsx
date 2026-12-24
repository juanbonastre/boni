/**
 * What the editor of an automation shows of the others (docs/automatizaciones.md §5.9, phase F18): the picker of
 * «Llamar automatización» and of «Falla una automatización», the fields the one called asks for, which ones call this one
 * (AU-116), and what a step called, waited for or shared out in groups, in a test or in its run (AU-112, AU-119). Every
 * name is painted as plain text (A-01).
 */
import {
  CALL_PARAMS,
  callsOf,
  chainOf,
  type ParamSpec,
  type ParamValue,
  paramsOf,
  type Step,
  WAIT_LIMITS,
  WAIT_PARAMS,
} from "@boni/automations";
import { type ReactNode, useEffect } from "react";
import type { StepTest } from "../automations/client.ts";
import { loadPageLinks } from "../automations/pagePress.ts";
import type { ConditionField } from "../automations/panel.ts";
import { fullWhen } from "../automations/runWords.ts";
import { DO } from "../automations/words.ts";
import { deviceZone } from "../core/clock.ts";
import type { Callable } from "../core/pageLinks.ts";
import type { T } from "../i18n.ts";
import { showAutomation, useStore } from "../store.ts";
import { useTester } from "./AutomationTest.tsx";

/** The automations that run, once the app knows them; null before, and from a server without F18. */
export const useCallable = (): Callable[] | null => useStore((s) => s.pageLinks?.callable ?? null);

/** Asks which automations there are when something on the screen names one. */
export function useNaming(needed: boolean) {
  useEffect(() => {
    if (needed && !useStore.getState().pageLinks) void loadPageLinks();
  }, [needed]);
}

const picks = (p: ParamSpec) => p.control === "picker" && p.of === "automation";
/** The parameter of a step that names the one automation it works with; undefined for any other step. */
const picked = (step: Step) => paramsOf(step).find(picks)?.key;
/** Whether `param` is what the automation a step names asks for: painted as its fields, not as a list to fill. */
export const asksOther = (step: Step, param: ParamSpec): boolean =>
  param.key === CALL_PARAMS.fields && picked(step) !== undefined;

/** How one is listed: its name, and that it is off, which a call would stop at. */
const nameOf = (t: T, a: Callable) =>
  a.enabled ? a.name : `${a.name} · ${t("own.option.off").toLowerCase()}`;

/**
 * One of his automations. To be called (`calls`): only those that let others start them, and none that would come back to
 * this one or go too deep (AU-112); otherwise any other one, but those of the list already.
 */
export function AutomationPicker({
  self,
  step,
  value,
  set,
  label,
  marked,
}: {
  /** This automation, which is never one of them. */
  self: string | null;
  step: Step;
  value: string;
  set: (id: string) => void;
  label: string;
  marked?: boolean;
}) {
  const t = useStore((s) => s.t);
  const all = useCallable();
  const calls = picked(step) !== undefined;
  useEffect(() => void loadPageLinks(), []);
  const taken = new Set(
    Object.values(step.params).flatMap((v) =>
      Array.isArray(v) ? v.map((x) => (x as { automation?: unknown } | null)?.automation) : [],
    ),
  );
  const chain = new Map((all ?? []).map((a) => [a.id, a.calls]));
  const choices = (all ?? []).filter(
    (a) =>
      a.id !== self && (calls ? a.open && !chainOf(self ?? "", a.id, chain) : !taken.has(a.id)),
  );
  const now = all?.find((a) => a.id === value);
  if (all && !choices.length && !value)
    return <p className="muted small">{t(calls ? "auto.call.noneOpen" : "auto.call.noneOther")}</p>;
  return (
    <span className="auto-call-pick">
      <select
        className="input"
        aria-label={label}
        aria-invalid={marked || (all !== null && !!value && !now) || undefined}
        value={value}
        onChange={(e) => set(e.target.value)}
      >
        {!value && <option value="">{t("auto.view.choose")}</option>}
        {!!value && !choices.some((a) => a.id === value) && (
          <option value={value}>{now ? nameOf(t, now) : all ? t("auto.call.gone") : "…"}</option>
        )}
        {choices.map((a) => (
          <option key={a.id} value={a.id}>
            {nameOf(t, a)}
          </option>
        ))}
      </select>
      {now && (
        <button type="button" className="link-btn" onClick={() => showAutomation(now.id)}>
          {t(DO.open)}
        </button>
      )}
    </span>
  );
}

type Entry = { key: string; value?: ParamValue };
const entriesOf = (v: ParamValue | undefined): Entry[] =>
  (Array.isArray(v) ? v : []).flatMap((x) => {
    const o = x as Record<string, ParamValue> | null;
    return o && typeof o === "object" && typeof o.key === "string" ? [o as unknown as Entry] : [];
  });

/**
 * «Campos» of a «Llamar automatización» (AU-112): each one the other asks for, by its name, with what it is given; one left
 * empty reaches it with nothing. One it no longer asks for stays, marked, until he takes it out: publishing stops on it.
 */
export function CallFields({
  step,
  value,
  set,
  path,
  label,
  field,
}: {
  step: Step;
  value: ParamValue | undefined;
  set: (v: ParamValue, typing?: string) => void;
  path: string;
  label: string;
  /** One value, edited by its field's type. */
  field: (p: {
    field: ConditionField;
    value: ParamValue | undefined;
    set: (v: ParamValue, typing?: string) => void;
    path: string;
  }) => ReactNode;
}) {
  const t = useStore((s) => s.t);
  const key = picked(step);
  const id = key ? step.params[key] : undefined;
  const to = useCallable()?.find((a) => a.id === id);
  const given = entriesOf(value);
  const asked = to?.fields ?? [];
  const lost = to ? given.filter((g) => !asked.some((f) => f.key === g.key)) : [];
  if (!to)
    return <p className="muted small">{t(id ? "auto.call.asksUnknown" : "auto.call.pick")}</p>;
  if (!asked.length && !lost.length)
    return <p className="muted small">{t("auto.view.noFields")}</p>;
  const put = (k: string, v: ParamValue, typing?: string) => {
    const rest = given.filter((g) => g.key !== k);
    // In the order they are asked for, so writing one moves none.
    const next = v === "" ? rest : [...rest, { key: k, value: v }];
    const at = (e: Entry) => asked.findIndex((f) => f.key === e.key);
    set(next.sort((a, b) => at(a) - at(b)) as unknown as ParamValue, typing);
  };
  return (
    <fieldset className="auto-list auto-call-fields" aria-label={label}>
      {asked.map((f) => {
        const i = given.findIndex((g) => g.key === f.key);
        return (
          <div key={f.key} className="auto-entry-field">
            <span className="auto-param-name">{f.name}</span>
            {field({
              field: { key: f.key, name: f.name, type: f.type },
              value: given[i]?.value,
              set: (v, typing) => put(f.key, momentOf(f.type, v), typing),
              path: `${path}.${i < 0 ? given.length : i}.value`,
            })}
          </div>
        );
      })}
      {lost.map((g) => (
        <div key={g.key} className="auto-entry-field">
          <span className="auto-param-lost">{t("auto.call.notAsked")}</span>
          <button
            type="button"
            className="btn ghost small"
            data-boni-action="automations.edit"
            onClick={() => put(g.key, "")}
          >
            {t(DO.eraseRow)}
          </button>
        </div>
      ))}
    </fieldset>
  );
}
/** A fixed moment as a trigger's field holds it, its instant; the field's own input writes it as a text. */
const momentOf = (type: string, v: ParamValue): ParamValue => {
  const at = type === "datetime" && typeof v === "string" ? Date.parse(v) : Number.NaN;
  return Number.isNaN(at) ? v : at;
};

/** «La llaman» (AU-116): the automations whose published version calls this one, each opens. */
export function CalledBy({ id }: { id: string | null }) {
  const t = useStore((s) => s.t);
  const by = useCallable()?.filter((a) => id !== null && a.calls.includes(id));
  if (!by?.length) return null;
  return (
    <div className="auto-started-by">
      <span className="muted small">{t("auto.call.calledBy")}</span>
      <ul>
        {by.map((a) => (
          <li key={a.id}>
            <button type="button" className="link-btn" onClick={() => showAutomation(a.id)}>
              {a.name}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The most an «Esperar» waits (AU-119), under its time; under its day, what it does with none. */
export function WaitMost({ param }: { param: ParamSpec }) {
  const t = useStore((s) => s.t);
  if (param.when?.param !== WAIT_PARAMS.how) return null;
  const key = { [WAIT_PARAMS.amount]: "auto.wait.max", [WAIT_PARAMS.day]: "auto.wait.noDay" }[
    param.key
  ];
  return key ? <p className="auto-param-cost">{t(key, { n: WAIT_LIMITS.days })}</p> : null;
}

/** SALIDA of a step that called others, waits or makes groups: its runs, its hour and how many, in plain text. */
export function CalledOut({ test }: { test: StepTest | undefined }) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language) === "en" ? "en" : "es";
  const ran = useTester()?.ran === true;
  const all = useCallable();
  const { called, wait, batch } = test ?? {};
  useNaming(!!called);
  if (called) {
    const name =
      all?.find((a) => a.id === called.automation)?.name ?? (all ? t("auto.call.gone") : "…");
    const title = t("auto.call.called", { name });
    return (
      <section className="auto-did auto-people" aria-label={title}>
        <h4 className="auto-did-title">{title}</h4>
        <p className="auto-did-head">
          {t(called.times === 1 ? "auto.call.times.one" : "auto.call.times", { n: called.times })}
        </p>
        {called.runs.length > 0 && (
          <ul className="auto-did-lines">
            {called.runs.map((run, i) => (
              <li key={run}>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => showAutomation(called.automation, { run })}
                >
                  {called.runs.length === 1
                    ? t("auto.call.run")
                    : t("auto.call.runN", { n: i + 1 })}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }
  const line = wait
    ? t(
        ran
          ? test?.state === "waiting"
            ? "auto.wait.waits"
            : "auto.wait.waited"
          : "auto.wait.would",
        {
          when: fullWhen(lang, deviceZone(), wait.until),
        },
      )
    : batch
      ? t(batch.groups === 1 ? "auto.batch.groups.one" : "auto.batch.groups", { n: batch.groups })
      : null;
  return line ? <p className="auto-did auto-people-reply">{line}</p> : null;
}

/** The names of the automations a document calls, for «Lo que podrá hacer» (AU-112): what they do is their own «Sí». */
export function useCallNames(doc: Parameters<typeof callsOf>[0]): string[] {
  const all = useCallable();
  const calls = callsOf(doc);
  useNaming(calls.length > 0);
  return calls.flatMap((id) => all?.find((a) => a.id === id)?.name ?? []);
}
