/**
 * What the panels of a page's blocks are made of: a choice, an automation's fields to fill in, and the automation one
 * starts.
 */
import {
  argKeys,
  type ButtonArg,
  type ButtonArgs,
  type CatalogueAutomation,
  type CatalogueData,
  type ControlBlock,
  type Option,
  refOf,
  refTo,
  type Setting,
} from "@boni/views";
import { useEffect, useLayoutEffect, useState } from "react";
import { automationsClient } from "../automations/client.ts";
import type { Page } from "../core/agent.ts";
import { numberText, parseNumber } from "../core/answers.ts";
import { actsOn, type PageLinks } from "../core/pageLinks.ts";
import { phoneLayout } from "../host.ts";
import { catText } from "../i18n.ts";
import {
  agentApi,
  editingDoc,
  selectBlocks,
  setPageFocus,
  showAutomation,
  useStore,
} from "../store.ts";
import { namesOfBlocks } from "./blockNaming.ts";

/**
 * The panel takes the focus as it opens, in its first field (the phone's sheet itself, which opens no keyboard), and
 * closed gives it back to its block, selected as the arrows select it; to the page, when the block was taken away
 * (problem 141). A panel closed with the focus already elsewhere moves nothing.
 */
export function usePanelFocus(id: string | null, body: { current: HTMLElement | null }) {
  useLayoutEffect(() => {
    const panel = body.current?.closest<HTMLElement>(".side-panel, [role='dialog']");
    if (!body.current || !panel) return;
    const doc = editingDoc()?.id;
    panel.tabIndex = -1;
    const field = body.current.querySelector<HTMLElement>("input, select, textarea, button");
    (phoneLayout() ? panel : (field ?? panel)).focus({ preventScroll: true });
    const letGo = phoneLayout() || id === null ? null : keepInSight(id);
    return () => {
      letGo?.();
      const on = document.activeElement;
      const now = editingDoc();
      if (useStore.getState().panel || !now || now.id !== doc) return;
      if (on && on !== document.body && !panel.contains(on)) return;
      if (id !== null && now.spec.blocks.some((b) => b.id === id)) selectBlocks(id, id);
      else setPageFocus({ blocks: true });
    };
  }, []);
}

/** A block of the page brought into sight, beside the panel. */
const showBlock = (id: string) =>
  document
    .querySelector<HTMLElement>(`.doc-blocks [data-block="${CSS.escape(id)}"]`)
    ?.scrollIntoView({ block: "center", behavior: "smooth" });

/** How long the page's charts may take to measure themselves in the room the panel leaves. */
const SETTLES_MS = 600;

/**
 * The block whose panel opens stays in sight: the page gets narrower beside it and what is over the block grows, which
 * pushed a block just put in below the window. Until the page settles, or it is scrolled. The answer lets go of it.
 */
function keepInSight(id: string): () => void {
  const block = document.querySelector<HTMLElement>(`.doc-blocks [data-block="${CSS.escape(id)}"]`);
  const page = block?.closest(".doc-blocks");
  if (!block || !page) return () => {};
  const seen = new ResizeObserver(() => block.scrollIntoView({ block: "nearest" }));
  seen.observe(page);
  const stop = () => {
    seen.disconnect();
    clearTimeout(timer);
    window.removeEventListener("wheel", stop);
    window.removeEventListener("pointerdown", stop);
  };
  const timer = setTimeout(stop, SETTLES_MS);
  window.addEventListener("wheel", stop, { passive: true });
  window.addEventListener("pointerdown", stop);
  return stop;
}

/**
 * What a button passes (D-60): for each field of its collection, or each name of its flow's form, nothing, a control
 * of the page (what it holds when pressed) or a value typed here.
 */
