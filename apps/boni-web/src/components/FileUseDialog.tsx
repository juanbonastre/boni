/**
 * Files about to be deleted that pages show (task 211, problem 9): in how many, and the owner's word before they go.
 * Without them those pages say «Este fichero ya no está». On the computer and on the phone; Esc keeps the files.
 */
import { type State, useStore } from "../store.ts";
import { Modal } from "./AutomationPublish.tsx";
import { useDialogFocus } from "./dialogFocus.ts";

export function FileUseDialog() {
  const use = useStore((s) => s.fileUse);
  return use && <Asked use={use} />;
}

function Asked({ use }: { use: NonNullable<State["fileUse"]> }) {
  const t = useStore((s) => s.t);
  const focus = useDialogFocus<HTMLDivElement>();
  const title = t(use.files === 1 ? "file.inUse" : "file.inUseN");
  return (
    <Modal label={title} title={title} onClose={() => use.answer(false)}>
      <div className="modal-body">
        <p>{use.pages === 1 ? t("file.usedOne") : t("file.used", { n: use.pages })}</p>
      </div>
      <div className="modal-actions" ref={focus}>
        <button type="button" className="btn" data-first onClick={() => use.answer(false)}>
          {t("editor.cancel")}
        </button>
        <button type="button" className="btn danger" onClick={() => use.answer(true)}>
          {t("db.delete")}
        </button>
      </div>
    </Modal>
  );
}
