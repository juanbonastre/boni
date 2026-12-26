/** A widget with a view he saved (task 336): which view its chart's id names, and the file of the device it opens on. */
export interface ViewOf {
  type: string;
  view: string;
}
/** What it has for its chart, `@view:<collection>:<view>`: the server takes it as one (`VIEW`, v1/service.ts). */
const VIEW = /^@view:([A-Za-z0-9_-]{1,80}):(v_[a-z0-9]{1,24})$/;
export function viewOf(chart: string): ViewOf | null {
  const [, type, view] = VIEW.exec(chart) ?? [];
  return type && view ? { type, view } : null;
}
export const viewWidget = (v: ViewOf) => `@view:${v.type}:${v.view}`;

/** The list the device keeps of it. The shell knows it by how it begins, to take it away at sign-out (main.cjs). */
export const viewFile = (v: ViewOf) => `view-${v.type}.${v.view}.json`;
