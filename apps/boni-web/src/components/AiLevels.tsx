/**
 * Ajustes → the section of what the models may see (docs/nucleo.md 7.3) and who else reaches each collection, each up
 * to where (docs/datos.md §6.4): one level for all the collections and, under it, only the ones that are different
 * (D-134). The owner's choice only: the agent has no tool for it, and the server takes it from a personal device only.
 */
import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  type AccessLevel,
  type AccessPartEdit,
  AI_LEVELS,
  type AiLevel,
  type LevelForAll,
  type Visibility,
} from "../core/agent.ts";
import { fold } from "../core/formLogic.ts";
import {
  agentApi,
  changeAccess,
  changeAccessPart,
  changeVisibility,
  changeVisibilityForAll,
  openCollection,
  openSettings,
  useStore,
} from "../store.ts";
import { AccessList } from "./AccessList.tsx";
import { ChatKnows } from "./Intention.tsx";
import { LoadFailed } from "./LoadFailed.tsx";
import { MenuRow, PopButton } from "./Popover.tsx";
import { RecordedSection } from "./Recorded.tsx";
import { beforeIsNull, offIsNull, useRead } from "./useRead.ts";
import { WakeSection } from "./Wake.tsx";

const closed = (l: AiLevel) => AI_LEVELS.indexOf(l);
/** Whether it says something of its own that the rest, or the collection it is in, does not. */
const differs = (v: Visibility) => v.own !== null && v.level !== v.rest;

