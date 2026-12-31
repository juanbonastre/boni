import {
  applies,
  argKeys,
  type BlockKind,
  type ButtonArg,
  type ButtonArgs,
  type CatalogueData,
  type CatalogueFlow,
  type ControlBlock,
  catalogueErrors,
  controlsOf,
  controlsOfBlock,
  feedOf,
  fitAfter,
  HEIGHTS,
  kindOf,
  NOT_CHOSEN,
  notChosen,
  type Option,
  optionsOf,
  overFirst,
  type PageBlock,
  refOf,
  refTo,
  type Setting,
  setHeight,
  setWidth,
  valueRefErrors,
  WIDTHS,
} from "@boni/views";
import { ChevronDown } from "lucide-react";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { automationsClient } from "../automations/client.ts";
import { buttonStarting, loadPageLinks, newFromPage } from "../automations/pagePress.ts";
import type { Page } from "../core/agent.ts";
import { numberText, parseNumber } from "../core/answers.ts";
import { catalogueOf } from "../core/blocks.ts";
import type { Shortcut } from "../core/contract.ts";
import { blockTitle } from "../core/ownNames.ts";
import { actsOn, buttonStarts, type PageLinks } from "../core/pageLinks.ts";
import { PALETTE, toneOf } from "../core/palette.ts";
import { formOf, shortcutValues } from "../core/shortcuts.ts";
import { phoneLayout } from "../host.ts";
import { catText, type T } from "../i18n.ts";
import {
  agentApi,
  closePanel,
  deleteBlocks,
  editingDoc,
  isNote,
  loadDataTypes,
  loadScreen,
  optionList,
  quickButtons,
  selectBlocks,
  setPageBlocks,
  setPageFocus,
  showAutomation,
  toast,
  useEditing,
  useStore,
} from "../store.ts";
import { BlockName, BlockSource, mayBeFed, nameSetting, takesFeed } from "./BlockFeed.tsx";
import { namesOfBlocks } from "./blockNaming.ts";
import { ControlInput } from "./ControlView.tsx";
import { FormView } from "./FormView.tsx";
import { PageChatSettings } from "./PageChatBlock.tsx";
import { ChangeSettings } from "./PageEventPanel.tsx";

/**
 * A block's settings in the side panel («Modificar…»): a control for each setting its kind has in the block
 * catalogue (packages/views catalogue.ts), nothing more and nothing technical. What an AI can set on a block, the
 * user can change here: the panel is drawn from the same list the AI is given. Common things first («Datos»,
 * «Aspecto»); the rows a block counts, folded («Solo algunas filas»).
 */
