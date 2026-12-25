/**
 * A page of the user's as its record says it (docs/extensiones.md 6): read the same way by the server and by a device
 * that opens it from its own copy without network (docs/datos.md §11.5).
 */
import { emptyPage, type PageSpec, type PageTemplate, pageErrors, withoutRetired } from "./page.ts";

export interface PageInfo {
  id: string;
  title: string;
  icon: string;
  parent: string | null;
  position: number;
  updated: number;
  template?: PageTemplate;
}
export interface Page extends PageInfo {
  spec: PageSpec;
  /**
   * The page's version in the store: a save that names it as its `base` is refused when the page changed since
   * («stale», task 209), so two windows never write over each other's text without knowing.
   */
  version: number;
  /**
   * What it keeps is not a page this version reads (one a newer Boni wrote, before going back to this): `spec` is empty
   * and nothing is written over what is kept (D-80).
   */
  unreadable?: true;
}

export function pageOfRecord(e: {
  id: string;
  values: Record<string, unknown>;
  updated: number;
  version: number;
}): Page {
  const x = e.values;
  let spec: PageSpec = emptyPage();
  let unreadable = !!x.f_spec;
  try {
    // Blocks of a kind that is no more are left out as it is read (the stored text changes on the next save).
    const s = withoutRetired(JSON.parse(String(x.f_spec ?? "")));
    if (!pageErrors(s).length) {
      spec = s as PageSpec;
      unreadable = false;
    }
  } catch {
    // Not even JSON: the same.
  }
  return {
    id: e.id,
    title: String(x.f_title ?? ""),
    icon: String(x.f_icon ?? ""),
    parent: typeof x.f_parent === "string" && x.f_parent ? x.f_parent : null,
    position: Number(x.f_position ?? 0) || 0,
    updated: e.updated,
    ...(spec.template ? { template: spec.template } : {}),
    spec,
    version: e.version,
    ...(unreadable ? { unreadable } : {}),
  };
}

export const pageInfoOf = ({ spec: _s, version: _v, unreadable: _u, ...rest }: Page): PageInfo =>
  rest;

/** The user's pages in the order the sidebar lists them. */
export const inPageOrder = <P extends PageInfo>(pages: readonly P[]): P[] =>
  [...pages].sort((a, b) => a.position - b.position || a.title.localeCompare(b.title, "es"));
