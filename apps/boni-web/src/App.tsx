import {
  AppWindow,
  Copy,
  FilePlus,
  FolderInput,
  Maximize2,
  MoreHorizontal,
  MoveHorizontal,
  PanelLeft,
  Trash2,
  Zap,
} from "lucide-react";
import { type CSSProperties, useEffect, useLayoutEffect, useState } from "react";
import { AllPagesView } from "./components/AllPages.tsx";
import { AuditView } from "./components/Audit.tsx";
import { BoniCircle, BoniWindow } from "./components/BoniWindow.tsx";
import { ChartCard } from "./components/ChartCard.tsx";
import { ChatView, InboxView, LogView } from "./components/Chat.tsx";
import { CollectionView } from "./components/Collections.tsx";
import { useConversionNotice } from "./components/conversionNotice.ts";
import { Dialogs } from "./components/Dialogs.tsx";
import { InboxButton, InboxPanel, ProposalPage } from "./components/InboxCards.tsx";
import { KeptNote } from "./components/KeptNote.tsx";
import { AutomationsView } from "./components/Later.tsx";
import { MemoryView } from "./components/MemoryView.tsx";
import { useEnterFlip } from "./components/motion.ts";
import { useOpens } from "./components/PageEventPanel.tsx";
import { PageView, Welcome } from "./components/PageView.tsx";
import { Part } from "./components/Part.tsx";
import { MenuRow, MenuSep, PopButton } from "./components/Popover.tsx";
import { useStepUndo } from "./components/pageUndo.ts";
import { RejectedList, Unsent } from "./components/Rejected.tsx";
import { RowMore } from "./components/RowMore.tsx";
import { RowView } from "./components/RowView.tsx";
import { ScreenPointer } from "./components/ScreenPointer.tsx";
import { SharedCrumbs, SharedView } from "./components/SharedView.tsx";
import { Sidebar } from "./components/Sidebar.tsx";
import { SidePanel } from "./components/SidePanel.tsx";
import { SignedOut } from "./components/SignedOut.tsx";
import { SlowNotice } from "./components/SlowNotice.tsx";
import { StaleNotice } from "./components/StaleNotice.tsx";
import {
  pressSidebar,
  useShares,
  useSidebarFocus,
  useSidebarOver,
  useSidebarShown,
} from "./components/sidebarOver.ts";
import { TodayView } from "./components/TodayView.tsx";
import { useTitleInView } from "./components/titleInView.tsx";
import { WaitLine } from "./components/WaitLine.tsx";
import { OfflineBar } from "./components/Waits.tsx";
import { useWindowTitle } from "./components/windowTitle.ts";
import "./chatAbout.ts";
import { inAccount, signedOut } from "./core/account.ts";
import { focusAtEnd } from "./core/caret.ts";
import { useAskAboutCorrections } from "./core/corrections.ts";
import { titleShown } from "./core/fileName.ts";
import { useAskBeforeLeaving } from "./core/leaving.ts";
import { chipTitle, drawnAt, inSidebar, inView, pointAttrs, writing } from "./core/pointing.ts";
import { useAskAboutShared } from "./core/shared.ts";
import { usePhoneLayout } from "./layoutSwitch.ts";
import { MobileApp } from "./MobileApp.tsx";
import {
  askMovePage,
  backToMain,
  closeBoniWindow,
  closePanel,
  closeProposal,
  configured,
  deletePage,
  duplicatePage,
  filesGoing,
  foldSidebar,
  goBack,
  historyOpen,
  inOwnWindow,
  leaveRun,
  newPage,
  openCollection,
  openFind,
  openInWindow,
  openPage,
  openPageOpening,
  openSettings,
  opensWindows,
  pressToast,
  sameMadePage,
  screenShown,
  setChartDrill,
  setPageFull,
  showAllPages,
  showChat,
  showLog,
  showStart,
  showToday,
  toggleBoniWindow,
  toggleInbox,
  togglePointing,
  useStore,
  writeInSide,
} from "./store.ts";
import { useTheme } from "./theme.ts";

