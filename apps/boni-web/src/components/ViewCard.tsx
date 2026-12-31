/**
 * A view he saved, in a widget of the computer (task 336): its first rows, in the order its table has them, each with
 * what the lists say of a record; one opens in Boni with a click. What it says is the server's or says of when it is.
 */
import { withoutButtons } from "@boni/views";
import { Fragment, type ReactNode, useCallback, useEffect, useMemo } from "react";
import {
  type DataRow,
  type DoneLook,
  doneClass,
  type ViewDrawn,
  type ViewFirst,
  type ViewLine,
} from "../core/agent.ts";
import { groupText } from "../core/cellText.ts";
import { fileName } from "../core/fileName.ts";
import { localeOf } from "../core/format.ts";
import { dayText, lineOf, moneyText } from "../core/recordLine.ts";
import type { ViewOf } from "../core/viewWidget.ts";
import { host } from "../host.ts";
import { memoriesKey, useStore, watchDay } from "../store.ts";
import { loadView, useShownView } from "../viewShown.ts";
import { OwnCards } from "./DatabaseBlock.tsx";
import { ListCard, NotHere, SinceWhen } from "./ListCard.tsx";

const LAYOUTS = ["table", "board", "list", "gallery"] as const;

export function ViewCard({
  of: { type, view },
  widgetMenu,
}: {
  of: ViewOf;
  widgetMenu: (close: () => void) => ReactNode;
}) {
  const t = useStore((s) => s.t);
  const { list, at, missed, kept, over } = useShownView();
  const again = useCallback(() => void loadView({ type, view }), [type, view]);
  const account = useStore(memoriesKey);
  // Any change of the account's records, and each minute's look of the widget, ask again.
  useEffect(() => {
    again();
    return watchDay(again);
  }, [again, account]);
  // A view that still has its layout's name says nothing by itself: its collection's goes first then.
  const plain = !!list && LAYOUTS.some((l) => t(`db.layouts.${l}`) === list.name);
  const name = (plain ? list.collection : list?.name) ?? t("widgets.view");
  const under = plain ? list.name : list?.collection;
  return (
    <ListCard
      label={under ? `${name} · ${under}` : name}
      title={
        <>
          <h3 className="card-title" title={name}>
            {name}
          </h3>
          {under && <p className="card-sub">{under}</p>}
        </>
      }
      widgetMenu={widgetMenu}
    >
      {over ? (
        <div className="card-empty muted day-empty">{t(`widgets.view.${over}`)}</div>
      ) : list ? (
        <Rows list={list} />
      ) : (
        <NotHere missed={missed} />
      )}
      {!over && <SinceWhen at={at} missed={missed} kept={kept} />}
    </ListCard>
  );
}

/** The rows in their order; those of a grouped table under each group's name. */
function Rows({ list }: { list: ViewFirst }) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  if (list.own && list.rows.length) return <Drawn list={list} own={list.own} />;
  const groups: { key?: string; name?: string; rows: ViewLine[] }[] = [];
  for (const r of list.rows) {
    const last = groups.at(-1);
    if (last && last.key === r.group?.key) last.rows.push(r);
    else groups.push({ ...r.group, rows: [r] });
  }
  const headed = (g: (typeof groups)[number]) =>
    list.by && g.key !== undefined
      ? groupText(list.by, g.key, g.name, t, localeOf(lang))
      : undefined;
  return (
    <div className="day-lists">
      {groups.map((g) => {
        const head = headed(g);
        return (
          <Fragment key={g.key ?? ""}>
            {head && <h4 className="day-group">{head}</h4>}
            <ul className="day-list" aria-label={head ?? list.name}>
              {g.rows.map((r) => (
                <Line key={r.id} row={r} files={list.files} look={list.look} lang={lang} />
              ))}
            </ul>
          </Fragment>
        );
      })}
      {!list.rows.length && <p className="day-none">{t("widgets.view.none")}</p>}
      {list.total > list.rows.length && (
        <p className="day-none">{t("db.left", { n: list.rows.length, all: list.total })}</p>
      )}
    </div>
  );
}

/** The rows as a view of his own draws them (docs/vistas.md §6), to look at: its buttons are pressed in Boni. */
function Drawn({ list, own }: { list: ViewFirst; own: ViewDrawn }) {
  const t = useStore((s) => s.t);
  const spec = useMemo(() => withoutButtons(own.spec), [own.spec]);
  const rows = useMemo(
    () => list.rows.map((r): DataRow => ({ id: r.id, values: r.values ?? {}, updated: 0 })),
    [list.rows],
  );
  return (
    <div className="day-lists own-widget">
      <OwnCards
        type={own.type}
        rows={rows}
        spec={spec}
        slots={own.slots}
        titles={own.titles}
        inside
        onOpen={(r) => host.desktop?.openMain(`note:${r.id}`)}
      />
      {list.total > list.rows.length && (
        <p className="day-none">{t("db.left", { n: list.rows.length, all: list.total })}</p>
      )}
    </div>
  );
}

/**
 * One row, all of it one button that opens it in Boni: its name and, beside it, its amount and its day, or a word of it
 * with neither. Read whole by its hint and its name for a screen reader, whatever is cut.
 */
function Line({
  row,
  files,
  look,
  lang,
}: {
  row: ViewLine;
  files: boolean;
  look: DoneLook | undefined;
  lang: string;
}) {
  const t = useStore((s) => s.t);
  const { says } = row;
  const day = says?.date && dayText(says.date, lang);
  // Its amount and its words: a name that is only a code gives way to them.
  const named = files ? fileName(row.title) : row.title;
  const line = lineOf(named, { ...says, date: undefined }, lang);
  const title = line.title || t("page.untitled");
  const amount = line.title === named && says?.amount ? moneyText(says.amount, lang) : "";
  const word = !says?.amount && !day ? line.sub : "";
  const whole = [title, amount, day, word, row.done && t("list.done")].filter(Boolean).join(" · ");
  return (
    <li className={`day-line view-line${doneClass(row.done, look)}`}>
      <button
        type="button"
        title={whole}
        aria-label={whole}
        onClick={() => host.desktop?.openMain(`note:${row.id}`)}
      >
        <span className="day-title">{title}</span>
        {amount && <span className={`day-when${day ? " view-amount" : ""}`}>{amount}</span>}
        {day && <span className="day-when">{day}</span>}
        {word && <span className="day-when view-word">{word}</span>}
      </button>
    </li>
  );
}
