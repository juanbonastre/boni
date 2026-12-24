/**
 * What the editor of an automation shows of his pages (docs/automatizaciones.md §5.11, phase F17): the pickers «Página» and
 * «Bloque» of «Mostrar en un bloque» with each block by its name (AU-130, AU-134), the names a card's summary says them
 * by, what the step would show in a test or showed in a run, and the buttons that start it, read from the pages (AU-116).
 */
import {
  type Automation,
  PAGE_SHOW_TYPE,
  type ParamSpec,
  SHOW_PARAMS,
  type Step,
} from "@boni/automations";
import { type PageBlock, type ShownAs, shownAs } from "@boni/views";
import { useCallback, useEffect, useMemo } from "react";
import type { StepTest } from "../automations/client.ts";
import { cellWords, fieldWords, numbersOf } from "../automations/pageWords.ts";
import { ApiError } from "../core/api.ts";
import { deviceZone } from "../core/clock.ts";
import { agentApi, loadPages, openPage, useStore } from "../store.ts";
import { namesOfBlocks } from "./blockNaming.ts";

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
export const isPlace = (p: ParamSpec): boolean =>
  p.key === SHOW_PARAMS.page || p.key === SHOW_PARAMS.block;

/** What choosing `value` in one of the two pickers writes: another page takes its block away. */
export function placeChosen(
  step: Step,
  key: string,
  value: string,
): { page: string; block?: string; as?: ShownAs } {
  if (key === SHOW_PARAMS.page) return { page: value };
  const page = textOf(step.params.page);
  const b = useStore.getState().pageBlocksOf[page]?.find((x) => x.id === value);
  const as = b && shownAs(b);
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
  of: "page" | "block";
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
    if (of === "block" && page) void loadBlocks(page);
  }, [of, page]);
  const names = useMemo(() => namesOfBlocks(t, types, blocks ?? []), [t, types, blocks]);
  const known = of === "page" ? pages !== null : blocks !== undefined;
  const choices =
    of === "page"
      ? (pages ?? []).map((p) => ({ id: p.id, name: p.title || t("page.untitled") }))
      : (blocks ?? [])
          .filter((b) => shownAs(b) !== null)
          .map((b) => ({ id: b.id, name: names[b.id] ?? "" }));
  const lost = known && !!value && !choices.some((c) => c.id === value);
  if (of === "block" && blocks && !choices.length && !value)
    return <p className="muted small">{t("auto.page.noBlocks")}</p>;
  return (
    <select
      className="input"
      aria-label={label}
      aria-invalid={marked || lost || undefined}
      disabled={of === "block" && !page}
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

/** How a card says the page and the block its step shows in, once the app knows them. */
export function usePlaces(draft: Automation) {
  const t = useStore((s) => s.t);
  const types = useStore((s) => s.dataTypes);
  const pages = useStore((s) => s.pages);
  const blocks = useStore((s) => s.pageBlocksOf);
  const named = [
    ...new Set(
      draft.steps.flatMap((s) => (s.type === PAGE_SHOW_TYPE ? textOf(s.params.page) || [] : [])),
    ),
  ].join(" ");
  useEffect(() => {
    if (!named) return;
    if (!useStore.getState().pages) void loadPages();
    for (const p of named.split(" "))
      if (useStore.getState().pageBlocksOf[p] === undefined) void loadBlocks(p);
  }, [named]);
  return useCallback(
    (step: Step) => (of: "page" | "block", id: string) => {
      if (of === "page") return pages?.find((p) => p.id === id)?.title;
      const here = blocks[textOf(step.params.page)];
      return here ? namesOfBlocks(t, types, here)[id] : undefined;
    },
    [t, types, pages, blocks],
  );
}

/** «Botones que la inician» (AU-116): each opens its page. Nothing while there is none. */
export function StartedByButtons({ id }: { id: string | null }) {
  const t = useStore((s) => s.t);
  const buttons = useStore((s) => (id ? s.pageLinks?.buttons[id] : undefined));
  if (!buttons?.length) return null;
  return (
    <div className="auto-started-by">
      <span className="muted small">{t("auto.page.startedBy")}</span>
      <ul>
        {buttons.map((b) => (
          <li key={`${b.page}/${b.block}`}>
            <button type="button" className="link-btn" onClick={() => void openPage(b.page)}>
              {t("auto.page.button", {
                button: b.button,
                page: b.title || t("page.untitled"),
              })}
            </button>
          </li>
        ))}
      </ul>
    </div>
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
