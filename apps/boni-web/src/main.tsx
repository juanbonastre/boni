import { type ReactNode, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App, LeavingAsked } from "./App.tsx";
import { installBrowserBack } from "./browserBack.ts";
import { readLater } from "./components/Later.tsx";
import { Stopped, tellFault, Whole } from "./components/Part.tsx";
import { PeekPage } from "./components/Peek.tsx";
import { viewOf } from "./core/viewWidget.ts";
import { host } from "./host.ts";
import { OwnShot } from "./OwnShot.tsx";
import { copyUnseen } from "./offline/unseen.ts";
import { PicturePage } from "./Picture.tsx";
import { androidBack, init, openToday, TODAY_WIDGET, used, useStore } from "./store.ts";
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
const root = createRoot(document.getElementById("root")!, { onCaughtError: tellFault });

/** Never a blank window (I-50): what no part caught, or a start that failed, shows «Volver a cargar». */
const show = (page: ReactNode, beside?: ReactNode) =>
  root.render(
    <StrictMode>
      {beside}
      <Whole>{page}</Whole>
    </StrictMode>,
  );
const notStarted = (e: unknown) => {
  tellFault(e);
  root.render(<Stopped t={useStore.getState().t} />);
};

const pictureId = params.get("picture");
const listId = pictureId && viewOf(pictureId);
const asked = params.get("theme");
const pictureTheme = asked === "light" || asked === "dark" ? asked : undefined;

if (params.get("copy") === "1") {
  void copyUnseen(host);
} else if (pictureId) {
  // A home-screen widget's picture (Android): one chart, or the cards of a view, drawn off screen. With a fault nothing says that it is ready:
  // the launcher keeps the last picture, and never one of «Volver a cargar».
  document.documentElement.classList.add("widget-page");
  void init("widget").then(() => {
    used("widget.phone");
    root.render(
      <StrictMode>
        {listId ? (
          <OwnShot of={listId} theme={pictureTheme} />
        ) : (
          <PicturePage chartId={pictureId} />
        )}
      </StrictMode>,
    );
  });
} else if (params.get("peek") === "1") {
  document.documentElement.classList.add("peek-page");
  void init("peek")
    .then(() => show(<PeekPage />))
    .catch(notStarted);
} else if (widgetId && chartId) {
  document.documentElement.classList.add("widget-page");
  void init("widget")
    .then(async () => {
      const view = viewOf(chartId);
      if (chartId === TODAY_WIDGET) await openToday();
      else if (view) await openView(view);
      show(<WidgetPage widgetId={widgetId} chartId={chartId} />);
    })
    .catch(notStarted);
} else {
  // Android's Back button asks the page what to close (false: nothing open, the app goes to the background).
  (window as unknown as { __boniBack: () => boolean }).__boniBack = androidBack;
  void init(params.get("window") === "1" ? "own" : "main")
    .then(() => {
      show(<App />, <LeavingAsked />);
      installBrowserBack();
      readLater();
    })
    .catch(notStarted);
}