export function AiLevels() {
  const t = useStore((s) => s.t);
  const { value: seen, setValue, failed, again } = useRead(() => offIsNull(agentApi.visibility()));
  const access = useRead(() => beforeIsNull(agentApi.access()));
  /** Those added or changed here: they stay in sight, also while they say the same as the rest. */
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const touch = (id: string) => setTouched((s) => new Set(s).add(id));
  const choose = async (id: string, level: AiLevel | null) => {
    const was = types.find((x) => x.id === id);
    touch(id);
    setValue(
      (s) =>
        s && {
          ...s,
          types: s.types.map((x) =>
            x.id === id ? { ...x, own: level, level: level ?? x.rest } : x,
          ),
        },
    );
    if (!(await changeVisibility(id, level)))
      // That one alone: another changed meanwhile stays as it is.
      setValue(
        (now) => now && { ...now, types: now.types.map((x) => (x.id === id && was ? was : x)) },
      );
    // Those inside follow it, and what the assistants reach too.
    void again();
    void access.again();
  };
  const limit = async (id: string, actor: string, level: AccessLevel | null) => {
    const before = access.value;
    touch(id);
    access.setValue(
      (all) =>
        all &&
        new Map(all).set(
          id,
          (all.get(id) ?? []).map((a) =>
            a.actor === actor ? { ...a, set: level, level: level ?? a.most } : a,
          ),
        ),
    );
    if (!(await changeAccess(id, actor, level))) access.setValue(before);
    // Its own level and that of the collections inside, as the server has them now, whoever changed them.
    void access.again();
  };
  const part = async (id: string, actor: string, edit: AccessPartEdit) => {
    touch(id);
    const actors = await changeAccessPart(id, actor, edit);
    if (actors) access.setValue((all) => all && new Map(all).set(id, actors));
    // The collections inside have it too; and one refused may be a list from before.
    void access.again();
    return actors !== null;
  };
  const limited = (id: string) =>
    !!access.value?.get(id)?.some((a) => a.set !== null || a.parts.length > 0);
  const types = seen?.types ?? [];
  /** Itself, or the one it is in that locks it: it is unlocked on that page. */
  const lockedBy = (v: Visibility): string => {
    const above = types.find((x) => x.id === v.under);
    return v.own === "private" || !above ? v.id : lockedBy(above);
  };
  const nameOf = (id: string | undefined) => types.find((x) => x.id === id)?.name;
  // A server from before the level for all says none: each collection with its own, as it has them.
  const all = seen?.all ?? null;
  const shown = types.filter(
    (v) => all === null || differs(v) || touched.has(v.id) || limited(v.id),
  );
  const rest = types.filter((v) => !shown.includes(v));
  return (
    <>
      {!failed && (
        <RecordedSection
          access={access.value ?? null}
          limit={(id, actor, level) => void limit(id, actor, level)}
          reread={() => void access.again()}
        />
      )}
      <WakeSection />
      <ChatKnows />
      {access.failed && !failed && <LoadFailed failed={access.failed} again={access.again} />}
      {failed ? (
        // Both, or the list, which came to nothing with it, would not hear that the connection is back.
        <LoadFailed
          failed={failed}
          again={async () => void (await Promise.all([again(), access.again()]))}
        />
      ) : seen === undefined ? null : seen === null ? (
        <>
          <h4 className="access-title">{t("ai.title")}</h4>
          <p className="muted small setting-note">{t("ai.off")}</p>
        </>
      ) : (
        <>
          <h4 className="access-title">{t("ai.title")}</h4>
          {all !== null && (
            <ForAll
              level={all}
              changed={(level) => {
                // At once here, before the list comes: the next choice is over this one.
                setValue((s) => s && { ...s, all: level });
                void again();
                void access.again();
              }}
            />
          )}
          {all !== null && shown.length > 0 && <h5 className="access-apart">{t("ai.apart")}</h5>}
          {shown.map((v) => (
            <div className="access" key={v.id} data-collection={v.id}>
              <div className="setting">
                <div className="setting-label">
                  <span>{v.name}</span>
                  <span className="muted small">{t("ai.count", { n: v.count })}</span>
                </div>
                <div className="setting-control with-gap">
                  {v.level === "private" && (
                    // It is unlocked on its own page only (A-04): this goes there.
                    <button
                      type="button"
                      className="btn ghost small"
                      title={t("protect.lockedHere")}
                      onClick={() => {
                        openSettings(false);
                        openCollection(lockedBy(v));
                      }}
                    >
                      {t("protect.unlock")}
                    </button>
                  )}
                  <LevelSelect
                    of={v}
                    mother={nameOf(v.under)}
                    follows={all !== null}
                    onChange={(level) => void choose(v.id, level)}
                  />
                </div>
              </div>
              <AccessList
                collection={v.name}
                type={v.id}
                seen={v.level}
                actors={access.value?.get(v.id) ?? []}
                choose={(actor, level) => void limit(v.id, actor, level)}
                part={(actor, edit) => part(v.id, actor, edit)}
              />
            </div>
          ))}
          {all !== null && rest.length > 0 && (
            <PopButton
              label={
                <>
                  <Plus size={14} strokeWidth={2} aria-hidden /> {t("ai.addApart")}
                </>
              }
              title={t("ai.addApart")}
              className="btn small access-add"
              align="start"
              width={300}
              sheet
            >
              {(close) => (
                <Finder
                  types={rest}
                  nameOf={nameOf}
                  onPick={(id) => {
                    close();
                    touch(id);
                  }}
                />
              )}
            </PopButton>
          )}
        </>
      )}
    </>
  );
}

