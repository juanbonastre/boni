/**
 * A text pasted or dropped into a field with a limit (`maxLength`): the browser keeps what fits and says nothing (task
 * 217, problem 66). One listener for every field of the app, now and later, says that it was cut and at how many
 * characters; the clipboard still has it whole.
 */

/** A text field as this reads it. */
export interface Field {
  value: string;
  selectionStart: number | null;
  selectionEnd: number | null;
  /** -1: none. */
  maxLength: number;
}

/** The limit `text` passes when it goes in where the field's selection is; null when it fits or there is none. */
export function limitPassed(field: Field, text: string): number | null {
  if (field.maxLength < 0) return null;
  // Fields that give no selection (an e-mail's, a number's) are read as if nothing was chosen.
  const chosen = (field.selectionEnd ?? 0) - (field.selectionStart ?? 0);
  return field.value.length - chosen + text.length > field.maxLength ? field.maxLength : null;
}

/** Tells `say` the limit each time a paste or a drop is about to be cut. */
export function onCutPaste(doc: Document, say: (max: number) => void): void {
  doc.addEventListener("beforeinput", (e) => {
    if (e.defaultPrevented || !/^insertFrom(Paste|Drop)$/.test(e.inputType)) return;
    const el = e.target;
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return;
    const max = limitPassed(el, e.data ?? "");
    if (max !== null) say(max);
  });
}
