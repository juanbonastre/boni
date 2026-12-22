import { useEffect } from "react";
import { host } from "../host.ts";

/**
 * In a browser, a reload or a closed tab asks first while something typed on the screen is saved nowhere: what a cell
 * cannot read yet, an automation changed elsewhere too, a proposal being corrected (task 211). The rest needs no
 * question: it is kept on the device as the window goes (store.ts). A form's panel says it in browserBack.ts. The apps
 * hide their window instead of closing it, and Boni Calendar's window is not Boni's to hold.
 */
let holding = 0;
const ask = (e: BeforeUnloadEvent) => e.preventDefault();

export function useAskBeforeLeaving(on: boolean) {
  useEffect(() => {
    if (!on || host.desktop || host.phone || host.embed) return;
    if (holding++ === 0) window.addEventListener("beforeunload", ask);
    return () => {
      if (--holding === 0) window.removeEventListener("beforeunload", ask);
    };
  }, [on]);
}
