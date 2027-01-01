/**
 * The editor of an automation of the new format, C1 of F14b (docs/automatizaciones.md §5.7, AU-61, AU-62): its
 * header (back, the name edited there, «Guardado» and «⋯» with Duplicar and Eliminar) over the canvas's place. The
 * draft saves itself a moment after each change and on leaving, one request at a time, again after a failure
 * (automations/state.ts says what is owed; automations/client.ts asks the server). «Nueva» opens it with nothing
 * saved: the automation is made by its first step, which the empty canvas asks for («Disparador»). The canvas
 * (AutomationCanvas.tsx, C2) changes the state; the boxes that moved go to the server after the draft, by their own
 * route (AU-05). «Probar» and the step's view come later (docs/automatizaciones.md §8). P1 of F14d adds what the
 * header says of the version that runs, the switch «Encendida», «Ejecutar», «Publicar» with its screen and
 * «⋯ → Ajustes» (AU-95, AU-96, AU-97, AU-194, AU-17; AutomationPublish.tsx).
 */
import { type Automation, type Cell, DRAFT_MAX } from "@boni/automations";
import { newId } from "@boni/entities";
import { SYS } from "@boni/views";
import { ArrowLeft, MoreHorizontal, Play } from "lucide-react";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { askedTaken, askRefusedWords, type Proposal, withoutYes } from "../automations/asking.ts";
import { copyLoses } from "../automations/boni.ts";
import {
  automationsClient,
  isRefused,
  type Opened,
  type PublishView,
  TEST_GONE,
} from "../automations/client.ts";
import { wholeDraft } from "../automations/functions.ts";
import {
  amendLeft,
  keepLeft,
  leftOf,
  madeLeft,
  onLeaving,
  owedOf,
  withLeft,
} from "../automations/leftDrafts.ts";
import { loadFunctions, useLibrary } from "../automations/library.ts";
import { lostNames } from "../automations/lost.ts";
import { forgetNew, keepNew, newKept } from "../automations/newDraft.ts";
import { reached, triggerFor } from "../automations/panel.ts";
import {
  PUBLISH_STATES,
  PUBLISH_WORDS,
  type Published,
  publishWord,
  refusedWords,
} from "../automations/publishing.ts";
import { handTriggers, runRefusedWords } from "../automations/runWords.ts";
import {
  askTest,
  change,
  clashed,
  created,
  DRAFT_PAUSE_MS,
  draftOver,
  draftRetryMs,
  type EditorState,
  emptyEditor,
  goneElsewhere,
  leftEditor,
  openedEditor,
  overwriting,
  owedPlaces,
  placesKept,
  publishAsked,
  rebased,
  refreshed,
  sameDraft,
  saved,
  saveFailed,
  tested,
  testLost,
  unsaved,
} from "../automations/state.ts";
import { DO, localeOf, said, stepIn } from "../automations/words.ts";
import type { CellName } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { useAskBeforeLeaving } from "../core/leaving.ts";
import { type NotLoaded, outOfReach } from "../core/notLoaded.ts";
import { ownName } from "../core/ownNames.ts";
import { phoneLayout } from "../host.ts";
import type { T } from "../i18n.ts";
import {
  agentApi,
  errorText,
  loadRows,
  sessionHere,
  showAutomation,
  showAutomations,
  showMap,
  showToPublish,
  takeToPublish,
  toast,
  useStore,
} from "../store.ts";
import { type Writer, WriterContext } from "./AskButton.tsx";
import { AskReview, AskScreen } from "./AutomationAsk.tsx";
import { AutomationCanvas } from "./AutomationCanvas.tsx";
import { FunctionsScreen } from "./AutomationFunctions.tsx";
import { PublishScreen, RunScreen, SettingsScreen } from "./AutomationPublish.tsx";
import { RunsPane, touchError } from "./AutomationRuns.tsx";
import {
  BoniOwnContext,
  type CellAim,
  CellAimContext,
  KeptContext,
  PhoneContext,
  type Tester,
  TesterContext,
  trialOf,
  triggerFields,
} from "./AutomationTest.tsx";
import { VersionsPane } from "./AutomationVersions.tsx";
import { LoadFailed } from "./LoadFailed.tsx";
import { Part } from "./Part.tsx";
import { MenuRow, MenuSep, PopButton } from "./Popover.tsx";

const client = automationsClient(agentApi);
/** What each editor left on its way to the server, by automation: opening it again waits for it. */
const pending = new Map<string, Promise<void>>();
/** What an editor left with «Cambiada en otro sitio» unanswered, by automation: opening it again asks the same. */
const clashes = new Map<string, EditorState>();
/** The draft each automation was last left with unpublished, as the notice said it: the same one is said once. */
const saidLeft = new Map<string, Automation>();

/**
 * What runs (AU-95): the switch and the version's number and, to compare the draft with, its document. Unknown when
 * it cannot be read (offline, a server before F14d): the header then says nothing of it. `was`: what was read before; a
 * version never changes, so the one that still runs is not asked again.
 */
async function readPublished(id: string, was?: Published | null): Promise<Published | null> {
  try {
    const v = await client.versions(id);
    if (v.running === null) return { running: null, enabled: v.enabled, doc: null };
    if (was?.doc && was.running === v.running) return { ...was, enabled: v.enabled };
    const { automation, names } = await client.version(id, v.running);
    return { running: v.running, enabled: v.enabled, doc: automation, names };
  } catch {
    return null;
  }
}

/**
 * «Volver al de Boni» (AU-221): the newest of Boni's versions when the one that runs is not one of them and differs
 * from it, or null (Boni's runs, none of Boni's, or it cannot be read). Asked once when the editor opens one of Boni's
 * and after each publish.
 */
async function boniLastOf(id: string): Promise<number | null> {
  try {
    const v = await client.versions(id);
    const running = v.versions.find((x) => x.n === v.running);
    if (!running || running.by === "preset") return null;
    const last = v.versions.filter((x) => x.by === "preset").sort((a, b) => b.n - a.n)[0];
    if (!last) return null;
    // Brought back already (its document as a new version of the owner's): nothing to go back to.
    const [now, boni] = await Promise.all([
      client.version(id, running.n),
      client.version(id, last.n),
    ]);
    const bare = (a: Automation) => JSON.stringify({ ...a, version: 0 });
    return bare(now.automation) === bare(boni.automation) ? null : last.n;
  } catch {
    return null;
  }
}

/**
 * `id` null: «Nueva»'s empty canvas. `runs`: the tab «Ejecuciones» (AU-99), on one run; its `start`, new each time,
 * runs the published version there once it is known («Ejecutar» in the list's row, AU-97). `cell`, new each time: the
 * step it opens on that cell («Abrir» of a suggestion or a pause, AU-209).
 */