/** The level of all the collections with none of their own; one that lets the models see more says of how many first. */
function ForAll({ level, changed }: { level: AiLevel; changed: (level: AiLevel) => void }) {
  const t = useStore((s) => s.t);
  /** What is asked, over what the server has: the level chosen and, when it opens some, how many and which. */
  const [asked, setAsked] = useState<(LevelForAll & { n?: number }) | null>(null);
  const change = async (want: LevelForAll) => {
    setAsked(want);
    const ok = await changeVisibilityForAll(
      want,
      (n, opens) => setAsked({ level: want.level, n, opens }),
      (level) => {
        setAsked(null);
        changed(level);
      },
    );
    if (!ok) setAsked(null);
  };
  const now = asked?.level ?? level;
  return (
    <div className="access">
      <div className="setting">
        <div className="setting-label">
          <span>{t("ai.all")}</span>
        </div>
        <div className="setting-control">
          <select
            className="input auto-width"
            aria-label={t("ai.all")}
            title={t(`ai.level.${now}.help`)}
            value={now}
            onChange={(e) => {
              const to = e.target.value as AiLevel;
              if (to === level) setAsked(null);
              else void change({ level: to });
            }}
          >
            {/* «Privada» is locked, and unlocked one by one on its own page: never all at once. */}
            {AI_LEVELS.filter((l) => l !== "private").map((l) => (
              <option key={l} value={l}>
                {t(`ai.level.${l}`)}
              </option>
            ))}
          </select>
        </div>
      </div>
      {asked?.n !== undefined && (
        <div className="setting access-opens" role="alert">
          <span>{t("ai.opens", { n: asked.n })}</span>
          <div className="setting-control with-gap">
            <button type="button" className="btn small" onClick={() => setAsked(null)}>
              {t("protect.cancel")}
            </button>
            <button
              type="button"
              className="btn primary small"
              onClick={() => void change({ level: asked.level, opens: asked.opens })}
            >
              {t("ai.open")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** A collection's level: its own, or as the rest or the collection it is in, never more open than that one. */
function LevelSelect({
  of,
  mother,
  follows,
  onChange,
}: {
  of: Visibility;
  mother: string | undefined;
  /** Whether the server knows of one with no level of its own. */
  follows: boolean;
  onChange: (level: AiLevel | null) => void;
}) {
  const t = useStore((s) => s.t);
  const own = !follows || of.own === of.level;
  return (
    <select
      className="input auto-width"
      aria-label={of.name}
      disabled={of.level === "private"}
      // What the level chosen means, said nowhere else here (problem 445).
      title={t(of.level === "private" ? "protect.lockedHere" : `ai.level.${of.level}.help`)}
      value={own ? of.level : ""}
      onChange={(e) => onChange((e.target.value || null) as AiLevel | null)}
    >
      {follows && of.level !== "private" && <option value="">{asRest(t, of.rest, mother)}</option>}
      {/* A locked one has nothing else to choose here. */}
      {AI_LEVELS.filter((l) => of.level !== "private" || l === "private").map((l) => (
        <option key={l} value={l} disabled={!!of.under && closed(l) < closed(of.rest)}>
          {t(`ai.level.${l}`)}
        </option>
      ))}
    </select>
  );
}

/** «Como todas (Visible)», or as the collection it is in. */
export const asRest = (
  t: ReturnType<typeof useStore.getState>["t"],
  rest: AiLevel,
  mother: string | undefined,
) => {
  const level = t(`ai.level.${rest}`);
  return mother ? t("ai.asMother", { name: mother, level }) : t("ai.asAll", { level });
};

/** The rest of the collections, found by their name: an account has tens. */
function Finder({
  types,
  nameOf,
  onPick,
}: {
  types: readonly Visibility[];
  nameOf: (id: string | undefined) => string | undefined;
  onPick: (id: string) => void;
}) {
  const t = useStore((s) => s.t);
  const [q, setQ] = useState("");
  const search = useRef<HTMLInputElement>(null);
  // Once the box shows: one still hidden while it is placed takes no focus.
  useEffect(() => {
    const id = requestAnimationFrame(() => search.current?.focus());
    return () => cancelAnimationFrame(id);
  }, []);
  const want = fold(q.trim());
  const found = types.filter((v) => !want || fold(v.name).includes(want));
  return (
    <div className="menu-list scroll" role="menu">
      <input
        ref={search}
        className="input small db-find"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t("ai.find")}
        aria-label={t("ai.find")}
      />
      {found.length === 0 ? (
        <div className="muted small db-note">{t("find.none")}</div>
      ) : (
        found.map((v) => (
          <MenuRow key={v.id} label={v.name} sub={nameOf(v.under)} onClick={() => onPick(v.id)} />
        ))
      )}
    </div>
  );
}
