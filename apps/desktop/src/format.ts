// How Crit writes numbers and times. Every figure on screen goes through here, so two screens never
// write the same number two ways.

export const MINUTE_MS = 60_000;

/** A whole number with thousands separators: 12480.6 → "12,481". */
export const whole = (n: number) => Math.round(n).toLocaleString("en-US");

/** A share to one decimal: 0.5234 → "52.3%". */
export const percent = (share: number) => `${(share * 100).toFixed(1)}%`;

/** A share as a whole percent: 0.656 → "66%". */
export const wholePercent = (share: number) => `${Math.round(share * 100)}%`;

/** Seconds as minutes and seconds: 754 → "12:34". */
export const clock = (seconds: number) => {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** A count over a game's minutes, to one decimal; a game under a minute counts as one. */
export const perMinute = (count: number, seconds: number) => (count / Math.max(1, seconds / 60)).toFixed(1);

/** A count with its noun: "1 death", "1,204 players". */
export const plural = (n: number, one: string, many = `${one}s`) => `${whole(n)} ${n === 1 ? one : many}`;