export function AutomationPage({
  id,
  runs,
  cell,
}: {
  id: string | null;
  runs?: { run?: string; start?: number };
  cell?: CellName;
}) {
  const t = useStore((s) => s.t);
  const locale = localeOf(useStore((s) => s.settings.language) === "en" ? "en" : "es");
  const user = useStore((s) => s.settings.user);
  /** What a reload left on the canvas of «Nueva» before the server had it, with the word it goes with. */
  const [left] = useState(() => (id === null ? (newKept(user) ?? leftOf(user, null)) : null));
  const word = useRef(left?.once ?? newId("e"));
  /** «Nueva» is what the window shows: another automation may be opened over it before the server has made this one. */
  const onCanvas = useRef(id === null);
  /** Whose editor this is, and whether that account is still in: what it owes is never sent as another's (A-61). */
  const [owner] = useState(user);
  const [stillIn] = useState(sessionHere);
  const [state, setState] = useState<EditorState | null>(() => {
    if (id !== null) return null;
    const name = t("auto.newName");
    return left ? leftEditor(name, left) : emptyEditor(name);
  });
  const [error, setError] = useState<string | NotLoaded | null>(null);
  /** Asked again after it could not be read: another opening of the same one. */
  const [attempt, setAttempt] = useState(0);
  /** The version that runs and the switch (AU-95, AU-194): asked when it opens, and kept after each publish. */
  const [published, setPublished] = useState<Published | null>(null);
  /** His saved functions (AU-147), asked once there is an automation: what a draft would be published with. */
  const library = useLibrary();
  const made = !!state?.id;
  useEffect(() => {
    // An empty canvas asks the server for none of this (AU-61).
    if (made) void loadFunctions();
  }, [made]);
  const [functions, setFunctions] = useState(false);
  const publishedRef = useRef(published);
  publishedRef.current = published;
  /**
   * «Publicar» open: what the server showed and the draft it was asked for or, with `version`, the document of the
   * version «Volver a esta» goes back to (AU-98).
   */
  const [publishing, setPublishing] = useState<{
    view: PublishView;
    draft: Automation;
    version?: number;
  } | null>(null);
  /** «⋯ → Versiones» open over the canvas (AU-98); `shown` is new after each publish, for its list to be asked again. */
  const [versions, setVersions] = useState<{ shown: number } | null>(null);
  const [running, setRunning] = useState(false);
  /**
   * Whether it is one of Boni's own (AU-221); `boniLast`, the newest of Boni's versions when the one that runs is not one
   * («Volver al de Boni»).
   */
  const [origin, setOrigin] = useState<{
    boni: boolean;
    boniLast: number | null;
  }>({ boni: false, boniLast: null });
  /** «Ejecutar»'s box open (AU-97). */
  const [asking, setAsking] = useState(false);
  /** «Pedir a Boni» open (AU-141): his words, whether Boni prepares it, and why there was no proposal. */
  const [ask, setAsk] = useState<{ text: string; busy: boolean; said: string | null } | null>(null);
  /** What Boni proposes, until he takes it or not; it is in no draft and on no server (D-112). */
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const latest = useRef(state);
  /** Every change goes through here: the ref first, so what is sent is always the latest. */
  const apply = useCallback((f: (s: EditorState) => EditorState) => {
    if (!latest.current) return;
    latest.current = f(latest.current);
    setState(latest.current);
  }, []);

  const pause = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flight = useRef<Promise<void>>(Promise.resolve());
  const failures = useRef(0);
  /** The drafts sent whose answer never arrived: the server may have one of them, which is no other tab's. */
  const unanswered = useRef<Automation[]>([]);
  const libraryRef = useRef(library);
  libraryRef.current = library;
  /**
   * Left with the clash unanswered: kept for when it is opened again, and said, since its editor no longer shows it.
   * Left with changes over the version that runs (AU-95): said once, with «Publicar» there.
   */
  const leave = useCallback(() => {
    const s = latest.current;
    if (!stillIn()) return;
    if (!s?.id) return;
    const at = s.id;
    if (s.save !== "clash") {
      if (s.save === "gone") return;
      const word = publishWord(s.draft, publishedRef.current, libraryRef.current);
      // Put back as it runs: the same changes made again are told again.
      if (word === "running") saidLeft.delete(at);
      if (word !== "changes") return;
      const was = saidLeft.get(at);
      if (was && sameDraft(was, s.draft)) return;
      saidLeft.set(at, s.draft);
      return toast(t("auto.pub.left", { name: s.draft.name }), {
        label: t(DO.publish),
        boniAction: "automations.publish",
        run: () => showToPublish(at),
      });
    }
    clashes.set(at, s);
    toast(t("auto.save.clashLeft", { name: s.draft.name }), {
      label: t(DO.open),
      boniAction: "automations.read",
      run: () => showAutomation(at),
    });
  }, [t, stillIn]);
  const leaving = useRef(leave);
  leaving.current = leave;
  /** The editor is off the screen: a save it still had on its way may be refused then. */
  const away = useRef(false);
  // Changed elsewhere too, and not decided: what is here is on no server. A browser asks before a reload takes it.
  useAskBeforeLeaving(state?.save === "clash" || state?.save === "gone");
  /** What the server does not have, or null: kept on the device for its account if that leaves (leftDrafts.ts). */
  const [me] = useState(() => newId("e"));
  const owes = useCallback(
    () => owedOf(latest.current, word.current, unanswered.current, me),
    [me],
  );
  /** What became, once his account is out, of what this editor left for it. */
  const setAside = useCallback(
    () => amendLeft(owner, latest.current?.id ?? null, word.current, me, owes()),
    [owner, me, owes],
  );
  /** Off the list of those that keep what they owe as his account leaves. */
  const settled = useRef(() => {});
  const keep = useCallback((): Promise<void> => {
    if (pause.current) clearTimeout(pause.current);
    pause.current = null;
    flight.current = flight.current.then(async () => {
      let renewed = false;
      for (;;) {
        const s = latest.current;
        // His account is out: what the server does not have waits on the device for it.
        if (!stillIn()) return setAside();
        // A draft of another tab or device that this one has not seen: nothing goes over it until he says so.
        if (!s || s.save === "clash") return;
        if (!s.owed.draft) {
          // The boxes, once the server has the steps they belong to (AU-05): never one request per pixel, since a
          // drag is one change when the box is dropped.
          const boxes = s.id ? owedPlaces(s) : [];
          if (!s.id || boxes.length === 0) return;
          try {
            await client.place(s.id, boxes);
            apply((cur) => placesKept(cur, boxes));
            failures.current = 0;
          } catch (e) {
            if (!stillIn()) continue;
            if (e instanceof ApiError && e.status === 404) {
              apply(goneElsewhere);
              return;
            }
            if (e instanceof ApiError && e.status >= 400 && e.status < 500) {
              // Refused: these boxes stay where they are on the screen and are owed no more.
              apply((cur) => ({ ...cur, owed: { ...cur.owed, places: [] } }));
              return;
            }
            apply(saveFailed);
            pause.current = setTimeout(() => void keep(), draftRetryMs(failures.current++));
            return;
          }
          continue;
        }
        const sent = s.draft;
        try {
          if (s.id === null) {
            // The first step makes it (AU-61); what changed while it was on its way is owed after, and so are
            // the boxes, which the server had nowhere to keep before.
            const made = await client.create(sent, undefined, word.current);
            forgetNew(word.current);
            if (stillIn()) keepLeft(owner, null, word.current, null);
            else madeLeft(owner, word.current, me, made.id);
            latest.current = created(latest.current as EditorState, made, sent, unanswered.current);
            unanswered.current = [];
            setState(latest.current);
            if (away.current) leaving.current();
            // The address of an automation that exists: Back and a reload find it. Left meanwhile, he stays where he is.
            else if (onCanvas.current) showAutomation(made.id);
          } else {
            const answer = await client.save(s.id, sent, s.rev);
            unanswered.current = [];
            apply((cur) => saved(cur, answer, sent));
          }
          failures.current = 0;
        } catch (raw) {
          let e = raw;
          if (!stillIn()) {
            if (!(e instanceof ApiError && e.status < 500)) unanswered.current.push(sent);
            continue;
          }
          if (!s.id && !renewed && e instanceof ApiError && e.status === 404) {
            // Made by an earlier sending and deleted since: left, that is the end of it; on the screen, it is another.
            renewed = true;
            keepLeft(owner, null, word.current, null);
            word.current = newId("e");
            unanswered.current = [];
            if (away.current || !onCanvas.current) return;
            continue;
          }
          if (s.id && e instanceof ApiError && e.status === 409 && e.code === "stale") {
            try {
              const now = await client.open(s.id);
              if ([sent, ...unanswered.current].some((d) => sameDraft(d, now.automation))) {
                apply((cur) => rebased(cur, now.rev));
                continue;
              }
              apply((cur) => clashed(cur, now.rev));
              if (away.current) leaving.current();
              return;
            } catch (lost) {
              // Not known what the server has: tried again like any save that did not arrive.
              e = lost;
            }
          } else if (
            !(e instanceof ApiError && e.status < 500) &&
            !unanswered.current.includes(sent)
          )
            unanswered.current.push(sent);
          // What he changed stays on the screen; it is sent again in a moment, longer each time. Refused (a
          // shared device, an automation deleted elsewhere, a draft the server will not take), only with his next change.
          apply(s.id && e instanceof ApiError && e.status === 404 ? goneElsewhere : saveFailed);
          if (e instanceof ApiError && e.status >= 400 && e.status < 500) {
            // Closed, nobody will change it any more.
            if (away.current) settled.current();
            return;
          }
          pause.current = setTimeout(() => void keep(), draftRetryMs(failures.current++));
          return;
        }
      }
    });
    const mine = flight.current;
    void mine.then(() => away.current && !owes() && settled.current());
    const at = latest.current?.id;
    if (at) {
      pending.set(at, mine);
      void mine.then(() => {
        if (pending.get(at) === mine) pending.delete(at);
      });
    }
    return mine;
  }, [apply, owner, setAside, stillIn, owes, me]);

  // Opened: what the server has, once what was owed of the one shown before and what an earlier editor left of
  // this one have arrived.
  useEffect(() => {
    if (id === null || latest.current?.id === id) return;
    let gone = false;
    // Out of reach stays said, with its «Reintentar», until something is read.
    setError((was) => (typeof was === "string" ? null : was));
    void keep()
      .then(() => {
        if (gone) return;
        leaving.current();
        latest.current = null;
        setState(null);
        return pending.get(id);
      })
      .then(() => (gone ? null : client.open(id)))
      .then(
        (o) => {
          if (gone || !o) return;
          setError(null);
          const left = clashes.get(id);
          clashes.delete(id);
          const owed = leftOf(owner, id);
          keepLeft(owner, id, "", null);
          latest.current = left
            ? { ...left, testing: null, theirs: o.rev }
            : owed
              ? withLeft(o, owed)
              : openedEditor(o);
          unanswered.current = [];
          setState(latest.current);
          setPublished(null);
          setOrigin({ boni: o.boni, boniLast: null });
          void readPublished(o.id).then((p) => !gone && setPublished(p));
          if (o.boni) void boniLastOf(o.id).then((n) => !gone && setBoniLast(n));
        },
        (e) => {
          const lost = e instanceof ApiError && e.status === 404;
          // Not opened now, «Publicar» is not asked by itself when it is another time.
          takeToPublish(id);
          // Deleted elsewhere since: what was left of it has nowhere to go.
          if (lost && stillIn()) keepLeft(owner, id, "", null);
          if (!gone) setError(lost ? t("flows.gone") : (outOfReach(e) ?? errorText(t, e)));
        },
      );
    return () => {
      gone = true;
    };
  }, [id, t, keep, attempt, owner, stillIn]);

  // «Abrir» of a suggestion or a pause (AU-209): its step open once the draft is here, and the step's view goes to the
  // cell. The draft may have lost it since the version that runs: the automation then stays on its canvas, and says it.
  const aim = useMemo<CellAim | null>(() => (cell ? { cell, reached: false } : null), [cell]);
  const here = id !== null && state?.id === id;
  useEffect(() => {
    if (!aim || !here || aim.reached) return;
    const { step } = aim.cell;
    if (!latest.current?.draft.steps.some((x) => x.id === step)) {
      aim.reached = true;
      return toast(t("auto.cell.gone"));
    }
    setPublishing(null);
    setVersions(null);
    setAsking(false);
    apply((s) => ({ ...s, ajustes: null, selected: [step], arrow: null, open: step }));
  }, [aim, here, apply, t]);

  // A moment after each change.
  const draft = state?.draft;
  const owed = state?.owed.draft ?? false;
  const boxes = state?.owed.places.length ? state.places : null;
  useEffect(() => {
    if (!owed && !boxes) return;
    if (pause.current) clearTimeout(pause.current);
    pause.current = setTimeout(() => void keep(), DRAFT_PAUSE_MS);
  }, [draft, owed, boxes, keep]);
  // Until the server has made it, a reload comes back to it.
  const places = state?.places;
  const asked = state?.asked ?? false;
  const unmade = id === null && state?.id === null && owed;
  useEffect(() => {
    if (unmade && draft && places) keepNew(user, { once: word.current, draft, places, asked });
  }, [unmade, draft, places, asked, user]);
  // Left for another screen or another automation, it is no longer what a reload comes back to: its save goes on by
  // itself.
  useEffect(() => {
    if (id !== null) return;
    onCanvas.current = true;
    return () => {
      onCanvas.current = false;
      forgetNew(word.current);
    };
  }, [id]);
  // Leaving the editor, or the window hidden (closing the app): what is owed is sent now.
  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState === "hidden") void keep();
    };
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", hidden);
    away.current = false;
    settled.current();
    settled.current = onLeaving(() => {
      const left = owes();
      const s = latest.current;
      // Closed with the clash unanswered, and opened again since: what he did with it then is what counts.
      if (away.current && s?.id && s.save === "clash" && clashes.get(s.id) !== s) return;
      if (left) keepLeft(owner, latest.current?.id ?? null, word.current, left);
    });
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", hidden);
      away.current = true;
      leaving.current();
      // The list may be on the screen before this arrives: read again, it says «Con cambios», and the name it has now.
      const owing = latest.current?.owed.draft;
      void keep().then(() => {
        if (owing && stillIn() && useStore.getState().rows[SYS.automations.id])
          void loadRows(SYS.automations.id);
      });
    };
  }, [keep, owner, owes, stillIn]);

  /** The server's current version over what is shown (`refreshed`), and what runs. */
  const arrived = useCallback(
    (now: Opened) => {
      unanswered.current = [];
      apply((cur) => refreshed(cur, now));
      void readPublished(now.id, publishedRef.current).then(
        (p) => p && latest.current?.id === now.id && setPublished(p),
      );
    },
    [apply],
  );
  /**
   * The server's version shown; false when it is not. «Recargar» discards this one's edits; without `discard`, a change
   * made while it was asked stays, and its save finds out.
   */
  const reload = async (discard: boolean): Promise<boolean> => {
    const at = latest.current?.id;
    if (!at) return false;
    try {
      const now = await client.open(at);
      const cur = latest.current;
      if (cur?.id !== at || (!discard && unsaved(cur))) return false;
      arrived(now);
      return true;
    } catch (e) {
      toast(errorText(t, e));
      return false;
    }
  };
  /** The same look, asked from elsewhere; false when it could not start now. */
  const lookAgain = useRef((): boolean => false);
  // Looked at again with nothing unsaved: the current version, since another tab or device may have changed it. A
  // change made while it is asked stays, and its save finds out.
  useEffect(() => {
    let asking = false;
    const ready = () => {
      const s = latest.current;
      return document.visibilityState === "hidden" || asking || !s?.id || s.testing || unsaved(s)
        ? null
        : s;
    };
    const look = async () => {
      const s = ready();
      if (!s?.id) return;
      asking = true;
      try {
        const now = await client.open(s.id);
        const cur = latest.current;
        if (
          cur?.id === s.id &&
          cur.rev === s.rev &&
          cur.draft === s.draft &&
          cur.places === s.places &&
          !cur.testing &&
          !unsaved(cur)
        )
          arrived(now);
      } catch {
        // Offline or gone: what is shown stays, and the next save says it.
      } finally {
        asking = false;
      }
    };
    lookAgain.current = () => {
      if (!ready()) return false;
      void look();
      return true;
    };
    const seen = () => {
      if (document.visibilityState !== "hidden") void loadFunctions();
      void look();
    };
    document.addEventListener("visibilitychange", seen);
    window.addEventListener("focus", seen);
    return () => {
      document.removeEventListener("visibilitychange", seen);
      window.removeEventListener("focus", seen);
    };
  }, [arrived]);
  // Opened again while it is here, as by a proposal accepted in the Bandeja over it: its draft is another since. With
  // a test under way or something to save, once that is over.
  const view = useStore((s) => s.view);
  const opened = useRef(view);
  useEffect(() => {
    const was = opened.current;
    if (was === view) return;
    const again =
      view.kind === "flows" && !view.runs && was.kind === "flows" && was.automation === id;
    if (!again || state?.id !== id || lookAgain.current()) opened.current = view;
  }, [view, id, state]);
  /** Why what he asks cannot go on: his draft is not on the server. */
  const notSavedWords = useCallback(() => {
    const s = latest.current;
    const over = s?.save === "failed" ? draftOver(s.draft) : 0;
    return over
      ? tooLarge(t, over)
      : t(s?.save === "clash" || s?.save === "gone" ? SAVE_WORDS[s.save] : "auto.save.failed");
  }, [t]);
  const notSaved = useCallback(() => toast(notSavedWords()), [notSavedWords]);

  /**
   * Whether the test just asked is still the one this editor waits for (task 347): not once he opened another
   * automation, or this one again. What comes for one he left is not painted nor said.
   */
  const waitingFor = useCallback(() => {
    const mine = latest.current?.testing;
    return () => !away.current && Boolean(mine) && latest.current?.testing === mine;
  }, []);

  /**
   * «Probar» and «Probar paso» (AU-64, AU-90, AU-91): what the draft owes goes first, since the server tests the
   * draft it has; a draft that could not be sent is not tested. One test at a time.
   */
  const tester = useMemo<Tester>(
    () => ({
      run: (step, trigger, fields) => {
        const s = latest.current;
        if (!s || s.testing) return;
        // No trigger reaches it: said, wherever «Probar paso» was pressed, since the server has nothing to run.
        if (step && !trigger && !reached(s.draft, step))
          return toast(t("auto.problem.step.unreachable"));
        const from = trigger ?? triggerFor(s.draft, step);
        if (!from) return;
        apply((cur) => askTest(cur, step));
        const still = waitingFor();
        void (async () => {
          await keep();
          if (!still()) return;
          const cur = latest.current;
          if (!cur?.id || cur.owed.draft) {
            apply(testLost);
            notSaved();
            return;
          }
          const request = {
            trigger: from,
            fields: fields ?? trialOf(cur, from),
            ...(step ? { step } : {}),
          };
          try {
            const answer = await client.test(cur.id, request, still);
            if (answer) apply((x) => tested(x, answer, Date.now(), request));
          } catch (e) {
            if (!still()) return;
            apply(testLost);
            const forgotten = e instanceof ApiError && e.code === TEST_GONE;
            toast(forgotten ? t("auto.ask.expired") : errorText(t, e));
          }
        })();
      },
      answer: (answers) => {
        const s = latest.current;
        if (!s?.id || s.testing) return;
        const id = s.id;
        apply((cur) => askTest(cur, null));
        const still = waitingFor();
        void (async () => {
          // The test that waits keeps its trigger and fields (the server's): only the answers go.
          const request = { trigger: "", fields: {}, answers };
          try {
            const answer = await client.test(id, request, still);
            if (answer) apply((x) => tested(x, answer, Date.now()));
          } catch (e) {
            if (!still()) return;
            apply(testLost);
            // Nothing waits any more (another test since, a restart): «Prueba caducada», and «Probar» asks again.
            toast(
              e instanceof ApiError && e.status === 404 ? t("auto.ask.expired") : errorText(t, e),
            );
          }
        })();
      },
      rows: (at) => (offset) => {
        const id = latest.current?.id;
        return id ? client.rows(id, { ...at, offset }) : Promise.resolve({ rows: [], total: 0 });
      },
      sample: (step) => {
        const id = latest.current?.id;
        // With no test yet the server has nothing to give: the preview says nothing (AU-20).
        return id ? client.sample(id, step).catch(() => null) : Promise.resolve(null);
      },
      // Offline or refused, the line keeps what it said: nothing is toasted for a line that is asked on each pause.
      preview: (at) => {
        const id = latest.current?.id;
        return id ? client.preview(id, at).catch(() => null) : Promise.resolve(null);
      },
      // «Fijar» (AU-93): what the server keeps of the draft's pins is what the cards say.
      pin: (step, on) => {
        const id = latest.current?.id;
        if (!id) return;
        void (on ? client.pin(id, step) : client.unpin(id, step)).then(
          (r) => {
            if (isRefused(r)) return toast(runRefusedWords(t, r));
            apply((s) => ({ ...s, pins: r.pins }));
          },
          (e) => toast(touchError(t, e)),
        );
      },
    }),
    [apply, keep, notSaved, waitingFor, t],
  );

  /** «Duplicar» (AU-62): the copy, named «<nombre> (copia)», opened once what is owed has arrived. */
  const duplicate = async () => {
    const s = latest.current;
    if (!s?.id) return;
    await keep();
    // The copy takes this one's place on the screen: what the server lacks would be lost with it.
    if (latest.current?.owed.draft) return notSaved();
    try {
      const copy = await client.duplicate(s.id, t("auto.copyName", { name: s.draft.name }));
      latest.current = openedEditor(copy);
      setState(latest.current);
      // Its own, never the original's: a copy is his, off and never published, and opening it reads nothing again.
      setPublished(null);
      setOrigin({ boni: copy.boni, boniLast: null });
      void readPublished(copy.id).then((p) => latest.current?.id === copy.id && setPublished(p));
      showAutomation(copy.id);
      const loses = copyLoses(t, copy.automation);
      if (loses) toast(loses);
    } catch (e) {
      toast(errorText(t, e));
    }
  };
  /** «Eliminar» (AU-62): without asking; its notice brings it back. */
  const remove = async () => {
    const s = latest.current;
    if (!s?.id) return;
    const { id: gone, draft: d } = s;
    await keep();
    try {
      await client.remove(gone);
    } catch (e) {
      toast(errorText(t, e));
      return;
    }
    latest.current = null;
    showAutomations();
    void loadRows(SYS.automations.id);
    toast(t("auto.removed", { name: d.name }), {
      label: t(DO.undo),
      boniAction: "automations.restore",
      run: () =>
        void client
          .restore(gone)
          .then(() => loadRows(SYS.automations.id))
          .catch((e) => toast(errorText(t, e))),
    });
  };
  /** «Restaurar», when it was deleted in another tab or device: back as it was, off, and what is owed goes to it. */
  const restore = async () => {
    const s = latest.current;
    if (!s?.id) return;
    try {
      await client.restore(s.id);
    } catch (e) {
      toast(touchError(t, e));
      return;
    }
    toast(t("auto.del.recovered", { name: s.draft.name }));
    void loadRows(SYS.automations.id);
    void readPublished(s.id, publishedRef.current).then(
      (p) => p && latest.current?.id === s.id && setPublished(p),
    );
    // With nothing owed (only a box had moved) there is no save to say it is well again.
    apply((cur) => ({ ...cur, save: "saving" }));
    await keep();
    apply((cur) => (cur.save === "saving" && !cur.owed.draft ? { ...cur, save: "saved" } : cur));
  };
  /**
   * «Publicar» (AU-96): what is owed goes first, since the server publishes the draft it has; then the screen with
   * what the server says of it, and every required parameter left empty is marked (AU-83).
   */
  /** `asked`: by a notice, which may come before the draft it speaks of: that one is loaded and shown. */
  const openPublish = async (asked = false): Promise<void> => {
    const s = latest.current;
    if (!s?.id) return;
    await keep();
    const cur = latest.current;
    if (!cur?.id || cur.owed.draft) return notSaved();
    try {
      const view = await client.publishView(cur.id);
      // The server's draft is one this screen has not shown (another tab or device): it is loaded, not published.
      if (view.rev !== cur.rev) {
        if (!(await reload(false))) return;
        return asked ? openPublish() : toast(refusedWords(t, "stale"));
      }
      apply((x) => publishAsked(x, view.blocks));
      setPublishing({ view, draft: cur.draft });
    } catch (e) {
      toast(touchError(t, e));
    }
  };
  // «Publicar» of a notice (on leaving, or on opening a proposal): that screen, once the draft is here.
  useEffect(() => {
    if (state?.id && takeToPublish(state.id)) void openPublish(true);
  });
  /** The asking an answer is of: closed, asked again or another automation, what arrives of another is left. */
  const askRound = useRef(0);
  /** Sends the draft and gives what is asked over: it and its `rev`; or, when it is not on the server, why, in words. */
  const keptRev = useCallback(async (): Promise<
    { id: string; rev: number; base: Automation } | { said: string }
  > => {
    await keep();
    const s = latest.current;
    return s?.id && !s.owed.draft
      ? { id: s.id, rev: s.rev, base: s.draft }
      : { said: notSavedWords() };
  }, [keep, notSavedWords]);
  /**
   * «Pedir a Boni» (AU-141): what is owed goes first, since Boni reads the draft the server has; what comes back is
   * shown over it and changes nothing.
   */
  const askChange = async (text: string) => {
    const mine = ++askRound.current;
    const say = (said: string) => {
      if (mine === askRound.current) setAsk({ text, busy: false, said });
    };
    setAsk({ text, busy: true, said: null });
    const at = await keptRev();
    if ("said" in at) return say(at.said);
    const { base } = at;
    try {
      const r = await client.askChange(at.id, { rev: at.rev, text });
      if (mine !== askRound.current) return;
      if (isRefused(r)) {
        if (r.refused === "stale") void reload(false);
        return say(askRefusedWords(t, r, locale));
      }
      setAsk(null);
      setVersions(null);
      setProposal({ id: at.id, text, base, proposed: r.automation, outside: r.outside });
    } catch (e) {
      say(touchError(t, e));
    }
  };
  /** «Descartar», and Esc: the proposal goes, with a way back while its notice shows. */
  const dropProposal = () => {
    const was = proposal;
    setProposal(null);
    if (!was) return;
    toast(t("auto.asked.dropped"), {
      label: t(DO.undo),
      boniAction: "automations.read",
      run: () => {
        if (latest.current?.id === was.id) setProposal(was);
      },
    });
  };
  /** «Escribir con IA» (AU-39): the code comes back as text; `use` writes it with the step's own control. */
  const writer = useMemo<Omit<Writer, "draft">>(
    () => ({
      ask: () => setAsk({ text: "", busy: false, said: null }),
      write: async (step, param, text) => {
        const at = await keptRev();
        if ("said" in at) return at;
        try {
          const r = await client.askCode(at.id, {
            rev: at.rev,
            text,
            step,
            ...(param === undefined ? {} : { param }),
          });
          if (!isRefused(r)) return { source: r.source, base: at.base };
          if (r.refused === "stale") void reload(false);
          return { said: askRefusedWords(t, r, locale) };
        } catch (e) {
          return { said: touchError(t, e) };
        }
      },
      use: (step, put) => {
        const before = latest.current?.draft;
        if (!before) return;
        // One step of «Deshacer» of its own, never joined to the typing before it nor to the one after.
        apply((s) => ({ ...s, typing: null }));
        put();
        let lowered = false;
        apply((s) => {
          const r = withoutYes(s, before);
          lowered = r.lowered;
          return { ...r.state, typing: null };
        });
        const s = latest.current;
        if (lowered && s) toast(t("auto.asked.lowered", { name: stepIn(t, s.draft, step) }));
      },
    }),
    [apply, keptRev, t, locale],
  );
  /**
   * «Volver a esta» (AU-98): «Publicar» with that version's document instead of the draft: what changes against the
   * one that runs, what stops it with today's collections and what it will be able to do, as the server says.
   */
  const openRestore = async (n: number, doc: Automation) => {
    const s = latest.current;
    if (!s?.id) return;
    try {
      const view = await client.publishView(s.id, n);
      setPublishing({ view, draft: doc, version: n });
    } catch (e) {
      toast(touchError(t, e));
    }
  };
  /**
   * «Publicar versión N»: the draft the screen showed, by its `rev`, or the old version «Volver a esta» showed (a new
   * version with its document; the draft is not touched and says «Con cambios»); then its notice with
   * «Ejecutar» (AU-97).
   */
  const publish = async () => {
    const s = latest.current;
    if (!s?.id || !publishing) return;
    const { view, draft: sent, version } = publishing;
    setRunning(true);
    try {
      const { rev, functions } = view;
      const r = await client.publish(
        s.id,
        version !== undefined ? { version } : { rev, ...(functions ? { functions } : {}) },
      );
      if (isRefused(r)) {
        toast(refusedWords(t, r.refused, r.names));
        // A saved function is another since (AU-147): the screen again, with what it changes, for him to look at.
        if (r.refused === "function-changed") {
          setPublishing(null);
          void loadFunctions();
          void openPublish();
        }
        // Another device changed the draft, or the server found what stops it: the screen is asked again.
        if (r.refused === "stale" || r.refused === "blocked") {
          setPublishing(null);
          if (version !== undefined) void openRestore(version, sent);
          else if (r.refused === "blocked" || (await reload(false))) void openPublish();
        }
        return;
      }
      setPublishing(null);
      setPublished({ running: r.version, enabled: r.enabled, doc: wholeDraft(sent, library) });
      // The names the new version kept (AU-192), which the draft's code is checked against from now on, and the
      // functions it took (AU-147).
      const at = s.id;
      void client.version(at, r.version).then(
        (v) =>
          setPublished((p) =>
            p && p.running === r.version && latest.current?.id === at
              ? { ...p, doc: v.automation, names: v.names }
              : p,
          ),
        () => undefined,
      );
      if (version !== undefined) setVersions((v) => (v ? { shown: v.shown + 1 } : v));
      if (origin.boni) void boniLastOf(at).then((n) => latest.current?.id === at && setBoniLast(n));
      void loadRows(SYS.automations.id);
      toast(t("auto.pub.done", { n: r.version }), {
        label: t(DO.run),
        boniAction: "automations.run",
        run: () => void startRun(),
      });
    } catch (e) {
      toast(touchError(t, e));
    } finally {
      setRunning(false);
    }
  };
  const setBoniLast = (n: number | null) => setOrigin((o) => ({ ...o, boniLast: n }));
  /** «Volver al de Boni» (AU-221): «Volver a esta» on Boni's newest version, with its screen. */
  const toBoni = async () => {
    const s = latest.current;
    if (!s?.id || origin.boniLast === null) return;
    try {
      const v = await client.version(s.id, origin.boniLast);
      await openRestore(origin.boniLast, v.automation);
    } catch (e) {
      toast(touchError(t, e));
    }
  };
  /** The switch (AU-194): on or off, nothing runs on turning it on. */
  const toggle = async (on: boolean, undoing = false) => {
    const s = latest.current;
    if (!s?.id || !published) return;
    try {
      const r = await client.setEnabled(s.id, on);
      if (isRefused(r)) return toast(refusedWords(t, r.refused));
      setPublished((p) => (p ? { ...p, enabled: r.enabled } : p));
      void loadRows(SYS.automations.id);
      // On the phone one tap is all it takes (decision 15): it says it, with the way back (task 222).
      if (phone && !undoing)
        toast(t(r.enabled ? "flows.enabled" : "flows.disabled"), {
          label: t("toast.undo"),
          boniAction: "automations.enable",
          run: () => void toggle(!on, true),
        });
    } catch (e) {
      toast(touchError(t, e));
    }
  };
  /** The version's document and whether «Ejecutar» runs at once: one trigger asking no field, no unpublished change. */
  const atOnce = (doc: Automation): string | null => {
    const triggers = handTriggers(doc);
    const only = triggers.length === 1 ? triggers[0] : undefined;
    const draft = latest.current?.draft;
    const changes = !!draft && publishWord(draft, published, library) === "changes";
    return only && !changes && !triggerFields(doc, only.id).length ? only.id : null;
  };
  /**
   * «Ejecutar» (AU-97): the published version, never the draft. Off, it says so with «Encender»; with fields, several
   * triggers or unpublished changes, its box asks first.
   */
  const startRun = async () => {
    const p = publishedRef.current;
    // Until the version's document arrives (a moment after opening) its trigger is not known.
    if (!p || p.running === null || !p.doc) return;
    if (!handTriggers(p.doc).length) return toast(t("auto.run.byBoni"));
    if (!p.enabled) {
      toast(t("auto.run.off"), {
        label: t(DO.turnOn),
        boniAction: "automations.enable",
        run: () => void toggle(true),
      });
      return;
    }
    const trigger = atOnce(p.doc);
    if (trigger) return run(trigger, {});
    setAsking(true);
  };
  const run = async (trigger: string, fields: Record<string, Cell>) => {
    const s = latest.current;
    if (!s?.id) return;
    setRunning(true);
    try {
      const r = await client.run(s.id, { trigger, fields });
      if (isRefused(r)) {
        if (r.refused === "off")
          toast(t("auto.run.off"), {
            label: t(DO.turnOn),
            boniAction: "automations.enable",
            run: () => void toggle(true),
          });
        else if (r.refused === "invalid" && r.problems?.length)
          toast(
            said(
              t,
              "problem",
              r.problems[0] as never,
              locale,
              lostNames(useStore.getState().dataTypes),
            ),
          );
        else if (r.refused === "invalid") toast(t("auto.run.byBoni"));
        else toast(refusedWords(t, r.refused));
        return;
      }
      setAsking(false);
      // To «Ejecuciones», where the run is seen advancing (AU-99).
      showAutomation(s.id, { run: r.run.id });
    } catch (e) {
      toast(touchError(t, e));
    } finally {
      setRunning(false);
    }
  };
  // «Ejecutar» of the list's row: once, when what runs is known.
  const started = useRef<number | undefined>(undefined);
  const start = runs?.start;
  const known = !!published?.doc;
  useEffect(() => {
    if (!start || !known || started.current === start) return;
    started.current = start;
    void startRun();
  });
  const tab = runs && state?.id ? "runs" : "editor";
  // On the phone it is looked at and tested, never changed (AU-74); another layout mounts another app.
  const phone = phoneLayout();
  const draftNow = state?.draft;
  const writing = useMemo<Writer | null>(
    () => (draftNow && !phone && !origin.boni ? { ...writer, draft: draftNow } : null),
    [writer, draftNow, phone, origin.boni],
  );
  // «Versiones» is of the editor's tab and of this automation: another tab or another automation leaves it.
  useEffect(() => {
    if (tab === "runs") setVersions(null);
  }, [tab]);
  useEffect(() => {
    setVersions(null);
    // Another automation: what was asked of this one, and what it proposed, are not of that.
    askRound.current++;
    setAsk(null);
    setProposal(null);
  }, [id]);
  return (
    <div className="content page-doc full auto-page" data-boni-action="automations.read">
      <div className="doc">
        <Part on={state}>
          <Header
            state={state}
            phone={phone}
            published={published}
            onName={(name) => apply((s) => change(s, { draft: { ...s.draft, name } }))}
            onRetry={() => void keep()}
            onRestore={() => void restore()}
            onReload={() => void reload(true)}
            onOverwrite={() => {
              apply(overwriting);
              void keep();
            }}
            onDuplicate={() => void duplicate()}
            onRemove={() => void remove()}
            onPublish={() => void openPublish()}
            onToggle={(on) => void toggle(on)}
            onRun={() => void startRun()}
            onSettings={() => apply((s) => ({ ...s, ajustes: { limit: null } }))}
            onVersions={() => {
              // They are of the editor's tab: asked from «Ejecuciones», that one opens with them (task 311).
              if (tab === "runs" && id) showAutomation(id);
              setProposal(null);
              setVersions((v) => v ?? { shown: 0 });
            }}
            onFunctions={() => setFunctions(true)}
            boni={origin.boni}
            onToBoni={origin.boniLast !== null ? () => void toBoni() : null}
            tab={id ? tab : null}
          />
        </Part>
        <BoniOwnContext.Provider value={origin.boni}>
          {error && typeof error !== "string" ? (
            <LoadFailed failed={error} again={() => setAttempt((n) => n + 1)} />
          ) : error ? (
            <p className="form-error">{error}</p>
          ) : !state ? (
            <div className="page-loading" role="status" aria-busy="true" />
          ) : tab === "runs" && state.id ? (
            <Part>
              <RunsPane
                id={state.id}
                run={runs?.run}
                places={state.places}
                names={(step) => stepIn(t, state.draft, step)}
                onEditor={(f) => {
                  apply(f);
                  showAutomation(state.id);
                }}
              />
            </Part>
          ) : proposal && state.id === proposal.id && !phone ? (
            <Part on={proposal}>
              <AskReview
                proposal={proposal}
                draft={state.draft}
                places={state.places}
                onTake={(accepted) => {
                  apply((s) => askedTaken(s, proposal, accepted));
                  setProposal(null);
                }}
                onDrop={dropProposal}
                onAgain={() => {
                  setProposal(null);
                  setAsk({ text: proposal.text, busy: false, said: null });
                }}
              />
            </Part>
          ) : versions && state.id && !phone ? (
            <Part>
              <VersionsPane
                key={versions.shown}
                id={state.id}
                places={state.places}
                onBack={() => setVersions(null)}
                onRestore={(n, doc) => void openRestore(n, doc)}
              />
            </Part>
          ) : (
            <section
              className="auto-canvas"
              aria-label={origin.boni ? ownName(t, state.draft.name, "auto") : state.draft.name}
            >
              <PhoneContext.Provider value={phone}>
                <TesterContext.Provider value={tester}>
                  <KeptContext.Provider value={published?.names ?? null}>
                    <CellAimContext.Provider value={aim}>
                      <WriterContext.Provider value={writing}>
                        <Part>
                          <AutomationCanvas state={state} apply={apply} />
                        </Part>
                      </WriterContext.Provider>
                    </CellAimContext.Provider>
                  </KeptContext.Provider>
                </TesterContext.Provider>
              </PhoneContext.Provider>
            </section>
          )}
        </BoniOwnContext.Provider>
        {state && publishing && (
          <Part look="over" close={() => setPublishing(null)}>
            <PublishScreen
              view={publishing.view}
              draft={publishing.version !== undefined ? publishing.draft : state.draft}
              was={published?.doc ?? null}
              busy={running}
              onClose={() => setPublishing(null)}
              onPublish={() => void publish()}
              onStep={(step) => {
                setPublishing(null);
                setVersions(null);
                // Its canvas is the editor's tab: from «Ejecuciones» it was chosen out of sight (task 311).
                if (tab === "runs" && id) showAutomation(id);
                apply((s) =>
                  s.draft.steps.some((x) => x.id === step)
                    ? { ...s, selected: [step], arrow: null, open: step }
                    : s,
                );
              }}
            />
          </Part>
        )}
        {ask && !phone && (
          <Part look="over" close={() => setAsk(null)}>
            <AskScreen
              {...ask}
              onText={(text) => setAsk((a) => a && { ...a, text })}
              onAsk={() => void askChange(ask.text)}
              onClose={() => {
                askRound.current++;
                setAsk(null);
              }}
            />
          </Part>
        )}
        {state?.ajustes && !phone && (
          <Part look="over" close={() => apply((s) => ({ ...s, ajustes: null }))}>
            <SettingsScreen state={state} apply={apply} />
          </Part>
        )}
        {functions && !phone && (
          <Part look="over" close={() => setFunctions(false)}>
            <FunctionsScreen onClose={() => setFunctions(false)} />
          </Part>
        )}
        {state && asking && published?.doc && published.running !== null && (
          <Part look="over" close={() => setAsking(false)}>
            <RunScreen
              doc={published.doc}
              version={published.running}
              changes={publishWord(state.draft, published, library) === "changes"}
              busy={running}
              onClose={() => setAsking(false)}
              onRun={(trigger, fields) => void run(trigger, fields)}
            />
          </Part>
        )}
      </div>
    </div>
  );
}

