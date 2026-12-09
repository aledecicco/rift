import { describe, expect, test } from "vitest";
import { fingerprint } from "./fingerprint";
import { events, timeline } from "./testing/timelines";

describe("fingerprint", () => {
  test("scores each axis on a fixed scale", () => {
    const games = Array.from({ length: 10 }, () =>
      timeline({
        events: [...events("kill", 5), ...events("assist", 6, 3), ...events("death", 7), ...events("ward", 2, 15)],
      }),
    );
    const scores = Object.fromEntries((fingerprint(games) ?? []).map((f) => [f.axis.id, Number(f.score.toFixed(2))]));
    expect(scores).toEqual({
      farming: 0.7,
      aggression: 0.33,
      teamplay: 0.75,
      vision: 0.5,
      safety: 0.75,
      consistency: 1,
    });
  });

  test("waits for ten games, and scores nothing it cannot read as zero", () => {
    expect(fingerprint([timeline()])).toBeNull();
    const empty = Array.from({ length: 10 }, () => timeline({ me: [], duration: 600 }));
    expect(fingerprint(empty)?.map((f) => f.score)).toEqual([0, 0, 0, 0, 0, 0].map((x, i) => (i === 4 ? 1 : x)));
  });
});
