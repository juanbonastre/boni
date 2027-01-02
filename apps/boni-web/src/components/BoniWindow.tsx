/**
 * Boni over the screen (docs/sistema.md §4.7, F9; task 85; C4 of docs/conversacion.md): the circle at the bottom
 * right of every screen and `Ctrl+E` open the conversation over what is open, the same one as always; it docks to the
 * right in the Bandeja's place («Llevar a la derecha»), widens to the Conversación screen («Ampliar») and closes with
 * `Esc`. What is on the screen goes with each message, by reference (`screenNow`). Floating, it is dragged by its bar
 * to where it covers nothing the owner looks at, and stays there (I-35: on every screen and after a restart).
 */
import {
  Maximize2,
  MessageCircle,
  MousePointerClick,
  PanelRight,
  PictureInPicture2,
  X,
} from "lucide-react";
import {
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
} from "react";
import { inAccount } from "../core/account.ts";
import { clampPlace, type Place } from "../core/boniWindow.ts";
import { focusAtEnd } from "../core/caret.ts";
import {
  closeBoniWindow,
  historyOpen,
  openBoniWindow,
  placeBoniWindow,
  setPointing,
  useStore,
  widenBoniWindow,
} from "../store.ts";
import { ChatView } from "./Chat.tsx";

/**
 * The circle: Boni, on every screen but the conversation's own. While the pointer points (`Ctrl+Shift+E`) it says
 * so, and a click on it stops: with the window closed it is the sign, besides the pointer, that the screen is not
 * answering clicks (the window's «Señalar» is when it is open).
 */
export function BoniCircle() {
  const t = useStore((s) => s.t);
  const mode = useStore((s) => s.boniWindow);
  const onChat = useStore((s) => s.view.kind === "chat");
  const pointing = useStore((s) => s.pointing);
  const someone = useStore((s) => inAccount(s.settings));
  if (onChat || mode !== "closed" || !someone) return null;
  if (pointing)
    return (
      <button
        type="button"
        className="boni-circle pointing"
        onClick={() => setPointing(false)}
        aria-pressed="true"
        title={t("point.start")}
        aria-label={t("point.start")}
      >
        <MousePointerClick size={20} strokeWidth={1.8} />
      </button>
    );
  return (
    <button
      type="button"
      className="boni-circle"
      onClick={() => openBoniWindow()}
      title={t("boni.open")}
      aria-label={t("boni.open")}
    >
      <MessageCircle size={20} strokeWidth={1.8} />
    </button>
  );
}

/**
 * The conversation over what is open, or docked to the right. Docked, it gives way to any other panel on the right
 * (the Bandeja, a record): it floats beside it until that closes, and docks again. One element either way, so what
 * the owner was writing stays.
 */
