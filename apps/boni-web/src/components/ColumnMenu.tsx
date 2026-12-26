// A column's menu in a collection's table, and its «+» (tasks 40 and 76; Notion's property menu): its name, editing it and its kind, what the view does with it (filter, sort, group, calculate, pin, hide, wrap) and what the collection does (insert beside, duplicate, delete); a new column with its name and kind.

import { MAX_NAME, nameWith, sameName } from "@boni/entities";
import {
  type Calc,
  DAY_GROUPS,
  type DatabaseView,
  groupable,
  MAX_SORTS,
  sortFrom,
  sortsOf,
} from "@boni/views";
import {
  ArrowLeft,
  ArrowLeftToLine,
  ArrowRight,
  ArrowRightToLine,
  ArrowUpDown,
  Copy,
  EyeOff,
  ListFilter,
  Pencil,
  Pin,
  Plus,
  Repeat,
  Rows3,
  Sigma,
  Trash2,
  WrapText,
} from "lucide-react";
import { Fragment, type RefObject, useEffect, useRef, useState } from "react";
import type { DataField, DataType } from "../core/agent.ts";
import { calcsFor } from "../core/tableCalc.ts";
import {
  addColumn,
  addColumnBeside,
  changeColumn,
  changeColumnKind,
  removeColumn,
  useStore,
} from "../store.ts";
import { ListValues } from "./ListValues.tsx";
import { BackRow, MenuRow, MenuSep, NextRow, PointMenu } from "./Popover.tsx";

/** The kinds of column made from a table (the server's COLUMN_TYPES), in Notion's order. */
export const COLUMN_KINDS = [
  "text",
  "longtext",
  "number",
  "select",
  "multiselect",
  "date",
  "datetime",
  "checkbox",
  "url",
  "email",
  "phone",
] as const;
const isKind = (k: string): k is (typeof COLUMN_KINDS)[number] =>
  (COLUMN_KINDS as readonly string[]).includes(k);

/**
 * Focus a field once its menu is on screen: a pointer menu is hidden until it knows where it fits, and a hidden
 * field cannot take the focus (the input's own autofocus would not). A menu is placed in the same task that opens it,
 * so the field has the focus before the next key: waiting for a frame, a busy one lost the first letter typed
 * (task 213). The frame stays only for a menu not placed by then.
 */
function useFocusSoon(ref: RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    let gone = false;
    let id = 0;
    queueMicrotask(() => {
      const el = ref.current;
      if (gone || !el) return;
      el.focus();
      if (document.activeElement !== el) id = requestAnimationFrame(() => ref.current?.focus());
    });
    return () => {
      gone = true;
      cancelAnimationFrame(id);
    };
  }, [ref]);
}

/** Whether a collection's columns can be changed from its table (not Boni's own, not one a connector fills). */
export const columnsEditable = (type: DataType) => !type.system && !type.readOnly;

/** How long after a question appears a click on it is still the one before's (ms): a double click's time. */
const UNSEEN = 500;

const I = { size: 14, strokeWidth: 1.8 } as const;
type Panel = "main" | "edit" | "kind" | "options" | "sort" | "group" | "calc";

/** A name for a column given none that no other column has: «Propiedad», «Propiedad 2»… */
const freeName = (type: DataType, base: string) => {
  const has = (n: string) => type.fields.some((f) => sameName(f.name, n));
  let name = base;
  for (let n = 2; has(name); n++) name = `${base} ${n}`;
  return name;
};

/**
 * The menu of one column, where the pointer is (a click on its name, or the right button on it), as Notion's (task
 * 76): its name in place; «Editar propiedad» and «Cambiar tipo»; what this view does with it (Filtrar, Ordenar,
 * Agrupar, Calcular, Fijar, Ocultar, Ajustar texto: saved with the view); and what the collection does
 * (Insertar a la izquierda / a la derecha, Duplicar, Borrar: through the store, with Undo). The title column only
 * changes its name and has no group, hide, insert left, duplicate or delete; a mother's column is hers to change.
 */