export function BlockPanel({ id }: { id: string }) {
  const t = useStore((s) => s.t);
  const body = useRef<HTMLDivElement>(null);
  usePanelFocus(id, body);
  const page = useEditing();
  const dataTypes = useStore((s) => s.dataTypes);
  const pages = useStore((s) => s.pages);
  const home = useStore((s) => s.home);
  useEffect(() => {
    if (!dataTypes) void loadDataTypes();
  }, []);
  const shortcuts = useStore((s) => s.shortcuts);
  const blocks = page?.spec.blocks ?? [];
  const block = blocks.find((b) => b.id === id);
  const kind = block ? kindOf(block.type) : undefined;
  // A button of the first pages runs a saved shortcut: shown with that shortcut's data, and saved as its own.
  // A block half made (a button to start an automation before there is any to choose): a page is not saved with it, so it
  // stays here until what it needs is chosen or made.
  const [half, setHalf] = useState<Record<string, unknown> | null>(null);
  // Its width and height are the page's, changed there meanwhile too.
  const raw = ((half && { ...half, at: block?.at }) ??
    (block?.type === "action" && block.shortcut ? ownButton(block, shortcuts) : block)) as
    | Record<string, unknown>
    | undefined;
  const [filterOpen, setFilterOpen] = useState(Boolean(raw?.filterField));
  const links = useStore((s) => s.pageLinks);
  const isButton = block?.type === "action";
  // What a button may start (D-60), once its panel is open.
  useEffect(() => {
    if (isButton) void loadPageLinks();
  }, [isButton]);
  // What a block that shows data may take it from besides its collection, and a table's name (AU-130, AU-135).
  const showsData = block !== undefined && mayBeFed(block);
  useEffect(() => {
    if (showsData) void loadPageLinks();
  }, [showsData]);
  const [choosing, setChoosing] = useState(false);
  const draft = useDraftName(block?.type === "action" ? block.flow : undefined, links);
  // The setting of a control that cannot change while other blocks follow it, and which ones.
  const [held, setHeld] = useState<{ key: string; by: string[] } | null>(null);
  if (!block || !raw)
    return (
      <p ref={body} className="muted panel-body">
        {t("block.panel.gone")}
      </p>
    );
  const controls = controlsOf(blocks);
  const noted = quickButtons(home);
  const starts = links && buttonStarts(links);
  // What it names and cannot start now (an automation not published yet, one that went, the list still on its way): kept
  // while something else of the button changes, never swapped for the first of the list.
  const named = typeof raw.flow === "string" ? raw.flow : null;
  const apart: CatalogueFlow[] =
    named && !starts?.some((f) => f.value === named)
      ? [{ value: named, label: draft ?? named, inputs: Object.keys(raw.inputs ?? {}) }]
      : [];
  const data = catalogueOf(dataTypes, pages, controls, [...(starts ?? []), ...apart], noted);
  const offered = draft || !starts ? data : catalogueOf(dataTypes, pages, controls, starts, noted);
  // A control's value is changed on the page, in the control itself.
  // With no collection yet, what is counted, how and in which rows waits for it.
  const unset = notChosen(raw) === "collection";
  const settings = (kind?.settings ?? []).filter(
    (s) =>
      applies(s, raw) &&
      s.type !== "current" &&
      !(unset && s.section !== "look" && s.key !== "collection" && s.key !== "title"),
  );
  const set = (key: string, value: unknown) => {
    const next: Record<string, unknown> = { ...raw };
    if (value === undefined || value === "") delete next[key];
    else next[key] = value;
    // An automation's fields called as the page's controls are filled from them.
    if (key === "flow")
      next.inputs = filledFrom(
        starts?.find((f) => f.value === value),
        controls,
      );
    const first = key === "collection" && notChosen(raw) === "collection";
    const fitted = (first
      ? overFirst(next, data)
      : fitAfter(next, key, data)) as unknown as PageBlock;
    // What a page cannot keep as it is (a button with nothing to start, a name emptied) waits here for the rest: sent,
    // the whole page would be refused.
    const whole = !kind || catalogueErrors(fitted).length === 0;
    setHalf(whole ? null : { ...fitted });
    if (!whole) return;
    const after = blocks.map((b) => (b.id === id ? fitted : b));
    // A control of another kind or another field leaves the blocks that follow it naming nothing: the server does not
    // keep such a page. It is said here, with the blocks to change first (task 219: the save failed, saying nothing).
    if (block.type === "control" && valueRefErrors(after).length > valueRefErrors(blocks).length) {
      const by = blocks.filter((b) => controlsOfBlock(b, blocks).includes(id));
      return setHeld({ key, by: by.map((b) => blockName(t, b)) });
    }
    setHeld(null);
    setPageBlocks(after);
  };
  const control = (s: Setting) =>
    s.type === "pass" ? (
      <PassControl
        key={s.key}
        label={catText(t, s.label)}
        to={String(raw.to ?? "")}
        value={raw.pass as Record<string, string | number> | undefined}
        controls={controls}
        set={(v) => set(s.key, v)}
      />
    ) : s.type === "args" ? (
      <ArgsControl
        key={s.key}
        s={s}
        block={raw}
        data={data}
        controls={controls}
        set={(v) => set(s.key, v)}
      />
    ) : (
      <Fragment key={s.key}>
        <SettingControl s={s} block={raw} data={offered} set={set} />
        {held?.key === s.key && (
          <p role="alert" className="field-error">
            {t(held.by.length === 1 ? "control.held.one" : "control.held", {
              names: held.by.map((n) => `«${n}»`).join(", "),
            })}
          </p>
        )}
      </Fragment>
    );
  const naming = nameSetting(block);
  const nameOf = naming && applies(naming, raw) ? naming : undefined;
  // A table's own name, with a server that keeps it.
  const table =
    block.type === "database" &&
    (block.name !== undefined || links?.knows.includes("names") === true) &&
    page !== null &&
    !isNote(page.id);
  const section = (sec: Setting["section"]) =>
    settings.filter((s) => s.section === sec && s !== nameOf);
  const feedable = page !== null && takesFeed(block, page, links);
  const fed = feedable && (choosing || feedOf(block) !== undefined);
  const look = section("look");
  const filter = section("filter");
  return (
    <>
      <div ref={body} className="panel-body form block-panel" data-boni-action="pages.change_block">
        {block.type === "chat" && (
          <div className="block-panel-sec">
            <PageChatSettings key={block.flow} flow={block.flow} />
          </div>
        )}
        {page && (nameOf || table) && (
          <BlockName
            page={page}
            block={block}
            setting={nameOf}
            value={
              nameOf?.key === "title"
                ? blockTitle(t, String(raw.title ?? ""), String(raw.collection ?? ""))
                : String(raw[nameOf?.key ?? "name"] ?? "")
            }
            set={(v) => set(nameOf?.key ?? "name", nameOf || v.trim() ? v : undefined)}
          />
        )}
        {(section("data").length > 0 || feedable) && (
          <div className="block-panel-sec">
            <h3 className="block-panel-head">{t("block.panel.data")}</h3>
            {feedable && page && (
              <BlockSource
                page={page}
                block={block}
                links={links}
                choosing={choosing}
                setChoosing={setChoosing}
              />
            )}
            {(fed ? [] : section("data")).map((x) => (
              <Fragment key={x.key}>
                {control(x)}
                {x.key === "flow" && block.type === "action" && page && (
                  <StartedAutomation
                    page={page}
                    flow={(raw.flow ?? block.flow) as string | undefined}
                    draft={draft !== null}
                    make={() => {
                      const b = { ...block, ...raw } as typeof block;
                      return newFromPage(page, b.label, (now, flow, inputs) =>
                        buttonStarting(now, b, flow, inputs),
                      );
                    }}
                  />
                )}
              </Fragment>
            ))}
          </div>
        )}
        <div className="block-panel-sec">
          <h3 className="block-panel-head">{t("block.panel.look")}</h3>
          {look.map(control)}
          <Choice
            label={catText(t, "Ancho")}
            value={block.at?.w ?? 12}
            options={WIDTHS.map((o) => ({ ...o, label: catText(t, o.label) }))}
            onChange={(w) => setPageBlocks(setWidth(blocks, id, Number(w)))}
          />
          {kind?.h && (
            <Choice
              label={catText(t, "Altura")}
              value={block.at?.h ?? kind.h}
              options={HEIGHTS.map((o) => ({ ...o, label: catText(t, o.label) }))}
              onChange={(h) => setPageBlocks(setHeight(blocks, id, h as "s" | "m" | "l"))}
            />
          )}
        </div>
        {block.type === "control" && page && <ChangeSettings page={page} block={block} />}
        {filter.length > 0 && !fed && (
          <div className="block-panel-sec">
            <button
              type="button"
              className={`more-toggle${filterOpen ? " open" : ""}`}
              aria-expanded={filterOpen}
              onClick={() => setFilterOpen(!filterOpen)}
            >
              <ChevronDown size={14} strokeWidth={1.8} />
              {t("block.panel.filter")}
            </button>
            {filterOpen && filter.map(control)}
          </div>
        )}
      </div>
      <footer className="panel-foot">
        <button
          type="button"
          className="btn danger"
          data-boni-action="pages.remove_block"
          onClick={() => {
            closePanel();
            deleteBlocks([id], t("block.removed"));
          }}
        >
          {t("block.panel.remove")}
        </button>
      </footer>
    </>
  );
}

