/** The dialogs that open over any screen, the computer's and the phone's: one that fails is closed, and the screen goes on. */
import {
  askMovePage,
  askShare,
  askYourViews,
  closeTrash,
  openFind,
  openSettings,
  useStore,
} from "../store.ts";
import { FileUseDialog } from "./FileUseDialog.tsx";
import { MovePage } from "./MovePage.tsx";
import { Part } from "./Part.tsx";
import { QuickFind, TrashDialog } from "./QuickFind.tsx";
import { SeriesDialog } from "./SeriesDialog.tsx";
import { SettingsModal } from "./SettingsModal.tsx";
import { ShareDialog } from "./ShareDialog.tsx";
import { LeavingDialog } from "./Waits.tsx";
import { YourViews } from "./YourViews.tsx";

export function Dialogs() {
  const settingsOpen = useStore((s) => s.settingsOpen);
  const findOpen = useStore((s) => s.findOpen);
  const trashOpen = useStore((s) => s.trash != null);
  const yours = useStore((s) => s.yourViews);
  const moving = useStore((s) => s.movingPage);
  const fileUse = useStore((s) => s.fileUse);
  const seriesAsk = useStore((s) => s.seriesAsk);
  const leaving = useStore((s) => s.leaving);
  const sharing = useStore((s) => s.sharing);
  return (
    <>
      {settingsOpen && (
        <Part look="over" close={() => openSettings(false)}>
          <SettingsModal />
        </Part>
      )}
      {findOpen && (
        <Part look="over" close={() => openFind(false)}>
          <QuickFind />
        </Part>
      )}
      {trashOpen && (
        <Part look="over" close={closeTrash}>
          <TrashDialog />
        </Part>
      )}
      {sharing !== null && (
        <Part look="over" close={() => askShare(null)}>
          <ShareDialog key={sharing} type={sharing} />
        </Part>
      )}
      {yours !== null && (
        <Part look="over" close={() => askYourViews(null)}>
          <YourViews at={yours} />
        </Part>
      )}
      <Part look="over" on={moving} close={() => askMovePage(null)}>
        <MovePage />
      </Part>
      <Part look="over" on={fileUse} close={() => fileUse?.answer(false)}>
        <FileUseDialog />
      </Part>
      <Part look="over" on={seriesAsk} close={() => seriesAsk?.answer(null)}>
        <SeriesDialog />
      </Part>
      <Part look="over" on={leaving} close={() => leaving?.answer(false)}>
        <LeavingDialog />
      </Part>
    </>
  );
}
