import { describe, expect, it } from "vitest";
import { composeTerms, recordText, resultText, rival, secondsLeft, stageText, termsLines, wonShare } from "./duels";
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
  rating_change: null,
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
    expect(termsLines(mirror, "me", name)).toEqual(["First to 100 creep score wins", "Both on Ahri"]);
    expect(rival(set, "them").name).toBe("Me");
  });

  it("counts a challenge down from a minute", () => {
    expect(secondsLeft(duel(), 1_000_000)).toBe(60);
    expect(secondsLeft(duel(), 1_045_500)).toBe(15);
    expect(secondsLeft(duel(), 1_100_000)).toBe(0);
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
        standing: { player: { puuid: "me", name: "Me" }, rating: 1200, record: { wins: 0, losses: 0 }, rank: null },
        record: { wins: 0, losses: 0 },
        versus: [],
      },
    });
    expect(stageText(view("inviting"))).toBe("Lobby made. Waiting for Mako to join.");
    expect(stageText(view("playing"))).toBe("Playing. Rift is refereeing.");
    expect(stageText(view(null))).toBe("Open the League client to play Mako.");
  });

  it("tells a result with what it did to the rating", () => {
    expect(resultText(duel({ state: "finished", winner: "me", rating_change: [20, -20] }), "me")).toEqual({
      title: "Duel won",
      line: "You beat Mako. +20 rating.",
    });
    expect(resultText(duel({ state: "finished", winner: "me", rating_change: [20, -20] }), "them")).toEqual({
      title: "Duel lost",
      line: "You lost to Me. −20 rating.",
    });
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