export function ColumnMenu({
  type,
  field,
  view,
  onView,
  onFilter,
  onInserted,
  onMove,
  beside = {},
  start = "main",
  x,
  y,
  onClose,
}: {
  type: DataType;
  field: DataField;
  view: DatabaseView;
  onView: (v: DatabaseView) => void;
  /** «Filtrar»: a rule on this column, its editor open in the view's bar. */
  onFilter: (field: DataField) => void;
  /** A column put beside this one: its menu opens, to name it (Notion's). */
  onInserted: (field: string) => void;
  /** This column in the place of another, in this view. */
  onMove: (to: string) => void;
  /** The columns on each side of it that it can take the place of. */
  beside?: { left?: string; right?: string };
  /** The panel it opens on: its calculations, from the table's foot. */
  start?: Panel;
  x: number;
  y: number;
  onClose: () => void;
}) {
  const t = useStore((s) => s.t);
  const [panel, setPanel] = useState<Panel>(start);
  const [name, setName] = useState(field.name);
  /** A kind that would empty values: its row asks with how many, and a second click changes it (task 209). `at`: when it asked. */
  const [emptying, setEmptying] = useState<{ kind: string; count: number; at: number } | null>(
    null,
  );
  /** The kind being sent: its row says so and keeps the keyboard's focus (never disabled); no other is sent meanwhile. */
  const [sending, setSending] = useState<string | null>(null);
  /** Still on screen: an answer that comes once it was put away never closes the menu opened since. */
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  const nameRef = useRef<HTMLInputElement>(null);
  useFocusSoon(nameRef);
  const title = field.id === type.titleField;
  const editable = columnsEditable(type);
  const mine = editable && !field.inherited;
  const isList = field.type === "select" || field.type === "multiselect";
  const rename = async () => {
    const n = name.trim();
    if (mine && n && n !== field.name) await changeColumn(type.id, field.id, { name: n });
  };
  const sorts = sortsOf(view);
  const sortedBy = sorts.find((s) => s.field === field.id);
  /** By this column, this way: its place among the ones it sorts by when it is one of them, else the only one. */
  const sortBy = (desc: boolean) => {
    const own = { field: field.id, ...(desc ? { desc } : {}) };
    onView({
      ...view,
      sort: sortFrom(sortedBy ? sorts.map((s) => (s === sortedBy ? own : s)) : [own]),
    });
  };
  const grouped = view.group === field.id;
  const pinned = view.pin === field.id;
  const wraps = view.wrap?.includes(field.id) ?? false;
  const calc = view.calc?.[field.id];
  const setCalc = (c: Calc | null) => {
    const { [field.id]: _was, ...rest } = view.calc ?? {};
    const next = c ? { ...rest, [field.id]: c } : rest;
    onView({ ...view, calc: Object.keys(next).length ? next : undefined });
  };
  const insert = (side: "left" | "right") =>
    void addColumnBeside(type.id, {
      name: freeName(type, t("db.col.newName")),
      kind: "text",
      beside: { field: field.id, side },
    }).then((id) => {
      if (!id) return;
      // A view with an order of its own keeps the new one beside this one too.
      const at = view.order?.indexOf(field.id) ?? -1;
      if (view.order && (at >= 0 || title)) {
        const i = side === "left" ? at : at + 1;
        onView({ ...view, order: [...view.order.slice(0, i), id, ...view.order.slice(i)] });
      }
      onInserted(id);
    });
  const back = (label: string) => (
    <BackRow label={label} back={t("db.opt.back")} onClick={() => setPanel("main")} />
  );
  return (
    <PointMenu
      x={x}
      y={y}
      width={260}
      focusBack
      label={t("db.col.menu", { name: field.name })}
      onClose={onClose}
    >
      {(close) =>
        panel === "kind" ? (
          <div className="menu-list scroll" role="menu">
            {back(t("db.col.changeKind"))}
            {COLUMN_KINDS.map((k) => {
              const asking = emptying?.kind === k ? emptying.count : 0;
              return (
                <Fragment key={k}>
                  <MenuRow
                    label={
                      sending === k
                        ? t("db.col.changing")
                        : asking
                          ? t(asking === 1 ? "db.col.emptySure.one" : "db.col.emptySure", {
                              n: asking,
                            })
                          : t(`db.col.kinds.${k}`)
                    }
                    on={field.type === k}
                    danger={asking > 0}
                    disabled={sending !== null && sending !== k}
                    boniAction="schema.update_field"
                    onClick={(e) => {
                      if (sending) return;
                      // A double click's second one lands on the question unseen: not an answer (`detail` 0: a key).
                      if (
                        asking &&
                        e.detail > 0 &&
                        performance.now() - (emptying?.at ?? 0) < UNSEEN
                      )
                        return;
                      if (k === field.type) return close();
                      setSending(k);
                      void changeColumnKind(type.id, field.id, k, asking || undefined).then((r) => {
                        if (!shown.current) return;
                        setSending(null);
                        if (typeof r === "number")
                          setEmptying({ kind: k, count: r, at: performance.now() });
                        else close();
                      });
                    }}
                  />
                  {asking > 0 && (
                    <p className="muted small menu-note" role="status">
                      {t(asking === 1 ? "db.col.emptyWhy.one" : "db.col.emptyWhy", {
                        n: asking,
                        kind: t(`db.col.kinds.${k}`),
                      })}
                    </p>
                  )}
                </Fragment>
              );
            })}
          </div>
        ) : panel === "options" ? (
          <div className="menu-list scroll" role="menu">
            {back(t("db.col.options"))}
            <ListValues type={type} field={field} />
          </div>
        ) : panel === "edit" ? (
          <div className="menu-list scroll" role="menu">
            {back(t("db.col.edit"))}
            <input
              ref={nameRef}
              className="menu-input"
              data-boni-action="schema.update_field"
              aria-label={t("db.col.name")}
              maxLength={MAX_NAME}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => void rename()}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                void rename();
              }}
            />
            {!title && (isKind(field.type) || !!field.relation) && (
              <NextRow
                label={t("db.col.kind")}
                value={t(field.relation ? "data.kind.relation" : `db.col.kinds.${field.type}`)}
                onClick={() => setPanel("kind")}
              />
            )}
            {isList && (
              <NextRow
                label={t("db.col.options")}
                value={String(field.options?.length ?? 0)}
                onClick={() => setPanel("options")}
              />
            )}
          </div>
        ) : panel === "sort" ? (
          <div className="menu-list" role="menu">
            {back(t("db.col.sort"))}
            <MenuRow
              label={t("db.sortAsc")}
              on={!!sortedBy && !sortedBy.desc}
              boniAction="schema.set_view"
              onClick={() => {
                sortBy(false);
                close();
              }}
            />
            <MenuRow
              label={t("db.sortDesc")}
              on={!!sortedBy?.desc}
              boniAction="schema.set_view"
              onClick={() => {
                sortBy(true);
                close();
              }}
            />
            {!sortedBy && sorts.length > 0 && sorts.length < MAX_SORTS && (
              <MenuRow
                label={t("db.sort.alsoThis")}
                boniAction="schema.set_view"
                onClick={() => {
                  onView({ ...view, sort: sortFrom([...sorts, { field: field.id }]) });
                  close();
                }}
              />
            )}
            {sortedBy && (
              <>
                <MenuSep />
                <MenuRow
                  label={t("db.sortRemove")}
                  onClick={() => {
                    onView({ ...view, sort: sortFrom(sorts.filter((s) => s !== sortedBy)) });
                    close();
                  }}
                />
              </>
            )}
          </div>
        ) : panel === "group" ? (
          <div className="menu-list" role="menu">
            {back(t("db.col.group"))}
            {DAY_GROUPS.map((by) => (
              <MenuRow
                key={by}
                label={t(`db.group.${by}`)}
                on={grouped && (view.groupSpan ?? "day") === by}
                boniAction="schema.set_view"
                onClick={() => {
                  onView({ ...view, group: field.id, groupSpan: by === "day" ? undefined : by });
                  close();
                }}
              />
            ))}
            {grouped && (
              <>
                <MenuSep />
                <MenuRow
                  label={t("db.opt.noGroup")}
                  onClick={() => {
                    onView({ ...view, group: undefined });
                    close();
                  }}
                />
              </>
            )}
          </div>
        ) : panel === "calc" ? (
          <div className="menu-list scroll" role="menu">
            {back(t("db.col.calc"))}
            <MenuRow
              label={t("db.calc.none")}
              on={!calc}
              onClick={() => {
                setCalc(null);
                close();
              }}
            />
            {calcsFor(field).map((c) => (
              <MenuRow
                key={c}
                label={t(`db.calc.${c}`)}
                on={calc === c}
                boniAction="schema.set_view"
                onClick={() => {
                  setCalc(c);
                  close();
                }}
              />
            ))}
          </div>
        ) : (
          <div className="menu-list" role="menu">
            {mine ? (
              <input
                ref={nameRef}
                className="menu-input"
                data-boni-action="schema.update_field"
                aria-label={t("db.col.name")}
                maxLength={MAX_NAME}
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => void rename()}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  void rename().then(close);
                }}
              />
            ) : (
              <div className="menu-head">{field.name}</div>
            )}
            {mine && !title && (
              <MenuRow
                icon={<Pencil {...I} />}
                label={t("db.col.edit")}
                onClick={() => setPanel("edit")}
              />
            )}
            {mine && !title && (isKind(field.type) || !!field.relation) && (
              <MenuRow
                icon={<Repeat {...I} />}
                label={t("db.col.changeKind")}
                onClick={() => setPanel("kind")}
              />
            )}
            {mine && !title && <MenuSep />}
            <MenuRow
              icon={<ListFilter {...I} />}
              label={t("db.col.filter")}
              boniAction="schema.set_view"
              onClick={() => {
                onFilter(field);
                close();
              }}
            />
            <MenuRow
              icon={<ArrowUpDown {...I} />}
              label={t("db.col.sort")}
              on={!!sortedBy}
              apart
              onClick={() => setPanel("sort")}
            />
            {!title && groupable(field) && (
              <MenuRow
                icon={<Rows3 {...I} />}
                label={t("db.col.group")}
                on={grouped}
                apart
                boniAction="schema.set_view"
                onClick={() => {
                  // A date asks how: by day, by week or by month.
                  if (field.type === "date" || field.type === "datetime") return setPanel("group");
                  onView({ ...view, group: grouped ? undefined : field.id });
                  close();
                }}
              />
            )}
            <MenuRow
              icon={<Sigma {...I} />}
              label={t("db.col.calc")}
              on={!!calc}
              apart
              onClick={() => setPanel("calc")}
            />
            <MenuRow
              icon={<Pin {...I} />}
              label={t("db.col.pin")}
              on={pinned}
              apart
              boniAction="schema.set_view"
              onClick={() => {
                onView({ ...view, pin: pinned ? undefined : field.id });
                close();
              }}
            />
            {!title && (
              <MenuRow
                icon={<EyeOff {...I} />}
                label={t("db.col.hide")}
                boniAction="schema.set_view"
                onClick={() => {
                  onView({ ...view, hide: [...(view.hide ?? []), field.id] });
                  close();
                }}
              />
            )}
            {field.type !== "checkbox" && (
              <MenuRow
                icon={<WrapText {...I} />}
                label={t("db.col.wrap")}
                on={wraps}
                apart
                boniAction="schema.set_view"
                onClick={() => {
                  const rest = (view.wrap ?? []).filter((w) => w !== field.id);
                  const next = wraps ? rest : [...rest, field.id];
                  onView({ ...view, wrap: next.length ? next : undefined });
                  close();
                }}
              />
            )}
            {(["left", "right"] as const).map((side) => {
              const to = beside[side];
              return (
                to && (
                  <MenuRow
                    key={side}
                    icon={side === "left" ? <ArrowLeft {...I} /> : <ArrowRight {...I} />}
                    label={t(`db.view.${side}`)}
                    boniAction="schema.set_view"
                    onClick={() => {
                      onMove(to);
                      close();
                    }}
                  />
                )
              );
            })}
            {editable && <MenuSep />}
            {editable && !title && (
              <MenuRow
                icon={<ArrowLeftToLine {...I} />}
                label={t("db.col.insertLeft")}
                boniAction="schema.add_field"
                onClick={() => {
                  insert("left");
                  close();
                }}
              />
            )}
            {editable && (
              <MenuRow
                icon={<ArrowRightToLine {...I} />}
                label={t("db.col.insertRight")}
                boniAction="schema.add_field"
                onClick={() => {
                  insert("right");
                  close();
                }}
              />
            )}
            {editable && !title && (isKind(field.type) || !!field.relation) && (
              <MenuRow
                icon={<Copy {...I} />}
                label={t("db.col.duplicate")}
                boniAction="schema.add_field"
                onClick={() => {
                  void addColumnBeside(type.id, {
                    name: nameWith(field.name, t("db.col.copyOf", { name: "" })),
                    copy: field.id,
                  });
                  close();
                }}
              />
            )}
            {mine && !title && (
              <MenuRow
                icon={<Trash2 {...I} />}
                label={t("db.col.delete")}
                danger
                boniAction="schema.remove_field"
                onClick={() => {
                  void removeColumn(type.id, field.id, field.name);
                  close();
                }}
              />
            )}
          </div>
        )
      }
    </PointMenu>
  );
}

