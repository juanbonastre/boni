/** What can be pressed on the screen now, and what is wrong with it whatever the screen is (walk.spec.ts). It runs in the page. */
export type Seen = {
  things: { role: string; name: string; x: number; y: number }[];
  wrong: [string, string][];
  busy: boolean;
  dialog: string;
};
export function look(): Seen {
  const wrong: [string, string][] = [];
  const W = innerWidth,
    H = innerHeight;
  const shown = (e: Element) => {
    const r = e.getBoundingClientRect();
    const c = getComputedStyle(e);
    return (
      r.width > 1 &&
      r.height > 1 &&
      c.visibility !== "hidden" &&
      Number(c.opacity) > 0.05 &&
      r.bottom > 0 &&
      r.top < H &&
      r.right > 0 &&
      r.left < W
    );
  };
  const nameOf = (e: Element) =>
    (
      e.getAttribute("aria-label") ||
      (e.getAttribute("aria-labelledby") ?? "")
        .split(" ")
        .map((i) => document.getElementById(i)?.textContent ?? "")
        .join(" ")
        .trim() ||
      ((e as HTMLInputElement).labels?.[0]?.textContent ?? "") ||
      (e as HTMLElement).innerText ||
      e.getAttribute("title") ||
      e.getAttribute("placeholder") ||
      e.querySelector("img")?.alt ||
      ""
    )
      .replace(/\s+/g, " ")
      .trim();
  const where = (e: Element) => {
    const c = (x: Element | null) =>
      x
        ? `${x.tagName.toLowerCase()}${typeof x.className === "string" && x.className ? `.${x.className.trim().split(/\s+/).slice(0, 2).join(".")}` : ""}`
        : "";
    return `${c(e.parentElement)} > ${c(e)}`;
  };
  const things: Seen["things"] = [];
  const SEL =
    "button, a[href], select, input, textarea, [role=button], [role=menuitem], [role=menuitemradio], [role=menuitemcheckbox], [role=tab], [role=option], [role=checkbox], [role=switch], [contenteditable=true]";
  for (const e of document.querySelectorAll(SEL)) {
    if (
      !shown(e) ||
      (e as HTMLButtonElement).disabled ||
      e.getAttribute("aria-disabled") === "true"
    )
      continue;
    const r = e.getBoundingClientRect();
    const x = Math.min(W - 2, Math.max(2, r.left + r.width / 2)),
      y = Math.min(H - 2, Math.max(2, r.top + Math.min(r.height / 2, 40)));
    const top = document.elementFromPoint(x, y);
    const tag = e.tagName.toLowerCase(),
      type = (e as HTMLInputElement).type;
    const name = nameOf(e);
    if (!name && type !== "hidden" && type !== "file" && !e.closest("[aria-hidden=true]"))
      wrong.push(["no-name", `${where(e)} in «${document.title.slice(0, 30)}»`]);
    // A select or a short field that does not show what it holds.
    if (tag === "select") {
      const c = document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
      const cs = getComputedStyle(e);
      c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const t = (e as HTMLSelectElement).selectedOptions[0]?.textContent ?? "";
      const room =
        r.width -
        Number.parseFloat(cs.paddingLeft) -
        Number.parseFloat(cs.paddingRight) -
        (cs.appearance === "none" ? 0 : 16);
      const need = c.measureText(t).width;
      if (need > room * 1.35 && need - room > 12)
        wrong.push([
          "cut-select",
          `${where(e)}: «${t}» needs ${Math.round(need)} px, has ${Math.round(room)}`,
        ]);
    }
    if (
      tag === "input" &&
      (type === "number" || type === "text") &&
      e.scrollWidth > e.clientWidth + 6 &&
      (e as HTMLInputElement).value.length <= 8 &&
      (e as HTMLInputElement).value
    )
      wrong.push(["cut-field", `${where(e)}: «${(e as HTMLInputElement).value}»`]);
    // A control that sticks out of the box it is in.
    let p = e.parentElement,
      loose = getComputedStyle(e).position !== "static";
    for (; p && !loose; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (/absolute|fixed|sticky/.test(cs.position)) loose = true;
      if (
        /auto|scroll|hidden|clip/.test(cs.overflowX) ||
        (Number.parseFloat(cs.borderRightWidth) > 0 &&
          cs.borderRightColor !== "rgba(0, 0, 0, 0)") ||
        cs.backgroundColor !== "rgba(0, 0, 0, 0)"
      )
        break;
    }
    if (p && !loose) {
      const b = p.getBoundingClientRect();
      if (
        getComputedStyle(p).overflowX === "visible" &&
        (r.right > b.right + 3 || r.left < b.left - 3) &&
        b.width > 40
      )
        wrong.push(["sticks-out", `${where(e)} «${name.slice(0, 40)}» out of ${where(p)}`]);
    }
    if (!top || !(e.contains(top) || top.contains(e) || top.closest("label")?.contains(e)))
      continue;
    things.push({
      role:
        tag === "select"
          ? "select"
          : (tag === "input" && !/^(checkbox|radio|button|submit|range|color|file)$/.test(type)) ||
              tag === "textarea" ||
              (e as HTMLElement).isContentEditable
            ? "text"
            : (e.getAttribute("role") ?? tag),
      name: type === "file" ? "elegir archivo" : name,
      x,
      y,
    });
  }
  if (document.documentElement.scrollWidth > W + 1)
    wrong.push(["scrolls-sideways", `page ${document.documentElement.scrollWidth} px in ${W}`]);
  // The keyboard goes where the eye can't see: the focus is under something else.
  const a = document.activeElement;
  if (
    a &&
    /^(INPUT|TEXTAREA)$|true/.test(
      a.tagName + ((a as HTMLElement).isContentEditable ? " true" : ""),
    ) &&
    !/checkbox|radio/.test((a as HTMLInputElement).type ?? "") &&
    shown(a)
  ) {
    const r = a.getBoundingClientRect();
    const x = r.left + Math.min(r.width / 2, 200),
      y = r.top + Math.min(r.height / 2, 20);
    if (x > 0 && y > 0 && x < W && y < H) {
      const t = document.elementFromPoint(x, y);
      if (
        t &&
        !a.contains(t) &&
        !t.contains(a) &&
        !t.closest("label, .toast, [role=status], header.m-top")
      )
        wrong.push(["focus-covered", `${where(a)} «${nameOf(a).slice(0, 30)}» under ${where(t)}`]);
    }
  }
  const text = document.body.innerText;
  for (const m of text.match(/\b(undefined|NaN|\[object Object\]|Invalid Date|null)\b/g) ?? [])
    wrong.push(["raw-word", m]);
  for (const m of text.match(/\b[a-z]+(\.[a-z_]+){2,}\b/g) ?? [])
    if (!/\.(com|org|es|net|edu|example)\b/.test(m)) wrong.push(["raw-key", m]);
  const ds = [...document.querySelectorAll("[role=dialog], dialog[open], .modal")].filter(shown);
  const d = ds.at(-1);
  return {
    things,
    wrong,
    busy: [...document.querySelectorAll("[aria-busy=true], .spinner, .skeleton")].some(shown),
    dialog: d
      ? (d.getAttribute("aria-label") ?? "dialog")
      : document.title.replace(/ · Boni$/, "").slice(0, 30),
  };
}
