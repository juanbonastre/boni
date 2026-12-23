import { FileText, Library, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useBackLayer } from "../core/back.ts";
import { targetsOf } from "../core/pageTree.ts";
import { askMovePage, movePage, useStore } from "../store.ts";
import { useDialogFocus } from "./dialogFocus.ts";
import { pathOf, wordsOf } from "./findWords.ts";

/**
 * «Mover a…» of a page's menu (task 221, problem 144): the pages it may go under, as «Buscar» lists them, and the first
 * level; every word typed somewhere in a title narrows them, the arrows and Enter choose one. Without a mouse, and on
 * the phone, it is how a page is moved.
 */
export function MovePage() {
  const id = useStore((s) => s.movingPage);
  return id ? <Dialog key={id} id={id} /> : null;
}

function Dialog({ id }: { id: string }) {
  useBackLayer();
  const box = useDialogFocus<HTMLDivElement>();
  const t = useStore((s) => s.t);
  const pages = useStore((s) => s.pages) ?? [];
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const page = pages.find((p) => p.id === id);
  const untitled = t("page.untitled");
  const close = () => askMovePage(null);
  const found = useMemo(() => {
    const words = wordsOf(query);
    const has = (title: string) => words.every((w) => wordsOf(title).join(" ").includes(w));
    const top = page?.parent && has(t("tree.toRoot")) ? [null] : [];
    const under = targetsOf(pages, id)
      .filter((p) => has(p.title || untitled))
      .sort((a, b) => a.position - b.position);
    return [...top, ...under];
  }, [query, pages, id, page, t, untitled]);
  if (!page) return null;
  const go = (to: (typeof found)[number] | undefined) => {
    if (to === undefined) return;
    close();
    void movePage(id, to?.id ?? null, "inside");
  };
  return (
    <div
      className="find-scrim"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        className="find-box"
        role="dialog"
        aria-modal="true"
        aria-label={`${t("tree.moveTo")} ${page.title || untitled}`}
        ref={box}
        onKeyDown={(e) => {
          const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
          if (step) setActive((a) => (a + step + found.length) % (found.length || 1));
          else if (e.key === "Enter") go(found[active]);
          else if (e.key === "Escape") close();
          else return;
          e.preventDefault();
        }}
      >
        <div className="find-input">
          <Search size={16} strokeWidth={1.8} />
          <input
            data-first
            value={query}
            placeholder={t("page.moveFind")}
            aria-label={t("page.moveFind")}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
          />
        </div>
        <div className="find-list" role="listbox" aria-label={t("tree.moveTo")}>
          {found.length === 0 && <p className="find-none">{t("find.none")}</p>}
          {found.map((p, i) => {
            const path = p ? pathOf(p, pages, untitled) : "";
            return (
              <button
                key={p?.id ?? ""}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={i === active}
                className={`find-row${i === active ? " active" : ""}`}
                ref={(el) => {
                  if (i === active) el?.scrollIntoView({ block: "nearest" });
                }}
                onMouseEnter={() => setActive(i)}
                onClick={() => go(p)}
              >
                <span className="find-icon">
                  {p ? (
                    p.icon || <FileText size={15} strokeWidth={1.8} />
                  ) : (
                    <Library size={15} strokeWidth={1.8} />
                  )}
                </span>
                <span className={`find-name${!p || p.title ? "" : " untitled"}`}>
                  {p ? p.title || untitled : t("tree.toRoot")}
                </span>
                {path && <span className="find-path">{path}</span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
