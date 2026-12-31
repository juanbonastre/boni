import {
  AppWindow,
  CalendarCheck,
  ChevronRight,
  Copy,
  Database,
  FilePlus,
  FolderInput,
  Library,
  type LucideIcon,
  Map as MapIcon,
  MessageSquare,
  MoreHorizontal,
  PanelLeft,
  Pencil,
  Plus,
  Search,
  Settings,
  Table2,
  Trash2,
  Workflow,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { inAccount } from "../core/account.ts";
import type { PageInfo } from "../core/agent.ts";
import { titleShown } from "../core/fileName.ts";
import { MAX_DEPTH, within } from "../core/pageTree.ts";
import { chipTitle, pointAttrs } from "../core/pointing.ts";
import {
  askMovePage,
  deletePage,
  duplicatePage,
  inboxCount,
  loadTrash,
  movePage,
  newPage,
  openCollection,
  openFind,
  openInWindow,
  openPage,
  openRow,
  openSettings,
  opensWindows,
  type Recent,
  renamePage,
  showAllPages,
  showAutomations,
  showChat,
  showMap,
  showShared,
  showToday,
  toggleFold,
  useStore,
} from "../store.ts";
import { CollectionTree, RenameInput } from "./CollectionTree.tsx";
import { MenuRow, MenuSep, PointMenu, PopButton } from "./Popover.tsx";
import { useSharedWithMe } from "./SharedView.tsx";
import { SidebarEdge } from "./SidebarEdge.tsx";
import { pressSidebar } from "./sidebarOver.ts";
import { type Thing, ThingIcon } from "./ThingIcon.tsx";
import { rowKeys, useTreeKeys } from "./treeKeys.ts";

/**
 * The sidebar (decided 2026-10-28): search, the conversation with Boni and «Todas las páginas» (the whole tree, to
 * manage it); then «Recientes» and «Páginas» (the user's pages and the tree of collections, to open, add and
 * delete), each folded by its heading; at the bottom, the trash, settings and who is logged in.
 */
export function Sidebar({ over = false, width }: { over?: boolean; width: number }) {
  const t = useStore((s) => s.t);
  const view = useStore((s) => s.view);
  const settings = useStore((s) => s.settings);
  const waiting = useStore(inboxCount);
  const pages = useStore((s) => s.pages);
  const tree = useStore((s) => s.tree);
  const [drag, setDrag] = useState<Drag>(null);
  const folded = useStore((s) => s.fold.sections);
  const fold = (x: string) => toggleFold("sections", x);
  const own = (pages ?? []).filter((p) => !p.template);
  // What is open, lit in «Páginas», is scrolled to when it is opened (the store unfolds what is above it).
  const list = useRef<HTMLUListElement>(null);
  const treeKeys = useTreeKeys(list);
  const opened =
    view.kind === "row" || view.kind === "page"
      ? view.id
      : view.kind === "collection"
        ? view.type
        : null;
  useEffect(() => {
    if (!opened) return;
    const frame = requestAnimationFrame(() =>
      list.current?.querySelector(".chart-row.active")?.scrollIntoView({ block: "nearest" }),
    );
    return () => cancelAnimationFrame(frame);
  }, [opened, tree !== null]);

  return (
    <nav className={`sidebar${over ? " over" : ""}`} aria-label={t("sidebar.label")}>
      <div className="sidebar-top">
        <button
          type="button"
          className="icon-btn"
          onClick={pressSidebar}
          title={t("sidebar.hide")}
          aria-label={t("sidebar.hide")}
        >
          <PanelLeft size={16} strokeWidth={1.8} />
        </button>
      </div>
      {/* With nobody in it has no places to go to: the one step is on the screen (task 225, problem 505). */}
      <div className="sidebar-places" hidden={!inAccount(settings)}>
        <button type="button" className="nav-row" onClick={() => openFind()}>
          <Search size={15} strokeWidth={1.8} />
          <span className="nav-name">{t("nav.search")}</span>
          <span className="nav-key">Ctrl K</span>
        </button>
        <button
          type="button"
          className={`nav-row${view.kind === "today" ? " active" : ""}`}
          onClick={showToday}
        >
          <CalendarCheck size={15} strokeWidth={1.8} />
          <span className="nav-name">{t("home.today")}</span>
        </button>
        <button
          type="button"
          className={`nav-row${view.kind === "chat" || view.kind === "inbox" ? " active" : ""}`}
          onClick={showChat}
        >
          <MessageSquare size={15} strokeWidth={1.8} />
          <span className="nav-name">{t("nav.chat")}</span>
          {waiting > 0 && <span className="nav-count">{waiting}</span>}
        </button>
        <button
          type="button"
          className={`nav-row${view.kind === "allPages" ? " active" : ""}`}
          onClick={showAllPages}
        >
          <Library size={15} strokeWidth={1.8} />
          <span className="nav-name">{t("nav.notes")}</span>
        </button>
        <button
          type="button"
          className={`nav-row${view.kind === "flows" ? " active" : ""}`}
          onClick={() => showAutomations()}
        >
          <Workflow size={15} strokeWidth={1.8} />
          <span className="nav-name">{t("nav.flows")}</span>
        </button>
      </div>
      <div className="sidebar-scroll" hidden={!inAccount(settings)}>
        <RecentSection open={!folded.includes("recent")} toggle={() => fold("recent")} />
        <SharedSection open={!folded.includes("shared")} toggle={() => fold("shared")} />
        {(pages !== null || tree !== null) && (
          <>
            <SectionHead
              name={t("nav.pages")}
              open={!folded.includes("pages")}
              toggle={() => fold("pages")}
              add={
                <button
                  type="button"
                  className="icon-btn tiny"
                  data-boni-action="pages.create"
                  onClick={() => void newPage()}
                  title={t("page.new")}
                  aria-label={t("page.new")}
                >
                  <Plus size={13} strokeWidth={2} />
                </button>
              }
            />
            {!folded.includes("pages") && (
              <ul className="nav-list" aria-label={t("nav.pages")} ref={list} onKeyDown={treeKeys}>
                <PageTree pages={own} parent={null} depth={0} drag={drag} setDrag={setDrag} />
                {/* One tree (docs/clases.md §2.7): collections, their records with a note, Boni's own things. */}
                <CollectionTree />
                {tree !== null && !tree.collections.length && (
                  <li>
                    <button type="button" className="nav-row muted-row" onClick={showAllPages}>
                      <Table2 size={14} strokeWidth={1.8} />
                      <span className="nav-name">{t("samples.titleMore")}</span>
                    </button>
                  </li>
                )}
                {own.length === 0 && !tree?.collections.length && (
                  <li>
                    <button
                      type="button"
                      className="nav-row muted-row"
                      onClick={() => void newPage()}
                    >
                      <Plus size={14} strokeWidth={1.8} />
                      <span className="nav-name">{t("page.new")}</span>
                    </button>
                  </li>
                )}
              </ul>
            )}
          </>
        )}
      </div>
      {pages !== null && (
        <button type="button" className="nav-row trash-row" onClick={() => void loadTrash()}>
          <Trash2 size={15} strokeWidth={1.8} />
          <span className="nav-name">{t("page.trash")}</span>
        </button>
      )}
      <div className="sidebar-foot">
        <button type="button" className="nav-row foot-btn" onClick={() => openSettings()}>
          <Settings size={15} strokeWidth={1.8} />
          <span className="nav-name">{t("top.settings")}</span>
        </button>
        {settings.user && (
          <span className="foot-user" title={`${settings.user} · ${settings.device}`}>
            {settings.user}
          </span>
        )}
      </div>
      <SidebarEdge width={width} />
    </nav>
  );
}

/** A section's heading: a click on its name folds it (as Notion's); `add` is its own button, if any. */
export function SectionHead({
  name,
  open,
  toggle,
  add,
}: {
  name: string;
  open: boolean;
  toggle: () => void;
  add?: ReactNode;
}) {
  return (
    <div className="group-head">
      <button type="button" className="group-fold" aria-expanded={open} onClick={toggle}>
        <span>{name}</span>
        <ChevronRight size={12} strokeWidth={2} className="group-chev" aria-hidden="true" />
      </button>
      {add}
    </div>
  );
}

/** «Compartido contigo»: what other people of this server share with this account; nothing, no section. */
function SharedSection({ open, toggle }: { open: boolean; toggle: () => void }) {
  const t = useStore((s) => s.t);
  const view = useStore((s) => s.view);
  const list = useSharedWithMe();
  if (!list.length) return null;
  return (
    <>
      <SectionHead name={t("shared.section")} open={open} toggle={toggle} />
      {open && (
        <ul className="nav-list" aria-label={t("shared.section")}>
          {list.map((c) => {
            const on = view.kind === "shared" && view.owner === c.owner.id && view.type === c.id;
            return (
              <li key={`${c.owner.id}:${c.id}`}>
                <button
                  type="button"
                  className={`nav-row${on ? " active" : ""}`}
                  title={`${c.name} · ${c.owner.name}`}
                  onClick={() => showShared(c)}
                >
                  <ThingIcon of={c} size={14} none={Database} className="page-icon" />
                  <span className="nav-name">{c.name}</span>
                  <span className="shared-owner">{c.owner.name}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

/** «Recientes»: the last pages, collections and notes opened on this device (gone ones are left out). */
export function RecentSection({ open, toggle }: { open: boolean; toggle: () => void }) {
  const t = useStore((s) => s.t);
  const view = useStore((s) => s.view);
  const recent = useStore((s) => s.recent);
  const pages = useStore((s) => s.pages);
  const types = useStore((s) => s.dataTypes);
  const row = useStore((s) => s.row);
  const icon = (of?: Thing, none?: LucideIcon) => (
    <ThingIcon of={of} size={14} none={none} className="page-icon" />
  );
  const items = recent.flatMap((r): { r: Recent; name: string; icon: ReactNode }[] => {
    if (r.kind === "page") {
      const p = pages?.find((x) => x.id === r.id);
      if (pages && !p) return [];
      const name = (p ? p.title : r.title) || t("page.untitled");
      return [{ r, name, icon: icon(p) }];
    }
    const type = types?.find((x) => x.id === (r.kind === "row" ? r.type : r.id));
    if (types && !type) return [];
    if (r.kind === "collection")
      return [{ r, name: type?.name ?? r.title, icon: icon(type, Database) }];
    // The note open now says its title as it is being written.
    const live = row?.id === r.id && type ? row.values[type.titleField] : undefined;
    const title = typeof live === "string" ? live : r.title;
    return [{ r, name: titleShown(type, title) || t("page.untitled"), icon: icon() }];
  });
  if (!items.length) return null;
  const isOpen = (r: Recent) =>
    r.kind === "page"
      ? view.kind === "page" && view.id === r.id
      : r.kind === "collection"
        ? view.kind === "collection" && view.type === r.id
        : view.kind === "row" && view.id === r.id;
  return (
    <>
      <SectionHead name={t("nav.recent")} open={open} toggle={toggle} />
      {open && (
        <ul className="nav-list" aria-label={t("nav.recent")}>
          {items.map(({ r, name, icon }) => (
            <li key={`${r.kind}:${r.id}`}>
              <div
                className={`chart-row tree-row${isOpen(r) ? " active" : ""}`}
                {...pointAttrs(
                  r.kind === "collection"
                    ? { kind: "collection", id: r.id }
                    : { kind: "row", id: r.id },
                  chipTitle(
                    t(r.kind === "collection" ? "point.kind.collection" : "point.kind.page"),
                    name,
                  ),
                )}
              >
                <span className="page-toggle static">{icon}</span>
                <button
                  type="button"
                  className="chart-main"
                  data-boni-action="screen.open"
                  onClick={() =>
                    r.kind === "page"
                      ? void openPage(r.id)
                      : r.kind === "collection"
                        ? openCollection(r.id)
                        : void openRow(r.type, r.id)
                  }
                >
                  <span className="nav-name">{name}</span>
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** A menu row's icon. */
const I = { size: 14, strokeWidth: 1.8 } as const;

/** A page being dragged in the sidebar, and where it would land (before, after or inside a row). */
export type Drag = { id: string; over: string | null; where: "before" | "after" | "inside" } | null;

export function PageTree({
  pages,
  parent,
  depth,
  drag,
  setDrag,
}: {
  pages: PageInfo[];
  parent: string | null;
  depth: number;
  drag: Drag;
  setDrag: (d: Drag) => void;
}) {
  const t = useStore((s) => s.t);
  const view = useStore((s) => s.view);
  const closed = useStore((s) => s.fold.pages);
  // The right button opens a page's «Más opciones» where the pointer is (task 42, as Notion's).
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  // A page whose parent is gone shows at the top (never lost).
  const here = pages.filter((p) =>
    parent === null ? !p.parent || !pages.some((q) => q.id === p.parent) : p.parent === parent,
  );
  return (
    <>
      {here.map((p) => {
        const kids = depth < MAX_DEPTH && pages.some((c) => c.parent === p.id);
        const open = kids && !closed.includes(p.id);
        const name = p.title || t("page.untitled");
        const fold = () => toggleFold("pages", p.id);
        const items = (close: () => void) => (
          <div className="menu-list" role="menu">
            <MenuRow
              icon={<Pencil {...I} />}
              label={t("tree.rename")}
              onClick={() => {
                close();
                setRenaming(p.id);
              }}
            />
            <MenuRow
              icon={<FilePlus {...I} />}
              label={t("page.newSub")}
              onClick={() => {
                close();
                void newPage(p.id);
              }}
            />
            <MenuRow
              icon={<Copy {...I} />}
              label={t("page.duplicate")}
              onClick={() => {
                close();
                void duplicatePage(p.id);
              }}
            />
            {opensWindows() && (
              <MenuRow
                icon={<AppWindow {...I} />}
                label={t("window.open")}
                onClick={() => {
                  close();
                  void openInWindow(`page:${p.id}`);
                }}
              />
            )}
            <MenuRow
              icon={<MapIcon {...I} />}
              label={t("map.show")}
              onClick={() => {
                close();
                showMap(`page:${p.id}`, { pages: true });
              }}
            />
            <MenuRow
              icon={<FolderInput {...I} />}
              label={t("tree.moveTo")}
              onClick={() => {
                close();
                askMovePage(p.id);
              }}
            />
            <MenuSep />
            <MenuRow
              icon={<Trash2 {...I} />}
              label={t("page.delete")}
              danger
              boniAction="pages.delete"
              onClick={() => {
                close();
                void deletePage(p.id);
              }}
            />
          </div>
        );
        return (
          <li key={p.id}>
            <div
              className={`chart-row page-row${view.kind === "page" && view.id === p.id ? " active" : ""}${
                drag?.over === p.id && drag.id !== p.id ? ` drop-${drag.where}` : ""
              }${drag?.id === p.id ? " dragging" : ""}${menu?.id === p.id ? " menu-open" : ""}`}
              style={{ paddingLeft: depth * 14 }}
              {...pointAttrs({ kind: "row", id: p.id }, chipTitle(t("point.kind.page"), p.title))}
              draggable={renaming !== p.id}
              onContextMenu={(e) => {
                if (renaming === p.id) return;
                e.preventDefault();
                setMenu({ x: e.clientX, y: e.clientY, id: p.id });
              }}
              onKeyDown={rowKeys({
                rename: () => setRenaming(p.id),
                remove: () => void deletePage(p.id),
                fold: kids ? fold : undefined,
              })}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", p.id);
                setDrag({ id: p.id, over: null, where: "inside" });
              }}
              onDragOver={(e) => {
                if (!drag) return;
                // Nowhere to put it: itself, and what is inside it (370). The browser's own sign says so.
                if (within(pages, p.id, drag.id)) {
                  if (drag.over) setDrag({ ...drag, over: null });
                  return;
                }
                e.preventDefault();
                const r = e.currentTarget.getBoundingClientRect();
                const y = (e.clientY - r.top) / r.height;
                setDrag({
                  ...drag,
                  over: p.id,
                  where: y < 0.25 ? "before" : y > 0.75 ? "after" : "inside",
                });
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (drag?.over && drag.over !== drag.id)
                  void movePage(drag.id, drag.over, drag.where);
                setDrag(null);
              }}
              onDragEnd={() => setDrag(null)}
            >
              {kids ? (
                <button
                  type="button"
                  className={`page-toggle${open ? " open" : ""}`}
                  aria-expanded={open}
                  aria-label={`${open ? t("page.collapse") : t("page.expand")}: ${name}`}
                  onClick={fold}
                >
                  <span className="page-icon-slot">
                    <ThingIcon of={p} size={14} className="page-icon" />
                  </span>
                  <ChevronRight size={14} strokeWidth={2} className="page-chev" />
                </button>
              ) : (
                <span className="page-toggle static">
                  <ThingIcon of={p} size={14} className="page-icon" />
                </span>
              )}
              {renaming === p.id ? (
                <RenameInput
                  name={p.title}
                  label={`${t("tree.rename")}: ${name}`}
                  onDone={(next) => {
                    setRenaming(null);
                    if (next) renamePage(p.id, next);
                  }}
                />
              ) : (
                <button type="button" className="chart-main" onClick={() => void openPage(p.id)}>
                  <span className={`nav-name${p.title ? "" : " untitled"}`}>{name}</span>
                </button>
              )}
              <PopButton
                className="icon-btn tiny row-action"
                title={`${t("page.more")}: ${name}`}
                align="start"
                label={<MoreHorizontal size={13} strokeWidth={1.8} />}
              >
                {items}
              </PopButton>
              <button
                type="button"
                className="icon-btn tiny row-action"
                title={t("page.newSub")}
                aria-label={`${t("page.newSub")}: ${name}`}
                onClick={() => {
                  toggleFold("pages", p.id, false);
                  void newPage(p.id);
                }}
              >
                <Plus size={13} strokeWidth={1.8} />
              </button>
            </div>
            {menu?.id === p.id && (
              <PointMenu
                x={menu.x}
                y={menu.y}
                focusBack
                label={`${t("page.more")}: ${name}`}
                onClose={() => setMenu(null)}
              >
                {items}
              </PointMenu>
            )}
            {open && (
              <ul className="nav-list">
                <PageTree
                  pages={pages}
                  parent={p.id}
                  depth={depth + 1}
                  drag={drag}
                  setDrag={setDrag}
                />
              </ul>
            )}
          </li>
        );
      })}
    </>
  );
}