/** What a reload would lose is asked about, also when the window could not go on (`Whole`): it is beside it, not in it. */
export function LeavingAsked() {
  return (
    <Part look="none" on={useStore((s) => s.view)}>
      <AsksOnLeaving />
    </Part>
  );
}

function AsksOnLeaving() {
  useAskAboutCorrections();
  useAskAboutShared();
  // A note over its limit is kept nowhere, whatever is on the screen now.
  useAskBeforeLeaving(useStore((s) => Object.keys(s.longNotes).length > 0));
  // Nor may a browser have room for a page the server finds too large.
  useAskBeforeLeaving(
    useStore((s) => Object.values(s.pageHeld).some((over) => over.some((x) => x.limit === "size"))),
  );
  // A file on its way to Boni is on this device alone until it is there (task 274).
  useAskBeforeLeaving(useStore(filesGoing));
  return null;
}

/**
 * The main window, laid out as Boni Calendar: the sidebar, the main area (a page of the user's, the
 * conversation, or one chart on its own) and the side panel (capture, chart editor) next to it. A page or a
 * collection in a window of its own (task 170) is the same without what only the main one has: the sidebar, the
 * Bandeja, Ajustes and the conversation, which come up there when they are asked for here (`toMain`, store/connection.ts).
 */
export function App() {
  useTheme();
  // Narrower than 640 px (a phone, the Android app): its own layout, made for the phone (MobileApp).
  const mobile = usePhoneLayout();
  useShortcuts(mobile);
  useWindowTitle(mobile);
  useStepUndo();
  // The conversion's one notice (AU-225), on the phone too.
  useConversionNotice();
  const sidebarOpen = useStore((s) => s.sidebarOpen);
  const view = useStore((s) => s.view);
  const light = useStore((s) => s.screenLight);
  const panel = useStore((s) => s.panel);
  const panelOpen = panel != null;
  // A row beside its table has a wider one, and the text written in is the one last touched (task 231).
  const beside = useStore((s) => s.side != null);
  const panelAway = useStore((s) => s.panelAway);
  const inboxOpen = useStore((s) => s.inboxOpen);
  const past = useStore(historyOpen);
  const boni = useStore((s) => s.boniWindow);
  const pointing = useStore((s) => s.pointing);
  const toast = useStore((s) => s.toast);
  // Boni's window docked to the right is a side panel too (F9).
  const docked = useStore(
    (s) =>
      s.boniWindow === "right" &&
      s.panel == null &&
      !s.inboxOpen &&
      !historyOpen(s) &&
      s.view.kind !== "chat",
  );
  // Narrower still, it folds by itself (its button opens it) and comes back with the room (176).
  const tight = useMedia("(max-width: 860px)");
  useLayoutEffect(() => foldSidebar(tight && !mobile), [tight, mobile]);
  // The side panel takes the sidebar's room while it is open, where both would leave too little of the page.
  const { width, crowded, snug } = useShares(panelOpen || inboxOpen || docked || past, beside);
  const showSidebar = sidebarOpen && !crowded;
  // Asked for while a panel has its room, it comes over the content, the panel and what is typed in it kept (282).
  const over = useSidebarOver(crowded);
  useSidebarFocus(showSidebar || over);
  // What the main area shows rises into place, again when another page takes its place (4b «Motion», I-14).
  // A new page is shown at once with the id it is made with; a server before task 109 answers another: the same
  // page, it rises once.
  const enter = useEnterFlip(
    useStore((s) => `${s.view.kind}:${(s.view as { id?: string }).id ?? ""}`),
    (from, to) =>
      from.startsWith("page:") &&
      to.startsWith("page:") &&
      sameMadePage(from.slice(5), to.slice(5)),
  );
  if (mobile) return <MobileApp />;
  return (
    <div
      className={`app${showSidebar ? "" : " no-sidebar"}${snug ? " snug" : ""}${beside ? " with-row" : ""}`}
      style={{ "--sidebar-w": `${width}px` } as CSSProperties}
      onPointerDownCapture={inMain}
      onFocusCapture={inMain}
      onDropCapture={inMain}
    >
      <SkipLink />
      {/* Pointing (F9): the first of all, so its `Esc` is heard before any other's. */}
      <Part look="none" on={pointing}>
        <ScreenPointer />
      </Part>
      {(showSidebar || over) && (
        <Part>
          <Sidebar over={over} width={width} />
        </Part>
      )}
      <main className="main" data-enter={enter}>
        <Part>
          <TopBar />
        </Part>
        <Part>
          <StaleNotice />
          <KeptNote />
        </Part>
        <Part on={view}>
          <Content />
        </Part>
        <Part look="none" on={light}>
          <BoniLit />
        </Part>
      </main>
      <Part look="none" on={light}>
        <ScreenLight />
      </Part>
      {panelOpen && (
        <div className="panel-keep" hidden={panelAway}>
          <Part look="over" on={panel} close={closePanel}>
            <SidePanel />
          </Part>
        </div>
      )}
      {/* Under a mail seen from a card it stays as it was (its cards, what was unfolded), back when that closes. */}
      {!inOwnWindow() && (
        <Part look="over" on={inboxOpen} close={() => toggleInbox(false)}>
          <InboxPanel under={panelOpen || past} />
        </Part>
      )}
      {/* Boni over the screen (F9): the circle, and the conversation over what is open or docked to the right. */}
      {!inOwnWindow() && (
        <Part look="over" on={boni} close={closeBoniWindow}>
          <BoniWindow />
        </Part>
      )}
      {!inOwnWindow() && (
        <Part look="none" on={view}>
          <BoniCircle />
        </Part>
      )}
      <Dialogs />
      <Part look="none" on={toast}>
        {toast && (
          <div className="toast" role="status" key={toast.id}>
            <span>{toast.text}</span>
            {toast.action && (
              <button
                type="button"
                data-boni-action={toast.action.boniAction}
                onClick={() => pressToast()}
              >
                {toast.action.label}
              </button>
            )}
          </div>
        )}
      </Part>
    </div>
  );
}

