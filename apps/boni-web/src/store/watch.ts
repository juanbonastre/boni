/**
 * What follows a change of the screen, whoever made it. In one file because the order counts: zustand calls each of
 * these after the one before it, and it sees what that one wrote.
 */

import { withoutHeard } from "../core/drafts.ts";
import { leftPlace, placeKey } from "../core/places.ts";
import {
  keepBoniWindow,
  keepingWindow,
  leftOn,
  openCollection,
  openKey,
  revealInTree,
  setLeftOn,
  setWindowTimer,
  showAllPages,
  windowTimer,
} from "./collections.ts";
import { onPhone, screenOf } from "./connection.ts";
import { notAway } from "./kept.ts";
import { keep } from "./lists.ts";
import { dropIfEmpty, madeByPlus, onScreen, setMadeByPlus } from "./newRows.ts";
import { sameMadePage } from "./pages.ts";
import { listFilters, listSearches, scroller, setWasPhone, wasPhone } from "./places.ts";
import { rowTitleIn } from "./recent.ts";
import { flushRowBody } from "./sending.ts";
import { FILES, set, through, useStore } from "./state.ts";

useStore.subscribe((s, prev) => {
  if (s.view === prev.view && s.tab === prev.tab) return;
  const phone = onPhone();
  const same = phone === wasPhone;
  setWasPhone(phone);
  if (s.trail !== prev.trail || !same) return;
  const [now, left] = [screenOf(s, phone), screenOf(prev, phone)];
  if (placeKey(now) === placeKey(left)) return;
  // A page shown with the id this device gave it, and then with the server's.
  const [a, b] = [left.view, now.view];
  if (a.kind === "page" && b.kind === "page" && sameMadePage(a.id, b.id)) return;
  if (placeKey(left) === through) return;
  const top = phone ? scroller()?.scrollTop : undefined;
  if (now.view.kind === "collection") {
    listFilters.delete(now.view.type);
    listSearches.delete(now.view.type);
  }
  set({ trail: leftPlace(s.trail, { ...left, ...(top ? { top } : {}) }), ahead: [] });
});
useStore.subscribe((s, prev) => {
  // The open collection was deleted, here or elsewhere: up to her mother, or to all of them (problem 147).
  const { view } = s;
  if (view.kind === "collection" && s.dataTypes && s.dataTypes !== prev.dataTypes) {
    const was = prev.dataTypes?.find((x) => x.id === view.type);
    if (was && !s.dataTypes.some((x) => x.id === view.type)) {
      if (was.parent && s.dataTypes.some((x) => x.id === was.parent)) openCollection(was.parent);
      else showAllPages();
      return;
    }
  }
  const key = openKey(s.view);
  if (key !== leftOn) {
    if (key !== openKey(prev.view)) setLeftOn("");
    if (key !== openKey(prev.view) || (s.tree && !prev.tree) || (s.pages && !prev.pages))
      revealInTree();
  }
  // Boni's filter lasts while its collection is on screen: going elsewhere takes it away. On the phone a record opens
  // over its list, where the computer has it beside: the way back finds the list as it was.
  const f = s.boniFilter;
  if (f && s.view !== prev.view) {
    const there = s.view.kind === "collection" && s.view.type === f.type;
    if (!there && !(s.view.kind === "row" && onPhone())) set({ boniFilter: null });
  }
});
// What was not heard of and is in its conversation after all leaves the bar, whichever of the two is read first.
useStore.subscribe((s, prev) => {
  if (s.chat === prev.chat && s.chatsAway === prev.chatsAway && s.chatDrafts === prev.chatDrafts)
    return;
  if (!Object.values(s.chatDrafts).some((d) => d.unheard)) return;
  const there = new Set(
    [s.chat, ...Object.values(s.chatsAway)]
      .flat()
      .flatMap((e) => (e.result?.run ? (e.sent ?? []) : [])),
  );
  const chatDrafts = withoutHeard(s.chatDrafts, (sent) => there.has(sent));
  if (chatDrafts !== s.chatDrafts) set({ chatDrafts });
});
useStore.subscribe((s, prev) => {
  if (
    !keepingWindow ||
    (s.boniWindow === prev.boniWindow &&
      s.boniPlace === prev.boniPlace &&
      s.conversationId === prev.conversationId &&
      s.chatDrafts === prev.chatDrafts &&
      s.chat === prev.chat &&
      s.chatsAway === prev.chatsAway &&
      s.chatQueue === prev.chatQueue)
  )
    return;
  clearTimeout(windowTimer);
  setWindowTimer(setTimeout(keepBoniWindow, 300));
});
// A row renamed, wherever it was, is said by its new name there (problem 530).
useStore.subscribe((s, prev) => {
  const moved = (["row", "rows", "tree"] as const).filter((k) => s[k] !== prev[k]);
  if (!moved.length || !s.recent.some((r) => r.kind === "row")) return;
  const recent = s.recent.map((r) => {
    if (r.kind !== "row") return r;
    for (const k of moved) {
      const title = rowTitleIn(s, r, k);
      if (typeof title === "string" && title !== r.title && title !== rowTitleIn(prev, r, k))
        return { ...r, title };
    }
    return r;
  });
  if (recent.every((r, i) => r === s.recent[i])) return;
  set({ recent });
  void keep(FILES.recent, { items: recent });
});
useStore.subscribe((s, prev) => {
  if ((s.view === prev.view && s.tab === prev.tab) || !madeByPlus) return;
  const { it, sent } = madeByPlus;
  // The same page with the id the server gave it.
  if (s.view.kind === "page" && sameMadePage(it.id, s.view.id)) {
    setMadeByPlus({ it: { kind: "page", id: s.view.id }, sent });
    return;
  }
  if (s.tab === prev.tab && onScreen(it, s.view)) return;
  setMadeByPlus(null);
  void dropIfEmpty(it, sent);
});
// The row beside its table is there while its panel is, and on the screen it was opened from.
useStore.subscribe((s, prev) => {
  if (!s.side) return;
  const shown = s.panel?.kind === "row" && s.panel.id === s.side.id;
  const [a, b] = [prev.view, s.view];
  const same =
    openKey(a) === openKey(b) ||
    (a.kind === "page" && b.kind === "page" && sameMadePage(a.id, b.id));
  if (shown && same) return;
  void flushRowBody();
  set({ side: null, inSide: false, ...(shown ? { panel: null } : {}) });
});
useStore.subscribe((s, prev) => {
  if (s.view === prev.view && s.side?.id === prev.side?.id) return;
  const v = s.view;
  const left = s.held.find(
    (h) =>
      h.kind !== "cell" && h.away && !(v.kind === h.kind && v.id === h.id) && s.side?.id !== h.id,
  );
  if (left) notAway(left.id);
});
