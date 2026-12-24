// What a screen reads from the server as it opens (Ajustes' sections, «Paquetes»): its value, why it failed, and again.
import { useEffect, useRef, useState } from "react";
import { ApiError } from "../core/api.ts";
import { failedOf, type NotLoaded } from "../core/notLoaded.ts";

/**
 * What a section shows, read as it opens: until it comes the section waits (`undefined`), and what could not be read is
 * said as what it was, never as another cause (problem 236), and asked again (`LoadFailed`).
 */
export function useRead<V>(read: () => Promise<V>) {
  const [value, setValue] = useState<V | undefined>(undefined);
  const [failed, setFailed] = useState<NotLoaded | null>(null);
  const live = useRef(true);
  const again = async () => {
    try {
      const v = await read();
      if (!live.current) return;
      setValue(v);
      setFailed(null);
    } catch (e) {
      if (live.current) setFailed(failedOf(e));
    }
  };
  useEffect(() => {
    live.current = true;
    void again();
    return () => {
      live.current = false;
    };
  }, []);
  return { value, setValue, failed: value === undefined ? failed : null, again };
}
/** `null` when the server says its agent is off (503 «agent-off»); any other failure is the caller's to say. */
export const offIsNull = <V>(asked: Promise<V>): Promise<V | null> =>
  asked.catch((e: unknown) => {
    if (e instanceof ApiError && e.code === "agent-off") return null;
    throw e;
  });
/** `null` from a server that does not know it yet, or with its agent off: the section goes without it. */
export const beforeIsNull = <V>(asked: Promise<V>): Promise<V | null> =>
  asked.catch((e: unknown) => {
    if (e instanceof ApiError && (e.status === 404 || e.code === "agent-off")) return null;
    throw e;
  });