/** «Sin guardar» of a draft too large, with how much it passes the limit by. */
const tooLarge = (t: T, over: number) => {
  const n = (x: number) => x.toLocaleString(localeOf(useStore.getState().settings.language));
  return t("auto.save.tooLarge", { n: n(over), max: n(DRAFT_MAX) });
};

const SAVE_WORDS = {
  saving: "auto.save.saving",
  saved: "auto.save.saved",
  failed: "auto.save.failed",
  clash: "auto.save.clash",
  gone: "auto.save.gone",
} as const;

/**
 * Back, the name, one state (AU-62, AU-95: what is not saved or, saved, the version that runs), the switch once published (AU-194), «Publicar» and «⋯»
 * with «Ajustes», Duplicar and Eliminar. Once published, «Ejecutar» is in sight and is the one primary button (D-188);
 * until then «Publicar» is. On the phone, the name, the switch and «Ejecutar» and, while the draft is not what runs,
 * a line that says so with «Publicar» (D-190): there it is looked at, tested, run, turned off or on and published,
 * never edited (AU-74).
 */
function Header({
  state,
  phone,
  published,
  onName,
  onRetry,
  onRestore,
  onReload,
  onOverwrite,
  onDuplicate,
  onRemove,
  onPublish,
  onToggle,
  onRun,
  onSettings,
  onVersions,
  onFunctions,
  boni,
  onToBoni,
  tab,
}: {
  state: EditorState | null;
  phone: boolean;
  published: Published | null;
  onName: (name: string) => void;
  onRetry: () => void;
  /** «Eliminada»: brought back, as from «Eliminadas». */
  onRestore: () => void;
  /** «Cambiada en otro sitio»: the other version, or this one over it. */
  onReload: () => void;
  onOverwrite: () => void;
  onDuplicate: () => void;
  onRemove: () => void;
  onPublish: () => void;
  onToggle: (on: boolean) => void;
  onRun: () => void;
  onSettings: () => void;
  /** «⋯ → Versiones» (AU-98). */
  onVersions: () => void;
  /** «⋯ → Funciones» (AU-147). */
  onFunctions: () => void;
  /** Whether it is one of Boni's own (no «Eliminar»). */
  boni: boolean;
  /** «⋯ → Volver al de Boni» (AU-221): null while Boni's runs, or for one that is not Boni's. */
  onToBoni: (() => void) | null;
  /** «Editor | Ejecuciones» (pantalla 8): null on «Nueva»'s empty canvas, which has no runs. */
  tab: "editor" | "runs" | null;
}) {
  const t = useStore((s) => s.t);
  const library = useLibrary();
  const kept = state?.draft.name ?? "";
  const name = boni ? ownName(t, kept, "auto") : kept;
  // The text in the box: a name is never empty, so an empty box changes nothing and goes back on leaving it.
  const [text, setText] = useState(name);
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setText(name);
  }, [name]);
  const save = state?.save ?? "saved";
  const exists = !!state?.id;
  const over = save === "failed" && state ? draftOver(state.draft) : 0;
  const words = over ? tooLarge(t, over) : t(SAVE_WORDS[save]);
  const pub = state && exists ? publishWord(state.draft, published, library) : null;
  /** Saved, the one state said is the version's; «Guardado» is heard and is in its tooltip. */
  const plain = pub !== null && save === "saved";
  const isPublished = published !== null && published.running !== null;
  /** The draft is what runs: «Publicar» rests (AU-95). It keeps the focus, which comes back to it on publishing. */
  const nothing = pub === "running";
  // One only Boni's code starts has no «Ejecutar»; until its document arrives it is offered, and says why not.
  const byHand = isPublished && (!published.doc || handTriggers(published.doc).length > 0);
  const publish = exists && (
    <button
      type="button"
      className={`btn small auto-publish${byHand ? "" : " primary"}`}
      data-boni-action="automations.publish"
      aria-disabled={nothing || undefined}
      title={nothing ? t("auto.pub.same") : undefined}
      onClick={() => !nothing && onPublish()}
    >
      {t(DO.publish)}
    </button>
  );
  return (
    <header className={phone ? "auto-head phone" : "auto-head"}>
      {/* On the phone its own bar goes back. */}
      {!phone && (
        <button
          type="button"
          className="icon-btn"
          aria-label={t("auto.back")}
          title={t("auto.back")}
          onClick={showAutomations}
        >
          <ArrowLeft size={16} strokeWidth={1.8} />
        </button>
      )}
      {phone ? (
        <h1 className="auto-name look" title={name}>
          {name}
        </h1>
      ) : (
        <input
          className="auto-name"
          aria-label={t("auto.name")}
          data-boni-action="automations.edit"
          value={text}
          disabled={!state}
          onFocus={() => {
            editing.current = true;
          }}
          onChange={(e) => {
            setText(e.target.value);
            if (e.target.value.trim()) onName(e.target.value);
          }}
          onBlur={() => {
            editing.current = false;
            setText(name);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
          }}
        />
      )}
      {/* «De: Boni» (AU-221): one of Boni's own, as the list says it. */}
      {exists && boni && (
        <span className="auto-conv-state auto-head-state auto-head-boni">
          {t("auto.head.boni")}
        </span>
      )}
      {state && !phone && (exists || state.owed.draft) && (
        <span className={`auto-saved ${save}${plain ? " sr-only" : ""}`} role="status">
          {words}
          {/* Too large, sending it again would not do: only taking something out of it. */}
          {save === "failed" && !over && (
            <>
              {" · "}
              <button
                type="button"
                className="link-btn"
                data-boni-action="automations.edit"
                onClick={onRetry}
              >
                {t(DO.retrySave)}
              </button>
            </>
          )}
          {(save === "clash" || save === "gone") &&
            (save === "clash"
              ? ([
                  [DO.reload, "automations.read", onReload],
                  [DO.overwrite, "automations.edit", onOverwrite],
                ] as const)
              : ([[DO.recover, "automations.restore", onRestore]] as const)
            ).map(([label, action, act]) => (
              <Fragment key={label}>
                {" · "}
                <button type="button" className="link-btn" data-boni-action={action} onClick={act}>
                  {t(label)}
                </button>
              </Fragment>
            ))}
        </span>
      )}
      {pub && plain && !phone && (
        <span
          className={`auto-published ${pub}`}
          title={`${words} · ${t(PUBLISH_WORDS[pub], { n: published?.running ?? 0 })}`}
        >
          {t(PUBLISH_STATES[pub], { n: published?.running ?? 0 })}
        </span>
      )}
      <div className="auto-head-actions">
        {tab && state?.id && (
          <div className="segmented auto-tabs" role="tablist" aria-label={t("auto.tab.label")}>
            {(["editor", "runs"] as const).map((x) => (
              <button
                key={x}
                type="button"
                role="tab"
                aria-selected={tab === x}
                className={tab === x ? "on" : undefined}
                onClick={() => {
                  if (tab !== x && state.id)
                    showAutomation(state.id, x === "runs" ? {} : undefined);
                }}
              >
                {t(`auto.tab.${x}`)}
              </button>
            ))}
          </div>
        )}
        {/* The switch is on the phone too (decision 15): turning it off or on changes no document. */}
        {exists && isPublished && (
          <label className="toggle-row auto-switch">
            <input
              type="checkbox"
              className="switch"
              data-boni-action="automations.enable"
              checked={published.enabled}
              aria-label={published.enabled ? t("flows.enabled") : t("flows.disabled")}
              onChange={(e) => onToggle(e.target.checked)}
            />
            <span>{published.enabled ? t("flows.enabled") : t("flows.disabled")}</span>
          </label>
        )}
        {!phone && publish}
        {/* AU-74: on the phone too, which looks, tests, runs, turns it off or on and publishes; it does not edit. */}
        {exists && byHand && (
          <button
            type="button"
            className={`btn primary small auto-run-go${phone ? " auto-run-phone" : ""}`}
            data-boni-action="automations.run"
            onClick={onRun}
          >
            <Play size={13} strokeWidth={2} aria-hidden />
            {t(DO.run)}
          </button>
        )}
        {exists && !phone && (
          <PopButton label={<MoreHorizontal size={16} strokeWidth={1.8} />} title={t("auto.more")}>
            {(close) => (
              <div className="menu-list" role="menu">
                <MenuRow
                  label={t("auto.view.settings")}
                  boniAction="automations.edit"
                  onClick={() => {
                    close();
                    onSettings();
                  }}
                />
                <MenuRow
                  label={t("auto.fn.title")}
                  boniAction="automations.read"
                  onClick={() => {
                    close();
                    onFunctions();
                  }}
                />
                {isPublished && (
                  <MenuRow
                    label={t(DO.versions)}
                    boniAction="automations.read"
                    onClick={() => {
                      close();
                      onVersions();
                    }}
                  />
                )}
                {/* On the map once it is published (AU-47), from its «⋯» (I-25). */}
                {isPublished && state?.id && (
                  <MenuRow
                    label={t("map.show")}
                    onClick={() => {
                      close();
                      showMap(`auto:${state.id}`);
                    }}
                  />
                )}
                {/* Back to Boni's version (AU-221). */}
                {onToBoni && (
                  <MenuRow
                    label={t("auto.conv.toBoni")}
                    boniAction="automations.publish"
                    onClick={() => {
                      close();
                      onToBoni();
                    }}
                  />
                )}
                <MenuSep />
                <MenuRow
                  label={t(DO.duplicate)}
                  boniAction="automations.duplicate"
                  onClick={() => {
                    close();
                    onDuplicate();
                  }}
                />
                {/* Boni's own are never deleted (AU-221): the server refuses it, so it is not offered. */}
                {!boni && (
                  <MenuRow
                    label={t(DO.remove)}
                    danger
                    boniAction="automations.delete"
                    onClick={() => {
                      close();
                      onRemove();
                    }}
                  />
                )}
              </div>
            )}
          </PopButton>
        )}
      </div>
      {/* D-190: what is on the screen is not what runs; on the computer the state beside the name says it. */}
      {phone && plain && !nothing && (
        <div className="auto-not-running">
          <span>
            {pub === "never"
              ? t("auto.pub.notYet")
              : published?.enabled
                ? t("auto.pub.stillRuns", { n: published.running ?? 0 })
                : t("auto.pub.stillOff")}
          </span>
          {publish}
        </div>
      )}
    </header>
  );
}
