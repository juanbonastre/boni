/** «…» of a row open as a page (task 220) or beside its table: as a page's, with what a row has. */
import { History, Link, Map as MapIcon, MoreHorizontal, Trash2 } from "lucide-react";
import { deleteRow, setRowHistory, showMapOf, toast, useStore } from "../store.ts";
import { MenuRow, MenuSep, PopButton } from "./Popover.tsx";

/** A menu row's icon. */
const I = { size: 14, strokeWidth: 1.8 } as const;

export function RowMore({ type, id }: { type: string; id: string }) {
  const t = useStore((s) => s.t);
  const def = useStore((s) => s.dataTypes?.find((x) => x.id === type));
  return (
    <PopButton
      className="icon-btn"
      title={t("page.more")}
      width={240}
      label={<MoreHorizontal size={16} strokeWidth={1.8} />}
    >
      {(close) => (
        <div className="menu-list" role="menu">
          <MenuRow
            icon={<History {...I} />}
            label={t("history.title")}
            onClick={() => {
              close();
              setRowHistory(true);
            }}
          />
          <MenuRow
            icon={<MapIcon {...I} />}
            label={t("map.show")}
            onClick={() => {
              close();
              showMapOf(type, id);
            }}
          />
          <MenuRow
            icon={<Link {...I} />}
            label={t("db.copyLink")}
            onClick={() => {
              close();
              void navigator.clipboard
                ?.writeText(`boni://note?id=${id}`)
                .then(() => toast(t("db.linkCopied")))
                .catch(() => {});
            }}
          />
          {def && !def.system && !def.readOnly && (
            <>
              <MenuSep />
              <MenuRow
                icon={<Trash2 {...I} />}
                label={t("db.delete")}
                danger
                boniAction="entities.delete"
                onClick={() => {
                  close();
                  void deleteRow(type, id);
                }}
              />
            </>
          )}
        </div>
      )}
    </PopButton>
  );
}
