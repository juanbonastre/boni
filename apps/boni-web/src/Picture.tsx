import { useEffect, useState } from "react";
import { ChartCardContent, useChartData } from "./components/ChartCard.tsx";
import { host } from "./host.ts";
import { chartsRead, useStore } from "./store.ts";
import { useTheme } from "./theme.ts";

/**
 * One chart drawn to become a picture (`?picture=<chart id>`): a home-screen widget on Android is an image of the
 * same card, drawn by this page in a WebView that is never shown (apps/android, WidgetRenderer.kt). The card shows
 * the device's last copy at once, then the server's; when the data has settled, and the chart is as it is on the server
 * now (its name, its colours), the app is told to take the picture, and since when its numbers are.
 */
export function PicturePage({ chartId }: { chartId: string }) {
  useTheme();
  const spec = useStore((s) => s.chartSpecs.find((c) => c.id === chartId));
  const state = useChartData(chartId);
  const [read, setRead] = useState(false);
  useEffect(() => void chartsRead.then(() => setRead(true)), []);
  const settled = read && !state.loading && (state.data != null || state.error != null);

  useEffect(() => {
    if (!settled) return;
    // A moment for the card and its SVG to be laid out (a timer, not animation frames: the WebView that takes the
    // picture is never on screen, so it may not get frames).
    // A chart that was deleted says so, in place of its last numbers.
    const of = state.data
      ? Date.parse(state.data.computed_at) || Date.now()
      : state.error === "gone"
        ? Date.now()
        : null;
    const timer = setTimeout(() => host.phone?.pictureReady(of), 250);
    return () => clearTimeout(timer);
  }, [settled, state]);

  return (
    <div className="picture">
      <ChartCardContent
        title={spec?.title ?? state.data?.title ?? ""}
        color={spec?.color}
        style={spec?.style}
        state={state}
        compact
      />
    </div>
  );
}
