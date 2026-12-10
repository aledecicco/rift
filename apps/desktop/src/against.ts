import type { ItemEffect, Moved } from "./types";

/** One thing an item changes, as a label and its numbers. */
export interface EffectLine {
  label: string;
  text: string;
  /** Whether the line is about damage the player deals, damage they take, or their health. */
  kind: "dealt" | "taken" | "health";
}

const whole = (n: number) => Math.round(n).toLocaleString("en-US");
/** A change as a signed whole percent: "+16%", "−12%". */
const percent = (c: Moved) => {
  const by = Math.round((c.after / c.before - 1) * 100);
  return `${by < 0 ? "−" : "+"}${Math.abs(by)}%`;
};
/** "148 to 171 (+16%)"; without the percent from nothing. */
const moved = (c: Moved) => `${whole(c.before)} to ${whole(c.after)}${c.before > 0 ? ` (${percent(c)})` : ""}`;

/**
 * What an item changes against the enemy team, as lines of a label and numbers, damage dealt
 * first. A change too small to show in whole numbers is left out.
 */
export function effectLines(effect: ItemEffect): EffectLine[] {
  const shows = (c: Moved | null): c is Moved => c !== null && whole(c.before) !== whole(c.after);
  const lines: EffectLine[] = [];
  if (shows(effect.physical_dealt)) {
    lines.push({ kind: "dealt", label: "Your AD after their armor", text: moved(effect.physical_dealt) });
  }
  if (shows(effect.magic_dealt)) {
    lines.push({ kind: "dealt", label: "Your AP after their magic resist", text: moved(effect.magic_dealt) });
  }
  if (shows(effect.physical_taken) && effect.physical_taken.before > 0) {
    lines.push({ kind: "taken", label: "Their AD after your armor", text: percent(effect.physical_taken) });
  }
  if (shows(effect.magic_taken) && effect.magic_taken.before > 0) {
    lines.push({ kind: "taken", label: "Their AP after your magic resist", text: percent(effect.magic_taken) });
  }
  if (shows(effect.health)) lines.push({ kind: "health", label: "Your health", text: moved(effect.health) });
  return lines;
}