/**
 * The panel takes the focus as it opens, in its first field (the phone's sheet itself, which opens no keyboard), and
 * closed gives it back to its block, selected as the arrows select it; to the page, when the block was taken away
 * (problem 141). A panel closed with the focus already elsewhere moves nothing.
 */
export function usePanelFocus(id: string | null, body: { current: HTMLElement | null }) {
  useLayoutEffect(() => {
    const panel = body.current?.closest<HTMLElement>(".side-panel, [role='dialog']");
    if (!body.current || !panel) return;
    const doc = editingDoc()?.id;
    panel.tabIndex = -1;
    const field = body.current.querySelector<HTMLElement>("input, select, textarea, button");
    (phoneLayout() ? panel : (field ?? panel)).focus({ preventScroll: true });
    const letGo = phoneLayout() || id === null ? null : keepInSight(id);
    return () => {
      letGo?.();
      const on = document.activeElement;
      const now = editingDoc();
      if (useStore.getState().panel || !now || now.id !== doc) return;
      if (on && on !== document.body && !panel.contains(on)) return;
      if (id !== null && now.spec.blocks.some((b) => b.id === id)) selectBlocks(id, id);
      else setPageFocus({ blocks: true });
    };
  }, []);
}

/** A block of the page brought into sight, beside the panel. */
const showBlock = (id: string) =>
  document
    .querySelector<HTMLElement>(`.doc-blocks [data-block="${CSS.escape(id)}"]`)
    ?.scrollIntoView({ block: "center", behavior: "smooth" });

