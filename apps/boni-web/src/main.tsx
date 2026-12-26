import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { installBrowserBack } from "./browserBack.ts";
import { readLater } from "./components/Later.tsx";
import { PeekPage } from "./components/Peek.tsx";
import { viewOf } from "./core/viewWidget.ts";
import { host } from "./host.ts";
import { copyUnseen } from "./offline/unseen.ts";
import { PicturePage } from "./Picture.tsx";
import { androidBack, init, openToday, TODAY_WIDGET } from "./store.ts";
import { openView } from "./viewShown.ts";
import { WidgetPage } from "./Widget.tsx";
// Before the app's own, which change it: with the diagrams it would come after them (problem 410).
import "@xyflow/react/dist/style.css";
import "./styles.css";

// One page, six roles: the main window, a page or a collection in a window of its own (`?window=1`: the shell says which,
// `takeLaunch`), one desktop widget (`?widget=<id>&chart=<chart id>`, or the day or a view of his in a chart's place), the picture of one
// chart for an Android home-screen widget (`?picture=<chart id>`), the desktop's peek (`?peek=1`: a note opened
// from another app, in a small window), or nothing at all (`?copy=1`: this device's copy brought up to date unseen).
const params = new URLSearchParams(location.search);
const widgetId = params.get("widget");
const chartId = params.get("chart");
const root = createRoot(document.getElementById("root")!);

const pictureId = params.get("picture");

if (params.get("copy") === "1") {
  void copyUnseen(host);
} else if (pictureId) {
  // A home-screen widget's picture (Android): one chart, drawn off screen.
  document.documentElement.classList.add("widget-page");
  void init("widget").then(() =>
    root.render(
      <StrictMode>
        <PicturePage chartId={pictureId} />
      </StrictMode>,
    ),
  );
} else if (params.get("peek") === "1") {
  document.documentElement.classList.add("peek-page");
  void init("peek").then(() =>
    root.render(
      <StrictMode>
        <PeekPage />
      </StrictMode>,
    ),
  );
} else if (widgetId && chartId) {
  document.documentElement.classList.add("widget-page");
  void init("widget").then(async () => {
    const view = viewOf(chartId);
    if (chartId === TODAY_WIDGET) await openToday();
    else if (view) await openView(view);
    root.render(
      <StrictMode>
        <WidgetPage widgetId={widgetId} chartId={chartId} />
      </StrictMode>,
    );
  });
} else {
  // Android's Back button asks the page what to close (false: nothing open, the app goes to the background).
  (window as unknown as { __boniBack: () => boolean }).__boniBack = androidBack;
  void init(params.get("window") === "1" ? "own" : "main").then(() => {
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
    installBrowserBack();
    readLater();
  });
}
