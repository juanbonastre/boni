/**
 * The collections as a diagram (task 59a; docs/flujos.md §4.7, F6): each collection a card with its fields and who
 * writes and reads it (the automations that name it, and who did in the last days), a mother a frame around her own card
 * and her daughters', a relation an arrow to the collection it points to. «Mis datos» draws them all, as one more
 * view of its collection (F6b): what its view's filter leaves out is dimmed, and its «Nuevo» makes a collection. A
 * collection's «Diagrama» view draws her branch and, as plain cards, the collections a relation joins to it, with
 * filters of its own that dim what does not match («Leída por», «Escrita por», «Nivel», «Padre») and «Nueva
 * colección». It is edited here too: a click opens the collection's panel (its level, who reads and writes it,
 * «Abrir», a new collection inside), a drag from a card's edge to another draws a relation, a card dropped on another
 * puts it inside. React Flow draws it, dagre lays it out (`core/diagram.ts`); «Recolocar» lays it out again. Docs:
 * docs/design-guide.md «Mis datos».
 */
import { MAX_NAME } from "@boni/entities";
import { SYS } from "@boni/views";
import {
  Background,
  BackgroundVariant,
  BaseEdge,
  type Connection,
  Controls,
  type Edge,
  EdgeLabelRenderer,
  type EdgeProps,
  type EdgeTypes,
  Handle,
  type InternalNode,
  MarkerType,
  type Node,
  type NodeProps,
  type NodeTypes,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useInternalNode,
  useNodesState,
  useReactFlow,
  type Viewport,
} from "@xyflow/react";
import {
  CornerLeftUp,
  Database,
  Eye,
  FolderOutput,
  FolderPlus,
  LayoutGrid,
  Pencil,
  PenLine,
  Plus,
  Trash2,
} from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AiLevel, DataType, DataUsage, Who } from "../core/agent.ts";
import {
  type Box,
  CARD_WIDTH,
  type Diagram,
  type DiagramCard,
  type DiagramFrame,
  diagramOf,
  edgePath,
  firstView,
  type Layout,
  labelOf,
  layoutOf,
  loopLift,
  loopPath,
  type Route,
} from "../core/diagram.ts";
import { number } from "../core/format.ts";
import { useHeldStill } from "../core/useHeldStill.ts";
import {
  addRelation,
  deleteRows,
  loadDataUsage,
  moveInTree,
  newCollection,
  openCollection,
  renameCollection,
  toast,
  useStore,
} from "../store.ts";
import { MenuRow, MenuSep, PointMenu } from "./Popover.tsx";
import { LEVEL_ICONS, ProtectionMenu } from "./Protection.tsx";
import { ThingIcon } from "./ThingIcon.tsx";

const LEVELS: AiLevel[] = ["visible", "opaque", "restricted", "private"];
/** How many names a card says of who writes it and who reads it. */
const SHOWN = 2;

/** A collection's «Diagrama» filters («Mis datos» filters with its view's «Filtrar»). */
interface Filters {
  reader: string;
  writer: string;
  level: string;
}
const NO_FILTERS: Filters = { reader: "", writer: "", level: "" };

type CardData = {
  card: DiagramCard;
  names: Map<string, string>;
  writes: Who[];
  reads: Who[];
};
type CardNode = Node<CardData, "card">;
type FrameNode = Node<{ frame: DiagramFrame }, "frame">;
type DiagramNode = CardNode | FrameNode;

/** A field's kind in words: the table's names where they exist, this view's for the rest. */
function kindName(t: (k: string, p?: Record<string, string | number>) => string, kind: string) {
  const own = t(`db.col.kinds.${kind}`);
  if (own !== `db.col.kinds.${kind}`) return own;
  const mine = t(`data.kind.${kind}`);
  return mine !== `data.kind.${kind}` ? mine : kind;
}

/** Who, in a few names: a flow by its name (off, said), the others by theirs. */
const namesOf = (list: Who[]) =>
  list
    .slice(0, SHOWN)
    .map((w) => w.name)
    .join(" · ") + (list.length > SHOWN ? ` +${list.length - SHOWN}` : "");

