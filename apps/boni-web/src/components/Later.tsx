/**
 * The parts of the app that come after its first load (problem 410): workshop.ts, one file, asked for as soon as the
 * app is idle, so that it is there without a connection too and a new version of the server does not take it away. A
 * part opened before says that it is loading, and one that could not be read is asked for again as anything else is.
 */
import { type ComponentType, createElement, useEffect, useState } from "react";
import type { NotLoaded } from "../core/notLoaded.ts";
import { useStore } from "../store.ts";
import { LoadFailed } from "./LoadFailed.tsx";

type Workshop = typeof import("./workshop.ts");

let here: Workshop | null = null;
let asking: Promise<void> | null = null;

/** Asks for the file, once however many ask; what failed is asked for again by the next one. */
const read = (): Promise<void> => {
  asking ??= import("./workshop.ts").then(
    (m) => {
      here = m;
    },
    (e) => {
      asking = null;
      throw e;
    },
  );
  return asking;
};

/** Asks for the rest of the app when it has nothing else to do; if it cannot, the first part opened asks again. */
export function readLater() {
  const go = () => void read().catch(() => undefined);
  if ("requestIdleCallback" in window) requestIdleCallback(go, { timeout: 5000 });
  else setTimeout(go, 1000);
}

function part<P extends object>(of: (m: Workshop) => ComponentType<P>): ComponentType<P> {
  return function Part(props: P) {
    const t = useStore((s) => s.t);
    const [, setRead] = useState(false);
    const [failed, setFailed] = useState<NotLoaded | null>(null);
    const ask = () =>
      read().then(
        () => setRead(true),
        () => setFailed(navigator.onLine ? { why: "error" } : { why: "offline" }),
      );
    useEffect(() => {
      if (!here) void ask();
    }, []);
    if (here) return createElement(of(here), props);
    return failed ? (
      <LoadFailed failed={failed} again={ask} />
    ) : (
      <div
        className="page-loading"
        role="status"
        aria-busy="true"
        aria-label={t("chart.loading")}
      />
    );
  };
}

export const DataDiagram = part((m) => m.DataDiagram);
export const FlowMap = part((m) => m.FlowMap);
export const FlowPreview = part((m) => m.FlowPreview);
export const FlowsView = part((m) => m.FlowsView);
