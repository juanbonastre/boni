import { fromLocal, systemTimeZone } from "@boni/calendar";
import { type AndroidNative, androidHost, androidStorage } from "./android.ts";
import { initClock } from "./clock.ts";
import { type Host, localStorageStore } from "./host.ts";
import { mountApp } from "./mount.tsx";
import type { NotesBridge } from "./notesBridge.ts";
import "./page.css";
import "./styles.css";

// Optional fixed clock: ?now=2025-09-17T14:29 (used by tests and screenshots).
function parseIso(iso: string, tz: string): number | null {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/);
  if (!m) return null;
  const day = Math.floor(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000);
  return fromLocal(day, Number(m[4] ?? 0) * 60 + Number(m[5] ?? 0), tz);
}

/** The standalone app: a browser tab, or the desktop shell (which exposes `window.boniNotes`). */
async function boot() {
  const params = new URLSearchParams(location.search);
  initClock(location.search, params.get("tz") ?? systemTimeZone(), parseIso);
  const root = document.getElementById("root");
  if (!root) return;
  const w = window as unknown as {
    boniNotes?: NotesBridge;
    boniNet?: Pick<Host, "fetchText">;
    boniNotify?: Host["notify"];
    boniDesktop?: Host["desktop"];
    boniLinks?: { open: (url: string) => Promise<unknown> };
    boniAndroid?: AndroidNative;
  };
  await mountApp(
    root,
    w.boniAndroid
      ? // The Android app: its downloads and reminders through the phone.
        {
          ...androidHost(w.boniAndroid),
          storage: androidStorage(w.boniAndroid, localStorageStore),
          keys: "window",
        }
      : {
          notes: w.boniNotes ?? null,
          storage: localStorageStore,
          keys: "window",
          // The desktop shell downloads external calendars itself; a plain browser uses fetch.
          fetchText: w.boniNet?.fetchText,
          // ...and shows reminders as system notifications while it runs.
          ...(w.boniNotify ? { notify: w.boniNotify } : {}),
          // ...and can keep running in the tray and start with the session.
          ...(w.boniDesktop ? { desktop: w.boniDesktop } : {}),
          // ...and opens an event's video call in the system's browser (task 49).
          ...(w.boniLinks ? { openUrl: (url: string) => w.boniLinks?.open(url) } : {}),
        },
  );
  const { useApp } = await import("./store.ts");
  (window as unknown as { __app: unknown }).__app = useApp;
  if (w.boniAndroid) {
    const { phoneBack } = await import("./back.ts");
    (window as unknown as { __boniBack: () => boolean }).__boniBack = phoneBack;
  }
  if (params.has("bench")) {
    const { autoBench, runBench } = await import("./bench.ts");
    (window as unknown as { __runBench: unknown }).__runBench = runBench;
    if (params.get("bench") === "auto") void autoBench();
  }
}

void boot();