export function BoniWindow() {
  const t = useStore((s) => s.t);
  const mode = useStore((s) => s.boniWindow);
  const onChat = useStore((s) => s.view.kind === "chat");
  const otherRight = useStore((s) => s.panel != null || s.inboxOpen || historyOpen(s));
  const place = useStore((s) => s.boniPlace);
  const box = useRef<HTMLElement | null>(null);
  const someone = useStore((s) => inAccount(s.settings));
  const open = mode !== "closed" && !onChat && someone;
  const docked = mode === "right" && !otherRight;
  // Dragged by its bar (not by its buttons): it follows the pointer inside the app's window, and where it is let go
  // is kept. The node moves while dragging; the store hears once, at the end.
  const drag = (e: ReactPointerEvent<HTMLElement>) => {
    const node = box.current;
    if (docked || !node || e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    const head = e.currentTarget;
    head.setPointerCapture(e.pointerId);
    const r = node.getBoundingClientRect();
    const from = { x: e.clientX, y: e.clientY };
    const start = { right: window.innerWidth - r.right, bottom: window.innerHeight - r.bottom };
    const size = { width: r.width, height: r.height };
    let at: Place | null = null;
    node.classList.add("dragging");
    const move = (m: PointerEvent) => {
      at = clampPlace(
        { right: start.right - (m.clientX - from.x), bottom: start.bottom - (m.clientY - from.y) },
        size,
        { width: window.innerWidth, height: window.innerHeight },
      );
      node.style.setProperty("--boni-right", `${at.right}px`);
      node.style.setProperty("--boni-bottom", `${at.bottom}px`);
    };
    const end = () => {
      head.removeEventListener("pointermove", move);
      head.removeEventListener("pointerup", end);
      head.removeEventListener("pointercancel", end);
      node.classList.remove("dragging");
      if (at) placeBoniWindow(at);
    };
    head.addEventListener("pointermove", move);
    head.addEventListener("pointerup", end);
    head.addEventListener("pointercancel", end);
  };
  // `Esc` with the focus in it closes it before anything under it (in the capture: the page's own `Esc` does not go
  // back); a menu of its own closes first. With the focus elsewhere `Esc` is that place's.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const st = useStore.getState();
      if (e.key !== "Escape" || e.defaultPrevented || st.settingsOpen || st.findOpen) return;
      if (!box.current?.contains(document.activeElement)) return;
      const inner = (e.target as HTMLElement | null)?.closest?.(
        "[role=menu], [role=listbox], .chat-drawer, .pop-box",
      );
      if (inner || box.current.querySelector("[role=menu]")) return;
      e.preventDefault();
      closeBoniWindow();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);
  // Opened, what the owner types goes to it.
  // Closed with the focus in it, that goes back to where it was (task 222, problem 270).
  useEffect(() => {
    if (!open) return;
    const was = document.activeElement;
    const sel = window.getSelection();
    const caret = sel?.rangeCount && was?.contains(sel.anchorNode) ? sel.getRangeAt(0) : null;
    focusAtEnd(box.current?.querySelector<HTMLTextAreaElement>("textarea"));
    return () => {
      const lost = !document.activeElement || document.activeElement === document.body;
      if (!lost || useStore.getState().view.kind === "chat") return;
      requestAnimationFrame(() => {
        if (document.activeElement !== document.body) return;
        // To what was opened meanwhile over everything (the trash), never to the text behind it (D-194).
        const over = document.querySelector<HTMLElement>(
          ".find-scrim [role=dialog], .scrim [role=dialog]",
        );
        const to =
          over ??
          (was instanceof HTMLElement && was.isConnected && was !== document.body
            ? was
            : document.querySelector<HTMLElement>(".boni-circle"));
        to?.focus({ preventScroll: true });
        if (caret && to === was && to?.isContentEditable) {
          window.getSelection()?.removeAllRanges();
          window.getSelection()?.addRange(caret);
        }
      });
    };
  }, [open]);
  if (!open) return null;
  return (
    <section
      ref={(n) => {
        box.current = n;
      }}
      className={docked ? "side-panel boni-docked" : "boni-window"}
      role={docked ? "complementary" : "dialog"}
      aria-label={t("boni.title")}
      style={
        !docked && place
          ? ({
              "--boni-right": `${place.right}px`,
              "--boni-bottom": `${place.bottom}px`,
            } as CSSProperties)
          : undefined
      }
    >
      <header className="panel-head boni-window-head" onPointerDown={drag}>
        <h2>{t("boni.title")}</h2>
        <button
          type="button"
          className="icon-btn"
          onClick={() => openBoniWindow(docked ? "float" : "right")}
          title={t(docked ? "boni.float" : "boni.dock")}
          aria-label={t(docked ? "boni.float" : "boni.dock")}
        >
          {docked ? (
            <PictureInPicture2 size={16} strokeWidth={1.8} />
          ) : (
            <PanelRight size={16} strokeWidth={1.8} />
          )}
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={widenBoniWindow}
          title={t("boni.widen")}
          aria-label={t("boni.widen")}
        >
          <Maximize2 size={16} strokeWidth={1.8} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={closeBoniWindow}
          title={t("boni.close")}
          aria-label={t("boni.close")}
        >
          <X size={16} strokeWidth={1.8} />
        </button>
      </header>
      <div className="boni-window-body">
        <ChatView compact />
      </div>
    </section>
  );
}
