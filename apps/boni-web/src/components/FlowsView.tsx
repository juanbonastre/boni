/**
 * «Automatizaciones» (docs/automatizaciones.md §5.7, AU-60, AU-61; before, «Flujos»: docs/sistema.md §4.4, F8):
 * Boni's collection of the account's automations and flows of before (apps/server flowsCollection.ts) on a page of
 * its own, with what any collection's page has (its views as
 * tabs, the bar of order and filters, «Nuevo»), starting with two views: «Tabla» and «Mapa» (`FlowMap`, the map of
 * everything that brings, starts, reads and writes the data). An automation opens in its editor
 * (AutomationEditor.tsx); a flow of before on a page of its own, in the editor of before (`FlowPage`), marked
 * «Formato anterior» by its name (AU-151), with the way back above it. «Modelos» is no more: what configures the models is in
 * Ajustes → Modelos, and what they do and cost is on the map's steps. Docs: docs/design-guide.md «Flujos».
 */
import { type DatabaseView, SYS } from "@boni/views";
import { ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FlowCatalog, FlowDetailView } from "../core/agent.ts";
import { phoneLayout } from "../host.ts";
import {
  agentApi,
  errorText,
  loadDataTypes,
  showFlow,
  showFlows,
  useStore,
  useViews,
} from "../store.ts";
import { ConversionBand, ConversionScreen, useConversion } from "./AutomationConversion.tsx";
import { DeletedMenu } from "./AutomationDeleted.tsx";
import { AutomationPage } from "./AutomationEditor.tsx";
import { bandShows } from "./conversionNotice.ts";
import { DatabaseBlock } from "./DatabaseBlock.tsx";
import { draftKept, FlowEditor } from "./FlowEditor.tsx";
import { Part } from "./Part.tsx";
import { LargeHeading, useLargeTitle } from "./titleInView.tsx";

const FLOWS = SYS.flows.id;
const TABLE: DatabaseView = { layout: "table", hide: [SYS.flows.version] };
/** What a row of the phone's list leaves for the automation's own page: its name, what starts it and its state stay. */
const PHONE_HIDES = [SYS.flows.last, SYS.flows.runs, SYS.flows.by];
const PERIODS = [7, 30] as const;

/** The collection's page: its views («Tabla», «Mapa»); «Ver en el mapa» opens the map's. */
function FlowsCollection() {
  const t = useStore((s) => s.t);
  const asked = useStore((s) => (s.view.kind === "flows" ? (s.view.map ?? null) : null));
  const views = useViews(
    FLOWS,
    TABLE,
    [{ view: { layout: "diagram" }, name: t("flows.map") }],
    (l) => (l === "diagram" ? t("flows.map") : undefined),
  );
  useEffect(() => {
    void loadDataTypes();
  }, []);
  // «Ver en el mapa» from anywhere: the map's view, or a new one when he took them all away.
  useEffect(() => {
    if (!asked) return;
    const map = views.control.list.find((v) => v.layout === "diagram");
    if (map) views.control.onSwitch(map.id);
    else views.control.onAdd("diagram");
  }, [asked?.n]);
  // The conversion's band until «Cerrar», then «⋯ → Conversión» (AU-225): asked once, as the list opens.
  const [conversion, setConversion] = useConversion();
  const [seeing, setSeeing] = useState(false);
  const phone = phoneLayout();
  // On the phone its «Tabla» is a list as the others there (task 222): six columns went out of the screen.
  const view: DatabaseView =
    phone && views.view.layout === "table"
      ? { ...views.view, layout: "list", hide: [...(views.view.hide ?? []), ...PHONE_HIDES] }
      : views.view;
  return (
    <div className="content page-doc full is-collection flows-page">
      <div className="doc">
        <div className="flows-head">
          <LargeHeading>{t("nav.flows")}</LargeHeading>
          {/* On the phone, where the list is looked at, only «⋯ → Paquetes» (AU-145). */}
          <DeletedMenu
            onConversion={
              !phone && conversion?.items.length && !bandShows(conversion)
                ? () => setSeeing(true)
                : undefined
            }
          />
        </div>
        {conversion && bandShows(conversion) && (
          <ConversionBand list={conversion} onClosed={setConversion} />
        )}
        {seeing && conversion && (
          <ConversionScreen list={conversion} onClose={() => setSeeing(false)} />
        )}
        <Part>
          <DatabaseBlock
            source={FLOWS}
            view={view}
            named={false}
            onView={views.onView}
            views={views.control}
          />
        </Part>
      </div>
    </div>
  );
}

