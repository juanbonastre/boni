/**
 * A collection's head as Notion's (task 69; decided 2026-11-05, with Notion's «Tareas BD» as the reference): its saved
 * views as tabs on the left with «+» (a new view by its layout), and under the head the bar of the view's order and
 * filters (the order on the left, the filters on the right, a line between them), each a chip that opens its editor.
 */
import {
  type DatabaseView,
  type FilterItem,
  fillSlots,
  isFilterGroup,
  type OwnUse,
  type SavedView,
} from "@boni/views";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Copy,
  ListFilter,
  Pencil,
  Plus,
  Shapes,
  Trash2,
} from "lucide-react";
import { type ReactNode, useContext, useState } from "react";
import type { DataType } from "../core/agent.ts";
import { ownColumnsOf, useOwnViews } from "../ownViews.ts";
import { askYourViews, useStore } from "../store.ts";
import { RenameInput } from "./CollectionTree.tsx";
import {
  FilterEditor,
  GroupEditor,
  itemText,
  newGroup,
  opsFor,
  useFilterTitles,
} from "./FilterEditor.tsx";
import { OnlyHere, OwnSlots } from "./OwnSlots.tsx";
import { MenuRow, MenuSep, PointMenu, PopButton } from "./Popover.tsx";
import { PageControls } from "./pageControls.ts";
import { useReorder } from "./reorder.ts";
import { SortEditor, sortWords } from "./SortEditor.tsx";

/** The layouts a view may take, each with its icon and, where a collection names it its own way («Mapa»), its name. */
export type Layouts = { id: DatabaseView["layout"]; icon: ReactNode; name?: string }[];
/** The ones that are a tile: his own are listed by their names. */
const usual = (layouts: Layouts) => layouts.filter((l) => l.id !== "own");

/**
 * The views he built with Boni (docs/vistas.md), under the usual layouts: pressed, it draws the rows, each slot with the
 * column it had, the one called the same or the only one that fits.
 */
function OwnChoices({
  type,
  own,
  onPick,
  bare,
  close,
}: {
  type: DataType | undefined;
  own?: OwnUse;
  /** Under a title that says already what they are. */
  bare?: boolean;
  /** Shuts the menu they are in, as «Tus vistas» opens over it. */
  close: () => void;
  onPick: (own: OwnUse, name: string) => void;
}) {
  const t = useStore((s) => s.t);
  const types = useStore((s) => s.dataTypes);
  const wanted = !!type && !type.system;
  const { list } = useOwnViews(wanted);
  const there = wanted ? (list ?? []).filter((v) => v.spec) : [];
  if (!type || !there.length) return null;
  const columns = ownColumnsOf(type, types);
  return (
    <fieldset className="own-choices" aria-label={t("views.yours")} data-boni-action="views.list">
      {!bare && <p className="menu-head">{t("views.yours")}</p>}
      {there.map((v) => (
        <MenuRow
          key={v.id}
          icon={<Shapes size={15} strokeWidth={1.8} />}
          label={v.name}
          on={own?.view === v.id}
          onClick={() =>
            onPick(
              {
                view: v.id,
                slots: fillSlots(
                  v.spec?.slots ?? [],
                  columns,
                  own?.view === v.id ? own.slots : undefined,
                ),
              },
              v.name,
            )
          }
        />
      ))}
      <MenuRow
        label={t("views.all")}
        boniAction="views.list"
        onClick={() => {
          close();
          askYourViews("");
        }}
      />
    </fieldset>
  );
}

/**
 * On the phone, where a collection is a list with no layouts to choose: his views, each its tab once chosen (the one it
 * has is opened, a new one goes beside the rest), and what fills the slots of the one open. Nothing while he has none.
 */
