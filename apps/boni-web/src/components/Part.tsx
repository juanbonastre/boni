/**
 * A part of the screen that can fail alone (I-50, task 330): a fault while it is drawn takes only that part, which says so
 * with «Volver a intentar», and the rest goes on. What a person writes is kept above the part that draws it (the store, a
 * form, an automation's editor), so it is still there. A fault above every part shows «Volver a cargar» (`Whole`).
 */
import {
  Component,
  createContext,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { T } from "../i18n.ts";
import { useStore } from "../store.ts";

/** What a fault told to the page starts with: the browser tests fail on one they did not expect (packages/faults). */
const FAULT = "Fault while drawing:";

/** Said as any other error of the page is, never swallowed: in its console, and as its `error` event. */
export function tellFault(error: unknown) {
  const why = error instanceof Error ? error : new Error(String(error));
  reportError(new Error(`${FAULT} ${why.message}`, { cause: why }));
}

type Look =
  /** In the place of what it was. */
  | "box"
  /** What was over the page (a dialog, a panel): over it too, with a way to close it. */
  | "over"
  /** What only marks something (a light, a pointer): nothing in its place. */
  | "none";

type Props = {
  children: ReactNode;
  /** What it shows: when it is another, it tries again by itself. */
  on?: unknown;
  look?: Look;
  close?: () => void;
};

/** What is typed in a part and in no store: `back` while it is drawn again after a fault. */
type Typed = { values: Map<string, unknown>; back: boolean };
const InPart = createContext<Typed | null>(null);

/**
 * `useState` for what is typed or ticked inside a part and is in no store: drawn again after a fault, it has what it had.
 * `name` is its own in the part.
 */
export function useKept<S>(name: string, first: S): [S, Dispatch<SetStateAction<S>>] {
  const typed = useContext(InPart);
  const held = useState<S>(() =>
    typed?.back && typed.values.has(name) ? (typed.values.get(name) as S) : first,
  );
  // As it is drawn, not after: the fault may come with this very letter.
  typed?.values.set(name, held[0]);
  return held;
}

export class Part extends Component<Props, { failed: boolean }> {
  override state = { failed: false };
  private typed: Typed = { values: new Map(), back: false };
  /** Where it was when it was asked for again: the focus goes back there, and not to the start of the page. */
  private at: { box: Element; n: number } | null = null;

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidUpdate(before: Props, was: { failed: boolean }) {
    this.typed.back = this.state.failed;
    if (this.state.failed) {
      // Nothing in its place says it: it tries with whatever is drawn next.
      const next = this.props.look === "none" ? before !== this.props : false;
      if (was.failed && (next || !Object.is(before.on, this.props.on)))
        this.setState({ failed: false });
      return;
    }
    const at = this.at;
    this.at = null;
    if (!was.failed || !at || document.activeElement !== document.body) return;
    const el = at.box.children[at.n];
    if (!(el instanceof HTMLElement)) return;
    if (!el.hasAttribute("tabindex")) el.tabIndex = -1;
    el.focus({ preventScroll: true });
  }

  private again = (from: Element) => {
    const box = from.parentElement;
    this.at = box && { box, n: [...box.children].indexOf(from) };
    this.setState({ failed: false });
  };

  override render() {
    if (!this.state.failed)
      return <InPart.Provider value={this.typed}>{this.props.children}</InPart.Provider>;
    const { look = "box", close } = this.props;
    if (look === "none") return null;
    return (
      <Fault over={look === "over"} close={close} again={this.again} back={this.at !== null} />
    );
  }
}

function Fault({
  over,
  close,
  again,
  back,
}: {
  over: boolean;
  close?: () => void;
  again: (from: Element) => void;
  /** It was asked for again and failed again: the focus is still on its button. */
  back: boolean;
}) {
  const t = useStore((s) => s.t);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const from = document.activeElement;
    if (over || back) box.current?.querySelector("button")?.focus({ preventScroll: true });
    if (!over) return;
    // Closed, the focus goes back to where it was.
    const leave = () => {
      if (
        document.activeElement === document.body &&
        from instanceof HTMLElement &&
        from.isConnected
      )
        from.focus({ preventScroll: true });
    };
    if (!close) return leave;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      close();
    };
    window.addEventListener("keydown", esc, true);
    return () => {
      window.removeEventListener("keydown", esc, true);
      leave();
    };
  }, []);
  return (
    <div ref={box} className={`fault${over ? " over" : ""}`} role="alert">
      <span>{t("fault.part")}</span>
      <button type="button" className="btn small" onClick={() => box.current && again(box.current)}>
        {t("fault.again")}
      </button>
      {close && (
        <button type="button" className="btn ghost small" onClick={close}>
          {t("settings.close")}
        </button>
      )}
    </div>
  );
}

/** Around everything a window shows: what no part of it caught. */
export class Whole extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? <Stopped t={useStore.getState().t} /> : this.props.children;
  }
}

/** A window that cannot go on, or could not start: what waits to be sent is on the device, and goes on loading again. */
export function Stopped({ t }: { t: T }) {
  return (
    <main className="stopped" role="alert">
      <p>{t("fault.whole")}</p>
      <button type="button" className="btn primary" onClick={() => location.reload()}>
        {t("fault.reload")}
      </button>
    </main>
  );
}
