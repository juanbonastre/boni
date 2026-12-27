/**
 * What the records a page's or a note's mentions named are called now, when they were renamed since (task 341, D-71):
 * asked as it opens, when its mentions change and when something is renamed, here or elsewhere (A-63). It is only what
 * is painted: the text keeps the title it was written with, so nothing is written in a note because a record of
 * another collection got another name.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { Named, Page } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { mentionedIn } from "../core/inline.ts";
import { askNamed, useStore } from "../store.ts";
import type { MentionNames } from "./runFormat.ts";
import { putQuietly, useOnScreen } from "./useOnScreen.ts";

type Block = Page["spec"]["blocks"][number];

/** What is asked while he writes waits for this pause. */
const PAUSE_MS = 600;
/** How often it is asked again when it did not come. */
const AGAIN_MS = 10_000;

const inBlock = new WeakMap<Block, readonly string[]>();
const NONE: readonly string[] = [];
/** The titles a block mentions, read once for as long as the block is the same (A-15). */
function mentions(b: Block): readonly string[] {
  if (!("text" in b) || typeof b.text !== "string" || b.type === "code") return NONE;
  let its = inBlock.get(b);
  if (!its) {
    its = mentionedIn(b.text);
    inBlock.set(b, its);
  }
  return its;
}

export function useMentionNames(blocks: readonly Block[]): MentionNames {
  const t = useStore((s) => s.t);
  const lost = useStore((s) => s.lost);
  const pages = useStore((s) => s.pages);
  const [now, setNow] = useState<ReadonlyMap<string, Named>>(new Map());
  const titles = useMemo(() => [...new Set(blocks.flatMap(mentions))], [blocks]);
  // A title has no line break: `readInline` takes none.
  const key = titles.join("\n");
  const last = useRef(key);
  last.current = key;
  const ask = async (put: (go: () => void) => void) => {
    if (!key) return;
    const got = await askNamed(key.split("\n"));
    // Another note, or other mentions since: theirs are on their way.
    if (last.current !== key) return;
    put(() => {
      if (got.made) made.current.set("names", got.made);
      else made.current.delete("names");
      setNow((had) => (same(had, got.now) ? had : got.now));
    });
  };
  const made = useOnScreen(() => ask(putQuietly));
  /** Something renamed in this window: a row of what it was made from, or a page. */
  const tick = useStore((s) =>
    (made.current.get("names")?.reads ?? []).reduce(
      (n, x) => n + (s.rowTicks[x] ?? 0),
      s.refreshTick,
    ),
  );
  const first = useRef(true);
  useEffect(() => {
    if (!key || lost) return;
    // With no answer the mentions say what is written, as always; and it is asked again, save of a server from before.
    const go = () =>
      ask((put) => put()).catch((e) => {
        if (left) return;
        if (!(e instanceof ApiError && e.status === 404)) timer = setTimeout(go, AGAIN_MS);
      });
    let left = false;
    let timer = setTimeout(go, first.current ? 0 : PAUSE_MS);
    first.current = false;
    return () => {
      left = true;
      clearTimeout(timer);
    };
  }, [key, lost, tick, pages]);
  return useMemo(
    () =>
      new Map(
        [...now].map(([title, x]) => [
          title,
          { title: x.title, tip: t("mention.said", { title }) },
        ]),
      ),
    [now, t],
  );
}

const same = (a: ReadonlyMap<string, Named>, b: ReadonlyMap<string, Named>) =>
  a.size === b.size &&
  [...b].every(([k, x]) => a.get(k)?.id === x.id && a.get(k)?.title === x.title);
