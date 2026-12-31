/**
 * What the editor of an automation shows of his pages (docs/automatizaciones.md §5.11, phase F17): the pickers «Página»,
 * «Bloque» and «Control» with each by its name (AU-130, AU-134), the fixed value of a control as the page sets it, the
 * names a card's summary says them by, what the step would show or put in a test, or did in a run, and what starts it from
 * a page (AU-116).
 */
import {
  ASK_PARAMS,
  type Automation,
  CALL_TYPE,
  CONTROL_PARAMS,
  FAILURE_TYPE,
  type ParamSpec,
  type ParamValue,
  paramsOf,
  SHOW_PARAMS,
  SITUATION_SET_PARAMS,
  SITUATION_SET_TYPE,
  SITUATION_TYPE,
  type Step,
} from "@boni/automations";
import {
  type ControlBlock,
  controlsOf,
  controlValueOk,
  type PageBlock,
  type ShownAs,
  takesResult,
} from "@boni/views";
import { useCallback, useEffect, useMemo } from "react";
import type { StepTest } from "../automations/client.ts";
import { cellWords, fieldWords, numbersOf } from "../automations/pageWords.ts";
import {
  CHANGE_FIELDS,
  type ConditionField,
  changeFields,
  controlFieldsOf,
  FAILURE_FIELDS,
  failureFields,
  PAGE_FIELDS,
} from "../automations/panel.ts";
import { fullWhen, startedByWords } from "../automations/runWords.ts";
import type { Places } from "../automations/words.ts";
import { ApiError } from "../core/api.ts";
import { deviceZone } from "../core/clock.ts";
import { agentApi, loadPages, openPage, useStore } from "../store.ts";
import { useCallable, useNaming } from "./AutomationCalls.tsx";
import { namesOfBlocks } from "./blockNaming.ts";
import { ControlInput } from "./ControlView.tsx";

/** A page's blocks, asked again: what was known stays while they come. */
async function loadBlocks(page: string) {
  const put = (blocks: readonly PageBlock[] | null) =>
    useStore.setState((s) => ({ pageBlocksOf: { ...s.pageBlocksOf, [page]: blocks } }));
  try {
    put((await agentApi.page(page))?.spec.blocks ?? null);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) put(null);
  }
}

const textOf = (v: unknown): string => (typeof v === "string" ? v : "");
type Of = "page" | "block" | "control";
/** What of a page a parameter picks, or null when it picks none. */
export const placeOf = (p: ParamSpec): Of | null =>
  p.control === "picker" && (p.of === "page" || p.of === "block" || p.of === "control")
    ? p.of
    : null;

/** What choosing `value` in one of the pickers writes: another page takes its block or its control away. */
export function placeChosen(
  step: Step,
  key: string,
  value: string,
): { page: string; block?: string; as?: ShownAs; control?: string } {
  if (key === SHOW_PARAMS.page) return { page: value };
  const page = textOf(step.params.page);
  if (key === CONTROL_PARAMS.control) return { page, control: value };
  const b = useStore.getState().pageBlocksOf[page]?.find((x) => x.id === value);
  const as = b && takesResult(b);
  return as ? { page, block: value, as } : { page };
}

