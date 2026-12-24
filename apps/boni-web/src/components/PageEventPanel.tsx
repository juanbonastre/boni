/**
 * What a page starts by itself, where it is set (docs/automatizaciones.md AU-116, phase F17): «Al cambiar» in a control's
 * panel, and «Al abrir» in the page's own, from its «⋯». The same as a button's «Automatización», with what is passed, and
 * one thing more: an automation that writes his data, uses the AI, or tells or asks something starts only with his word,
 * given here for that one. The server holds the same.
 */
import { type ControlBlock, controlsOf, type PageEvent, type Setting } from "@boni/views";
import { useEffect, useRef } from "react";
import { loadPageLinks, newFromPage } from "../automations/pagePress.ts";
import type { Page } from "../core/agent.ts";
import { catalogueOf } from "../core/blocks.ts";
import { buttonStarts } from "../core/pageLinks.ts";
import type { T } from "../i18n.ts";
import { editingDoc, isNote, setPageBlocks, setPageOpening, useStore } from "../store.ts";
import {
  ArgsControl,
  Choice,
  filledFrom,
  StartedAutomation,
  useDraftName,
  usePanelFocus,
} from "./BlockPanel.tsx";

const NO_FLOWS = [] as const;
const PASSES: Setting = { key: "inputs", label: "Valores", type: "args", section: "data" } as const;

/** «guarda en tus datos y usa la IA»: what it does that wants his word, joined as the language does. */
const doesWords = (t: T, lang: "es" | "en", does: readonly string[]): string =>
  new Intl.ListFormat(lang === "en" ? "en-GB" : "es-ES").format(
    does.map((d) => t(`page.start.does.${d}`)),
  );

function EventSettings({
  page,
  name,
  start,
  set,
}: {
  page: Page;
  /** What a new automation is called. */
  name: string;
  start: PageEvent | undefined;
  set: (now: Page, start: PageEvent | null) => void;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language) === "en" ? "en" : "es";
  const links = useStore((s) => s.pageLinks);
  useEffect(() => {
    void loadPageLinks();
  }, []);
  const draft = useDraftName(start?.flow, NO_FLOWS, links);
  if (!links?.events) return null;
  const controls = controlsOf(page.spec.blocks);
  const starts = buttonStarts([], links);
  const flow = start?.flow;
  const known = starts.some((a) => a.value === flow);
  const offered = [
    ...starts,
    // One not published yet, kept by its name while something else changes.
    ...(flow && !known && draft ? [{ value: flow, label: draft }] : []),
  ];
  const does = links.startable.find((a) => a.id === flow)?.does ?? [];
  const put = (next: PageEvent | null) => set(editingDoc() ?? page, next);
  return (
    <>
      <Choice
        label={t("page.start.automation")}
        value={flow}
        empty={t("page.start.none")}
        options={offered}
        onChange={(v) => {
          if (v === undefined) return put(null);
          const inputs = filledFrom(
            starts.find((a) => a.value === v),
            controls,
          );
          put({ flow: String(v), ...(inputs ? { inputs } : {}) });
        }}
      />
      {does.length > 0 && start && (
        <div className="field">
          <label className="toggle-row">
            <input
              type="checkbox"
              className="switch"
              checked={start.acts === true}
              onChange={(e) => {
                const { acts: _was, ...rest } = start;
                put({ ...rest, ...(e.target.checked ? { acts: true } : {}) });
              }}
            />
            <span>{t("page.start.acts")}</span>
          </label>
          <span className="muted small">
            {t("page.start.does", { does: doesWords(t, lang, does) })}
          </span>
        </div>
      )}
      {start && known && (
        <ArgsControl
          s={PASSES}
          block={{ does: "flow", flow, inputs: start.inputs }}
          data={catalogueOf(null, null, controls, starts)}
          controls={controls}
          set={(inputs) => {
            const { inputs: _was, ...rest } = start;
            put({ ...rest, ...(inputs ? { inputs } : {}) });
          }}
        />
      )}
      <StartedAutomation
        page={page}
        flow={flow}
        draft={draft !== null}
        make={() =>
          newFromPage(page, name, (now, made, inputs) =>
            set(now, { flow: made, ...(inputs ? { inputs } : {}) }),
          )
        }
      />
    </>
  );
}

/** «Al cambiar» of a control (its panel). Not in a note: only a page starts something. */
export function ChangeSettings({ page, block }: { page: Page; block: ControlBlock }) {
  const t = useStore((s) => s.t);
  const events = useStore((s) => s.pageLinks?.events === true);
  useEffect(() => {
    if (!useStore.getState().pageLinks) void loadPageLinks();
  }, []);
  if (isNote(page.id) || !events) return null;
  return (
    <div className="block-panel-sec">
      <h3 className="block-panel-head">{t("page.start.change")}</h3>
      <EventSettings
        page={page}
        name={block.name}
        start={block.onChange}
        set={(now, start) =>
          setPageBlocks(
            now.spec.blocks.map((b) => {
              if (b.id !== block.id || b.type !== "control") return b;
              const { onChange: _was, ...rest } = b;
              return start ? { ...rest, onChange: start } : rest;
            }),
          )
        }
      />
    </div>
  );
}

/**
 * Whether the page's menu offers «Al abrir»: only with a server that knows it. Asked once, as a menu that would have it
 * (`asks`) opens: a page that opens asks nothing for it (A-15).
 */
export function useOpens(asks = true): boolean {
  const events = useStore((s) => s.pageLinks?.events === true);
  useEffect(() => {
    if (asks && !useStore.getState().pageLinks) void loadPageLinks();
  }, [asks]);
  return asks && events;
}

/** «Al abrir» of the page that is open: its own panel, from the page's «⋯». */
export function OpeningPanel() {
  const body = useRef<HTMLDivElement>(null);
  usePanelFocus(null, body);
  const page = useStore((s) => s.page);
  return (
    <div ref={body} className="panel-body form block-panel">
      {page && (
        <div className="block-panel-sec">
          <EventSettings
            key={page.id}
            page={page}
            name={page.title}
            start={page.spec.onOpen}
            set={(_now, start) => setPageOpening(start)}
          />
        </div>
      )}
    </div>
  );
}