/** How long the page's charts may take to measure themselves in the room the panel leaves. */
const SETTLES_MS = 600;
/**
 * The block whose panel opens stays in sight: the page gets narrower beside it and what is over the block grows, which
 * pushed a block just put in below the window. Until the page settles, or it is scrolled. The answer lets go of it.
 */
function keepInSight(id: string): () => void {
  const block = document.querySelector<HTMLElement>(`.doc-blocks [data-block="${CSS.escape(id)}"]`);
  const page = block?.closest(".doc-blocks");
  if (!block || !page) return () => {};
  const seen = new ResizeObserver(() => block.scrollIntoView({ block: "nearest" }));
  seen.observe(page);
  const stop = () => {
    seen.disconnect();
    clearTimeout(timer);
    window.removeEventListener("wheel", stop);
    window.removeEventListener("pointerdown", stop);
  };
  const timer = setTimeout(stop, SETTLES_MS);
  window.addEventListener("wheel", stop, { passive: true });
  window.addEventListener("pointerdown", stop);
  return stop;
}

/** A button of the first pages as a button of the catalogue, with its shortcut's data. */
function ownButton(b: Extract<PageBlock, { type: "action" }>, shortcuts: Shortcut[]) {
  const sc = shortcuts.find((s) => s.id === b.shortcut);
  const color = PALETTE.find((c) => c.hex === sc?.color)?.name;
  const { shortcut: _s, ...rest } = b;
  return {
    ...rest,
    mode: sc?.mode ?? "open",
    values: sc?.values ?? {},
    ...(color ? { color } : {}),
  };
}

/** A kind's name in the interface's language (the panel's title). */
export const kindName = (t: T, k: BlockKind | undefined, type: string) =>
  k ? catText(t, k.name) : t(`block.kind.${type}`);