export function PhoneOwnViews({
  type,
  view,
  onView,
  views,
}: {
  type: DataType;
  view: DatabaseView;
  onView: (v: DatabaseView) => void;
  views: ViewsControl;
}) {
  const t = useStore((s) => s.t);
  const { list } = useOwnViews(!type.system);
  const own = view.layout === "own" ? view.own : undefined;
  const spec = list?.find((v) => v.id === own?.view)?.spec;
  if (type.system || !list?.some((v) => v.spec)) return null;
  return (
    <PopButton
      className={`m-icon m-filter${own ? " on" : ""}`}
      title={t("views.yours")}
      align="end"
      width={300}
      sheet="fit"
      label={<Shapes size={20} strokeWidth={1.8} />}
    >
      {(close) => (
        <div className="menu-list">
          <OwnChoices
            bare
            close={close}
            type={type}
            own={own}
            onPick={(next, name) => {
              const has = views.list.find((v) => v.layout === "own" && v.own?.view === next.view);
              if (has) views.onSwitch(has.id);
              else views.onAdd({ layout: "own", own: next }, name);
              close();
            }}
          />
          {own && spec && (
            <>
              {spec.slots.length > 0 && <p className="menu-head">{t("views.slots")}</p>}
              <OwnSlots
                type={type}
                spec={spec}
                slots={own.slots}
                onSlots={(slots) => onView({ ...view, own: { view: own.view, slots } })}
              />
              <OnlyHere
                close={close}
                type={type.id}
                own={own}
                onOwn={(own) => onView({ ...view, own })}
              />
            </>
          )}
        </div>
      )}
    </PopButton>
  );
}

/** The layouts as tiles, the view's one marked: the settings' «Diseño» and a page block's tab. */
export function LayoutTiles({
  type,
  layouts,
  view,
  onPick,
  close,
}: {
  type: DataType | undefined;
  layouts: Layouts;
  view: DatabaseView;
  close: () => void;
  /** The view with that layout, and the name of his own one when it is one of them. */
  onPick: (v: DatabaseView, name?: string) => void;
}) {
  const t = useStore((s) => s.t);
  return (
    <>
      <div className="db-layout-tiles" role="radiogroup" aria-label={t("db.layout")}>
        {usual(layouts).map((l) => (
          <button
            key={l.id}
            type="button"
            role="radio"
            aria-checked={view.layout === l.id}
            className={`db-layout-tile${view.layout === l.id ? " on" : ""}`}
            onClick={() => onPick({ ...view, layout: l.id })}
          >
            {l.icon}
            <span>{l.name ?? t(`db.layouts.${l.id}`)}</span>
          </button>
        ))}
      </div>
      <OwnChoices
        close={close}
        type={type}
        own={view.layout === "own" ? view.own : undefined}
        onPick={(own, name) => onPick({ ...view, layout: "own", own }, name)}
      />
    </>
  );
}

/**
 * A page's block keeps one view (in the page): its layout as its one tab, which a click changes (task 69; before,
 * the layouts were radios in the head).
 */
export function LayoutTab({
  type,
  view,
  onView,
  layouts,
}: {
  type: DataType | undefined;
  view: DatabaseView;
  onView: (v: DatabaseView, name?: string) => void;
  layouts: Layouts;
}) {
  const t = useStore((s) => s.t);
  const { list } = useOwnViews(view.layout === "own");
  const own = view.layout === "own" && list?.find((v) => v.id === view.own?.view)?.name;
  return (
    <div className="db-views">
      <PopButton
        className="db-view-tab on"
        title={t("db.layout")}
        align="start"
        width={260}
        sheet="fit"
        label={
          <>
            {layouts.find((l) => l.id === view.layout)?.icon}
            <span>
              {own ||
                (layouts.find((l) => l.id === view.layout)?.name ?? t(`db.layouts.${view.layout}`))}
            </span>
          </>
        }
      >
        {(close) => (
          <div className="menu-list">
            <LayoutTiles
              close={close}
              layouts={layouts}
              type={type}
              view={view}
              onPick={(next, name) => {
                onView(next, name);
                close();
              }}
            />
          </div>
        )}
      </PopButton>
    </div>
  );
}

