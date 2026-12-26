import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Stopped, tellFault, Whole } from "./components/Part.tsx";
import { type Host, setAppRoot, setHost } from "./host.ts";
import { setLocale } from "./i18n.ts";

/** The language of the settings kept on the device, while the store that reads them is not there. */
function savedLocale(host: Host): unknown {
  try {
    return JSON.parse(host.storage.get("boni-calendar:settings") ?? "{}").locale;
  } catch {
    return undefined;
  }
}

/**
 * Mounts the calendar in `container` for a host. The container becomes the app's root: it carries
 * the `boni` class (the CSS is scoped under it), the theme and the language. The clock must be set
 * before this runs, since the store reads it (and the host) when it is first imported.
 */
export async function mountApp(container: HTMLElement, host: Host): Promise<{ unmount(): void }> {
  setHost(host);
  setAppRoot(container);
  container.classList.add("boni");
  // Sharing the window: the root takes the focus when clicked, so the shortcuts know it is ours.
  if (host.keys === "root") container.tabIndex = -1;
  const root = createRoot(container, { onCaughtError: tellFault });
  const start = async () => {
    const [{ App }, { ViewportProvider }, { useApp }] = await Promise.all([
      import("./App.tsx"),
      import("./ViewportContext.tsx"),
      import("./store.ts"),
    ]);
    root.render(
      <StrictMode>
        <Whole>
          <ViewportProvider>
            <App />
          </ViewportProvider>
        </Whole>
      </StrictMode>,
    );
    // With no session it only takes off the device what an account left on it.
    void useApp.getState().loadServer();
  };
  // Never a blank window (I-50): what could not be read says so, in the language chosen before.
  const stopped = () => {
    if (savedLocale(host) === "en") setLocale("en");
    root.render(<Stopped again={() => void start().catch(stopped)} />);
  };
  try {
    await start();
  } catch (e) {
    // Whoever mounts it can still take it away.
    tellFault(e);
    stopped();
  }
  return {
    unmount() {
      root.unmount();
      container.classList.remove("boni");
      setAppRoot(null);
    },
  };
}
