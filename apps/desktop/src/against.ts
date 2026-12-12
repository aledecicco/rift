import type { Split } from "./comp";
import { whole } from "./format";
import type { Against, ItemEffect, Moved } from "./types";

/** One thing an item changes, as a label and its numbers. */
export interface EffectLine {
  label: string;
  text: string;
  /** Whether the line is about damage the player deals, damage they take, or their health. */
  kind: "dealt" | "taken" | "health";
}

/** A change as a signed whole percent: "+16%", "−12%". */
const percent = (c: Moved) => {
  const by = Math.round((c.after / c.before - 1) * 100);
  return `${by < 0 ? "−" : "+"}${Math.abs(by)}%`;
};
/** "148 to 171 (+16%)"; without the percent from nothing. */
const moved = (c: Moved) => `${whole(c.before)} to ${whole(c.after)}${c.before > 0 ? ` (${percent(c)})` : ""}`;

/**
 * What an item changes against the enemy team, as lines of a label and numbers, damage dealt
 * first: the attack damage and ability power as they land. A change too small to show in whole numbers is left out.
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

/**
 * Which of the options takes the most off the enemy team's damage for its gold, by item id, given
 * how that damage splits by type (`theirs`): the share of their damage each resist stops, physical
 * and magic each weighed by its part of what they deal. A fact beside the choices, told only when
 * at least two of them stop some and one stops more than the rest.
 */
export function mostForGold(options: Against["options"], theirs: Split | null = null): Map<number, string[]> {
  if (!theirs) return new Map();
  /** The share of one type's damage an item stops: 0 when it changes nothing. */
  const stops = (c: Moved | null) => (c && c.before > 0 ? 1 - c.after / c.before : 0);
  const [first, second] = options
    .flatMap((o) => {
      const off = theirs.physical * stops(o.effect.physical_taken) + theirs.magic * stops(o.effect.magic_taken);
      return off > 0 && o.item.gold > 0 ? [{ id: o.item.id, gain: off / o.item.gold }] : [];
    })
    .sort((a, b) => b.gain - a.gain);
  return first && second && first.gain > second.gain
    ? new Map([[first.id, ["Takes the most off their damage for its gold"]]])
    : new Map();
}
