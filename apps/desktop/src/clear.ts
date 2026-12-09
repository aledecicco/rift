/** Camps in a full clear. */
export const FULL_CLEAR = 6;

/** A game time to the tenth of a second, as a clear is timed: 3:12.4. */
export const preciseClock = (seconds: number) => {
  const tenths = Math.round(seconds * 10);
  const whole = Math.floor(tenths / 10);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}.${tenths % 10}`;
};

/** Seconds ahead (negative) or behind, to the tenth: "−1.2 s". */
export const gap = (seconds: number) => {
  const tenths = Math.round(seconds * 10) / 10;
  return `${tenths > 0 ? "+" : tenths < 0 ? "−" : "±"}${Math.abs(tenths).toFixed(1)} s`;
};

export const fullClear = (camps: number[]): number | null => camps[FULL_CLEAR - 1] ?? null;