/** Before the side panel's own (RowSide.tsx), which says its row. */
const inMain = () => writeInSide(false);

/** The first stop of Tab: over the sidebar, to what the main area shows (264). */
function SkipLink() {
  const t = useStore((s) => s.t);
  return (
    <button
      type="button"
      className="btn skip-link"
      onClick={() => {
        const main = document.querySelector<HTMLElement>(".main");
        const to =
          main?.querySelector<HTMLElement>(":scope > .content, :scope > .models-view") ?? main;
        if (!to) return;
        to.tabIndex = -1;
        to.focus();
      }}
    >
      {t("nav.skip")}
    </button>
  );
}

/** What Boni just opened on the screen (F9), lit for a moment: again each time it opens something. */
function BoniLit() {
  const lit = useStore((s) => s.lit);
  return lit ? <div key={lit} className="boni-lit" aria-hidden="true" /> : null;
}

/** How long a thing Boni lit stays lit (docs/design-guide.md, «Resaltar»), and how long it is looked for. */
const LIT_MS = 2400;
const LIT_LOOK_MS = 3000;
/** How long what a turn wrote has to be drawn before the page moves to it. */
const LIT_WAIT_MS = 600;
/**
 * What Boni lit or brought into view (F9, `screen.highlight`, `screen.scroll`), and what its turn wrote (task 104): each
 * thing where it is drawn, by its key (`data-boni-ref`, or a control's `data-boni-action`), outlined in the accent for a moment and then gone on its own; never over it, so it never
 * takes a click. What it names may be drawn a moment later (a collection opening, the map laying out): it is looked
 * for a while. The first one found is brought into view; what the turn wrote, only when none of it is in view.
 */
