/** The day of this device's clock, for what is drawn by it and stays on the screen past midnight. */
import { useEffect, useState } from "react";
import { today as deviceToday, untilTomorrow } from "./core/clock.ts";

/** This device's day, also once midnight passes or the app comes back on another one; `after`, how long past it, in ms. */
export function useDeviceDay(after = 50): string {
  const [day, setDay] = useState(() => deviceToday());
  useEffect(() => {
    let midnight: ReturnType<typeof setTimeout>;
    const look = () => {
      setDay(deviceToday());
      clearTimeout(midnight);
      midnight = setTimeout(look, untilTomorrow() + after);
    };
    look();
    document.addEventListener("visibilitychange", look);
    window.addEventListener("focus", look);
    return () => {
      clearTimeout(midnight);
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("focus", look);
    };
  }, [after]);
  return day;
}