/** One flow of before on a page of its own: the way back, «Formato anterior», its period, its editor. */
function FlowPage({ id }: { id: string }) {
  const t = useStore((s) => s.t);
  // They say the section, as the top bar does.
  const crumbs = useRef<HTMLElement>(null);
  useLargeTitle(crumbs);
  const [detail, setDetail] = useState<FlowDetailView | null>(null);
  const [catalog, setCatalog] = useState<FlowCatalog | null>(null);
  const [days, setDays] = useState<(typeof PERIODS)[number]>(7);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    agentApi.flowCatalog().then(
      (c) => setCatalog(c),
      () => undefined,
    );
  }, []);
  useEffect(() => {
    let gone = false;
    setError(null);
    // Asked once what its editor left pending is kept (task 80), so it opens with it.
    draftKept(id)
      .then(() => agentApi.flowDetail(id, days))
      .then(
        (d) => {
          if (gone) return;
          if (d) setDetail(d);
          else setError(t("flows.gone"));
        },
        (e) => !gone && setError(errorText(t, e)),
      );
    return () => {
      gone = true;
    };
  }, [id, days, t]);
  return (
    <div className="content page-doc full flow-page">
      <div className="doc">
        <nav ref={crumbs} className="flow-crumbs" aria-label={t("flows.crumbs")}>
          <button type="button" className="link-btn" onClick={showFlows}>
            {t("nav.flows")}
          </button>
          <ChevronRight size={14} strokeWidth={1.8} aria-hidden />
          <span className="flow-crumb-here">{detail?.name ?? "…"}</span>
          <span className="former-format">{t("auto.formerFormat")}</span>
          <span className="spacer" />
          <div className="segmented small" role="radiogroup" aria-label={t("flow.period")}>
            {PERIODS.map((d) => (
              <button
                key={d}
                type="button"
                role="radio"
                aria-checked={days === d}
                className={days === d ? "on" : ""}
                onClick={() => setDays(d)}
              >
                {t("flow.days", { n: d })}
              </button>
            ))}
          </div>
        </nav>
        {error ? (
          <p className="form-error">{error}</p>
        ) : !detail || detail.id !== id ? (
          <div className="page-loading" role="status" aria-busy="true" />
        ) : (
          <FlowEditor
            key={detail.id}
            detail={detail}
            catalog={catalog}
            onChanged={(d) => {
              if (d) setDetail(d);
              else showFlows();
            }}
            onOpen={(other) => showFlow(other)}
            readOnly={phoneLayout()}
          />
        )}
      </div>
    </div>
  );
}

export function FlowsView() {
  const flow = useStore((s) => (s.view.kind === "flows" ? (s.view.flow ?? null) : null));
  // undefined: no automation open; null: «Nueva»'s empty canvas.
  const automation = useStore((s) => (s.view.kind === "flows" ? s.view.automation : undefined));
  const runs = useStore((s) => (s.view.kind === "flows" ? s.view.runs : undefined));
  const cell = useStore((s) => (s.view.kind === "flows" ? s.view.cell : undefined));
  if (automation !== undefined) return <AutomationPage id={automation} runs={runs} cell={cell} />;
  return flow ? <FlowPage id={flow} /> : <FlowsCollection />;
}