function ScreenLight() {
  const light = useStore((s) => s.screenLight);
  useEffect(() => {
    if (!light) return;
    const asked = new Set(light.keys);
    const want = new Set([...light.keys, ...(light.wrote ?? [])]);
    const lit = new Set<Element>();
    const found = new Set<string>();
    let scrolled = false;
    const started = Date.now();
    const show = (el: Element) => {
      scrolled = true;
      const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({
        block: light.scroll ? "center" : "nearest",
        behavior: still ? "auto" : "smooth",
      });
    };
    /** What the turn wrote, on the page (not the sidebar), the first one found. */
    let away: Element | null = null;
    /** What it names, still to be brought into view. */
    let ask: Element | null = null;
    const look = () => {
      const named: Element[] = [];
      for (const [el, key] of drawnAt(want)) {
        if (lit.has(el)) continue;
        lit.add(el);
        found.add(key);
        el.setAttribute("data-boni-lit", "");
        if (asked.has(key)) named.push(el);
        else if (!inSidebar(el)) {
          // One in view is enough: the page stays where it is.
          if (inView(el)) scrolled = true;
          away ??= el;
        }
      }
      // What it names, the same button on every card too: one he already sees is not left for the first.
      if (!ask?.isConnected)
        ask = (!light.scroll && named.find((el) => inView(el))) || named[0] || null;
      // Not while he writes in the page either (task 258): it waits for him while it is looked for, lit where it is.
      if (ask && !scrolled && !writing()) show(ask);
      // None of what it wrote is in view: the first is brought, once the rest had time to be drawn, and never while
      // he writes in the page.
      if (!scrolled && away?.isConnected && !asked.size && Date.now() - started > LIT_WAIT_MS)
        if (writing()) scrolled = true;
        else show(away);
    };
    look();
    const again = window.setInterval(() => {
      const all = found.size >= want.size && (scrolled || !(away || ask));
      if (all || Date.now() - started > LIT_LOOK_MS) window.clearInterval(again);
      else look();
    }, 150);
    const off = () => {
      for (const el of lit) el.removeAttribute("data-boni-lit");
    };
    const done = window.setTimeout(off, LIT_MS + LIT_LOOK_MS);
    return () => {
      window.clearInterval(again);
      window.clearTimeout(done);
      off();
    };
  }, [light?.n]);
  return null;
}

function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => window.matchMedia?.(query).matches ?? false);
  useEffect(() => {
    const m = window.matchMedia?.(query);
    if (!m) return;
    const update = () => setOn(m.matches);
    m.addEventListener("change", update);
    return () => m.removeEventListener("change", update);
  }, [query]);
  return on;
}

/**
 * A window with its scrim («Ajustes», «Publicar») or a picture open over everything: the search would open behind it,
 * and take what is typed unseen (D-194).
 */
const overAll = () => document.querySelector(".scrim, .image-viewer") !== null;
/**
 * [ the sidebar, Ctrl+K search, Ctrl+, settings, Esc back to the page (panels close first). On the phone Esc is Back: it
 * closes the top thing (`goBack`).
 */
