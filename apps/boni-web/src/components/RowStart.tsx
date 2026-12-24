/**
 * «Ejecutar automatización» of a row's menu (docs/automatizaciones.md §5.11, AU-138, phase F17): the automations open to
 * pages that ask for a row of its collection, started with it, and a new one made for it. What else one asks for is asked
 * there first. Asked of the server only as a menu opens (A-15); nothing on one from before it.
 */
import type { Cell } from "@boni/automations";
import { Plus, Workflow } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { loadPageLinks, newFromRow, startWithRow } from "../automations/pagePress.ts";
import { askedField } from "../automations/panel.ts";
import { DO } from "../automations/words.ts";
import { rowStarts, type Startable, type StartInput } from "../core/pageLinks.ts";
import { phoneLayout } from "../host.ts";
import { useStore } from "../store.ts";
import { TrialFields } from "./AutomationTest.tsx";
import { MenuRow, MenuSep } from "./Popover.tsx";

interface RowStart {
  automation: Startable;
  field: StartInput;
}
export interface RowStarts {
  /** The row's collection, by its key and as it is called. */
  of: { key: string; name: string };
  list: RowStart[];
  /** Still being asked: said greyed, so the menu does not move under the hand. */
  asking: boolean;
}

/** What a row of the collection with id `type` may start; null when the menu offers nothing. `open`: its menu is. */
export function useRowStarts(type: string, open = true): RowStarts | null {
  const of = useStore((s) => s.dataTypes?.find((d) => d.id === type));
  const links = useStore((s) => s.pageLinks);
  const [asked, setAsked] = useState(false);
  const mine = !!of && !of.system && !!of.key;
  useEffect(() => {
    if (!open || !mine) return;
    let live = true;
    void loadPageLinks().then(() => live && setAsked(true));
    return () => {
      live = false;
    };
  }, [open, mine]);
  if (!of?.key || !mine) return null;
  const asking = !links && !asked;
  const list = rowStarts(links, of.key);
  if (!asking && !links?.knows.includes("rows")) return null;
  // The phone makes no automation (AU-74): with none to start, there is nothing to offer.
  if (phoneLayout() && !list.length) return null;
  return { of: { key: of.key, name: of.name }, list, asking };
}

/** The automations to start with the row, in the place of its menu; one that asks for more, with its fields. */
export function RowStartList({
  starts,
  row,
  close,
}: {
  starts: RowStarts;
  row: string;
  close: () => void;
}) {
  const t = useStore((s) => s.t);
  const [chosen, setChosen] = useState<RowStart | null>(null);
  const [values, setValues] = useState<Record<string, Cell>>({});
  // The keyboard goes on in what takes the place of the menu; a finger's phone opens no keyboard by itself.
  const box = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!phoneLayout()) box.current?.querySelector<HTMLElement>("button, input, select")?.focus();
  }, [chosen]);
  const rest = (s: RowStart) => s.automation.inputs.filter((i) => i !== s.field);
  const go = (s: RowStart) => {
    close();
    void startWithRow(s.automation, row, {
      ...Object.fromEntries(rest(s).map((i) => [i.key, values[i.key] ?? null])),
      [s.field.key]: row,
    });
  };
  if (chosen)
    return (
      <form
        ref={(e) => {
          box.current = e;
        }}
        className="auto-trial-box in-menu"
        aria-label={chosen.automation.name}
        onSubmit={(e) => {
          e.preventDefault();
          go(chosen);
        }}
      >
        <p className="auto-pop-head">{chosen.automation.name}</p>
        <TrialFields
          t={t}
          fields={rest(chosen).map(askedField)}
          values={values}
          set={(key, value) => setValues((v) => ({ ...v, [key]: value }))}
        />
        <button type="submit" className="btn primary small" data-boni-action="automations.run">
          {t(DO.run)}
        </button>
      </form>
    );
  return (
    <div
      ref={(e) => {
        box.current = e;
      }}
      className="menu-list"
      role="menu"
      aria-label={t("row.start")}
    >
      {starts.list.map((s) => (
        <MenuRow
          key={s.automation.id}
          icon={<Workflow size={14} strokeWidth={1.8} />}
          label={s.automation.name}
          boniAction="automations.run"
          onClick={() => (rest(s).length ? setChosen(s) : go(s))}
        />
      ))}
      {!phoneLayout() && (
        <>
          {starts.list.length > 0 && <MenuSep />}
          <MenuRow
            icon={<Plus size={14} strokeWidth={1.8} />}
            label={t("button.flow.new")}
            boniAction="automations.create"
            onClick={() => {
              close();
              void newFromRow(starts.of);
            }}
          />
        </>
      )}
    </div>
  );
}
