import { MAX_NAME, MAX_TEXT } from "@boni/entities";
import {
  AppWindow,
  ChevronRight,
  Database,
  FilePlus,
  FolderPlus,
  Link,
  ListChevronsDownUp,
  ListChevronsUpDown,
  Lock,
  Map as MapIcon,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
  UserPlus,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Tree, TreeCollection } from "../core/agent.ts";
import { titleShown } from "../core/fileName.ts";
import { number } from "../core/format.ts";
import { chipTitle, pointAttrs } from "../core/pointing.ts";
import type { T } from "../i18n.ts";
import {
  askShare,
  deleteCollection,
  loadTree,
  newCollection,
  newNoteIn,
  openCollection,
  openInWindow,
  openPage,
  openRow,
  opensWindows,
  renameCollection,
  renameNote,
  setNotesInTree,
  showMap,
  toast,
  toggleFold,
  trashNote,
  useStore,
} from "../store.ts";
import { MenuRow, MenuSep, PointMenu, PopButton } from "./Popover.tsx";
import { type Thing, ThingIcon } from "./ThingIcon.tsx";
import { rowKeys } from "./treeKeys.ts";

/**
 * The collections of the sidebar's «Páginas» (docs/clases.md §2.7; decided 2026-10-28): each inside its mother, and
 * under each the records with a note when the collection shows them (`EyeToggle`); Boni's own things last, read only.
 * Here they are opened, added and deleted; «Todas las páginas» manages them (filter, protection, move).
 */
export function CollectionTree() {
  const t = useStore((s) => s.t);
  const tree = useStore((s) => s.tree);
  const pages = useStore((s) => s.pages);
  const types = useStore((s) => s.dataTypes);
  const opened = useStore((s) => s.fold.branches);
  const [adding, setAdding] = useState<string | null>(null);
  const toggle = (id: string) => toggleFold("branches", id);
  const templates = (pages ?? []).filter((p) => p.template);
  // Boni's records («Mis datos» has its own place, above).
  const system = (types ?? []).filter((x) => x.system && !x.editable);
  const boni = opened.includes("boni");
  const boniKeys = rowKeys({ fold: () => toggle("boni") });
  const tools: NodeTools = {
    opened,
    toggle,
    adding,
    add: (inside) => {
      toggleFold("branches", inside, true);
      setAdding(inside);
    },
    done: () => setAdding(null),
  };
  return (
    <>
      {treeOrder(tree?.collections ?? [])
        .filter((x) => x.depth === 0)
        .map(({ c }) => (
          <Node key={c.id} c={c} depth={0} tools={tools} />
        ))}
      {(templates.length > 0 || system.length > 0) && (
        <li>
          <div className="chart-row tree-row">
            <button
              type="button"
              className={`page-toggle${boni ? " open" : ""}`}
              aria-expanded={boni}
              aria-label={`${boni ? t("page.collapse") : t("page.expand")}: ${t("tree.boni")}`}
              onClick={() => toggle("boni")}
              onKeyDown={boniKeys}
            >
              <span className="page-icon-slot">
                <Lock size={14} strokeWidth={1.8} className="page-icon" />
              </span>
              <ChevronRight size={14} strokeWidth={2} className="page-chev" />
            </button>
            <button
              type="button"
              className="chart-main"
              onClick={() => toggle("boni")}
              onKeyDown={boniKeys}
            >
              <span className="nav-name">{t("tree.boni")}</span>
            </button>
          </div>
          {boni && (
            <ul className="nav-list">
              {templates.map((p) => (
                <Leaf
                  key={p.id}
                  name={p.title || t("page.untitled")}
                  of={p}
                  depth={1}
                  active={p.id}
                  onOpen={() => void openPage(p.id)}
                />
              ))}
              {system.map((x) => (
                <Leaf
                  key={x.id}
                  name={x.name}
                  of={x}
                  depth={1}
                  table
                  active={x.id}
                  onOpen={() => openCollection(x.id)}
                />
              ))}
            </ul>
          )}
        </li>
      )}
    </>
  );
}

/** A menu row's icon. */
const I = { size: 14, strokeWidth: 1.8 } as const;

