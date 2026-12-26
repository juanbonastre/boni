/**
 * The parts of the app that come after its first load (problem 410): workshop.ts, one file, asked for as soon as the
 * app is idle, so that it is there without a connection too and a new version of the server does not take it away. A
 * part opened before says that it is loading, and one that could not be read is asked for again as anything else is.
 */
import { type ComponentType, createElement, useEffect, useState } from "react";
import type { NotLoaded } from "../core/notLoaded.ts";
import { useStore } from "../store.ts";
import { LoadFailed } from "./LoadFailed.tsx";

/** A file of the app read when it is needed. */
type File<M> = { here: () => M | null; read: () => Promise<void> };

/** Asks for the file, once however many ask; what failed is asked for again by the next one. */
function fileOf<M>(load: () => Promise<M>): File<M> {
  let here: M | null = null;
  let asking: Promise<void> | null = null;
  return {
    here: () => here,
    read: () => {
      asking ??= load().then(
        (m) => {
          here = m;
        },
        (e) => {
          asking = null;
          throw e;
        },
      );
      return asking;
    },
  };
}

const workshop = fileOf(() => import("./workshop.ts"));

/** Asks for the rest of the app when it has nothing else to do; if it cannot, the first part opened asks again. */
export function readLater() {
  const go = () => void workshop.read().catch(() => undefined);
  if ("requestIdleCallback" in window) requestIdleCallback(go, { timeout: 5000 });
  else setTimeout(go, 1000);
}

function part<M, P extends object>(
  file: File<M>,
  of: (m: M) => ComponentType<P>,
  waiting = "page-loading",
): ComponentType<P> {
  return function LaterPart(props: P) {
    const t = useStore((s) => s.t);
    const [, setRead] = useState(false);
    const [failed, setFailed] = useState<NotLoaded | null>(null);
    const ask = () =>
      file.read().then(
        () => setRead(true),
        () => setFailed(navigator.onLine ? { why: "error" } : { why: "offline" }),
      );
    useEffect(() => {
      if (!file.here()) void ask();
    }, []);
    const here = file.here();
    if (here) return createElement(of(here), props);
    return failed ? (
      <LoadFailed failed={failed} again={ask} />
    ) : (
      <div className={waiting} role="status" aria-busy="true" aria-label={t("chart.loading")} />
    );
  };
}

/** One component with a file of its own, asked for only when it is drawn. */
export const alone = <P extends object>(
  load: () => Promise<{ default: ComponentType<P> }>,
  waiting: string,
) => part(fileOf(load), (m) => m.default, waiting);

export const DataDiagram = part(workshop, (m) => m.DataDiagram);
export const FlowMap = part(workshop, (m) => m.FlowMap);
export const FlowPreview = part(workshop, (m) => m.FlowPreview);
export const FlowsView = part(workshop, (m) => m.FlowsView);