/** What a block is called where it is named: its own title, or its kind. */
function blockName(t: T, b: PageBlock): string {
  const own = b as { title?: unknown; label?: unknown; name?: unknown };
  const title = [own.title, own.label, own.name].find((x) => typeof x === "string" && x.trim());
  return typeof title === "string" ? title : kindName(t, kindOf(b.type), b.type);
}

function SettingControl({
  s,
  block,
  data,
  set,
}: {
  s: Setting;
  block: Record<string, unknown>;
  data: ReturnType<typeof catalogueOf>;
  set: (key: string, v: unknown) => void;
}) {
  const t = useStore((st) => st.t);
  const label = catText(t, s.label);
  const value = block[s.key];
  if (s.type === "values")
    return (
      <ValuesControl
        label={label}
        screen={String(block.screen ?? "")}
        value={value}
        set={(v) => set(s.key, v)}
      />
    );
  if (s.type === "text") {
    const kept = String(value ?? "");
    const text = s.key === "title" ? blockTitle(t, kept, String(block.collection ?? "")) : kept;
    const max = s.max ?? 200;
    if (max > 200)
      return (
        <label className="field">
          <span className="field-label">{label}</span>
          <textarea
            className="input"
            rows={3}
            value={text}
            maxLength={max}
            onChange={(e) => set(s.key, e.target.value)}
          />
        </label>
      );
    return (
      <label className="field">
        <span className="field-label">{label}</span>
        <input
          className="input"
          value={text}
          maxLength={max}
          onChange={(e) => set(s.key, e.target.value)}
        />
      </label>
    );
  }
  if (s.type === "toggle")
    return (
      <label className="toggle-row">
        <input
          type="checkbox"
          className="switch"
          checked={value === true}
          onChange={(e) => set(s.key, e.target.checked)}
        />
        <span>{label}</span>
      </label>
    );
  if (s.type === "color")
    return (
      <div className="field">
        <span className="field-label">{label}</span>
        <div className="block-swatches" role="radiogroup" aria-label={label}>
          <button
            type="button"
            role="radio"
            className={`swatch big hollow none${value == null ? " on" : ""}`}
            aria-label={t("block.noColor")}
            title={t("block.noColor")}
            aria-checked={value == null}
            onClick={() => set(s.key, undefined)}
          />
          {PALETTE.map((c) => (
            <button
              key={c.name}
              type="button"
              role="radio"
              className={`swatch big${value === c.name ? " on" : ""}`}
              style={{ background: toneOf(c.hex) ?? c.hex }}
              aria-label={t(`color.${c.name}`)}
              title={t(`color.${c.name}`)}
              aria-checked={value === c.name}
              onClick={() => set(s.key, c.name)}
            />
          ))}
        </div>
      </div>
    );
  const fromData = typeof s.options === "string";
  const options = optionsOf(s, block, data).map((o) => ({
    ...o,
    label:
      fromData && !String(o.value).startsWith("@") && s.options !== "periods"
        ? o.label
        : catText(t, o.label),
  }));
  // The date a block that names none goes by is the first of the list (`blockDateField`): shown as it is.
  const own = s.options === "dateFields" ? options[0]?.value : undefined;
  return (
    <Choice
      label={label}
      value={value === NOT_CHOSEN ? undefined : (value ?? own)}
      options={options}
      empty={s.optional && own === undefined ? "—" : undefined}
      onChange={(v) => set(s.key, v === own ? undefined : v)}
    />
  );
}

/**
 * What a link carries to the page it opens (D-59): for each control of that page, what a control of this page of
 * the same kind holds, a value of its own typed here («Valor», with that control's own input: task 102), or nothing.
 */
