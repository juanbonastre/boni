/**
 * «Probar con…» (task 63, point 6; AU-220 for «Llega un correo»): a mail of the mail's collection to try with, instead
 * of the latest. Beside «Probar» of a flow of before started by a mail, and of an automation whose trigger is «Llega un
 * correo».
 */
import { ListFilter } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { agentApi, useStore } from "../store.ts";
import { MenuRow, PopButton } from "./Popover.tsx";

/** Text as a search compares it: lower case, without accents. */
export const fold = (s: string) =>
  s
    .toLocaleLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

/**
 * «Probar con…» (task 63, point 6): a mail of the mail's collection, by its subject and newest first, filtered as one
 * types; the flow is tried with it instead of the latest. Its rows are read when the list opens.
 */
export function MailToTry({
  disabled,
  onPick,
}: {
  disabled: boolean;
  onPick: (mail: string) => void;
}) {
  const t = useStore((s) => s.t);
  const type = useStore((s) => s.dataTypes?.find((x) => x.view === "mail") ?? null);
  const [rows, setRows] = useState<{ id: string; title: string }[] | null>(null);
  const load = async () => {
    if (!type) return setRows([]);
    try {
      const r = await agentApi.dataRows(type.id);
      setRows(
        r.rows
          .slice()
          .sort((a, b) => b.updated - a.updated)
          .map((x) => {
            const v = x.values[type.titleField];
            return { id: x.id, title: typeof v === "string" ? v : "" };
          }),
      );
    } catch {
      setRows([]);
    }
  };
  if (!type) return null;
  return (
    <PopButton
      label={<ListFilter size={14} strokeWidth={1.8} aria-hidden />}
      title={t("flows.testWith")}
      className="btn small"
      align="start"
      width={300}
      disabled={disabled}
      onOpenChange={(open) => {
        if (open) {
          setRows(null);
          void load();
        }
      }}
    >
      {(close) => (
        <MailList
          rows={rows}
          onPick={(id) => {
            close();
            onPick(id);
          }}
        />
      )}
    </PopButton>
  );
}

/** The mails «Probar con…» offers, and its search, which takes the keys once the box shows (a box still hidden
 * while it is placed takes no focus: «Errores y soluciones», 2026-10-25). */
function MailList({
  rows,
  onPick,
}: {
  rows: { id: string; title: string }[] | null;
  onPick: (id: string) => void;
}) {
  const t = useStore((s) => s.t);
  const [q, setQ] = useState("");
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const id = requestAnimationFrame(() => search.current?.focus());
    return () => cancelAnimationFrame(id);
  }, []);
  const want = fold(q.trim());
  const shown = (rows ?? []).filter((r) => !want || fold(r.title).includes(want)).slice(0, 50);
  return (
    <div className="menu-list scroll" role="menu">
      <input
        ref={search}
        className="input small db-find"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t("flows.findMail")}
        aria-label={t("flows.findMail")}
      />
      {rows === null ? (
        <div className="muted small db-note">{t("db.loading")}</div>
      ) : shown.length === 0 ? (
        <div className="muted small db-note">{t("db.noRows")}</div>
      ) : (
        shown.map((r) => (
          <MenuRow key={r.id} label={r.title || t("page.untitled")} onClick={() => onPick(r.id)} />
        ))
      )}
    </div>
  );
}
