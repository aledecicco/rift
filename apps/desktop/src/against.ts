import type { Against, ItemEffect, Moved } from "./types";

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
 * first: with the champion's abilities known, what they and an attack deal; without, the attack
 * damage and ability power as they land. A change too small to show in whole numbers is left out.
 */
export function effectLines(effect: ItemEffect): EffectLine[] {
  const shows = (c: Moved | null): c is Moved => c !== null && whole(c.before) !== whole(c.after);
  const lines: EffectLine[] = [];
  const worked = effect.combo !== null || effect.per_second !== null;
  if (shows(effect.combo)) {
    lines.push({ kind: "dealt", label: "Each ability once and an attack", text: moved(effect.combo) });
  }
  if (shows(effect.per_second)) {
    lines.push({ kind: "dealt", label: "Your damage a second", text: moved(effect.per_second) });
  }
  if (!worked && shows(effect.physical_dealt)) {
    lines.push({ kind: "dealt", label: "Your AD after their armor", text: moved(effect.physical_dealt) });
  }
  if (!worked && shows(effect.magic_dealt)) {
    lines.push({ kind: "dealt", label: "Your AP after their magic resist", text: moved(effect.magic_dealt) });
  }
  // With the enemy team's abilities known, what they and an attack deal stands in for the two
  // lines on their attack damage and ability power.
  if (shows(effect.combo_taken)) {
    lines.push({ kind: "taken", label: "Each of their abilities once and an attack", text: moved(effect.combo_taken) });
  }
  if (effect.combo_taken !== null) {
    if (shows(effect.health)) lines.push({ kind: "health", label: "Your health", text: moved(effect.health) });
    return lines;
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
 * Which of the options adds the most damage for its gold, by item id: the most to one of each
 * ability and an attack, and the most a second. A fact beside the choices, told only when at
 * least two of them add damage and one adds more than the rest.
 */
export function mostForGold(options: Against["options"]): Map<number, string[]> {
  const marks = new Map<number, string[]>();
  const measures = [
    ["combo", "Most combo damage for its gold"],
    ["per_second", "Most damage a second for its gold"],
  ] as const;
  for (const [key, label] of measures) {
    const gains = options
      .flatMap((o) => {
        const c = o.effect[key];
        return c && o.item.gold > 0 && c.after > c.before
          ? [{ id: o.item.id, gain: (c.after - c.before) / o.item.gold }]
          : [];
      })
      .sort((a, b) => b.gain - a.gain);
    const [first, second] = gains;
    if (first && second && first.gain > second.gain) marks.set(first.id, [...(marks.get(first.id) ?? []), label]);
  }
  return marks;
}
