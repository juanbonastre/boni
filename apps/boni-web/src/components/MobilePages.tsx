// The phone's «Páginas» tab (decided 2026-10-30): one's data on the phone, as lists for a finger.
import { useStore } from "../store.ts";
import { AutomationsView } from "./Later.tsx";
import { MobileLibrary, MobileList } from "./MobileLists.tsx";
import { PageView } from "./PageView.tsx";
import { RowView } from "./RowView.tsx";
import { SharedView } from "./SharedView.tsx";

/**
 * The phone's «Páginas» (decided 2026-10-30: the phone had no place to see one's data): the search, his pages
 * and his collections as grouped lists; a collection opens as a list of its records (a table does not fit a phone), a
 * record or a page to read first, its properties as chips. Back goes a step at a time.
 */
export function MobilePages() {
  const view = useStore((s) => s.view);
  if (view.kind === "collection") return <MobileList type={view.type} />;
  if (view.kind === "row")
    return (
      <div className="m-scroll m-row">
        <RowView mobile />
      </div>
    );
  if (view.kind === "shared")
    return (
      <div className="m-scroll">
        <SharedView key={`${view.owner}:${view.type}`} owner={view.owner} type={view.type} mobile />
      </div>
    );
  if (view.kind === "page")
    return (
      <div className="m-scroll m-row">
        <PageView />
      </div>
    );
  // «Automatizaciones»: its list, its map and one's page, to look at and run (edited on the computer).
  if (view.kind === "flows")
    return (
      <div className="m-scroll m-flows">
        <AutomationsView />
      </div>
    );
  return <MobileLibrary />;
}