function useShortcuts(mobile: boolean) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState();
      if (mobile) {
        if (e.key === "Escape" && !e.defaultPrevented && goBack()) e.preventDefault();
        return;
      }
      const typing = (e.target as HTMLElement | null)?.closest(
        "input, textarea, select, [contenteditable]",
      );
      // The text took Ctrl+K for a link (a selection, or the caret in a link): not the search.
      if (e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey) && !e.shiftKey) {
        if (e.defaultPrevented) return;
        e.preventDefault();
        // Nor behind the trash, «Tus vistas» or the others that look like the search (D-194).
        if (overAll() || (!s.findOpen && document.querySelector(".find-scrim"))) return;
        if (inAccount(s.settings)) openFind(!s.findOpen);
        return;
      }
      if (e.key === "," && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        openSettings(!s.settingsOpen);
        return;
      }
      // Pointing (§4.7, F9): `Ctrl+Shift+E` turns the pointer into one that marks what the next message is about.
      if (e.key.toLowerCase() === "e" && (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey) {
        e.preventDefault();
        if (inAccount(s.settings)) togglePointing();
        return;
      }
      // Boni over the screen (docs/sistema.md §4.7, F9): `Ctrl+E` in Boni's windows, typing or not; on the
      // conversation's own screen, to its box.
      if (e.key.toLowerCase() === "e" && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        // Not under Ajustes, the search, «Tus vistas» or the trash: what is open over everything keeps the keyboard.
        if (
          overAll() ||
          document.querySelector(".find-scrim") ||
          s.settingsOpen ||
          s.findOpen ||
          s.movingPage ||
          s.trash != null ||
          s.yourViews != null
        )
          return;
        if (!inAccount(s.settings)) return;
        if (s.view.kind === "chat")
          focusAtEnd(document.querySelector<HTMLTextAreaElement>(".chat-layout textarea"));
        else toggleBoniWindow();
        return;
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey || s.settingsOpen) return;
      if (e.key === "[") {
        e.preventDefault();
        if (!inOwnWindow()) pressSidebar();
      } else if (
        e.key === "Escape" &&
        !e.defaultPrevented &&
        !s.panel &&
        // With the «Bandeja» open Esc is the panel's (InboxCards.tsx), wherever the focus is: never the page's behind it
        // (task 222, problem 121). Once the proposal opened from it is closed.
        (s.view.kind === "proposal" || !s.inboxOpen) &&
        s.view.kind !== "home" &&
        s.view.kind !== "page" &&
        // On a collection Esc only closes what is open over it: it never leaves for another screen (task 384).
        s.view.kind !== "collection"
      ) {
        e.preventDefault();
        if (s.view.kind === "proposal") closeProposal();
        else if (s.view.kind === "chat" && inOwnWindow() && s.page) void openPage(s.page.id);
        else if (s.view.kind === "chart" && s.view.drill) setChartDrill(null);
        else if (s.view.kind === "inbox" || s.view.kind === "memory") showChat();
        // A run's «Recorrido» goes back to where it was asked from (task 222, problem 238).
        else if (s.view.kind === "flows" && s.view.map?.back) leaveRun();
        else if (s.view.kind === "row" && s.view.from === "allPages") showAllPages();
        else if (s.view.kind === "row" && s.view.from === "today") showToday();
        else if (s.view.kind === "row" && s.view.from === "page" && s.page)
          void openPage(s.page.id);
        // A note still loading from a link has no collection yet: Esc waits for it.
        else if (s.view.kind === "row" && s.view.type) openCollection(s.view.type);
        else if (s.view.kind === "audit") showLog();
        else showStart();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobile]);
}

/**
 * The page or the collection shown, to a window of its own; and from that window, back to the main one (task 170). Only
 * on the desktop.
 */
function WindowButton() {
  const t = useStore((s) => s.t);
  const kind = useStore((s) => s.view.kind);
  if (inOwnWindow())
    return (
      <button
        type="button"
        className="btn ghost small"
        title={t("window.openHelp")}
        onClick={() => void backToMain()}
      >
        <Maximize2 size={13} strokeWidth={1.8} />
        {t("peek.open")}
      </button>
    );
  if (!opensWindows() || (kind !== "page" && kind !== "collection")) return null;
  return (
    <button
      type="button"
      className="icon-btn"
      onClick={() => void openInWindow(screenShown())}
      title={t("window.open")}
      aria-label={t("window.open")}
    >
      <AppWindow size={16} strokeWidth={1.8} />
    </button>
  );
}

/** A menu row's icon. */
const I = { size: 14, strokeWidth: 1.8 } as const;

/** «Al abrir» of the page's «⋯» (AU-116), once the server has said that it knows it. */
function OpeningRow({ close }: { close: () => void }) {
  const t = useStore((s) => s.t);
  if (!useOpens()) return null;
  return (
    <MenuRow
      icon={<Zap {...I} />}
      label={t("page.start.open")}
      onClick={() => {
        close();
        openPageOpening();
      }}
    />
  );
}