interface NodeTools {
  opened: string[];
  toggle: (id: string) => void;
  /** The collection a new daughter is being named in. */
  adding: string | null;
  add: (inside: string) => void;
  done: () => void;
}

function Node({ c, depth, tools }: { c: TreeCollection; depth: number; tools: NodeTools }) {
  const t = useStore((s) => s.t);
  const tree = useStore((s) => s.tree);
  const view = useStore((s) => s.view);
  const daughters = byName((tree?.collections ?? []).filter((x) => x.parent === c.id));
  const type = useStore((s) => s.dataTypes?.find((x) => x.id === c.id));
  const notes = c.notes
    ? (tree?.notes ?? [])
        .filter((n) => n.type === c.id)
        .sort((a, b) => names.compare(a.title, b.title))
    : [];
  const adding = tools.adding === c.id;
  // Lit when it is open, or one of its records whose note the tree does not show (its notes hidden).
  const lit =
    (view.kind === "collection" && view.type === c.id) ||
    (view.kind === "row" && view.type === c.id && !notes.some((n) => n.id === view.id));
  const kids = daughters.length + notes.length > 0 || adding;
  const open = kids && (tools.opened.includes(c.id) || adding);
  // The right button opens the same menu as «Más opciones», where the pointer is (task 42, as Notion's).
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const items = (close: () => void) => (
    <div className="menu-list" role="menu">
      <MenuRow
        icon={<FilePlus {...I} />}
        label={t("tree.newNote")}
        onClick={() => {
          close();
          void newNoteIn(c.id);
        }}
      />
      <MenuRow
        icon={<FolderPlus {...I} />}
        label={t("tree.newInside")}
        onClick={() => {
          close();
          tools.add(c.id);
        }}
      />
      <MenuRow
        icon={<Pencil {...I} />}
        label={t("tree.rename")}
        onClick={() => {
          close();
          setRenaming(true);
        }}
      />
      {opensWindows() && (
        <MenuRow
          icon={<AppWindow {...I} />}
          label={t("window.open")}
          onClick={() => {
            close();
            void openInWindow(`collection:${c.id}`);
          }}
        />
      )}
      <MenuRow
        icon={<UserPlus {...I} />}
        label={t("shared.menu")}
        onClick={() => {
          close();
          askShare(c.id);
        }}
      />
      <MenuRow
        icon={<MapIcon {...I} />}
        label={t("map.show")}
        onClick={() => {
          close();
          showMap(`col:${c.id}`);
        }}
      />
      <MenuSep />
      <DeleteCollection
        id={c.id}
        label={t("tree.delete")}
        onClick={() => {
          close();
          void deleteCollection(c.id);
        }}
      />
    </div>
  );
  const icon = <ThingIcon of={c} size={14} none={Database} className="page-icon" />;
  return (
    <li>
      <div
        className={`chart-row tree-row${lit ? " active" : ""}${menu ? " menu-open" : ""}`}
        style={{ paddingLeft: depth * 14 }}
        {...pointAttrs(
          { kind: "collection", id: c.id },
          chipTitle(t("point.kind.collection"), c.name),
        )}
        onContextMenu={(e) => {
          if (renaming) return;
          e.preventDefault();
          setMenu({ x: e.clientX, y: e.clientY });
        }}
        onKeyDown={rowKeys({
          rename: () => setRenaming(true),
          remove: () => void deleteCollection(c.id),
          fold: kids ? () => tools.toggle(c.id) : undefined,
        })}
      >
        {kids ? (
          <button
            type="button"
            className={`page-toggle${open ? " open" : ""}`}
            aria-expanded={open}
            aria-label={`${open ? t("page.collapse") : t("page.expand")}: ${c.name}`}
            onClick={() => tools.toggle(c.id)}
          >
            <span className="page-icon-slot">{icon}</span>
            <ChevronRight size={14} strokeWidth={2} className="page-chev" />
          </button>
        ) : (
          <span className="page-toggle static">{icon}</span>
        )}
        {renaming ? (
          <RenameInput
            name={c.name}
            label={`${t("tree.rename")}: ${c.name}`}
            max={MAX_NAME}
            boniAction="schema.rename_type"
            onDone={(name) => {
              setRenaming(false);
              if (name) void renameCollection(c.id, name);
            }}
          />
        ) : (
          <button type="button" className="chart-main" onClick={() => openCollection(c.id)}>
            <span className="nav-name">{c.name}</span>
          </button>
        )}
        <EyeToggle c={c} />
        <PopButton
          className="icon-btn tiny row-action"
          title={`${t("page.more")}: ${c.name}`}
          align="start"
          label={<MoreHorizontal size={13} strokeWidth={1.8} />}
        >
          {items}
        </PopButton>
        <button
          type="button"
          className="icon-btn tiny row-action"
          title={t("tree.newNote")}
          aria-label={`${t("tree.newNote")}: ${c.name}`}
          onClick={() => void newNoteIn(c.id)}
        >
          <Plus size={13} strokeWidth={1.8} />
        </button>
      </div>
      {menu && (
        <PointMenu
          x={menu.x}
          y={menu.y}
          focusBack
          label={`${t("page.more")}: ${c.name}`}
          onClose={() => setMenu(null)}
        >
          {items}
        </PointMenu>
      )}
      {open && (
        <ul className="nav-list" data-boni-action="schema.describe">
          {adding && (
            <li>
              <NewCollectionInput
                parent={c.id}
                depth={depth + 1}
                onDone={() => {
                  tools.done();
                }}
              />
            </li>
          )}
          {daughters.map((d) => (
            <Node key={d.id} c={d} depth={depth + 1} tools={tools} />
          ))}
          {notes.map((n) => (
            <Leaf
              key={n.id}
              name={n.title || t("page.untitled")}
              shown={titleShown(type, n.title) || t("page.untitled")}
              depth={depth + 1}
              active={n.id}
              onOpen={() => void openRow(n.type, n.id)}
              onDelete={() => void trashNote(n.type, n.id)}
              onRename={(name) => void renameNote(n.type, n.id, name)}
              link={`boni://note?id=${n.id}`}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * What a collection has inside, in two words, or null: while it has something it is not deleted (D-145). Null too
 * where that is not known (read from the device's copy): the server then says it.
 */
export function insideOf(t: T, tree: Tree | null, id: string): string | null {
  const list = tree?.collections ?? [];
  const daughters = list.filter((x) => x.parent === id).length;
  if (daughters) return t(daughters === 1 ? "tree.inside.one" : "tree.inside", { n: daughters });
  const rows = list.find((x) => x.id === id)?.count ?? 0;
  return rows ? t(rows === 1 ? "map.rows.one" : "map.rows", { n: number(rows) }) : null;
}

/** «Borrar colección» in a menu: off while it has something inside, which it says; counted again as the menu opens. */
export function DeleteCollection({
  id,
  label,
  onClick,
}: {
  id: string;
  label: string;
  onClick: () => void;
}) {
  const t = useStore((s) => s.t);
  const tree = useStore((s) => s.tree);
  useEffect(() => void loadTree(), []);
  const inside = insideOf(t, tree, id);
  return (
    <MenuRow
      icon={<Trash2 {...I} />}
      label={label}
      sub={inside ?? undefined}
      disabled={!!inside}
      danger
      boniAction="schema.delete_type"
      onClick={onClick}
    />
  );
}

/** Whether a collection's records with a note show in the tree (the account's choice, on every device). */
export function EyeToggle({ c, always }: { c: TreeCollection; always?: boolean }) {
  const t = useStore((s) => s.t);
  const label = c.notes ? t("tree.notesHide") : t("tree.notesShow");
  return (
    <button
      type="button"
      className={`icon-btn tiny${always ? "" : " row-action"}${c.notes ? " on" : ""}`}
      title={label}
      aria-label={`${label}: ${c.name}`}
      aria-pressed={c.notes}
      data-boni-action="schema.set_tree"
      onClick={() => void setNotesInTree(c.id, !c.notes)}
    >
      {/* What it does, unfold or fold: an eye crossed out said that the collection was hidden or closed (D-145). */}
      {c.notes ? (
        <ListChevronsDownUp size={13} strokeWidth={1.8} />
      ) : (
        <ListChevronsUpDown size={13} strokeWidth={1.8} />
      )}
    </button>
  );
}

/** A new collection's name, typed in place (Enter makes it, Escape or leaving it empty does not). */
export function NewCollectionInput({
  parent,
  depth,
  stay,
  onDone,
}: {
  parent?: string;
  depth: number;
  /** Not opened once made (in «Todas las páginas»). */
  stay?: boolean;
  onDone: (made: boolean) => void;
}) {
  const t = useStore((s) => s.t);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const make = async () => {
    const n = name.trim();
    if (!n) return onDone(false);
    setBusy(true);
    const ok = await newCollection(n, parent, stay);
    setBusy(false);
    // A taken name keeps the box, to change it.
    if (ok) onDone(true);
  };
  return (
    <div className="chart-row tree-row tree-new" style={{ paddingLeft: depth * 14 }}>
      <span className="page-toggle static">
        <Database size={14} strokeWidth={1.8} className="page-icon" />
      </span>
      <input
        // biome-ignore lint/a11y/noAutofocus: it appears because the user asked to name a collection
        autoFocus
        value={name}
        maxLength={MAX_NAME}
        // Read only while it is made (disabled would lose the focus, and with it Enter and Escape).
        readOnly={busy}
        data-boni-action="schema.create_type"
        placeholder={t("tree.namePlaceholder")}
        aria-label={t("tree.namePlaceholder")}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") void make();
          if (e.key === "Escape") {
            e.stopPropagation();
            onDone(false);
          }
        }}
        onBlur={() => {
          if (!name.trim() && !busy) onDone(false);
        }}
      />
    </div>
  );
}

/**
 * A name changed in place, in its row of the sidebar (task 42) or of the conversations' list: Enter or leaving it keeps a new name, Escape or
 * leaving it empty does not.
 */
export function RenameInput({
  name,
  label,
  boniAction,
  max,
  className = "tree-rename",
  onDone,
}: {
  name: string;
  label: string;
  /** The longest it may be, in characters; none when a longer one is kept and said (a page's). */
  max?: number;
  className?: string;
  /** The action it runs (F10), for Boni over the screen. */
  boniAction?: string;
  onDone: (name: string | null) => void;
}) {
  const [value, setValue] = useState(name);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const finish = (keep: boolean) => {
    if (done.current) return;
    done.current = true;
    // Left by its keys, not by going elsewhere: the focus is the renamed row's again (263).
    const row = ref.current?.closest(".chart-row");
    if (row && document.activeElement === ref.current)
      requestAnimationFrame(() => {
        if (document.activeElement === document.body)
          row.querySelector<HTMLElement>(".chart-main")?.focus({ preventScroll: true });
      });
    const v = value.replace(/\s+/g, " ").trim();
    onDone(keep && v && v !== name ? v : null);
  };
  // After the menu it was asked from has gone (its focus with it).
  useEffect(() => {
    const id = requestAnimationFrame(() => ref.current?.select());
    return () => cancelAnimationFrame(id);
  }, []);
  return (
    <input
      ref={ref}
      className={className}
      maxLength={max}
      data-boni-action={boniAction}
      value={value}
      aria-label={label}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") finish(true);
        if (e.key === "Escape") {
          e.stopPropagation();
          finish(false);
        }
      }}
      onBlur={() => finish(true)}
    />
  );
}

function Leaf({
  name,
  shown = name,
  of,
  depth,
  active,
  table,
  onOpen,
  onDelete,
  onRename,
  link,
}: {
  name: string;
  /** Its name as it is read, when it is not as it is written (a file's: core/fileName.ts). */
  shown?: string;
  /** One of Boni's own, for its icon. */
  of?: Thing;
  depth: number;
  /** The id that, open, makes it the current row. */
  active: string;
  table?: boolean;
  onOpen: () => void;
  onDelete?: () => void;
  onRename?: (name: string) => void;
  /** Its `boni://` link, to copy. */
  link?: string;
}) {
  const t = useStore((s) => s.t);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const items = (close: () => void) => (
    <div className="menu-list" role="menu">
      {onRename && (
        <MenuRow
          icon={<Pencil {...I} />}
          label={t("tree.rename")}
          onClick={() => {
            close();
            setRenaming(true);
          }}
        />
      )}
      {link && (
        <MenuRow
          icon={<Link {...I} />}
          label={t("db.copyLink")}
          onClick={() => {
            close();
            void navigator.clipboard
              ?.writeText(link)
              .then(() => toast(t("db.linkCopied")))
              .catch(() => {});
          }}
        />
      )}
      {(onRename || link) && <MenuSep />}
      {onDelete && (
        <MenuRow
          icon={<Trash2 {...I} />}
          label={t("tree.deleteNote")}
          danger
          onClick={() => {
            close();
            onDelete();
          }}
        />
      )}
    </div>
  );
  const on = useStore(
    (s) =>
      (s.view.kind === "row" && s.view.id === active) ||
      (s.view.kind === "page" && s.view.id === active) ||
      (s.view.kind === "collection" && s.view.type === active),
  );
  return (
    <li>
      <div
        className={`chart-row tree-row${on ? " active" : ""}${menu ? " menu-open" : ""}`}
        style={{ paddingLeft: depth * 14 }}
        {...pointAttrs(
          table ? { kind: "collection", id: active } : { kind: "row", id: active },
          chipTitle(t(table ? "point.kind.collection" : "point.kind.page"), name),
        )}
        onContextMenu={(e) => {
          // Boni's own things have nothing to be done with.
          if (!onDelete || renaming) return;
          e.preventDefault();
          setMenu({ x: e.clientX, y: e.clientY });
        }}
        onKeyDown={rowKeys({ rename: onRename && (() => setRenaming(true)), remove: onDelete })}
      >
        <span className="page-toggle static">
          <ThingIcon of={of} size={14} none={table ? Database : undefined} className="page-icon" />
        </span>
        {renaming && onRename ? (
          <RenameInput
            name={name}
            label={`${t("tree.rename")}: ${name}`}
            max={MAX_TEXT}
            onDone={(next) => {
              setRenaming(false);
              if (next) onRename(next);
            }}
          />
        ) : (
          <button type="button" className="chart-main" onClick={onOpen}>
            <span className="nav-name">{shown}</span>
          </button>
        )}
        {onDelete && (
          <PopButton
            className="icon-btn tiny row-action"
            title={`${t("page.more")}: ${shown}`}
            align="start"
            label={<MoreHorizontal size={13} strokeWidth={1.8} />}
          >
            {items}
          </PopButton>
        )}
      </div>
      {menu && (
        <PointMenu
          x={menu.x}
          y={menu.y}
          focusBack
          label={`${t("page.more")}: ${shown}`}
          onClose={() => setMenu(null)}
        >
          {items}
        </PointMenu>
      )}
    </li>
  );
}

/** By name as one reads it: «Nota 2» before «Nota 10» (problem 372). */
const names = new Intl.Collator("es", { numeric: true });
export const byName = <X extends { name: string }>(list: X[]) =>
  [...list].sort((a, b) => names.compare(a.name, b.name));

/** A collection in the tree's order: how deep, and its mothers' names and ids (the farthest first). */
export interface Placed {
  c: TreeCollection;
  depth: number;
  path: string[];
  mothers: string[];
}

/**
 * The collections in the tree's order (each mother before her daughters, sisters by name). A collection whose
 * mother is not in the list sits at the top (never lost).
 */
export function treeOrder(list: TreeCollection[]): Placed[] {
  const ids = new Set(list.map((c) => c.id));
  const out: Placed[] = [];
  const walk = (c: TreeCollection, depth: number, path: string[], mothers: string[]) => {
    out.push({ c, depth, path, mothers });
    for (const d of byName(list.filter((x) => x.parent === c.id)))
      if (depth < 20) walk(d, depth + 1, [...path, c.name], [...mothers, c.id]);
  };
  for (const c of byName(list.filter((x) => !x.parent || !ids.has(x.parent)))) walk(c, 0, [], []);
  return out;
}
