import { preciseClock } from "./clear";
import { percent } from "./tier";
import type { Board, BoardUnit, Submitted } from "./types";

/** A board's number as it reads: 7, 71.5, 2.41, 950, 62%, 5:41.2. */
export const boardValue = (unit: BoardUnit, value: number) => {
  switch (unit) {
    case "share":
      return percent(value);
    case "seconds":
      return preciseClock(value);
    case "per_minute":
      return value < 10 ? value.toFixed(2) : Math.round(value).toLocaleString("en-US");
    case "count":
      return Number.isInteger(value) ? value.toLocaleString("en-US") : value.toFixed(1);
  }
};

/** Where a game put the player, best places first. */
const places = (boards: Board[]) =>
  boards
    .flatMap((b) => (b.yours ? [{ board: b, yours: b.yours }] : []))
    .sort((a, b) => a.yours.rank - b.yours.rank)
    .map(({ board, yours }) => `#${yours.rank} of ${board.players} for ${board.title.toLowerCase()}`);

export const SUBMITTED_TEXT = (s: Submitted) => {
  switch (s.kind) {
    case "placed": {
      const placed = places(s.boards);
      return placed.length > 0
        ? `On the boards: ${placed.join(", ")}. Every number is Riot's own record of the game.`
        : "Riot's record of this game has none of the numbers the boards rank.";
    }
    case "not_yet":
      return "Riot has not published this game yet. Try again in a few minutes.";
    case "rejected":
      return `Not taken: ${s.reason}.`;
    case "no_server":
      return "The boards need the Rift server, which this build does not reach.";
  }
};