function TopBar() {
  const t = useStore((s) => s.t);
  const view = useStore((s) => s.view);
  const spec = useStore((s) =>
    s.view.kind === "chart"
      ? s.chartSpecs.find((c) => c.id === (s.view as { id: string }).id)
      : null,
  );
  const page = useStore((s) => s.page);
  const pages = useStore((s) => s.pages);
  const settings = useStore((s) => s.settings);
  const sidebarShown = useSidebarShown();
  const below = useTitleInView();
  const ready = configured(settings) && !settings.sessionEnded;
  const onPage = view.kind === "page" && page?.id === view.id;
  const onRow = useStore((s) => s.view.kind === "row" && s.row?.id === s.view.id);
  return (
    <header className="topbar">
      <Part look="none">
        <WaitLine />
        <SlowNotice />
      </Part>
      {!sidebarShown && !inOwnWindow() && (
        <button
          type="button"
          className="icon-btn sidebar-show"
          onClick={pressSidebar}
          title={t("sidebar.show")}
          aria-label={t("sidebar.show")}
        >
          <PanelLeft size={16} strokeWidth={1.8} />
        </button>
      )}
      <h1 className={`title${below ? " below" : ""}`}>
        {view.kind === "chat" && inOwnWindow() && page ? (
          // Only there after an answer that failed: its page is one step back.
          <>
            <button type="button" className="title-crumb" onClick={() => void openPage(page.id)}>
              {page.title || t("page.untitled")}
            </button>
            <span className="title-sep">/</span>
            <span className="title-name">{t("nav.chat")}</span>
          </>
        ) : view.kind === "chat" ? (
          t("nav.chat")
        ) : view.kind === "log" ? (
          t("activity.title")
        ) : view.kind === "inbox" ? (
          <>
            <button type="button" className="title-crumb" onClick={showChat}>
              {t("nav.chat")}
            </button>
            <span className="title-sep">/</span>
            <span className="title-name">{t("inbox.title")}</span>
          </>
        ) : view.kind === "chart" && spec ? (
          <>
            {page && (
              <>
                <button
                  type="button"
                  className="title-crumb"
                  onClick={() => void openPage(page.id)}
                >
                  {page.title}
                </button>
                <span className="title-sep">/</span>
              </>
            )}
            <span className="title-name">{spec.title}</span>
          </>
        ) : view.kind === "row" ? (
          <RowCrumbs />
        ) : view.kind === "proposal" ? (
          <span className="crumbs">
            <span className="crumb-part">
              <button type="button" className="crumb" onClick={closeProposal}>
                {t("inbox.title")}
              </button>
              <span className="crumb-sep">/</span>
            </span>
            <span className="crumb current">{t("ghost.proposed")}</span>
          </span>
        ) : view.kind === "allPages" ? (
          t("nav.notes")
        ) : view.kind === "today" ? (
          t("home.today")
        ) : view.kind === "shared" ? (
          <SharedCrumbs />
        ) : view.kind === "memory" ? (
          t("memory.title")
        ) : view.kind === "flows" ? (
          t("nav.flows")
        ) : view.kind === "audit" ? (
          <span className="crumbs">
            <span className="crumb-part">
              <button type="button" className="crumb" onClick={showLog}>
                {t("activity.title")}
              </button>
              <span className="crumb-sep">/</span>
            </span>
            <span className="crumb current">{t("audit.title")}</span>
          </span>
        ) : view.kind === "collection" ? (
          <CollectionCrumbs />
        ) : onPage && page ? (
          <Crumbs page={page} pages={pages ?? []} />
        ) : view.kind === "page" ? (
          ""
        ) : (
          "Boni"
        )}
      </h1>
      <span className="spacer" />
      <Unsent className="status" />
      {ready && !inOwnWindow() && <InboxButton />}
      {ready && <OfflineBar className="status" size={14} />}
      {settings.legacyToken && !settings.sessionEnded && (
        <button type="button" className="pill warn" onClick={() => openSettings()}>
          {t("account.legacy")}
        </button>
      )}
      {ready && <WindowButton />}
      {onPage && page && (
        <PopButton
          className="icon-btn"
          title={t("page.more")}
          width={240}
          label={<MoreHorizontal size={16} strokeWidth={1.8} />}
        >
          {(close) => (
            <div className="menu-list" role="menu">
              <MenuRow
                icon={<MoveHorizontal {...I} />}
                label={t("page.full")}
                on={Boolean(page.spec.full)}
                onClick={() => {
                  close();
                  setPageFull(!page.spec.full);
                }}
              />
              <MenuRow
                icon={<FilePlus {...I} />}
                label={t("page.newSub")}
                onClick={() => {
                  close();
                  void newPage(page.id);
                }}
              />
              <MenuRow
                icon={<Copy {...I} />}
                label={t("page.duplicate")}
                onClick={() => {
                  close();
                  void duplicatePage(page.id);
                }}
              />
              <MenuRow
                icon={<FolderInput {...I} />}
                label={t("tree.moveTo")}
                onClick={() => {
                  close();
                  askMovePage(page.id);
                }}
              />
              <OpeningRow close={close} />
              <MenuSep />
              <MenuRow
                icon={<Trash2 {...I} />}
                label={t("page.delete")}
                danger
                onClick={() => {
                  close();
                  void deletePage(page.id);
                }}
              />
            </div>
          )}
        </PopButton>
      )}
      {onRow && view.kind === "row" && <RowMore type={view.type} id={view.id} />}
    </header>
  );
}

