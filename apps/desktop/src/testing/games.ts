import type { Death, GameRecord, ScoreLine, ScoreTeam, Teams, TeamView } from "../types";
import { capsGame } from "./fixtures";

export const death = (overrides: Partial<Death> = {}): Death => ({
  at: 420,
  killer: "MonkeyKing",
  killer_level: 8,
  level: 8,
  enemies: 1,
  unspent_gold: 300,
  ...overrides,
});

const scoreLine = (overrides: Partial<ScoreLine>): ScoreLine => ({
  riot_id: null,
  champion: "Unknown",
  role: null,
  level: 9,
  kills: 0,
  deaths: 3,
  assists: 1,
  cs: 40,
  gold: null,
  damage: null,
  damage_taken: null,
  vision: null,
  wards_placed: null,
  wards_killed: null,
  items: [0, 0, 0, 0, 0, 0, 0],
  spells: null,
  skin: null,
  me: false,
  ...overrides,
});

/**
 * The scoreboard Caps kept of the game they won on Ahri in skin 14, from the red side, against
 * Someone's Wukong: the live game's last, which shows vision but no gold, damage, wards or spells.
 */
export const scoreboard = (): [ScoreTeam, ScoreTeam] => [
  {
    won: false,
    players: [
      scoreLine({ riot_id: { game_name: "Someone", tag_line: "EUW" }, champion: "MonkeyKing", role: "TOP" }),
      scoreLine({}),
    ],
  },
  {
    won: true,
    players: [
      scoreLine({
        riot_id: { game_name: "Caps", tag_line: "EUW" },
        champion: "Ahri",
        role: "MIDDLE",
        level: 16,
        kills: 5,
        deaths: 2,
        assists: 9,
        cs: 211,
        vision: 21,
        items: [3089, 0, 0, 0, 0, 0, 3340],
        skin: 14,
        me: true,
      }),
    ],
  },
];

/** The same scoreboard as `recorded_teams` resolves it for display. */
export const scoreboardTeams = (): Teams => {
  const side = (team: TeamView): TeamView => ({
    ...team,
    players: team.players.map((p) => ({
      ...p,
      skin: p.owner ? 14 : null,
      gold: null,
      damage: null,
      damage_taken: null,
      wards_placed: null,
      wards_killed: null,
      summoner_spells: [],
    })),
  });
  const [blue, red] = capsGame().teams;
  return [side(blue), side(red)];
};

/** A 30-minute Ahri game against Wukong, 7 CS a minute. */
export const game = (overrides: Partial<GameRecord> = {}): GameRecord => ({
  ended_at: 1_700_000_000_000,
  game_id: 42,
  champion: "Ahri",
  skin: null,
  role: "MIDDLE",
  opponent: "MonkeyKing",
  won: true,
  seconds: 1834,
  cs: Array.from({ length: 30 }, (_, i) => (i + 1) * 7),
  deaths: [],
  note: null,
  patch: "16.23",
  first_clear: [],
  player: { puuid: "puuid-me", region: "EUW1" },
  teams: null,
  badges: null,
  goal: null,
  ...overrides,
});
