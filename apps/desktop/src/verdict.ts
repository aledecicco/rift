/** How a slice of the player's games compares with the rest of them. */
export type Verdict = "better" | "worse" | "same";

/** Win-rate points a slice must sit above or below the rest to be called better or worse. */
export const MARGIN = 0.05;

export const verdictOf = (rate: number, other: number): Verdict =>
  rate - other >= MARGIN ? "better" : rate - other <= -MARGIN ? "worse" : "same";

/** A rate as a whole percent: 0.656 → "66%". */
export const whole = (rate: number) => `${Math.round(rate * 100)}%`;
