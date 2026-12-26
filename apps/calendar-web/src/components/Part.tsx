/**
 * A part of the calendar that can fail alone (I-50, task 330): a fault while it is drawn takes only that part, which says
 * so with «Volver a intentar», and the rest goes on: the event being written, what waits to be sent, another view. A
 * fault above every part shows «Volver a cargar» (`Whole`). It uses no store: it is there when that one cannot be read.
 */
import { Component, type ReactNode, useEffect, useRef } from "react";
import { focusedInApp, focusIsNowhere, getHost, onKeys } from "../host.ts";
import { t } from "../i18n.ts";

/** What a fault told to the page starts with: the browser tests fail on one they did not expect (packages/faults). */
const FAULT = "Fault while drawing:";

/** Said as any other error of the page is, never swallowed: in its console, and as its `error` event. */
export function tellFault(error: unknown) {
  const why = error instanceof Error ? error : new Error(String(error));
  reportError(new Error(`${FAULT} ${why.message}`, { cause: why }));
}

let failing = false;
/** Asked by what is being taken away: a fault takes it, and nobody left it. What was typed in it is saved then. */
export const takenByFault = () => failing;

type Props = {
  children: ReactNode;
  /** What it shows: when it is another, it tries again by itself. */
  on?: unknown;
  /** Of what was over the calendar (a dialog, the detail): over it too, with this way to close it. */
  close?: () => void;
  /** What nothing takes the place of: a menu, a bar that comes and goes. */
  quiet?: boolean;
};

export class Part extends Component<Props, { failed: boolean }> {
  override state = { failed: false };
  /** Where it was when it was asked for again: the focus goes back there, and not to the start of the page. */
  private at: { box: Element; n: number } | null = null;

  static getDerivedStateFromError() {
    failing = true;
    return { failed: true };
  }

  override componentDidMount() {
    failing = false;
  }
  override componentDidUpdate(before: Props, was: { failed: boolean }) {
    failing = false;
    if (this.state.failed) {
      // Nothing in its place says it: it tries with whatever is drawn next.
      const next = this.props.quiet ? before !== this.props : false;
      if (was.failed && (next || !Object.is(before.on, this.props.on)))
        this.setState({ failed: false });
      return;
    }
    const at = this.at;
    this.at = null;
    if (!was.failed || !at || !focusIsNowhere()) return;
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
    if (!this.state.failed) return this.props.children;
    if (this.props.quiet) return null;
    return <Fault close={this.props.close} again={this.again} back={this.at !== null} />;
  }
}

function Fault({
  close,
  again,
  back,
}: {
  close?: () => void;
  again: (from: Element) => void;
  /** It was asked for again and failed again: the focus is still on its button. */
  back: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const from = focusedInApp();
    if (close || back) box.current?.querySelector("button")?.focus({ preventScroll: true });
    if (!close) return;
    const off = onKeys((e) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      close();
    }, true);
    return () => {
      off();
      // Closed, the focus goes back to where it was.
      if (focusIsNowhere() && from?.isConnected) from.focus({ preventScroll: true });
    };
  }, []);
  return (
    <div ref={box} className={`fault${close ? " over" : ""}`} role="alert">
      <span>{t("fault.part")}</span>
      <button type="button" className="btn" onClick={() => box.current && again(box.current)}>
        {t("fault.again")}
      </button>
      {close && (
        <button type="button" className="btn" onClick={close}>
          {t("event.close")}
        </button>
      )}
    </div>
  );
}

/** Around everything the calendar shows: what no part of it caught. */
export class Whole extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    failing = true;
    return { failed: true };
  }
  override componentDidMount() {
    failing = false;
  }
  override componentDidUpdate() {
    failing = false;
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return <Stopped again={() => this.setState({ failed: false })} />;
  }
}

/** The calendar cannot go on, or could not start. Inside another app's page only the calendar is made again, never that page. */
export function Stopped({ again }: { again: () => void }) {
  return (
    <main className="stopped" role="alert">
      <p>{t("fault.whole")}</p>
      <button
        type="button"
        className="btn primary"
        onClick={() => (getHost().keys === "window" ? location.reload() : again())}
      >
        {t("fault.reload")}
      </button>
    </main>
  );
}
