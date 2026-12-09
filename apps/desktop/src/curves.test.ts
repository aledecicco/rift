import { describe, expect, test } from "vitest";
import { curves, progressOf, typicalClick } from "./curves";
import { game } from "./testing/games";

/** CS at 10 rising from 50 by 2 a game, then flat at `top`. */
const learning = (games: number, top: number) => Array.from({ length: games }, (_, i) => Math.min(50 + i * 2, top));

describe("progressOf", () => {
  test("finds the game from which farm stayed near its settled level", () => {
    expect(progressOf(learning(30, 76))).toEqual({ kind: "clicked", at: 13 });
  });

  test("tells still climbing, steady from the start, and too few games apart", () => {
    expect(progressOf(learning(14, 200))).toEqual({ kind: "climbing" });
    expect(progressOf(Array.from({ length: 20 }, (_, i) => 70 + (i % 3)))).toEqual({ kind: "steady" });
    expect(progressOf([50, 60, 70])).toEqual({ kind: "early" });
  });
});

describe("curves", () => {
  const played = (champion: string, cs: number[], role: "MIDDLE" | "UTILITY" = "MIDDLE") =>
    cs.map((atTen, i) => game({ champion, role, ended_at: i, won: i % 2 === 0, cs: [...Array(9).fill(0), atTen] }));

  test("follows each champion in play order, most played first, and leaves supports' farm out", () => {
    const games = [
      ...played("Ahri", learning(30, 76)),
      ...played("Zed", learning(12, 90)),
      ...played("Lux", [5, 6, 7], "UTILITY"),
    ];
    const all = curves([...games].reverse());
    expect(all.map((c) => [c.champion, c.games, c.progress.kind])).toEqual([
      ["Ahri", 30, "clicked"],
      ["Zed", 12, "climbing"],
      ["Lux", 3, "early"],
    ]);
    expect(all[0]?.rolling.length).toBe(26);
    expect(all[2]?.rolling).toEqual([]);
    expect(all[0]?.wins).toBe(15);
  });

  test("names the usual click once two champions have one", () => {
    const one = curves(played("Ahri", learning(30, 76)));
    expect(typicalClick(one)).toBeNull();
    const two = curves([...played("Ahri", learning(30, 76)), ...played("Zed", learning(40, 90))].reverse());
    expect(typicalClick(two)).toBe(13);
  });

  test("skips games without a role or a tenth minute", () => {
    const short = Array.from({ length: 3 }, (_, i) =>
      game({ champion: "Ahri", role: null, ended_at: i, cs: [1, 2, 3] }),
    );
    expect(curves(short)).toEqual([
      { champion: "Ahri", role: null, games: 3, wins: 3, rolling: [], progress: { kind: "early" } },
    ]);
    expect(typicalClick([])).toBeNull();
  });
});
