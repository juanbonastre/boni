// Plays a sound that the device has, one at a time: a test call (D-186), or one of Boni's voices before it is chosen (D-187).
import { useEffect, useRef, useState } from "react";
import type { Sound } from "../host.ts";

/** What plays stops as the screen goes. `K`: what tells one from another. */
export function usePlayer<K>() {
  const [playing, setPlaying] = useState<K | null>(null);
  /** It is asked for, and has not come. */
  const [coming, setComing] = useState(false);
  const out = useRef<AudioContext | null>(null);
  const end = () => {
    void out.current?.close().catch(() => undefined);
    out.current = null;
  };
  const stop = () => {
    end();
    setPlaying(null);
    setComing(false);
  };
  useEffect(() => end, []);
  /** "none": there is no sound of it; it ends as it begins to be heard. */
  const play = async (key: K, get: () => Promise<Sound | null>): Promise<"none" | "left" | ""> => {
    stop();
    // Made in the press itself: later the browser would not let it sound.
    const mine = new AudioContext();
    out.current = mine;
    setPlaying(key);
    setComing(true);
    const sound = await get().catch(() => null);
    // Another one, or none, was asked for while it came.
    if (out.current !== mine) return "left";
    if (!sound) {
      stop();
      return "none";
    }
    setComing(false);
    const buffer = mine.createBuffer(1, sound.pcm.length, sound.rate);
    buffer.getChannelData(0).set(Float32Array.from(sound.pcm, (v) => v / 32768));
    const from = mine.createBufferSource();
    from.buffer = buffer;
    from.connect(mine.destination);
    from.onended = () => out.current === mine && stop();
    from.start();
    return "";
  };
  return { playing, coming, play, stop };
}
