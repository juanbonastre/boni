import { Maximize2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { DataRow } from "../core/agent.ts";
import { titleShown } from "../core/fileName.ts";
import { failedOf, type NotLoaded } from "../core/notLoaded.ts";
import { agentApi, closePanel, openRow, useStore } from "../store.ts";
import { LoadFailed } from "./LoadFailed.tsx";
import { MailView } from "./MailView.tsx";

/**
 * A record opened from the conversation in the side panel (decided 2026-11-02: a click on a mail's line shows it
 * without leaving the chat): a mail as a mail client shows it, anything else by its title; «Agrandar» takes it
 * to its page.
 */
export function RowPanel({ type, id }: { type: string; id: string }) {
  const t = useStore((s) => s.t);
  const def = useStore((s) => s.dataTypes?.find((x) => x.id === type));
  const [row, setRow] = useState<DataRow | null>(null);
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<NotLoaded | null>(null);
  const shown = useRef(id);
  shown.current = id;
  const read = () => {
    agentApi
      .dataRelated(id)
      .then((r) => shown.current === id && setTitles(r.titles))
      .catch(() => {});
    return agentApi
      .dataRow(id)
      .then((r) => shown.current === id && setRow(r))
      .catch((e) => shown.current === id && setFailed(failedOf(e)));
  };
  useEffect(() => {
    setFailed(null);
    setRow(null);
    setTitles({});
    void read();
  }, [id]);
  const enlarge = () => {
    closePanel();
    void openRow(type, id);
  };
  return (
    <div className="row-panel">
      <div className="row-panel-actions">
        <button type="button" className="btn ghost" onClick={enlarge}>
          <Maximize2 size={14} strokeWidth={1.8} aria-hidden="true" />
          {t("panel.enlarge")}
        </button>
      </div>
      {def && row ? (
        def.view === "mail" ? (
          <MailView type={def} row={row} titles={titles} />
        ) : (
          <h3>{titleShown(def, String(row.values[def.titleField] ?? ""))}</h3>
        )
      ) : failed ? (
        <LoadFailed failed={failed} again={read} />
      ) : (
        <p className="muted">{t("db.loading")}</p>
      )}
    </div>
  );
}
