/**
 * «Automatizaciones» (docs/automatizaciones.md §5.7, AU-60, AU-61; before, «Flujos»: docs/sistema.md §4.4, F8):
 * Boni's collection of the account's automations (apps/server automationsCollection.ts) on a page of
 * its own, with what any collection's page has (its views as
 * tabs, the bar of order and filters, «Nuevo»), starting with two views: «Tabla» and «Mapa» (`BoniMap`, the map of
 * everything that brings, starts, reads and writes the data). An automation opens in its editor
 * (AutomationEditor.tsx). «Modelos» is no more: what configures the models is in
 * Ajustes → Modelos, and what they do and cost is on the map's steps. Docs: docs/design-guide.md «Flujos».
 */
import { type DatabaseView, SYS } from "@boni/views";
import { useEffect, useState } from "react";
import { phoneLayout } from "../host.ts";
import { loadDataTypes, useStore, useViews } from "../store.ts";
import { ConversionBand, ConversionScreen, useConversion } from "./AutomationConversion.tsx";
import { DeletedMenu } from "./AutomationDeleted.tsx";
import { AutomationPage } from "./AutomationEditor.tsx";
import { bandShows } from "./conversionNotice.ts";
import { DatabaseBlock } from "./DatabaseBlock.tsx";
import { Part } from "./Part.tsx";
import { LargeHeading } from "./titleInView.tsx";

const FLOWS = SYS.automations.id;
const TABLE: DatabaseView = { layout: "table", hide: [SYS.automations.version] };
/** What a row of the phone's list leaves for the automation's own page: its name, what starts it and its state stay. */
const PHONE_HIDES = [SYS.automations.last, SYS.automations.runs, SYS.automations.by];

/** The collection's page: its views («Tabla», «Mapa»); «Ver en el mapa» opens the map's. */
function AutomationsCollection() {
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
    else views.control.onAdd({ layout: "diagram" });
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

export function AutomationsView() {
  // undefined: no automation open; null: «Nueva»'s empty canvas.
  const automation = useStore((s) => (s.view.kind === "flows" ? s.view.automation : undefined));
  const runs = useStore((s) => (s.view.kind === "flows" ? s.view.runs : undefined));
  const cell = useStore((s) => (s.view.kind === "flows" ? s.view.cell : undefined));
  if (automation !== undefined) return <AutomationPage id={automation} runs={runs} cell={cell} />;
  return <AutomationsCollection />;
}