/** The collection open on its own page, after its mothers (docs/clases.md: the tree). */
function CollectionCrumbs() {
  const types = useStore((s) => s.dataTypes);
  const id = useStore((s) => (s.view.kind === "collection" ? s.view.type : ""));
  const chain: { id: string; name: string }[] = [];
  for (let c = types?.find((x) => x.id === id); c; c = types?.find((x) => x.id === c?.parent))
    chain.unshift({ id: c.id, name: c.name });
  return (
    <span className="crumbs">
      {chain.slice(0, -1).map((c) => (
        <span key={c.id} className="crumb-part">
          <button type="button" className="crumb" onClick={() => openCollection(c.id)}>
            {c.name}
          </button>
          <span className="crumb-sep">/</span>
        </span>
      ))}
      <span className="crumb current">{chain.at(-1)?.name ?? ""}</span>
    </span>
  );
}

/**
 * Where an open row is: the page it was opened from (or «Todas las páginas»), its collection after her mothers
 * (docs/clases.md: the tree), its title.
 */
function RowCrumbs() {
  const t = useStore((s) => s.t);
  const from = useStore((s) => (s.view.kind === "row" ? s.view.from : undefined));
  const page = useStore((s) => (from === "page" ? s.page : null));
  const row = useStore((s) => s.row);
  const types = useStore((s) => s.dataTypes);
  const id = useStore((s) => (s.view.kind === "row" ? s.view.type : ""));
  const chain: { id: string; name: string }[] = [];
  for (let c = types?.find((x) => x.id === id); c; c = types?.find((x) => x.id === c?.parent))
    chain.unshift({ id: c.id, name: c.name });
  const type = types?.find((x) => x.id === id);
  const title = row && type ? row.values[type.titleField] : null;
  return (
    <span className="crumbs">
      {page && (
        <span className="crumb-part">
          <button type="button" className="crumb" onClick={() => void openPage(page.id)}>
            {page.title || t("page.untitled")}
          </button>
          <span className="crumb-sep">/</span>
        </span>
      )}
      {from === "allPages" && (
        <span className="crumb-part">
          <button type="button" className="crumb" onClick={showAllPages}>
            {t("nav.notes")}
          </button>
          <span className="crumb-sep">/</span>
        </span>
      )}
      {from === "today" && (
        <span className="crumb-part">
          <button type="button" className="crumb" onClick={showToday}>
            {t("home.today")}
          </button>
          <span className="crumb-sep">/</span>
        </span>
      )}
      {chain.map((c) => (
        <span key={c.id} className="crumb-part">
          <button type="button" className="crumb" onClick={() => openCollection(c.id)}>
            {c.name}
          </button>
          <span className="crumb-sep">/</span>
        </span>
      ))}
      <span className="crumb current">
        {typeof title === "string" && title ? titleShown(type, title) : t("page.untitled")}
      </span>
    </span>
  );
}