const CardView = memo(function CardView({ data }: NodeProps<CardNode>) {
  const t = useStore((s) => s.t);
  const { card, names, writes, reads } = data;
  return (
    <div className={`dg-card${card.related ? " related" : ""}`}>
      <Handle type="target" position={Position.Left} />
      <div className="dg-head">
        <span className="dg-icon">
          {card.icon || <Database size={13} strokeWidth={1.8} aria-hidden />}
        </span>
        <span className="dg-name">{card.name}</span>
        <span className="dg-level" title={t(`ai.level.${card.level}`)}>
          {LEVEL_ICONS[card.level]}
        </span>
        {card.count !== undefined && <span className="dg-count">{number(card.count)}</span>}
      </div>
      {!card.related && (
        <ul className="dg-fields">
          {card.fields.map((f) => (
            <li key={f.id} className={`dg-field${f.relation ? " rel" : ""}`}>
              <span className="dg-fname">{f.name}</span>
              <span className="dg-type">
                {f.relation
                  ? `→ ${names.get(f.relation.target) ?? kindName(t, "relation")}`
                  : kindName(t, f.type)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {(writes.length > 0 || reads.length > 0) && (
        <div className="dg-who">
          {writes.length > 0 && (
            <div className="dg-who-line" title={t("data.writtenBy")}>
              <PenLine size={11} strokeWidth={1.8} aria-label={t("data.writtenBy")} />
              <span>{namesOf(writes)}</span>
            </div>
          )}
          {reads.length > 0 && (
            <div className="dg-who-line" title={t("data.readBy")}>
              <Eye size={11} strokeWidth={1.8} aria-label={t("data.readBy")} />
              <span>{namesOf(reads)}</span>
            </div>
          )}
        </div>
      )}
      <Handle type="source" position={Position.Right} />
    </div>
  );
});

const FrameView = memo(function FrameView({ data }: NodeProps<FrameNode>) {
  return (
    <div className="dg-frame">
      <div className="dg-frame-title">
        <span className="dg-icon">
          {data.frame.icon || <Database size={13} strokeWidth={1.8} aria-hidden />}
        </span>
        {data.frame.name}
      </div>
    </div>
  );
});

const NODE_TYPES: NodeTypes = { card: CardView, frame: FrameView };

/** An arrow's way as it was laid out (`from`, `to`: where its cards were then), or how far over its own card it goes. */
type RelationData = { route?: Route; from: Box; to: Box; lift?: number };
type RelationEdgeType = Edge<RelationData, "relation">;
const boxOf = (n: InternalNode): Box => ({
  x: n.internals.positionAbsolute.x,
  y: n.internals.positionAbsolute.y,
  width: n.measured.width ?? CARD_WIDTH,
  height: n.measured.height ?? 0,
});
const inPlace = (now: Box, then: Box) =>
  Math.abs(now.x - then.x) < 1 && Math.abs(now.y - then.y) < 1;
/**
 * A relation: an arrow by the way its layout gave it, clear of the other cards, with the field's name on it; straight
 * once one of its cards was dragged; over its own card when it points to itself.
 */
function RelationEdge({ id, source, target, label, markerEnd, data }: EdgeProps<RelationEdgeType>) {
  const s = useInternalNode(source);
  const t = useInternalNode(target);
  if (!s || !t || !data) return null;
  const [from, to] = [boxOf(s), boxOf(t)];
  const laid = inPlace(from, data.from) && inPlace(to, data.to);
  const { d, label: at } = data.lift
    ? loopPath(from, data.lift)
    : edgePath(from, to, laid ? data.route : undefined);
  return (
    <>
      <BaseEdge id={id} path={d} markerEnd={markerEnd} className="dg-edge" />
      <EdgeLabelRenderer>
        <div
          className={`dg-edge-label${data.lift ? " dg-loop-label" : ""}`}
          style={{ transform: `translate(-50%, -50%) translate(${at.x}px, ${at.y}px)` }}
        >
          {label}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}
const EDGE_TYPES: EdgeTypes = { relation: RelationEdge };

/** Where each diagram was left (its zoom and its place), by its collection («» for «Mis datos»), until the app closes. */
const leftAt = new Map<string, Viewport>();

const usageOf = (usage: DataUsage | null, type: string) =>
  usage?.types[type] ?? { reads: [], writes: [] };

/** The nodes as React Flow wants them: a frame before what it holds, children placed relative to their frame. */
function nodesOf(d: Diagram, l: Layout, usage: DataUsage | null): DiagramNode[] {
  const at = new Map([...l.frames, ...l.cards].map((p) => [p.id, p]));
  const names = new Map(d.cards.map((c) => [c.type, c.name]));
  const relative = (id: string, frame: string | null) => {
    const p = at.get(id) ?? { x: 0, y: 0 };
    const f = frame ? at.get(frame) : null;
    return { x: p.x - (f?.x ?? 0), y: p.y - (f?.y ?? 0) };
  };
  const frames: FrameNode[] = d.frames.map((f) => ({
    id: f.id,
    type: "frame",
    position: relative(f.id, f.frame),
    data: { frame: f },
    style: { width: at.get(f.id)?.width ?? 0, height: at.get(f.id)?.height ?? 0 },
    className: "dg-frame-node",
    draggable: false,
    selectable: false,
    ...(f.frame ? { parentId: f.frame } : {}),
  }));
  const cards: CardNode[] = d.cards.map((c) => {
    const u = usageOf(usage, c.type);
    return {
      id: c.id,
      type: "card",
      position: relative(c.id, c.frame),
      data: { card: c, names, writes: u.writes, reads: u.reads },
      className: "dg-card-node",
      ...(c.frame ? { parentId: c.frame, extent: "parent" as const } : {}),
    };
  });
  return [...frames, ...cards];
}

function edgesOf(d: Diagram, l: Layout, many: string): RelationEdgeType[] {
  const at = new Map(l.cards.map((c) => [c.id, c]));
  const nowhere = { x: 0, y: 0, width: 0, height: 0 };
  return d.edges.map((e) => ({
    id: e.id,
    source: e.from,
    target: e.to,
    type: "relation",
    data: {
      route: l.routes.find((r) => r.id === e.id),
      from: at.get(e.from) ?? nowhere,
      to: at.get(e.to) ?? nowhere,
      ...(e.from === e.to ? { lift: loopLift(d, e) } : {}),
    },
    label: labelOf(e, many),
    markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
    className: "dg-edge",
  }));
}

/** Lines a card has under its fields: one for who writes it, one for who reads it. */
const linesOf = (usage: DataUsage | null) => (type: string) => {
  const u = usageOf(usage, type);
  return (u.writes.length ? 1 : 0) + (u.reads.length ? 1 : 0);
};

/** Whether a collection matches the filters (the others are dimmed, nothing moves). */
function matches(f: Filters, card: DiagramCard, usage: DataUsage | null) {
  const u = usageOf(usage, card.type);
  if (f.reader && !u.reads.some((w) => w.id === f.reader)) return false;
  if (f.writer && !u.writes.some((w) => w.id === f.writer)) return false;
  if (f.level && card.level !== f.level) return false;
  return true;
}

/** Everyone who reads (or writes) something in the diagram, once each, flows first. */
function whoOptions(usage: DataUsage | null, types: Set<string>, side: "reads" | "writes"): Who[] {
  const seen = new Map<string, Who>();
  for (const [type, u] of Object.entries(usage?.types ?? {}))
    if (types.has(type)) for (const w of u[side]) if (!seen.has(w.id)) seen.set(w.id, w);
  return [...seen.values()].sort(
    (a, b) => Number(b.kind === "flow") - Number(a.kind === "flow") || a.name.localeCompare(b.name),
  );
}

function Canvas({
  types,
  root,
  only,
}: {
  types: DataType[];
  root: string | null;
  /** «Mis datos» (no `root`): the collections its view's filter keeps; the rest dimmed. All, when none. */
  only?: Set<string>;
}) {
  const t = useStore((s) => s.t);
  const usage = useStore((s) => s.dataUsage);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [picked, setPicked] = useState<string | null>(null);
  // The small form over the canvas: a new collection (inside `parent`, related from `relateFrom` when an arrow was
  // left on the canvas), or a collection's new name (`rename`).
  const [naming, setNaming] = useState<{
    parent: string | null;
    relateFrom?: string;
    rename?: { type: string; name: string };
  } | null>(null);
  // The right button on a collection: what can be done with it, where the pointer is (task 77).
  const [menu, setMenu] = useState<{ x: number; y: number; type: string } | null>(null);
  // An arrow being drawn: every collection shows where it lands.
  const [connecting, setConnecting] = useState(false);
  const diagram = useMemo(() => diagramOf(types, root, linesOf(usage)), [types, root, usage]);
  const [nodes, setNodes, onNodesChange] = useNodesState<DiagramNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<RelationEdgeType>([]);
  const { getIntersectingNodes, getViewport, setViewport } = useReactFlow();
  const stage = useRef<HTMLDivElement>(null);
  const { move, again } = useHeldStill(stage);
  // Where the last motion goes: a press on a card stops it, and it goes on once the card is let go.
  const going = useRef<Viewport | null>(null);
  const glide = useCallback(
    (to: Viewport) => {
      going.current = to;
      move(() => setViewport(to, { duration: 200 }));
    },
    [move, setViewport],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when a motion that a press stopped is owed
  useEffect(() => {
    if (again && going.current) glide(going.current);
  }, [again]);
  const place = root ?? "";
  // The cards drawn before the last change: a new one is brought into view.
  const drawn = useRef<Set<string> | null>(null);
  useEffect(() => {
    void loadDataUsage();
  }, []);
  const arrange = useCallback(
    (anew: boolean) => {
      going.current = null;
      const size = {
        width: stage.current?.clientWidth ?? 0,
        height: stage.current?.clientHeight ?? 0,
      };
      const l = layoutOf(diagram, size.width || undefined);
      // What was measured is kept: a card with no size is not drawn, and one in a frame goes to its corner meanwhile.
      setNodes((before) => {
        const sizes = new Map(before.map((n) => [n.id, n.measured]));
        return nodesOf(diagram, l, usage).map((n) => ({ ...n, measured: sizes.get(n.id) }));
      });
      setEdges(edgesOf(diagram, l, t("data.many")));
      const was = drawn.current;
      drawn.current = new Set(l.cards.map((c) => c.id));
      if (anew) leftAt.delete(place);
      const own = leftAt.get(place);
      if (!own) {
        const first = firstView(l, size);
        return anew ? glide(first) : void setViewport(first);
      }
      // As it was left; a card just made, out of sight, comes to the middle.
      const v = was ? getViewport() : own;
      const made = was && l.cards.find((c) => !was.has(c.id));
      const at = made && { x: made.x * v.zoom + v.x, y: made.y * v.zoom + v.y };
      const seen =
        !at ||
        (at.x >= 0 &&
          at.y >= 0 &&
          at.x + made.width * v.zoom <= size.width &&
          at.y + made.height * v.zoom <= size.height);
      if (seen) return void (was || setViewport(own));
      const next = {
        zoom: v.zoom,
        x: size.width / 2 - (made.x + made.width / 2) * v.zoom,
        y: size.height / 2 - (made.y + made.height / 2) * v.zoom,
      };
      leftAt.set(place, next);
      glide(next);
    },
    [diagram, usage, t, place, setNodes, setEdges, getViewport, setViewport, glide],
  );
  const keepView = () => leftAt.set(place, getViewport());
  // Laid out when the schema or who uses it changes; the filters only dim, they move nothing.
  // biome-ignore lint/correctness/useExhaustiveDependencies: on the diagram only
  useEffect(() => arrange(false), [diagram]);
  useEffect(() => {
    setNodes((ns) =>
      ns.map((n) =>
        n.type === "card"
          ? {
              ...n,
              className: `dg-card-node${(root === null ? !only || only.has((n as CardNode).data.card.type) : matches(filters, (n as CardNode).data.card, usage)) ? "" : " dim"}`,
            }
          : n,
      ),
    );
  }, [filters, usage, types, only, root, setNodes]);
  const shown = useMemo(() => new Set(diagram.cards.map((c) => c.type)), [diagram]);
  const readers = useMemo(() => whoOptions(usage, shown, "reads"), [usage, shown]);
  const writers = useMemo(() => whoOptions(usage, shown, "writes"), [usage, shown]);
  const typeOfNode = (id: string | null) =>
    id ? (diagram.cards.find((c) => c.id === id)?.type ?? null) : null;
  // A relation drawn from one card to another: a column of the first, pointing to the second.
  const connect = (c: Connection) => {
    const from = typeOfNode(c.source);
    const to = typeOfNode(c.target);
    if (from && to && !types.find((x) => x.id === from)?.readOnly) void addRelation(from, to);
  };
  // A card left on another (or on a frame): it goes inside that collection; «Deshacer» puts it back where it was.
  const dropped = (n: DiagramNode) => {
    if (n.type !== "card") return;
    const card = (n as CardNode).data.card;
    if (card.frame) return;
    const hit = getIntersectingNodes(n).find(
      (x) => x.id !== n.id && (x.type === "card" || x.type === "frame"),
    );
    const into = hit
      ? hit.type === "card"
        ? (hit as CardNode).data.card.type
        : (hit as FrameNode).data.frame.type
      : null;
    if (!into || into === card.type) return;
    const name = types.find((x) => x.id === into)?.name ?? "";
    const was = types.find((x) => x.id === card.type)?.parent ?? null;
    void moveInTree({ collection: card.type }, into).then(
      (done) =>
        done &&
        toast(t("data.movedInto", { name: card.name, into: name }), {
          label: t("toast.undo"),
          run: () => void moveInTree({ collection: card.type }, was),
        }),
    );
  };
  const select = (key: keyof Filters, label: string, options: { id: string; name: string }[]) => (
    <label className="data-filter">
      <span className="data-tools-label">{label}</span>
      <select
        value={filters[key]}
        onChange={(e) => setFilters({ ...filters, [key]: e.target.value })}
      >
        <option value="">{t("data.filter.any")}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );
  const pickedType = types.find((x) => x.id === picked) ?? null;
  // Esc closes the collection's panel and nothing else; what floats over it (its menu, a list) goes first.
  const panelOpen = pickedType !== null && menu === null && naming === null;
  useEffect(() => {
    if (!panelOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector(".pop-box")) return;
      if (useStore.getState().settingsOpen || useStore.getState().findOpen) return;
      e.preventDefault();
      setPicked(null);
    };
    // Before the window's own Esc, which leaves the screen.
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [panelOpen]);
  const menuType = menu ? (types.find((x) => x.id === menu.type) ?? null) : null;
  const parentOf = (id: string) =>
    types.find((x) => x.id === types.find((y) => y.id === id)?.parent);
  // A collection by its node (a card, or the frame of a mother).
  const collectionOfNode = (n: DiagramNode) =>
    n.type === "card"
      ? (n as CardNode).data.card.type
      : n.type === "frame"
        ? (n as FrameNode).data.frame.type
        : null;
  return (
    <>
      <div className="data-tools">
        {/* In «Mis datos» its view's «Filtrar» and «Nuevo» do this (the header above). */}
        {root !== null && (
          <>
            {select("reader", t("data.readBy"), readers)}
            {select("writer", t("data.writtenBy"), writers)}
            {select(
              "level",
              t("data.level"),
              LEVELS.map((l) => ({ id: l, name: t(`ai.level.${l}`) })),
            )}
          </>
        )}
        <span className="spacer" />
        {root !== null && (
          <button type="button" className="btn small" onClick={() => setNaming({ parent: root })}>
            <Plus size={14} strokeWidth={1.8} aria-hidden />
            {t("data.newCollection")}
          </button>
        )}
        <button type="button" className="btn small" onClick={() => arrange(true)}>
          <LayoutGrid size={14} strokeWidth={1.8} aria-hidden />
          {t("data.arrange")}
        </button>
      </div>
      {naming && (
        <form
          className="data-new"
          onSubmit={(e) => {
            e.preventDefault();
            const name = String(new FormData(e.currentTarget).get("name") ?? "").trim();
            const { parent, relateFrom, rename } = naming;
            setNaming(null);
            if (!name) return;
            if (rename) {
              if (name !== rename.name) void renameCollection(rename.type, name);
              return;
            }
            void newCollection(name, parent ?? undefined, true).then(
              (id) => id && relateFrom && void addRelation(relateFrom, id),
            );
          }}
        >
          <input
            key={naming.rename?.type ?? `new-${naming.parent ?? ""}-${naming.relateFrom ?? ""}`}
            name="name"
            // biome-ignore lint/a11y/noAutofocus: the name is what the form asks for, at once
            autoFocus
            defaultValue={naming.rename?.name ?? ""}
            aria-label={naming.rename ? t("data.renameTo") : t("data.newName")}
            placeholder={t("data.newName")}
            maxLength={MAX_NAME}
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={(e) => e.key === "Escape" && setNaming(null)}
          />
          <button type="submit" className="btn primary small">
            {naming.rename ? t("data.renameSave") : t("data.create")}
          </button>
          <button type="button" className="btn small" onClick={() => setNaming(null)}>
            {t("data.cancel")}
          </button>
        </form>
      )}
      <div className="data-stage">
        <div ref={stage} className={`data-diagram editable${connecting ? " connecting" : ""}`}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            edgeTypes={EDGE_TYPES}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onNodeClick={(_, n) => n.type === "card" && setPicked((n as CardNode).data.card.type)}
            onPaneClick={() => setPicked(null)}
            onNodeDragStop={(_, n) => dropped(n)}
            onNodeContextMenu={(e, n) => {
              const type = collectionOfNode(n);
              if (!type) return;
              e.preventDefault();
              setMenu({ x: e.clientX, y: e.clientY, type });
            }}
            onConnectStart={() => setConnecting(true)}
            onConnect={connect}
            // Left anywhere on a collection, the arrow lands on it; on the canvas, it offers a new collection that
            // the first one points to (task 77; decided 2026-11-05: nothing in the diagram could be connected).
            onConnectEnd={(e, state) => {
              setConnecting(false);
              const fromNode = nodes.find((x) => x.id === state.fromNode?.id);
              if (state.isValid || !fromNode) return;
              const from = collectionOfNode(fromNode);
              if (!from || types.find((x) => x.id === from)?.readOnly) return;
              const p = "changedTouches" in e ? e.changedTouches[0] : e;
              if (!p) return;
              const under = document.elementFromPoint(p.clientX, p.clientY);
              const el = under?.closest(".react-flow__node");
              const hit = el ? nodes.find((x) => x.id === el.getAttribute("data-id")) : undefined;
              const to = hit ? collectionOfNode(hit) : null;
              // Back on its own card (or a short drag of its dot) relates nothing.
              if (to && to !== from) void addRelation(from, to);
              // Left on the canvas itself (not over its panel or tools): a new collection it points to.
              else if (!el && under?.closest(".react-flow__pane"))
                setNaming({ parent: root, relateFrom: from });
            }}
            isValidConnection={(c) => !!typeOfNode(c.source) && !!typeOfNode(c.target)}
            // Only what the person moves is kept: placing it has no event.
            onMoveEnd={(e) => e && keepView()}
            minZoom={0.15}
            maxZoom={1.6}
            edgesFocusable={false}
            deleteKeyCode={null}
          >
            <Background variant={BackgroundVariant.Dots} gap={18} size={1} />
            <Controls
              showInteractive={false}
              onZoomIn={keepView}
              onZoomOut={keepView}
              onFitView={keepView}
            />
          </ReactFlow>
        </div>
        {menu && menuType && (
          <PointMenu
            x={menu.x}
            y={menu.y}
            label={t("data.menu")}
            focusBack
            onClose={() => setMenu(null)}
          >
            {(close) => {
              const parent = parentOf(menuType.id);
              const own = !menuType.system && !menuType.readOnly;
              return (
                <>
                  <MenuRow
                    icon={<Database size={14} strokeWidth={1.8} />}
                    label={t("data.open")}
                    onClick={() => {
                      close();
                      openCollection(menuType.id);
                    }}
                  />
                  {parent && (
                    <MenuRow
                      icon={<CornerLeftUp size={14} strokeWidth={1.8} />}
                      label={t("data.openParent", { name: parent.name })}
                      onClick={() => {
                        close();
                        openCollection(parent.id);
                      }}
                    />
                  )}
                  {own && (
                    <>
                      <MenuRow
                        icon={<Pencil size={14} strokeWidth={1.8} />}
                        label={t("data.rename")}
                        onClick={() => {
                          close();
                          setNaming({
                            parent: null,
                            rename: { type: menuType.id, name: menuType.name },
                          });
                        }}
                      />
                      <MenuRow
                        icon={<FolderPlus size={14} strokeWidth={1.8} />}
                        label={t("data.newInside")}
                        onClick={() => {
                          close();
                          setNaming({ parent: menuType.id });
                        }}
                      />
                      {parent && (
                        <MenuRow
                          icon={<FolderOutput size={14} strokeWidth={1.8} />}
                          label={t("data.moveOut", { name: parent.name })}
                          boniAction="schema.move_type"
                          onClick={() => {
                            close();
                            const up = parent.parent ?? null;
                            void moveInTree({ collection: menuType.id }, up).then(
                              (done) =>
                                done &&
                                toast(
                                  t("data.movedOut", { name: menuType.name, from: parent.name }),
                                  {
                                    label: t("toast.undo"),
                                    run: () =>
                                      void moveInTree({ collection: menuType.id }, parent.id),
                                  },
                                ),
                            );
                          }}
                        />
                      )}
                      <MenuSep />
                      <MenuRow
                        danger
                        icon={<Trash2 size={14} strokeWidth={1.8} />}
                        label={t("data.delete")}
                        onClick={() => {
                          close();
                          void deleteRows(SYS.data.id, [`${SYS.data.row}${menuType.id}`]);
                        }}
                      />
                    </>
                  )}
                </>
              );
            }}
          </PointMenu>
        )}
        {pickedType && (
          <CollectionPanel
            type={pickedType}
            usage={usageOf(usage, pickedType.id)}
            days={usage?.days ?? 30}
            onNew={() => setNaming({ parent: pickedType.id })}
            onClose={() => setPicked(null)}
          />
        )}
      </div>
    </>
  );
}

/** A collection chosen in the diagram: its level (the only permission), who writes and reads it, and what to do. */
function CollectionPanel({
  type,
  usage,
  days,
  onNew,
  onClose,
}: {
  type: DataType;
  usage: { reads: Who[]; writes: Who[] };
  days: number;
  onNew: () => void;
  onClose: () => void;
}) {
  const t = useStore((s) => s.t);
  const list = (title: string, who: Who[]) => (
    <>
      <span className="flow-setting-name">{title}</span>
      {who.length ? (
        <ul className="data-who-list">
          {who.map((w) => (
            <li key={w.id}>
              <span>{w.name}</span>
              {w.kind === "flow" ? (
                <span className="muted data-who-flow">
                  <span>{t(w.gone ? "data.flowGone" : w.on ? "data.flowOn" : "data.flowOff")}</span>
                  <span>
                    {t(w.n === 1 ? "data.flowRuns.one" : "data.flowRuns", { n: number(w.n) })}
                  </span>
                </span>
              ) : (
                <span className="muted">{t("data.times", { n: number(w.n), days })}</span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">{t("data.nobody")}</p>
      )}
    </>
  );
  return (
    <aside className="flow-step-panel data-panel" aria-label={type.name}>
      <div className="flow-panel-head">
        <h3>
          <ThingIcon of={type} size={15} none={null} className="db-icon" />
          {type.name}
        </h3>
        <button
          type="button"
          className="icon-btn"
          aria-label={t("flows.close")}
          title={t("flows.close")}
          onClick={onClose}
        >
          ×
        </button>
      </div>
      {type.count !== undefined && (
        <p className="muted">{t("data.records", { n: number(type.count) })}</p>
      )}
      {!type.system && (
        <div className="data-panel-level">
          <span className="flow-setting-name">{t("data.level")}</span>
          <ProtectionMenu type={type} />
        </div>
      )}
      {list(t("data.writtenBy"), usage.writes)}
      {list(t("data.readBy"), usage.reads)}
      <div className="row">
        <button type="button" className="btn primary small" onClick={() => openCollection(type.id)}>
          {t("data.open")}
        </button>
        {!type.readOnly && (
          <button type="button" className="btn small" onClick={onNew}>
            {t("data.newInside")}
          </button>
        )}
      </div>
    </aside>
  );
}

/** «Mis datos» as a diagram (`only`: what its view's filter keeps), or one collection's («Diagrama», `root`). */
export function DataDiagram({ root = null, only }: { root?: string | null; only?: Set<string> }) {
  const types = useStore((s) => s.dataTypes);
  if (types === null) return <div className="page-loading" role="status" aria-busy="true" />;
  return (
    <ReactFlowProvider>
      <Canvas types={types} root={root} only={only} />
    </ReactFlowProvider>
  );
}
