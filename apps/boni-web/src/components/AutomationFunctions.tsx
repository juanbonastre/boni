/**
 * «Funciones» (docs/automatizaciones.md AU-147): his saved functions, from the automations list's «⋯» and the editor's.
 * On the left each one; on the right the one chosen: its name, what it is for, its inputs, its code (the editor of a
 * «Código», with `functionProblems`' marks), its tests and who uses it. «Guardar» saves it, since what it says is what
 * the next version published takes; what is not saved stays written (functionDrafts.ts). An automation that runs keeps
 * the copy it was published with, and is said to. Not on the phone (AU-74). Code, names and values are painted as plain
 * text (A-01).
 */
import {
  type Cell,
  FUNCTION_LIMITS,
  type FunctionDoc,
  type FunctionTest,
  type SavedFunction,
} from "@boni/automations";
import { Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { automationsClient, type FunctionResult, isRefused } from "../automations/client.ts";
import { codeContextOf, functionSource, NO_DRAFT, sourceProblems } from "../automations/code.ts";
import { stepFailure } from "../automations/failure.ts";
import { type FunctionDraft, keepDraft, NEW, useDrafts } from "../automations/functionDrafts.ts";
import {
  blankFunction,
  blankTest,
  callOf,
  cellOf,
  type FunctionView,
  inputKey,
  textOf,
  unfinished,
  withInputs,
} from "../automations/functions.ts";
import { loadFunctions, readFunctions, withoutThem } from "../automations/library.ts";
import { refusedWords } from "../automations/publishing.ts";
import { DO, localeOf, said } from "../automations/words.ts";
import type { T } from "../i18n.ts";
import { agentApi, loadDataTypes, showAutomation, toast, useStore } from "../store.ts";
import { SourceBox } from "./AutomationCode.tsx";
import { Modal } from "./AutomationModal.tsx";
import { touchError } from "./AutomationRuns.tsx";
import { InputRows, WrongName } from "./AutomationTools.tsx";

const client = automationsClient(agentApi);
const same = (a: FunctionDoc, b: FunctionDoc) => JSON.stringify(a) === JSON.stringify(b);

export function FunctionsScreen({ onClose }: { onClose: () => void }) {
  const t = useStore((s) => s.t);
  const user = useStore((s) => s.settings.user);
  const list = useStore((s) => s.functions);
  const types = useStore((s) => s.dataTypes);
  const [error, setError] = useState<string | null>(null);
  const drafts = useDrafts(user);
  /** The one shown: its id, `NEW`, or null before any is chosen. */
  const [chosen, setChosen] = useState<string | null>(null);
  const write = (key: string, d: FunctionDraft | null) => keepDraft(user, key, d);
  useEffect(() => {
    let gone = false;
    readFunctions().catch(
      (e) => !gone && setError(withoutThem(e) ? t("auto.fn.newer") : touchError(t, e)),
    );
    if (!useStore.getState().dataTypes) void loadDataTypes();
    // Another window may have changed them.
    const seen = () => {
      if (document.visibilityState !== "hidden") void loadFunctions();
    };
    window.addEventListener("focus", seen);
    return () => {
      gone = true;
      window.removeEventListener("focus", seen);
    };
  }, [t]);

  const draftOf = (key: string): FunctionDraft | null => {
    const d = drafts[key];
    if (d) return d;
    const v = list?.find((f) => f.id === key);
    return v ? { id: v.id, rev: v.rev, fn: v.fn } : null;
  };
  // Those of the server, then what is written and is not there: the new one, or one deleted elsewhere.
  const lines = [
    ...(list ?? []).map((f) => ({ key: f.id, fn: drafts[f.id]?.fn ?? f.fn })),
    ...Object.entries(drafts)
      .filter(([key]) => !list?.some((f) => f.id === key))
      .map(([key, d]) => ({ key, fn: d.fn })),
  ].sort((a, b) => a.fn.name.localeCompare(b.fn.name));
  const key = chosen !== null && draftOf(chosen) ? chosen : (lines[0]?.key ?? null);
  const shown = key === null ? null : draftOf(key);

  const create = () => {
    if (!drafts[NEW]) write(NEW, { id: null, rev: 0, fn: blankFunction() });
    setChosen(NEW);
  };
  const remove = async (d: FunctionDraft, at: string) => {
    const { id } = d;
    /** What was written and not saved: «Deshacer» brings it back too. */
    const left = drafts[at];
    const name = (list?.find((f) => f.id === id)?.fn.name ?? d.fn.name) || t("auto.fn.unnamed");
    const says = (back: () => void) =>
      toast(t("auto.fn.removed", { name }), {
        label: t(DO.undo),
        boniAction: "automations.function",
        run: back,
      });
    if (id === null) {
      write(at, null);
      if (left && !same(left.fn, blankFunction()))
        says(() => {
          write(at, left);
          setChosen(at);
        });
      return;
    }
    try {
      const r = await client.removeFunction(id);
      if (isRefused(r)) return toast(functionRefused(t, r.refused));
      write(at, null);
      await loadFunctions();
      says(() => void restore(id, left));
    } catch (e) {
      toast(touchError(t, e));
    }
  };
  const restore = async (id: string, left: FunctionDraft | undefined) => {
    try {
      const r = await client.restoreFunction(id);
      if (isRefused(r)) toast(functionRefused(t, r.refused));
      if (left) write(id, left);
      await loadFunctions();
    } catch (e) {
      toast(touchError(t, e));
    }
  };

  return (
    <Modal
      label={t("auto.fn.title")}
      title={t("auto.fn.title")}
      onClose={onClose}
      className="auto-fns"
    >
      {error && !list ? (
        <div className="modal-body">
          <p className="form-error">{error}</p>
        </div>
      ) : !list ? (
        <div className="modal-body">
          <div className="page-loading" role="status" aria-busy="true" />
        </div>
      ) : key === null || !shown ? (
        <div className="auto-fns-none">
          <p className="muted">{t("auto.fn.none")}</p>
          <button
            type="button"
            className="btn"
            data-boni-action="automations.function"
            onClick={create}
          >
            {t("auto.fn.new")}
          </button>
        </div>
      ) : (
        <div className="auto-fns-panes">
          <nav className="auto-fns-list" aria-label={t("auto.fn.title")}>
            <button
              type="button"
              className="auto-fns-new"
              data-boni-action="automations.function"
              onClick={create}
            >
              <Plus size={14} strokeWidth={1.8} />
              {t("auto.fn.new")}
            </button>
            {lines.map((x) => (
              <button
                key={x.key}
                type="button"
                className={x.key === key ? "on" : ""}
                aria-current={x.key === key || undefined}
                title={[x.fn.name, x.fn.about].filter(Boolean).join(" · ") || undefined}
                onClick={() => setChosen(x.key)}
              >
                <span>{x.fn.name || t("auto.fn.unnamed")}</span>
                {drafts[x.key] && <small>{t("auto.fn.unsaved")}</small>}
              </button>
            ))}
          </nav>
          <FunctionPane
            key={key}
            t={t}
            draft={shown}
            view={list.find((f) => f.id === key)}
            list={list}
            ready={types !== null}
            written={!!drafts[key]}
            write={(d) => write(key, d)}
            onSaved={(id, left) => {
              write(key, null);
              if (left) write(id, left);
              setChosen(id);
            }}
            remove={() => void remove(shown, key)}
            onOpen={(id) => {
              onClose();
              showAutomation(id);
            }}
          />
        </div>
      )}
    </Modal>
  );
}

/** Why the server did not keep, delete or bring back one. */
const functionRefused = (t: T, refused: string): string =>
  refused === "taken"
    ? t("auto.fn.taken")
    : refused === "full"
      ? t("auto.fn.full", { max: FUNCTION_LIMITS.functions })
      : refused === "blocked"
        ? t("auto.fn.blocked")
        : refused === "stale"
          ? t("auto.save.clash")
          : refusedWords(t, refused);

function FunctionPane({
  t,
  draft,
  view,
  list,
  ready,
  written,
  write,
  onSaved,
  remove,
  onOpen,
}: {
  t: T;
  draft: FunctionDraft;
  /** As the server has it; none for a new one, or one deleted elsewhere. */
  view: FunctionView | undefined;
  list: readonly FunctionView[];
  /** His collections are known: a name of one that is not there is marked. */
  ready: boolean;
  written: boolean;
  write: (d: FunctionDraft | null) => void;
  /** Kept as `id`; `left`: what was written while it was being sent. */
  onSaved: (id: string, left: FunctionDraft | null) => void;
  remove: () => void;
  onOpen: (id: string) => void;
}) {
  const { fn } = draft;
  const lang = useStore((s) => s.settings.language) === "en" ? "en" : "es";
  const locale = localeOf(lang);
  const types = useStore((s) => s.dataTypes);
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  /** «Guardar» or «Probar» pressed: from then on what is missing is said. */
  const [asked, setAsked] = useState(false);
  const [clash, setClash] = useState(false);
  /** How each test went, of the function as it was then: a change of it empties them. */
  const [results, setResults] = useState<{ of: FunctionDoc; list: FunctionResult[] } | null>(null);
  const now = useRef(draft);
  now.current = draft;
  const put = (next: FunctionDoc) => {
    const back = view && view.rev === draft.rev && same(view.fn, next);
    write(back ? null : { ...draft, fn: next });
  };
  const others = list.filter((f) => f.id !== draft.id).map((f) => f.fn.name);
  const missing = unfinished(fn, others);
  const nameWrong = missing?.name && (asked || fn.name) ? missing.name : null;
  const context = useMemo(() => {
    const c = codeContextOf(types ?? [], NO_DRAFT, {}, () => [], null, []);
    return ready ? c : { ...c, collectionNamed: () => "" };
  }, [types, ready]);
  const source = useMemo(() => functionSource(fn, types ?? []), [fn, types]);
  const names = { collection: (key: string) => types?.find((c) => c.key === key)?.name };

  /** Whether it can be sent; what stops it is said where it is. */
  const whole = (): boolean => {
    setAsked(true);
    if (missing) return false;
    const { marks, whole } = sourceProblems(source, NO_DRAFT, context);
    const wrong = [...marks, ...whole].some((p) => p.severity === "error");
    if (wrong) toast(t("auto.fn.blocked"));
    const long = fn.tests.findIndex(
      (x) => JSON.stringify([x.inputs, x.gives]).length > FUNCTION_LIMITS.testChars,
    );
    if (!wrong && long >= 0)
      toast(t("auto.fn.test.long", { n: long + 1, max: FUNCTION_LIMITS.testChars }));
    return !wrong && long < 0;
  };
  /** `over`: the server's of now, for «Sobrescribir»; null when it is not there any more: kept as a new one. */
  const save = async (over: { id: string; rev: number } | null) => {
    if (!whole()) return;
    const sent = fn;
    setBusy("save");
    try {
      const r = await client.keepFunction(sent, over ?? undefined);
      if (isRefused(r)) {
        if (r.refused === "stale") setClash(true);
        else toast(functionRefused(t, r.refused));
        return;
      }
      setClash(false);
      await loadFunctions();
      const later = now.current.fn;
      onSaved(r.id, same(later, sent) ? null : { ...r, fn: later });
    } catch (e) {
      toast(touchError(t, e));
    } finally {
      setBusy(null);
    }
  };
  const overwrite = async () => {
    const all = await readFunctions().catch((e) => void toast(touchError(t, e)));
    const there = all?.find((f) => f.id === draft.id);
    if (all) await save(there ? { id: there.id, rev: there.rev } : null);
  };
  const reload = async () => {
    const all = await readFunctions().catch((e) => void toast(touchError(t, e)));
    if (!all) return false;
    setClash(false);
    write(null);
    return true;
  };
  const discard = async () => {
    const left = now.current;
    if (await reload())
      toast(t("auto.fn.discarded"), {
        label: t(DO.undo),
        boniAction: "automations.function",
        run: () => write(left),
      });
  };
  const test = async () => {
    if (!whole()) return;
    const sent = fn;
    setBusy("test");
    try {
      const r = await client.testFunction(sent);
      if (isRefused(r)) toast(functionRefused(t, r.refused));
      else setResults({ of: sent, list: r.results });
    } catch (e) {
      toast(touchError(t, e));
    } finally {
      setBusy(null);
    }
  };
  const putTest = (i: number, next: FunctionTest) =>
    put({ ...fn, tests: fn.tests.map((x, j) => (j === i ? next : x)) });
  const results_ = results?.of === fn ? results.list : [];

  return (
    <div className="auto-fns-pane">
      <div className="auto-fns-form">
        <div className="auto-fns-field">
          <span className="auto-param-name">{t("auto.param.agent.name")}</span>
          <div className="auto-param-control">
            <input
              className="input auto-input"
              data-first
              aria-label={t("auto.param.agent.name")}
              spellCheck={false}
              autoCapitalize="none"
              maxLength={FUNCTION_LIMITS.nameChars}
              aria-invalid={nameWrong !== null || undefined}
              aria-describedby={nameWrong ? "fn-name" : undefined}
              value={fn.name}
              onChange={(e) => put({ ...fn, name: e.target.value })}
            />
            <WrongName t={t} id="fn-name" why={nameWrong} />
            {view && view.usedBy.length > 0 && fn.name !== view.fn.name && (
              <p className="auto-param-cost over">{t("auto.fn.renames", { name: view.fn.name })}</p>
            )}
          </div>
        </div>
        <div className="auto-fns-field">
          <span className="auto-param-name">{t("auto.fn.about")}</span>
          <input
            className="input auto-input"
            aria-label={t("auto.fn.about")}
            maxLength={FUNCTION_LIMITS.aboutChars}
            value={fn.about}
            onChange={(e) => put({ ...fn, about: e.target.value })}
          />
        </div>
        <div className="auto-fns-field">
          <span className="auto-param-name">{t("auto.param.agent.inputs")}</span>
          <InputRows
            t={t}
            label={t("auto.param.agent.inputs")}
            at="fn"
            inputs={fn.inputs}
            readOnly={false}
            set={(inputs, _typing, was) =>
              put(withInputs(fn, inputs as SavedFunction["inputs"], was))
            }
          />
        </div>
        <div className="auto-tool-code">
          <span className="auto-param-name">{t("auto.param.agent.code")}</span>
          <SourceBox
            t={t}
            draft={NO_DRAFT}
            context={context}
            locale={locale}
            names={names}
            readOnly={false}
            source={source}
            label={t("auto.param.agent.code")}
            hint={t("auto.fn.hint")}
            setSource={(code) => put({ ...now.current.fn, code })}
            connect={() => {}}
          />
          {asked && missing?.code && (
            <p className="auto-param-lost" role="alert">
              {t("auto.fn.noCode")}
            </p>
          )}
          {fn.name && !missing?.name && (
            <p className="auto-param-cost">
              {t("auto.fn.call")} <code>{callOf(fn)}</code>
            </p>
          )}
        </div>
        <section className="auto-fns-tests" aria-label={t("auto.fn.tests")}>
          <h3>{t("auto.fn.tests")}</h3>
          {fn.tests.map((x, i) => (
            <TestRow
              key={i}
              t={t}
              lang={lang}
              n={i + 1}
              test={x}
              inputs={fn.inputs}
              result={results_[i]}
              said={(e) => {
                const why = stepFailure(e);
                return why ? said(t, "failure", why, locale, names) : e.message;
              }}
              set={(next) => putTest(i, next)}
              remove={() => put({ ...fn, tests: fn.tests.filter((_, j) => j !== i) })}
            />
          ))}
          <div className="auto-fns-acts">
            {fn.tests.length < FUNCTION_LIMITS.tests && (
              <button
                type="button"
                className="btn ghost small"
                onClick={() => put({ ...fn, tests: [...fn.tests, blankTest()] })}
              >
                {t("auto.fn.test.add")}
              </button>
            )}
            {fn.tests.length > 0 && (
              <button
                type="button"
                className="btn small"
                data-boni-action="automations.test"
                disabled={busy !== null}
                onClick={() => void test()}
              >
                {t(DO.test)}
              </button>
            )}
          </div>
        </section>
        {view && view.usedBy.length > 0 && (
          <section aria-label={t("auto.fn.users")}>
            <h3>{t("auto.fn.users")}</h3>
            <ul className="auto-fns-users">
              {view.usedBy.map((u) => (
                <li key={u.id}>
                  <button type="button" className="link-btn" onClick={() => onOpen(u.id)}>
                    {u.name}
                  </button>
                  {u.behind && <span className="muted">{t("auto.fn.behind")}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      {clash && (
        <div className="auto-view-notice auto-fns-clash" role="alert">
          <span>{t("auto.save.clash")}</span>
          <button type="button" className="btn small" onClick={() => void reload()}>
            {t(DO.reload)}
          </button>
          <button
            type="button"
            className="btn small"
            data-boni-action="automations.function"
            onClick={() => void overwrite()}
          >
            {t(DO.overwrite)}
          </button>
        </div>
      )}
      <div className="auto-fns-foot">
        <button
          type="button"
          className="btn ghost danger"
          data-boni-action="automations.function"
          disabled={busy !== null}
          onClick={remove}
        >
          {t(DO.remove)}
        </button>
        <span className="muted" role="status">
          {written ? t("auto.fn.unsaved") : t("auto.save.saved")}
        </span>
        {written && draft.id !== null && view && (
          <button type="button" className="btn ghost" onClick={() => void discard()}>
            {t("auto.fn.discard")}
          </button>
        )}
        <button
          type="button"
          className="btn primary"
          data-boni-action="automations.function"
          disabled={!written || busy !== null}
          onClick={() => void save(draft.id === null ? null : { id: draft.id, rev: draft.rev })}
        >
          {t("auto.fn.save")}
        </button>
      </div>
    </div>
  );
}

/** One test: what each input is given, what must come back, and how it went. */
function TestRow({
  t,
  lang,
  n,
  test,
  inputs,
  result,
  said: words,
  set,
  remove,
}: {
  t: T;
  lang: string;
  n: number;
  test: FunctionTest;
  inputs: SavedFunction["inputs"];
  result: FunctionResult | undefined;
  said: (e: NonNullable<FunctionResult["error"]>) => string;
  set: (test: FunctionTest) => void;
  remove: () => void;
}) {
  /** `name`: the one its value is kept by (`inputKey`). */
  const give = (name: string, cell: Cell) => {
    const { [name]: _was, ...rest } = test.inputs;
    set({ ...test, inputs: cell === null ? rest : { ...rest, [name]: cell } });
  };
  return (
    <fieldset className="auto-fns-test" aria-label={t("auto.fn.test.n", { n })}>
      {inputs.map(
        (i, k) =>
          i.name && (
            <div key={k} className="auto-fns-cell">
              <span className="auto-param-name">{i.name}</span>
              <CellBox
                t={t}
                label={i.name}
                lang={lang}
                type={i.type}
                cell={test.inputs[inputKey(inputs, k)] ?? null}
                set={(c) => give(inputKey(inputs, k), c)}
              />
            </div>
          ),
      )}
      <div className="auto-fns-cell">
        <span className="auto-param-name">{t("auto.fn.test.gives")}</span>
        <CellBox
          t={t}
          label={t("auto.fn.test.gives")}
          lang={lang}
          type="any"
          cell={test.gives}
          set={(gives) => set({ ...test, gives })}
        />
      </div>
      <button
        type="button"
        className="icon-btn tiny"
        aria-label={t("auto.fn.test.remove", { n })}
        title={t("auto.fn.test.remove", { n })}
        onClick={remove}
      >
        <Trash2 size={13} strokeWidth={1.8} />
      </button>
      {result && (
        <p className={`auto-fns-result${result.ok ? "" : " bad"}`} role="status">
          {result.ok
            ? t("auto.fn.test.ok")
            : result.error
              ? words(result.error)
              : t("auto.fn.test.got", {
                  got: textOf(result.got ?? null, lang) || t("auto.fn.test.nothing"),
                })}
        </p>
      )}
    </fieldset>
  );
}

/** A value of a test as it is typed: what reads as a number, a list or «true» is one (functions.ts, `cellOf`). */
function CellBox({
  t,
  label,
  lang,
  type,
  cell,
  set,
}: {
  t: T;
  label: string;
  lang: string;
  type: SavedFunction["inputs"][number]["type"];
  cell: Cell;
  set: (cell: Cell) => void;
}) {
  const read = (x: string): Cell => (type === "text" ? x || null : cellOf(x, lang));
  const show = (c: Cell) => (type === "text" && typeof c === "string" ? c : textOf(c, lang));
  // What is typed stays as it is typed («1,» on the way to «1,5») while it means the same.
  const [text, setText] = useState(() => show(cell));
  const shown = JSON.stringify(read(text)) === JSON.stringify(cell) ? text : show(cell);
  if (type === "boolean")
    return (
      <select
        className="input"
        aria-label={label}
        value={cell === null ? "" : String(cell)}
        onChange={(e) => set(e.target.value ? e.target.value === "true" : null)}
      >
        <option value="" />
        <option value="true">{t("auto.fn.yes")}</option>
        <option value="false">{t("auto.fn.no")}</option>
      </select>
    );
  return (
    <input
      className="input auto-input"
      aria-label={label}
      type={type === "date" ? "date" : "text"}
      inputMode={type === "number" ? "decimal" : undefined}
      spellCheck={false}
      value={shown}
      onChange={(e) => {
        setText(e.target.value);
        set(read(e.target.value));
      }}
    />
  );
}