/** Where the page is (as Notion's top bar): its parent pages, then its own name, small. */
function Crumbs({
  page,
  pages,
}: {
  page: { id: string; title: string; parent: string | null };
  pages: { id: string; title: string; parent: string | null }[];
}) {
  const t = useStore((s) => s.t);
  const path: { id: string; title: string }[] = [];
  const seen = new Set([page.id]);
  for (let at = page.parent; at && !seen.has(at); ) {
    seen.add(at);
    const p = pages.find((x) => x.id === at);
    if (!p) break;
    path.unshift(p);
    at = p.parent;
  }
  return (
    <span className="crumbs">
      {path.map((p) => (
        <span key={p.id} className="crumb-part">
          <button type="button" className="crumb" onClick={() => void openPage(p.id)}>
            {p.title || t("page.untitled")}
          </button>
          <span className="crumb-sep">/</span>
        </span>
      ))}
      <span className="crumb current">{page.title || t("page.untitled")}</span>
    </span>
  );
}

function Content() {
  const t = useStore((s) => s.t);
  const view = useStore((s) => s.view);
  const chartTitle = useStore((s) =>
    s.view.kind === "chart"
      ? (s.chartSpecs.find((c) => c.id === (s.view as { id: string }).id)?.title ?? "")
      : "",
  );
  const settings = useStore((s) => s.settings);
  const pages = useStore((s) => s.pages);
  const loadError = useStore((s) => s.loadError);
  const ready = configured(settings);

  if (signedOut(settings))
    return (
      <div className="content center">
        <SignedOut />
      </div>
    );
  if (!ready) {
    return (
      <div className="content center">
        <div className="empty-state">
          <img src="./favicon.png" alt="" width={56} height={56} />
          <p>{t("home.setup")}</p>
          <button type="button" className="btn primary" onClick={() => openSettings()}>
            {t("home.setupButton")}
          </button>
        </div>
      </div>
    );
  }
  if (view.kind === "chat")
    return (
      <div className="content">
        <ChatView />
      </div>
    );
  if (view.kind === "inbox")
    return (
      <div className="content">
        <InboxView />
      </div>
    );
  if (view.kind === "log")
    return (
      <div className="content">
        <LogView />
      </div>
    );
  if (view.kind === "audit") return <AuditView filter={view.filter} />;
  if (view.kind === "chart") {
    // The chart on its own screen can be pointed at (F9): the server says what it counts and its numbers.
    return (
      <div className="content">
        <div
          className="chart-alone"
          {...pointAttrs(
            { kind: "chart", id: view.id },
            chipTitle(t("point.kind.chart"), chartTitle),
          )}
        >
          <ChartCard key={view.id} chartId={view.id} focused className="focus" />
        </div>
      </div>
    );
  }
  if (view.kind === "page") return <PageView after={<QueueNotes />} />;
  if (view.kind === "row") return <RowView />;
  if (view.kind === "proposal") return <ProposalPage key={view.id} id={view.id} />;
  if (view.kind === "allPages") return <AllPagesView />;
  if (view.kind === "today") return <TodayView />;
  if (view.kind === "memory") return <MemoryView />;
  if (view.kind === "shared")
    return <SharedView key={`${view.owner}:${view.type}`} owner={view.owner} type={view.type} />;
  if (view.kind === "flows") return <AutomationsView />;
  if (view.kind === "collection") return <CollectionView />;
  return <Welcome error={pages?.length ? null : loadError} after={<QueueNotes />} />;
}

function QueueNotes() {
  const t = useStore((s) => s.t);
  const some = useStore((s) => s.rejected.length > 0);
  if (!some) return null;
  return (
    <div className="card rejected">
      <h3>{t("queue.rejected")}</h3>
      <RejectedList />
    </div>
  );
}
