import { clock } from "./PacePanel";
import type { Benchmark, GameRecord, Goal } from "./types";

/** Deaths before ten minutes that set a laning phase back. */
export const EARLY_DEATHS = 2;
/** Deaths in a game that cost it more often than not. */
export const MANY_DEATHS = 7;
/** Share of the usual mid-game farm below which it is worth fixing. */
export const MID_GAME_SHARE = 0.8;

export interface OneThing {
  text: string;
  goal: Goal;
}

/**
 * The single biggest gap in a game, from the player's own CS and deaths against players on the
 * same champion and role, with the focus goal that works on it. `null` for a game with no clear gap.
 */
export function oneThing(game: GameRecord, benchmark: Benchmark | null, name: string): OneThing | null {
  const found: (OneThing & { weight: number })[] = [];
  const farms = game.role !== "UTILITY" && benchmark !== null;

  const atTen = game.cs[9];
  const usualAtTen = benchmark?.cs[9];
  if (farms && atTen !== undefined && usualAtTen && atTen < usualAtTen.low) {
    found.push({
      weight: (usualAtTen.mid - atTen) / usualAtTen.mid,
      text: `You had ${atTen} CS at 10:00. Players on ${name} usually have ${Math.round(usualAtTen.low)}–${Math.round(usualAtTen.high)}.`,
      goal: { kind: "cs_at_ten", target: Math.round(usualAtTen.mid) },
    });
  }

  const atTwenty = game.cs[19];
  const usualAtTwenty = benchmark?.cs[19];
  if (farms && atTen !== undefined && atTwenty !== undefined && usualAtTen && usualAtTwenty) {
    const mine = atTwenty - atTen;
    const usual = usualAtTwenty.mid - usualAtTen.mid;
    if (usual > 0 && mine < usual * MID_GAME_SHARE) {
      found.push({
        weight: 1 - mine / usual,
        text: `From 10 to 20 minutes you took ${mine} CS. Players on ${name} usually take ${Math.round(usual)}.`,
        goal: { kind: "cs_per_minute", target: Math.round((usualAtTwenty.mid / 20) * 10) / 10 },
      });
    }
  }

  const early = game.deaths.filter((d) => d.at < 600);
  if (early.length >= EARLY_DEATHS) {
    found.push({
      weight: 0.15 * early.length,
      text: `You died ${early.length} times before 10:00, at ${early.map((d) => clock(d.at)).join(", ")}.`,
      goal: { kind: "deaths_before_ten", max: 1 },
    });
  }

  if (game.deaths.length >= MANY_DEATHS) {
    found.push({
      weight: 0.05 * (game.deaths.length - 5),
      text: `You died ${game.deaths.length} times. Each one hands the enemy gold and time.`,
      goal: { kind: "deaths", max: Math.max(3, game.deaths.length - 3) },
    });
  }

  const [top] = found.sort((a, b) => b.weight - a.weight);
  return top ? { text: top.text, goal: top.goal } : null;
}