export function ArgsControl({
  s,
  block,
  data,
  controls,
  set,
}: {
  s: Setting;
  block: Record<string, unknown>;
  data: CatalogueData;
  controls: readonly ControlBlock[];
  set: (v: ButtonArgs | undefined) => void;
}) {
  const t = useStore((st) => st.t);
  const keys = argKeys(s, block, data) ?? [];
  const fields = data.collections.find((c) => c.id === block.collection)?.fields ?? [];
  const called =
    block.does === "flow" ? data.flows?.find((f) => f.value === block.flow)?.names : undefined;
  const value = (block[s.key] ?? {}) as ButtonArgs;
  const put = (k: string, v: ButtonArg | undefined) => {
    const next = { ...value };
    if (v === undefined) delete next[k];
    else next[k] = v;
    set(Object.keys(next).length ? next : undefined);
  };
  if (!keys.length) return null;
  const LIT = "=";
  return (
    <div className="block-panel-values">
      <h3 className="block-panel-head">{catText(t, s.label)}</h3>
      {keys.map((k) => {
        const f = block.does === "flow" ? undefined : fields.find((x) => x.id === k);
        const now = value[k];
        const lit = now !== undefined && refOf(now) === null;
        const name = f?.name ?? called?.[k] ?? k;
        const numeric = f && (f.type === "number" || f.type === "money" || f.type === "duration");
        return (
          <div key={k} className="field">
            <span className="field-label">{name}</span>
            <div className="args-row">
              <select
                className="input"
                aria-label={name}
                value={now === undefined ? "" : lit ? LIT : String(now)}
                onChange={(e) =>
                  put(
                    k,
                    e.target.value === ""
                      ? undefined
                      : e.target.value === LIT
                        ? ""
                        : e.target.value,
                  )
                }
              >
                <option value="">—</option>
                {controls.map((c) => (
                  <option key={c.id} value={refTo(c.id)}>
                    {c.name}
                  </option>
                ))}
                <option value={LIT}>{t("button.args.value")}</option>
              </select>
              {lit && <ArgInput value={now} numeric={!!numeric} set={(v) => put(k, v)} />}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** A button's values for an automation's fields: each from the page's control of the same name, whatever its case. */
export function filledFrom(f: CatalogueAutomation | undefined, controls: readonly ControlBlock[]) {
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const filled = Object.entries(f?.names ?? {}).flatMap(([key, name]) => {
    const c = controls.find((x) => same(x.name, name));
    return c ? [[key, refTo(c.id)] as const] : [];
  });
  return filled.length ? Object.fromEntries(filled) : undefined;
}

/** The name of the automation a button names when a page cannot start it yet («Gasto · Sin publicar»); null otherwise. */
export function useDraftName(id: string | undefined, links: PageLinks | null): string | null {
  const t = useStore((s) => s.t);
  const [got, setGot] = useState<{ id: string; name: string } | null>(null);
  const known = !id || !links || links.startable.some((a) => a.id === id);
  useEffect(() => {
    if (known || !id) return;
    let live = true;
    automationsClient(agentApi)
      .open(id)
      .then((o) => live && setGot({ id, name: o.automation.name }))
      .catch(() => {
        // Deleted, or out of reach: its choice says it is not there.
      });
    return () => {
      live = false;
    };
  }, [id, known]);
  return !known && got?.id === id && got ? t("button.flow.draft", { name: got.name }) : null;
}

/**
 * Under «Automatización» of a button, a control or the page's opening (AU-132, AU-133): «Abrir» and «Nueva», made from this
 * page, and «Actúa sobre», the blocks its published version shows something in and the controls it changes (computed,
 * outlined in the page while this panel is open). Nothing on a server from before them. A name of «Actúa sobre» brings its
 * block into sight.
 */
export function StartedAutomation({
  page,
  flow,
  draft,
  make,
}: {
  page: Page;
  flow: string | undefined;
  draft: boolean;
  /** «Nueva automatización». */
  make: () => Promise<void>;
}) {
  const t = useStore((s) => s.t);
  const types = useStore((s) => s.dataTypes);
  const links = useStore((s) => s.pageLinks);
  const [making, setMaking] = useState(false);
  if (!links) return null;
  const on = flow ? actsOn(links, flow, page.id) : [];
  const names = namesOfBlocks(t, types, page.spec.blocks);
  const mine = draft || links.startable.some((a) => a.id === flow);
  return (
    <>
      <div className="acts-with">
        {mine && flow && (
          <button type="button" className="btn small" onClick={() => showAutomation(flow)}>
            {t("button.flow.open")}
          </button>
        )}
        <button
          type="button"
          className="btn small"
          disabled={making}
          data-boni-action="automations.create"
          onClick={() => {
            setMaking(true);
            void make().finally(() => setMaking(false));
          }}
        >
          {t("button.flow.new")}
        </button>
      </div>
      {on.length > 0 && (
        <div className="field">
          <span className="field-label">{t("button.flow.actsOn")}</span>
          <ul className="acts-on">
            {on.map((b) => (
              <li key={b}>
                {names[b] === undefined ? (
                  t("button.flow.gone")
                ) : (
                  <button type="button" onClick={() => showBlock(b)}>
                    {names[b]}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

/** A button's value written here: a number as it is written in the reader's language, or a text. */
function ArgInput({
  value,
  numeric,
  set,
}: {
  value: ButtonArg;
  numeric: boolean;
  set: (v: ButtonArg) => void;
}) {
  const t = useStore((st) => st.t);
  const lang = useStore((st) => st.settings.language);
  const read = (v: string) => (numeric ? (parseNumber(v, lang) ?? v) : v);
  const shown = typeof value === "number" ? numberText(value, lang) : String(value);
  const [text, setText] = useState(shown);
  // What is being written stays as it is while it means the same («1.234,50»).
  useEffect(() => {
    if (read(text) !== value) setText(shown);
  }, [value]);
  return (
    <input
      className="input"
      aria-label={t("button.args.value")}
      inputMode={numeric ? "decimal" : undefined}
      value={text}
      maxLength={200}
      onChange={(e) => {
        setText(e.target.value);
        set(read(e.target.value));
      }}
    />
  );
}

/**
 * A choice among a list. A value that is not in the list (a field since removed, a value an AI got wrong) is
 * shown as it is, marked, never as the list's first one.
 */
export function Choice({
  label,
  value,
  options,
  empty,
  onChange,
}: {
  label: string;
  value: unknown;
  options: readonly Option[];
  empty?: string;
  onChange: (v: string | number | undefined) => void;
}) {
  const t = useStore((s) => s.t);
  const known = options.some((o) => o.value === value);
  const missing = value !== undefined && value !== "" && !known;
  // What a control of the page holds is not one of the values: apart, in a group of its own (problem 408).
  const fromPage = options.filter((o) => refOf(o.value) !== null);
  const row = (o: Option) => (
    <option key={String(o.value)} value={String(o.value)}>
      {o.label}
    </option>
  );
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <select
        className={`input${missing ? " invalid" : ""}`}
        value={value === undefined ? "" : String(value)}
        onChange={(e) => {
          const o = options.find((x) => String(x.value) === e.target.value);
          onChange(o ? o.value : undefined);
        }}
      >
        {(empty !== undefined || value === undefined) && <option value="">{empty ?? ""}</option>}
        {missing && (
          <option value={String(value)}>
            {t("block.problem.not-in-data", { label: String(value) })}
          </option>
        )}
        {options.filter((o) => refOf(o.value) === null).map(row)}
        {fromPage.length > 0 && (
          <optgroup label={t("block.controls")}>{fromPage.map(row)}</optgroup>
        )}
      </select>
    </label>
  );
}
