// The same thing read more than once at a time, each answer in its own time: which answers are still worth showing.

/**
 * Called as a reading is asked for, gives what to call as its answer comes: false when the answer of one asked for
 * later is shown already, so what was read before never goes over what was read after.
 */
export function newest(): () => () => boolean {
  let asked = 0;
  let shown = 0;
  return () => {
    const mine = ++asked;
    return () => {
      if (mine < shown) return false;
      shown = mine;
      return true;
    };
  };
}
