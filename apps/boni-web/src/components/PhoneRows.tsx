// A collection's records on the phone, in its own list and in a page's table of it (docs/design-guide.md, «El móvil»).
import { Check, Copy, FileText, Trash2, Workflow } from "lucide-react";
import { Fragment, useState } from "react";
import {
  type DataField,
  type DataRow,
  type DataType,
  doneClass,
  fieldEditable,
} from "../core/agent.ts";
import { lookBy, rowBox } from "../core/listBox.ts";
import type { PhoneSection } from "../core/phoneList.ts";
import { rowLine } from "../core/recordLine.ts";
import { deleteRow, duplicateRow, openRow, useStore } from "../store.ts";
import { tickRow } from "./ListShown.tsx";
import { BottomSheet, SwipeRow, Tick, titleOf } from "./MobileParts.tsx";
import { RowStartList, useRowStarts } from "./RowStart.tsx";

/**
 * Two lines a record (its name, and what tells it from another: core/recordLine.ts), its box to tick, a swipe for done
 * or delete (Undo in the toast) and a long press for its menu; under a heading when what comes and what is past are
 * both there.
 */
export function PhoneRows({
  def,
  sections,
  titles,
  hide,
  box,
  inside = false,
}: {
  def: DataType;
  sections: readonly PhoneSection[];
  titles: Readonly<Record<string, string>>;
  /** The fields its view hides: not said here either. */
  hide?: readonly string[];
  /** The box that marks one done (`phoneBox`), if any. */
  box: DataField | null;
  /** In a page: a record opened from it goes back there. */
  inside?: boolean;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const [menu, setMenu] = useState<DataRow | null>(null);
  // The automations its menu starts with it (AU-138), in the menu's place.
  const [starting, setStarting] = useState(false);
  const starts = useRowStarts(menu?.type ?? def.id, menu !== null);
  const boxOf = (r: DataRow) => (box ? rowBox(def, r, box) : undefined);
  const isDone = (r: DataRow) => {
    const own = boxOf(r);
    return !!own && r.values[own.id] === true;
  };
  const nameOf = (r: DataRow) => rowLine(def, r, titles, lang, hide).title || t("page.untitled");
  const open = (r: DataRow) => void openRow(r.type ?? def.id, r.id, undefined, inside);
  const toggle = (r: DataRow) => {
    const own = boxOf(r);
    if (own) tickRow(def, r, own, titles, hide);
  };
  const item = (r: DataRow) => {
    const { sub } = rowLine(def, r, titles, lang, hide);
    const tick = isDone(r) ? t("list.undone") : t("list.done");
    const done = boxOf(r);
    const can = !!done && fieldEditable(def, done.id, r);
    return (
      <SwipeRow
        key={r.id}
        actions={[
          ...(done && can ? [{ label: tick, kind: "good" as const, run: () => toggle(r) }] : []),
          {
            label: t("list.delete"),
            kind: "bad" as const,
            run: () => void deleteRow(def.id, r.id),
          },
        ]}
        onLong={() => {
          setStarting(false);
          setMenu(r);
        }}
      >
        {done && <Tick on={isDone(r)} label={tick} toggle={() => toggle(r)} disabled={!can} />}
        <button type="button" className="m-item-main" onClick={() => open(r)}>
          <span className={`m-item-title${doneClass(isDone(r), lookBy(def, done))}`}>
            {nameOf(r)}
          </span>
          {sub && <span className="m-item-sub">{sub}</span>}
        </button>
      </SwipeRow>
    );
  };
  return (
    <>
      {sections.map((s) => (
        <Fragment key={s.key}>
          {s.key !== "all" && <h2 className="m-label">{t(`list.${s.key}`)}</h2>}
          <ul className="m-group">{s.rows.map(item)}</ul>
        </Fragment>
      ))}
      {menu && starting && starts && (
        <BottomSheet title={t("row.start")} close={() => setMenu(null)}>
          <RowStartList starts={starts} row={menu.id} close={() => setMenu(null)} />
        </BottomSheet>
      )}
      {menu && !(starting && starts) && (
        <BottomSheet title={nameOf(menu)} close={() => setMenu(null)}>
          <ul className="m-group">
            <li className="m-item">
              <button
                type="button"
                className="m-item-main row"
                onClick={() => {
                  setMenu(null);
                  open(menu);
                }}
              >
                <FileText size={20} strokeWidth={1.8} />
                <span className="m-item-title">{t("list.open")}</span>
              </button>
            </li>
            {boxOf(menu) && fieldEditable(def, boxOf(menu)?.id ?? "", menu) && (
              <li className="m-item">
                <button
                  type="button"
                  className="m-item-main row"
                  onClick={() => {
                    setMenu(null);
                    toggle(menu);
                  }}
                >
                  <Check size={20} strokeWidth={1.8} />
                  <span className="m-item-title">
                    {isDone(menu) ? t("list.undone") : t("list.done")}
                  </span>
                </button>
              </li>
            )}
            {!def.system && !def.readOnly && (
              <li className="m-item">
                <button
                  type="button"
                  className="m-item-main row"
                  data-boni-action="entities.create"
                  onClick={() => {
                    setMenu(null);
                    void duplicateRow(menu.type ?? def.id, menu.id, titleOf(def, menu), def.id);
                  }}
                >
                  <Copy size={20} strokeWidth={1.8} />
                  <span className="m-item-title">{t("db.duplicate")}</span>
                </button>
              </li>
            )}
            {starts && (
              <li className="m-item">
                <button
                  type="button"
                  className="m-item-main row"
                  disabled={starts.asking}
                  onClick={() => setStarting(true)}
                >
                  <Workflow size={20} strokeWidth={1.8} />
                  <span className="m-item-title">{t("row.start")}</span>
                </button>
              </li>
            )}
            <li className="m-item">
              <button
                type="button"
                className="m-item-main row bad"
                onClick={() => {
                  setMenu(null);
                  void deleteRow(def.id, menu.id);
                }}
              >
                <Trash2 size={20} strokeWidth={1.8} />
                <span className="m-item-title">{t("list.delete")}</span>
              </button>
            </li>
          </ul>
        </BottomSheet>
      )}
    </>
  );
}