function PassControl({
  label,
  to,
  value,
  controls,
  set,
}: {
  label: string;
  to: string;
  value: Record<string, string | number> | undefined;
  controls: readonly ControlBlock[];
  set: (v: Record<string, string | number> | undefined) => void;
}) {
  const t = useStore((st) => st.t);
  const [theirs, setTheirs] = useState<ControlBlock[] | null>(null);
  // The controls whose value of its own is being typed, not yet a value (a period with one day, an empty box).
  const [typing, setTyping] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    setTheirs(null);
    setTyping(new Set());
    if (!to) return;
    let live = true;
    agentApi
      .page(to)
      .then((p) => live && setTheirs(p ? controlsOf(p.spec.blocks) : []))
      .catch(() => live && setTheirs([]));
    return () => {
      live = false;
    };
  }, [to]);
  if (!to) return null;
  if (!theirs) return <p className="muted small">{t("chart.loading")}</p>;
  if (!theirs.length) return null;
  const put = (id: string, v: string | number | undefined) => {
    const next = { ...(value ?? {}) };
    if (v === undefined) delete next[id];
    else next[id] = v;
    set(Object.keys(next).length ? next : undefined);
  };
  const LIT = "=";
  return (
    <div className="block-panel-values">
      <h3 className="block-panel-head">{label}</h3>
      {theirs.map((c) => {
        const now = value?.[c.id];
        const own = (now !== undefined && refOf(now) === null) || typing.has(c.id);
        const fixed = now !== undefined && refOf(now) === null ? now : undefined;
        // An option passes only to a control over the same field (its value is one of that field's).
        const fit = controls.filter(
          (x) =>
            x.kind === c.kind &&
            (c.kind !== "option" || (x.collection === c.collection && x.field === c.field)),
        );
        const ref = now !== undefined && !own ? String(now) : "";
        const known = !ref || fit.some((x) => refTo(x.id) === ref);
        return (
          <div key={c.id} className="field">
            <span className="field-label">{c.name}</span>
            <div className="args-row">
              <select
                className={`input${known ? "" : " invalid"}`}
                aria-label={c.name}
                value={own ? LIT : ref}
                onChange={(e) => {
                  const v = e.target.value;
                  setTyping((s) => {
                    const n = new Set(s);
                    if (v === LIT) n.add(c.id);
                    else n.delete(c.id);
                    return n;
                  });
                  if (v !== LIT) put(c.id, v || undefined);
                }}
              >
                <option value="">—</option>
                {!known && (
                  <option value={ref}>{t("block.problem.not-in-data", { label: ref })}</option>
                )}
                {fit.map((x) => (
                  <option key={x.id} value={refTo(x.id)}>
                    {x.name}
                  </option>
                ))}
                <option value={LIT}>{t("button.args.value")}</option>
              </select>
              {own && (
                <ControlInput
                  id={`pass-${c.id}`}
                  label={t("button.args.value")}
                  block={{ ...c, value: fixed }}
                  onValue={(v) => put(c.id, v ?? undefined)}
                />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * What a button passes (D-60): for each field of its collection, or each name of its flow's form, nothing, a control
 * of the page (what it holds when pressed) or a value typed here.
 */
export function ArgsControl({
  s,
  block,
  data,
  controls,
  set,
}: {
  s: Setting;
  block: Record<string, unknown>;
  data: CatalogueData;
  controls: readonly ControlBlock[];
  set: (v: ButtonArgs | undefined) => void;
}) {
  const t = useStore((st) => st.t);
  const keys = argKeys(s, block, data) ?? [];
  const fields = data.collections.find((c) => c.id === block.collection)?.fields ?? [];
  const called =
    block.does === "flow" ? data.flows?.find((f) => f.value === block.flow)?.names : undefined;
  const value = (block[s.key] ?? {}) as ButtonArgs;
  const put = (k: string, v: ButtonArg | undefined) => {
    const next = { ...value };
    if (v === undefined) delete next[k];
    else next[k] = v;
    set(Object.keys(next).length ? next : undefined);
  };
  if (!keys.length) return null;
  const LIT = "=";
  return (
    <div className="block-panel-values">
      <h3 className="block-panel-head">{catText(t, s.label)}</h3>
      {keys.map((k) => {
        const f = block.does === "flow" ? undefined : fields.find((x) => x.id === k);
        const now = value[k];
        const lit = now !== undefined && refOf(now) === null;
        const name = f?.name ?? called?.[k] ?? k;
        const numeric = f && (f.type === "number" || f.type === "money" || f.type === "duration");
        return (
          <div key={k} className="field">
            <span className="field-label">{name}</span>
            <div className="args-row">
              <select
                className="input"
                aria-label={name}
                value={now === undefined ? "" : lit ? LIT : String(now)}
                onChange={(e) =>
                  put(
                    k,
                    e.target.value === ""
                      ? undefined
                      : e.target.value === LIT
                        ? ""
                        : e.target.value,
                  )
                }
              >
                <option value="">—</option>
                {controls.map((c) => (
                  <option key={c.id} value={refTo(c.id)}>
                    {c.name}
                  </option>
                ))}
                <option value={LIT}>{t("button.args.value")}</option>
              </select>
              {lit && <ArgInput value={now} numeric={!!numeric} set={(v) => put(k, v)} />}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** A button's values for an automation's fields: each from the page's control of the same name, whatever its case. */
export function filledFrom(f: CatalogueFlow | undefined, controls: readonly ControlBlock[]) {
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const filled = Object.entries(f?.names ?? {}).flatMap(([key, name]) => {
    const c = controls.find((x) => same(x.name, name));
    return c ? [[key, refTo(c.id)] as const] : [];
  });
  return filled.length ? Object.fromEntries(filled) : undefined;
}

/** The name of the automation a button names when a page cannot start it yet («Gasto · Sin publicar»); null otherwise. */
export function useDraftName(id: string | undefined, links: PageLinks | null): string | null {
  const t = useStore((s) => s.t);
  const [got, setGot] = useState<{ id: string; name: string } | null>(null);
  const known = !id || !links || links.startable.some((a) => a.id === id);
  useEffect(() => {
    if (known || !id) return;
    let live = true;
    automationsClient(agentApi)
      .open(id)
      .then((o) => live && setGot({ id, name: o.automation.name }))
      .catch(() => {
        // Deleted, or out of reach: its choice says it is not there.
      });
    return () => {
      live = false;
    };
  }, [id, known]);
  return !known && got?.id === id && got ? t("button.flow.draft", { name: got.name }) : null;
}

/**
 * Under «Automatización» of a button, a control or the page's opening (AU-132, AU-133): «Abrir» and «Nueva», made from this
 * page, and «Actúa sobre», the blocks its published version shows something in and the controls it changes (computed,
 * outlined in the page while this panel is open). Nothing on a server from before them. A name of «Actúa sobre» brings its
 * block into sight.
 */
export function StartedAutomation({
  page,
  flow,
  draft,
  make,
}: {
  page: Page;
  flow: string | undefined;
  draft: boolean;
  /** «Nueva automatización». */
  make: () => Promise<void>;
}) {
  const t = useStore((s) => s.t);
  const types = useStore((s) => s.dataTypes);
  const links = useStore((s) => s.pageLinks);
  const [making, setMaking] = useState(false);
  if (!links) return null;
  const on = flow ? actsOn(links, flow, page.id) : [];
  const names = namesOfBlocks(t, types, page.spec.blocks);
  const mine = draft || links.startable.some((a) => a.id === flow);
  return (
    <>
      <div className="acts-with">
        {mine && flow && (
          <button type="button" className="btn small" onClick={() => showAutomation(flow)}>
            {t("button.flow.open")}
          </button>
        )}
        <button
          type="button"
          className="btn small"
          disabled={making}
          data-boni-action="automations.create"
          onClick={() => {
            setMaking(true);
            void make().finally(() => setMaking(false));
          }}
        >
          {t("button.flow.new")}
        </button>
      </div>
      {on.length > 0 && (
        <div className="field">
          <span className="field-label">{t("button.flow.actsOn")}</span>
          <ul className="acts-on">
            {on.map((b) => (
              <li key={b}>
                {names[b] === undefined ? (
                  t("button.flow.gone")
                ) : (
                  <button type="button" onClick={() => showBlock(b)}>
                    {names[b]}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

/** A button's value written here: a number as it is written in the reader's language, or a text. */
function ArgInput({
  value,
  numeric,
  set,
}: {
  value: ButtonArg;
  numeric: boolean;
  set: (v: ButtonArg) => void;
}) {
  const t = useStore((st) => st.t);
  const lang = useStore((st) => st.settings.language);
  const read = (v: string) => (numeric ? (parseNumber(v, lang) ?? v) : v);
  const shown = typeof value === "number" ? numberText(value, lang) : String(value);
  const [text, setText] = useState(shown);
  // What is being written stays as it is while it means the same («1.234,50»).
  useEffect(() => {
    if (read(text) !== value) setText(shown);
  }, [value]);
  return (
    <input
      className="input"
      aria-label={t("button.args.value")}
      inputMode={numeric ? "decimal" : undefined}
      value={text}
      maxLength={200}
      onChange={(e) => {
        setText(e.target.value);
        set(read(e.target.value));
      }}
    />
  );
}

/** A button's data: the screen's own form (as the phone's shortcut editor), saved with its button. */
function ValuesControl({
  label,
  screen,
  value,
  set,
}: {
  label: string;
  screen: string;
  value: unknown;
  set: (v: unknown) => void;
}) {
  const t = useStore((st) => st.t);
  const form = useStore((st) => formOf(st.screens[screen]));
  useEffect(() => {
    if (!form && screen) void loadScreen(screen).catch(() => undefined);
  }, [screen]);
  if (!form) return <p className="muted small">{t("chart.loading")}</p>;
  return (
    <div className="block-panel-values">
      <h3 className="block-panel-head">{label}</h3>
      <FormView
        key={JSON.stringify(value ?? {})}
        form={form}
        loadOptions={optionList}
        initial={(value ?? {}) as Shortcut["values"]}
        collapse
        mode="values"
        submitLabel={t("block.saveValues")}
        onSubmit={async (values) => {
          set(shortcutValues(form, values));
          toast(t("block.valuesSaved"));
          return {};
        }}
      />
    </div>
  );
}

/**
 * A choice among a list. A value that is not in the list (a field since removed, a value an AI got wrong) is
 * shown as it is, marked, never as the list's first one.
 */
export function Choice({
  label,
  value,
  options,
  empty,
  onChange,
}: {
  label: string;
  value: unknown;
  options: readonly Option[];
  empty?: string;
  onChange: (v: string | number | undefined) => void;
}) {
  const t = useStore((s) => s.t);
  const known = options.some((o) => o.value === value);
  const missing = value !== undefined && value !== "" && !known;
  // What a control of the page holds is not one of the values: apart, in a group of its own (problem 408).
  const fromPage = options.filter((o) => refOf(o.value) !== null);
  const row = (o: Option) => (
    <option key={String(o.value)} value={String(o.value)}>
      {o.label}
    </option>
  );
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <select
        className={`input${missing ? " invalid" : ""}`}
        value={value === undefined ? "" : String(value)}
        onChange={(e) => {
          const o = options.find((x) => String(x.value) === e.target.value);
          onChange(o ? o.value : undefined);
        }}
      >
        {(empty !== undefined || value === undefined) && <option value="">{empty ?? ""}</option>}
        {missing && (
          <option value={String(value)}>
            {t("block.problem.not-in-data", { label: String(value) })}
          </option>
        )}
        {options.filter((o) => refOf(o.value) === null).map(row)}
        {fromPage.length > 0 && (
          <optgroup label={t("block.controls")}>{fromPage.map(row)}</optgroup>
        )}
      </select>
    </label>
  );
}
