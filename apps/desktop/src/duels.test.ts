import { describe, expect, it } from "vitest";
import {
  composeTerms,
  recordText,
  resultText,
  rival,
  seasonName,
  seasonText,
  secondsLeft,
  stageText,
  termsLines,
  wonShare,
} from "./duels";
import type { Duel, DuelView } from "./types";

const duel = (over: Partial<Duel> = {}): Duel => ({
  id: "d",
  challenger: { puuid: "me", name: "Me" },
  opponent: { puuid: "them", name: "Mako" },
  terms: { rule: "CLASSIC", champions: { kind: "free" }, runes: null },
  state: "accepted",
  ranked: false,
  created_at: 1000,
  winner: null,
  void_reason: null,
  points_change: null,
  ...over,
});
const name = (id: number) => ({ 103: "Ahri", 238: "Zed" })[id] ?? `#${id}`;

describe("duels", () => {
  it("tells a duel's terms for the player reading them", () => {
    expect(termsLines(duel(), "me", name)).toEqual(["First blood, 100 CS or first tower, whichever comes first"]);
    const set = duel({
      terms: { rule: "FIRST_BLOOD", champions: { kind: "each", challenger: 103, opponent: 238 }, runes: [8112] },
    });
    expect(termsLines(set, "me", name)).toEqual([
      "First kill wins",
      "You on Ahri, Mako on Zed",
      "Runes set: both wear the challenger's page",
    ]);
    expect(termsLines(set, "them", name)[1]).toBe("You on Zed, Me on Ahri");
    const mirror = duel({ terms: { rule: "HUNDRED_CS", champions: { kind: "mirror", champion: 103 }, runes: null } });
    expect(termsLines(mirror, "me", name)).toEqual(["First to 100 CS wins", "Both on Ahri"]);
    expect(rival(set, "them").name).toBe("Me");
  });

  it("counts a challenge down from a minute", () => {
    expect(secondsLeft(duel(), 1_000_000)).toBe(60);
    expect(secondsLeft(duel(), 1_045_500)).toBe(15);
    expect(secondsLeft(duel(), 1_100_000)).toBe(0);
  });

  it("names a season and says where it is", () => {
    const season = {
      id: "2026-12",
      starts_at: 1_796_083_200,
      ends_at: 1_798_502_400,
      players: 12,
      needed: 20,
      joined: false,
    };
    expect(seasonName("2026-12")).toBe("December");
    expect(seasonText({ ...season, state: "sign_up" })).toBe("Starts 1 Dec · 12 joined");
    expect(seasonText({ ...season, state: "waiting" })).toBe("12 of 20 players to start");
    expect(seasonText({ ...season, state: "running", players: 326 })).toBe("326 players · ends 29 Dec");
  });

  it("tells where the duel that is on stands", () => {
    const view = (stage: DuelView["stage"]): DuelView => ({
      me: "me",
      stage,
      home: {
        incoming: [],
        outgoing: [],
        active: duel(),
        last: null,
        queued: false,
        season: {
          id: "2026-12",
          starts_at: 1_796_083_200,
          ends_at: 1_798_502_400,
          state: "running",
          players: 326,
          needed: 20,
          joined: true,
        },
        standing: null,
        placements: [],
        record: { wins: 0, losses: 0 },
        versus: [],
      },
    });
    expect(stageText(view("inviting"))).toBe("Lobby made. Waiting for Mako to join.");
    expect(stageText(view("playing"))).toBe("Playing. Rift is refereeing.");
    expect(stageText(view(null))).toBe("Open the League client to play Mako.");
  });

  it("tells a result with what it did to the season points", () => {
    expect(resultText(duel({ state: "finished", winner: "me", points_change: [3, -1] }), "me")).toEqual({
      title: "Duel won",
      line: "You beat Mako. +3 points.",
    });
    expect(resultText(duel({ state: "finished", winner: "me", points_change: [3, -1] }), "them")).toEqual({
      title: "Duel lost",
      line: "You lost to Me. −1 point.",
    });
    expect(resultText(duel({ state: "finished", winner: "them", points_change: [0, 3] }), "me").line).toBe(
      "You lost to Mako.",
    );
    expect(resultText(duel({ state: "finished", winner: "them" }), "me").line).toBe("You lost to Mako.");
    expect(
      resultText(duel({ state: "void", void_reason: "Mako did not wear the runes the duel was set to" }), "me"),
    ).toEqual({
      title: "Duel void",
      line: "It does not count: Mako did not wear the runes the duel was set to.",
    });
  });

  it("composes terms from the challenger's choices", () => {
    const picks = { mine: 103, theirs: 238 };
    expect(composeTerms("CLASSIC", "free", picks, null)).toEqual({
      rule: "CLASSIC",
      champions: { kind: "free" },
      runes: null,
    });
    expect(composeTerms("FIRST_BLOOD", "played", picks, [8112]).champions).toEqual({
      kind: "each",
      challenger: 103,
      opponent: 238,
    });
    expect(composeTerms("FIRST_BLOOD", "mirror", picks, []).champions).toEqual({ kind: "mirror", champion: 103 });
    expect(composeTerms("FIRST_BLOOD", "mirror", picks, []).runes).toBeNull();
  });

  it("tells a record and its share", () => {
    expect(recordText({ wins: 3, losses: 1 })).toBe("3–1");
    expect(wonShare({ wins: 3, losses: 1 })).toBe(75);
    expect(wonShare({ wins: 0, losses: 0 })).toBeNull();
  });
});