export function PlacePicker({
  of,
  step,
  value,
  set,
  label,
  marked,
}: {
  of: Of;
  step: Step;
  value: string;
  set: (v: string) => void;
  label: string;
  marked?: boolean;
}) {
  const t = useStore((s) => s.t);
  const types = useStore((s) => s.dataTypes);
  const pages = useStore((s) => s.pages);
  const page = textOf(step.params.page);
  const blocks = useStore((s) => (page ? s.pageBlocksOf[page] : undefined));
  useEffect(() => {
    if (!pages) void loadPages();
    if (of !== "page" && page) void loadBlocks(page);
  }, [of, page]);
  const names = useMemo(() => namesOfBlocks(t, types, blocks ?? []), [t, types, blocks]);
  const known = of === "page" ? pages !== null : blocks !== undefined;
  const choices =
    of === "page"
      ? (pages ?? []).map((p) => ({ id: p.id, name: p.title || t("page.untitled") }))
      : (blocks ?? [])
          .filter((b) => (of === "control" ? b.type === "control" : takesResult(b) !== null))
          .map((b) => ({ id: b.id, name: names[b.id] ?? "" }));
  const lost = known && !!value && !choices.some((c) => c.id === value);
  if (of !== "page" && blocks && !choices.length && !value)
    return (
      <p className="muted small">
        {t(of === "control" ? "auto.page.noControls" : "auto.page.noBlocks")}
      </p>
    );
  return (
    <select
      className="input"
      aria-label={label}
      aria-invalid={marked || lost || undefined}
      disabled={of !== "page" && !page}
      value={value}
      onChange={(e) => set(e.target.value)}
    >
      {!value && <option value="">{t("auto.view.choose")}</option>}
      {!!value && !choices.some((c) => c.id === value) && (
        <option value={value}>{lost ? t("auto.page.gone") : "…"}</option>
      )}
      {choices.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  );
}

const NO_BLOCKS: readonly PageBlock[] = [];
/** The control a step puts a value in, once the app knows its page; null for any other step. */
export function useControlOf(step: Step): ControlBlock | null {
  const id = textOf(step.params[CONTROL_PARAMS.control]);
  const blocks = useStore((s) => (id ? s.pageBlocksOf[textOf(step.params.page)] : undefined));
  return controlsOf(blocks ?? NO_BLOCKS).find((c) => c.id === id) ?? null;
}

/** The fixed value of a «Poner valor» (AU-134), set as the page sets its control: with nothing, it leaves it empty. */
export function FixedHeld({
  control,
  value,
  set,
  label,
}: {
  control: ControlBlock;
  value: unknown;
  set: (v: ParamValue) => void;
  label: string;
}) {
  const { value: _v, onChange: _c, ...bare } = control;
  const held = controlValueOk(control.kind, value) ? { value: value as string | number } : {};
  return (
    <ControlInput
      id={`held-${control.id}`}
      block={{ ...bare, ...held }}
      label={label}
      onValue={(v) => set(v ?? "")}
    />
  );
}

/** The fields of each collection by key, of each page's controls (`PAGE_FIELDS`), once the app knows them, of a failure and of a change. */
export function usePageFields(
  collection: (key: string) => readonly ConditionField[] | undefined,
): (key: string) => readonly ConditionField[] | undefined {
  const t = useStore((s) => s.t);
  const pages = useStore((s) => s.pageBlocksOf);
  return useCallback(
    (key) =>
      key === FAILURE_FIELDS
        ? failureFields(t)
        : key === CHANGE_FIELDS
          ? changeFields(t)
          : key.startsWith(PAGE_FIELDS)
            ? controlFieldsOf(controlsOf(pages[key.slice(PAGE_FIELDS.length)] ?? NO_BLOCKS))
            : collection(key),
    [t, pages, collection],
  );
}

/** How a card says the page, and the block or the control of it, its step works with, once the app knows them. */
export function usePlaces(draft: Automation) {
  const t = useStore((s) => s.t);
  const types = useStore((s) => s.dataTypes);
  const pages = useStore((s) => s.pages);
  const blocks = useStore((s) => s.pageBlocksOf);
  const rows = useStore((s) => s.rows);
  const callable = useCallable();
  const situations = useStore((s) => s.pageLinks?.situations ?? null);
  const others = draft.steps.some(
    (s) =>
      [CALL_TYPE, FAILURE_TYPE, SITUATION_TYPE, SITUATION_SET_TYPE].includes(s.type) ||
      ASK_PARAMS.callDuring in s.params,
  );
  useNaming(others);
  const named = [
    ...new Set(
      draft.steps.flatMap((s) =>
        paramsOf(s).some((p) => placeOf(p) === "page") ? textOf(s.params.page) || [] : [],
      ),
    ),
  ].join(" ");
  useEffect(() => {
    if (!named) return;
    if (!useStore.getState().pages) void loadPages();
    for (const p of named.split(" "))
      if (useStore.getState().pageBlocksOf[p] === undefined) void loadBlocks(p);
  }, [named]);
  return useCallback(
    (step: Step): Places =>
      (of, id) => {
        if (of === "situation")
          return (
            situations?.find((s) => s.id === id)?.name ?? (situations ? t("situations.gone") : "")
          );
        if (of === "automation")
          return callable?.find((a) => a.id === id)?.name ?? (callable ? t("auto.call.gone") : "");
        if (of === "page") return pages?.find((p) => p.id === id)?.title;
        const here = blocks[textOf(step.params.page)];
        if (!here) return undefined;
        if (of !== "value") return namesOfBlocks(t, types, here)[id];
        const c = controlsOf(here).find((x) => x.id === step.params[CONTROL_PARAMS.control]);
        if (c?.kind !== "option") return undefined;
        const field = types
          ?.find((d) => d.id === c.collection)
          ?.fields.find((f) => f.id === c.field);
        const target = field?.relation?.target;
        if (!target) return field?.options?.find((o) => o.id === id)?.name ?? "";
        // A record by its title once its collection has been read (the step's view reads it), never by its id.
        const title = types?.find((d) => d.id === target)?.titleField ?? "";
        const said = rows[target]?.rows.find((r) => r.id === id)?.values[title];
        return typeof said === "string" ? said : "";
      },
    [t, types, pages, blocks, rows, callable, situations],
  );
}

/** «Desde tus páginas» (AU-116): the buttons, controls and openings that start it, each opens its page. */
export function StartedByButtons({ id }: { id: string | null }) {
  const t = useStore((s) => s.t);
  const buttons = useStore((s) => (id ? s.pageLinks?.buttons[id] : undefined));
  if (!buttons?.length) return null;
  return (
    <div className="auto-started-by">
      <span className="muted small">{t("auto.page.startedBy")}</span>
      <ul>
        {buttons.map((b) => (
          <li key={`${b.page}/${b.event ?? ""}/${b.block}`}>
            <button type="button" className="link-btn" onClick={() => void openPage(b.page)}>
              {startedByWords(t, b)}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What a «Poner valor» would put in its control in a test, or put in its run: plain text (A-01). */
export function PutOut({ step, test }: { step: Step; test: StepTest | undefined }) {
  const t = useStore((s) => s.t);
  const types = useStore((s) => s.dataTypes);
  const put = test?.pageSet;
  const blocks = useStore((s) => (put ? s.pageBlocksOf[put.page] : undefined));
  if (!put) return null;
  const control = namesOfBlocks(t, types, blocks ?? [])[put.control] ?? "…";
  const title = t(put.kept ? "auto.page.kept" : put.set ? "auto.page.put" : "auto.page.wouldPut", {
    control,
  });
  return (
    <section className="auto-did auto-people" aria-label={title}>
      <h4 className="auto-did-title">{title}</h4>
      <p className="auto-did-head auto-people-reply">{put.said || t("auto.page.nothing")}</p>
    </section>
  );
}

/** What an «Empezar o acabar una situación» would say in a test, or said in its run (D-180). */
export function SituationOut({ step, test }: { step: Step; test: StepTest | undefined }) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => (s.settings.language === "en" ? "en" : "es"));
  const all = useStore((s) => s.pageLinks?.situations ?? null);
  const said = test?.situationSet;
  if (!said) return null;
  const id = textOf(step.params[SITUATION_SET_PARAMS.situation]);
  const name = all?.find((s) => s.id === id)?.name ?? (all ? t("situations.gone") : "…");
  const how = said.nothing ? "same" : said.set ? "did" : "would";
  const head = t(`auto.situation.${said.when}.${how}`, { name });
  return (
    <section className="auto-did auto-people" aria-label={head}>
      <h4 className="auto-did-title">{head}</h4>
      {said.until !== undefined && !said.nothing && (
        <p className="auto-did-head auto-people-reply">
          {t("auto.situation.until", { when: fullWhen(lang, deviceZone(), said.until) })}
        </p>
      )}
    </section>
  );
}

/** Which page an «Abrir página» would open in a test, or opened for whoever followed its run. */
export function OpenOut({ test }: { test: StepTest | undefined }) {
  const t = useStore((s) => s.t);
  const at = test?.pageOpen;
  const title = useStore((s) => s.pages?.find((p) => p.id === at?.page)?.title);
  if (!at) return null;
  const page = title || t("page.untitled");
  const head = t(at.open ? "auto.page.opens" : "auto.page.wouldOpen", { page });
  return (
    <section className="auto-did auto-people" aria-label={head}>
      <h4 className="auto-did-title">{head}</h4>
    </section>
  );
}

/** How many of a chart's points or a table's rows are said beside the step: the rows themselves are under it. */
const SAID = 5;
/** What a «Mostrar en un bloque» would show in its test, or showed in its run: plain text (A-01). */
export function ShownOut({ step, test }: { step: Step; test: StepTest | undefined }) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language) === "en" ? "en" : "es";
  const types = useStore((s) => s.dataTypes);
  const blocks = useStore((s) => s.pageBlocksOf[textOf(step.params.page)]);
  const shown = test?.shown;
  if (!shown) return null;
  const zone = deviceZone();
  const block = namesOfBlocks(t, types, blocks ?? [])[shown.block] ?? "…";
  const c = shown.content;
  const lines =
    c.as === "text"
      ? [c.text]
      : c.as === "number"
        ? [
            [
              c.of && fieldWords(t, c.of),
              c.value === null ? "—" : numbersOf([c.value], c.of)(c.value),
            ]
              .filter(Boolean)
              .join(": "),
          ]
        : c.as === "chart"
          ? c.points
              .slice(0, SAID)
              .map(
                (p) =>
                  `${cellWords(t, lang, zone, c.label, p.label) || t("shown.unnamed")}: ${numbersOf([p.value], c.value)(p.value)}`,
              )
          : c.rows
              .slice(0, SAID)
              .map((r) =>
                c.columns.map((f, i) => cellWords(t, lang, zone, f, r[i] ?? null)).join(" · "),
              );
  const more = c.as === "chart" ? c.points.length : c.as === "table" ? c.rows.length : 0;
  const title = t(shown.shown ? "auto.page.shown" : "auto.page.would", { block });
  return (
    <section className="auto-did auto-people" aria-label={title}>
      <h4 className="auto-did-title">{title}</h4>
      <ul className="auto-did-lines">
        {lines.filter(Boolean).map((l, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a line is its place in the result
          <li key={i} className="auto-people-reply">
            {l}
          </li>
        ))}
        {more > SAID && <li className="muted">{t("auto.label.more", { n: more - SAID })}</li>}
        {!lines.some(Boolean) && <li className="muted">{t("shown.empty")}</li>}
      </ul>
    </section>
  );
}