export interface ViewsControl {
  list: SavedView[];
  active: string;
  onSwitch: (id: string) => void;
  onAdd: (view: DatabaseView, name?: string) => void;
  onRename: (id: string, name: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  /** The view `id` in the place of `to`. */
  onMove: (id: string, to: string) => void;
}

/**
 * The views as tabs (Notion's): a click opens one, a double click renames it in place (Enter or leaving keeps the
 * name, Escape does not), a drag puts it in another's place, the right button opens its menu (rename, move, duplicate,
 * delete: never the last one); «+» chooses the new one's layout.
 */
export function ViewTabs({
  type,
  views,
  layouts,
}: {
  type: DataType | undefined;
  views: ViewsControl;
  layouts: Layouts;
}) {
  const t = useStore((s) => s.t);
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const drag = useReorder(
    views.list.map((v) => v.id),
    views.onMove,
  );
  const iconOf = (l: DatabaseView["layout"]) => layouts.find((x) => x.id === l)?.icon;
  return (
    <div
      className="db-views"
      role="tablist"
      aria-label={t("db.views")}
      data-boni-action="schema.set_view"
    >
      {views.list.map((v) =>
        renaming === v.id ? (
          <span key={v.id} className="db-view-name">
            <RenameInput
              name={v.name}
              label={t("db.view.name")}
              max={60}
              onDone={(name) => {
                if (name) views.onRename(v.id, name);
                setRenaming(null);
              }}
            />
          </span>
        ) : (
          <button
            key={v.id}
            type="button"
            role="tab"
            aria-selected={v.id === views.active}
            // Its name even where only its icon shows (a narrow window).
            aria-label={v.name}
            title={v.name}
            className={`db-view-tab${v.id === views.active ? " on" : ""} ${drag.mark(v.id)}`}
            {...drag.grab(v.id)}
            {...drag.place(v.id)}
            onClick={() => views.onSwitch(v.id)}
            onDoubleClick={() => setRenaming(v.id)}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu({ x: e.clientX, y: e.clientY, id: v.id });
            }}
          >
            {iconOf(v.layout)}
            <span>{v.name}</span>
          </button>
        ),
      )}
      <PopButton
        className="icon-btn db-view-add"
        title={t("db.view.add")}
        align="start"
        width={260}
        sheet="fit"
        label={<Plus size={14} strokeWidth={1.8} />}
      >
        {(close) => (
          <div className="menu-list">
            <p className="menu-head">{t("db.view.new")}</p>
            <div className="db-layout-tiles">
              {usual(layouts).map((l) => (
                <button
                  key={l.id}
                  type="button"
                  className="db-layout-tile"
                  onClick={() => {
                    views.onAdd({ layout: l.id });
                    close();
                  }}
                >
                  {l.icon}
                  <span>{l.name ?? t(`db.layouts.${l.id}`)}</span>
                </button>
              ))}
            </div>
            <OwnChoices
              close={close}
              type={type}
              onPick={(own, name) => {
                views.onAdd({ layout: "own", own }, name);
                close();
              }}
            />
          </div>
        )}
      </PopButton>
      {menu && (
        <PointMenu
          x={menu.x}
          y={menu.y}
          label={t("db.views")}
          focusBack
          onClose={() => setMenu(null)}
        >
          {(close) => (
            <div className="menu-list" role="menu">
              <MenuRow
                icon={<Pencil size={14} strokeWidth={1.8} />}
                label={t("db.view.rename")}
                onClick={() => {
                  setRenaming(menu.id);
                  close();
                }}
              />
              <MenuRow
                icon={<Copy size={14} strokeWidth={1.8} />}
                label={t("db.view.duplicate")}
                onClick={() => {
                  views.onDuplicate(menu.id);
                  close();
                }}
              />
              {(["left", "right"] as const).map((side) => {
                const at = views.list.findIndex((v) => v.id === menu.id);
                const to = views.list[at + (side === "left" ? -1 : 1)];
                const Icon = side === "left" ? ArrowLeft : ArrowRight;
                return (
                  at >= 0 &&
                  to && (
                    <MenuRow
                      key={side}
                      icon={<Icon size={14} strokeWidth={1.8} />}
                      label={t(`db.view.${side}`)}
                      onClick={() => {
                        views.onMove(menu.id, to.id);
                        close();
                      }}
                    />
                  )
                );
              })}
              {views.list.length > 1 && (
                <>
                  <MenuSep />
                  <MenuRow
                    icon={<Trash2 size={14} strokeWidth={1.8} />}
                    label={t("db.view.delete")}
                    danger
                    onClick={() => {
                      views.onDelete(menu.id);
                      close();
                    }}
                  />
                </>
              )}
            </div>
          )}
        </PointMenu>
      )}
    </div>
  );
}

/**
 * Which of the bar's editors opens as it appears: the head's icon that showed the bar, or «rule», the last filter's,
 * just added from a column's menu (task 76).
 */
export type BarFocus = "sort" | "filter" | "rule" | null;

/**
 * The view's order and filters as chips (Notion's bar): the order on the left, a line, the filters on the right and
 * «+ Filtro». A chip opens its editor; the head's icon for one shows the bar with that editor open.
 */