/** The «+» at the end of a table's head: a new column, named and of a kind (the kind's name when left empty, the next one free). */
export function AddColumn({ type }: { type: DataType }) {
  const t = useStore((s) => s.t);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const [name, setName] = useState("");
  const nameRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        className="icon-btn tiny add-col"
        aria-label={t("db.col.add")}
        title={t("db.col.add")}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ x: r.left, y: r.bottom + 4 });
        }}
      >
        <Plus size={14} strokeWidth={2} />
      </button>
      {at && (
        <PointMenu
          x={at.x}
          y={at.y}
          width={240}
          label={t("db.col.add")}
          onClose={() => {
            setAt(null);
            setName("");
          }}
        >
          {(close) => (
            <div className="menu-list scroll" role="menu">
              <FocusSoon target={nameRef} />
              <input
                ref={nameRef}
                className="menu-input"
                aria-label={t("db.col.name")}
                maxLength={MAX_NAME}
                placeholder={t("db.col.name")}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <div className="menu-head">{t("db.col.kind")}</div>
              {COLUMN_KINDS.map((k) => (
                <MenuRow
                  key={k}
                  label={t(`db.col.kinds.${k}`)}
                  boniAction="schema.add_field"
                  onClick={() =>
                    void addColumn(
                      type.id,
                      name.trim() || freeName(type, t(`db.col.kinds.${k}`)),
                      k,
                    ).then((ok) => ok && close())
                  }
                />
              ))}
            </div>
          )}
        </PointMenu>
      )}
    </>
  );
}

/** Focuses `target` when it mounts (inside a menu that renders its content through a function). */
export function FocusSoon({ target }: { target: RefObject<HTMLInputElement | null> }) {
  useFocusSoon(target);
  return null;
}
