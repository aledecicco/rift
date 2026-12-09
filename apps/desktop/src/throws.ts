import type { OwnGame } from "./types";

/** The team's lead, in gold, that makes a loss a thrown game. */
export const LEAD = 1500;
/** Minutes the collapse is measured over. */
export const SPAN = 3;

export interface Throw {
  game: OwnGame;
  /** The client's game id, for the replay. */
  gameId: number | null;
  /** The largest lead and the minute it stood at. */
  peak: number;
  peakMinute: number;
  /** The minutes over which the lead fell the most, after the peak. */
  from: number;
  to: number;
  /** Gold the lead fell by over those minutes. */
  drop: number;
  /** The player's deaths and the objectives lost over those minutes. */
  deaths: number;
  objectivesLost: number;
}

/** The game id out of a match id, `EUW1_7400000001` → 7400000001. */
export const gameIdOf = (matchId: string) => {
  const id = Number(matchId.split("_")[1]);
  return Number.isSafeInteger(id) ? id : null;
};

/** Where each lost game with a real lead slipped away, the biggest collapse first. */
export function throws(games: OwnGame[]): Throw[] {
  return games
    .flatMap((game) => {
      const t = game.timeline;
      const lead = t.gold_lead;
      if (t.win || lead.length <= SPAN) return [];
      const peak = Math.max(...lead);
      if (peak < LEAD) return [];
      const peakIndex = lead.indexOf(peak);
      let worst = { at: peakIndex, drop: 0 };
      for (let i = peakIndex; i + SPAN < lead.length; i++) {
        const drop = (lead[i] as number) - (lead[i + SPAN] as number);
        if (drop > worst.drop) worst = { at: i, drop };
      }
      if (worst.drop <= 0) return [];
      // Lead index i is the end of minute i + 1.
      const [from, to] = [worst.at + 1, worst.at + 1 + SPAN];
      const inWindow = (at: number) => at >= from * 60_000 && at < to * 60_000;
      return [
        {
          game,
          gameId: gameIdOf(t.match_id),
          peak,
          peakMinute: peakIndex + 1,
          from,
          to,
          drop: worst.drop,
          deaths: t.events.filter((e) => e.kind === "death" && inWindow(e.at)).length,
          objectivesLost: t.events.filter(
            (e) => (e.kind === "monster" || e.kind === "building") && !e.ours && inWindow(e.at),
          ).length,
        },
      ];
    })
    .sort((a, b) => b.drop - a.drop);
}