export function ViewBar({
  type,
  view,
  onView,
  focus,
  onDone,
}: {
  type: DataType;
  view: DatabaseView;
  onView: (v: DatabaseView) => void;
  /** Opened from the head's icon: that editor open at once (its key changes each time). */
  focus: { what: BarFocus; n: number };
  /** That editor closed: the bar stays only while it has an order or a filter. */
  onDone: () => void;
}) {
  const t = useStore((s) => s.t);
  const controls = useContext(PageControls);
  // A filter just added opens its editor, for its value (Notion's).
  const [fresh, setFresh] = useState<number | null>(null);
  const rules = view.filter ?? [];
  useFilterTitles(type, rules);
  const done = (open: boolean) => {
    if (!open) onDone();
  };
  const setRules = (next: FilterItem[]) =>
    onView({ ...view, filter: next.length ? next : undefined });
  const sortEditor = (close: () => void) => (
    <div className="menu-list scroll" role="menu">
      <SortEditor type={type} view={view} onView={onView} onDone={close} />
    </div>
  );
  return (
    <div className="db-bar">
      {/* A diagram has no order to show (problem 401); the view keeps the one it has for its other layouts. */}
      {view.layout !== "diagram" && (view.sort || focus.what === "sort") && (
        <div className="db-bar-sorts">
          <PopButton
            key={`sort-${focus.what === "sort" ? focus.n : 0}`}
            className={`db-chip${view.sort ? " on" : ""}`}
            title={t("db.opt.sort")}
            align="start"
            width={240}
            sheet="fit"
            initialOpen={focus.what === "sort"}
            onOpenChange={done}
            label={
              <>
                {view.sort?.desc ? (
                  <ArrowDown size={13} strokeWidth={2} />
                ) : (
                  <ArrowUp size={13} strokeWidth={2} />
                )}
                <span>{sortWords(type, view) || t("db.opt.sort")}</span>
              </>
            }
          >
            {sortEditor}
          </PopButton>
          <span className="db-bar-sep" aria-hidden="true" />
        </div>
      )}
      <div className="db-bar-filters">
        {rules.map((r, i) => {
          const asked = focus.what === "rule" && i === rules.length - 1;
          const put = (next: FilterItem[]) =>
            setRules([...rules.slice(0, i), ...next, ...rules.slice(i + 1)]);
          // An advanced filter is one chip, «2 reglas» (Notion's), its rules in words on hover.
          return (
            <PopButton
              key={`${isFilterGroup(r) ? "g" : r.field}-${i}${fresh === i ? "-new" : ""}${asked ? `-${focus.n}` : ""}`}
              className="db-chip on"
              title={itemText(type, r, t, controls)}
              align="start"
              width={isFilterGroup(r) ? 480 : 420}
              sheet="fit"
              initialOpen={fresh === i || asked}
              onOpenChange={(open) => {
                if (open) return;
                setFresh(null);
                if (asked) onDone();
              }}
              label={
                <span>
                  {isFilterGroup(r)
                    ? t("db.rules", { n: r.rules.length })
                    : itemText(type, r, t, controls)}
                </span>
              }
            >
              {(close) => (
                <div className="pop-section db-filters">
                  {isFilterGroup(r) ? (
                    <GroupEditor
                      type={type}
                      group={r}
                      onChange={(g) => {
                        put(g ? [g] : []);
                        if (!g) close();
                      }}
                    />
                  ) : (
                    <FilterEditor type={type} rules={[r]} single onChange={put} />
                  )}
                </div>
              )}
            </PopButton>
          );
        })}
        <PopButton
          key={`add-${focus.what === "filter" ? focus.n : 0}`}
          className="db-chip ghost"
          title={t("db.filterAdd")}
          align="start"
          width={240}
          sheet="fit"
          initialOpen={focus.what === "filter"}
          onOpenChange={done}
          label={
            <>
              <Plus size={13} strokeWidth={2} />
              <span>{t("db.filter")}</span>
            </>
          }
        >
          {(close) => (
            <div className="menu-list scroll" role="menu">
              {type.fields.map((f) => (
                <MenuRow
                  key={f.id}
                  label={f.name}
                  onClick={() => {
                    setRules([...rules, { field: f.id, op: opsFor(f)[0] ?? "contains" }]);
                    setFresh(rules.length);
                    close();
                  }}
                />
              ))}
              <MenuSep />
              <MenuRow
                label={t("db.filterAdvanced")}
                icon={<ListFilter size={14} strokeWidth={1.8} />}
                onClick={() => {
                  const g = newGroup(type);
                  if (!g) return;
                  setRules([...rules, g]);
                  setFresh(rules.length);
                  close();
                }}
              />
            </div>
          )}
        </PopButton>
      </div>
    </div>
  );
}
