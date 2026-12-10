import { render } from "@solidjs/testing-library";
import { describe, expect, it } from "vitest";
import { Forecast } from "./Forecast";
import { catalog } from "./testing/fixtures";
import type { LengthStats, StatsSnapshot } from "./types";

const lengths = (champion: number, rates: number[]): LengthStats => ({
  champion,
  role: "MIDDLE",
  games: rates.map(() => 1_000),
  wins: rates.map((r) => r * 1_000),
});
const EARLY = [0.56, 0.54, 0.5, 0.47, 0.45];
const LATE = [0.44, 0.47, 0.5, 0.53, 0.56];
const [first] = catalog.champions;
const ahri = first?.id ?? 0;
const all = [ahri, 2, 3].map((c) => lengths(c, EARLY)).concat([4, 5, 6].map((c) => lengths(c, LATE)));
const snapshot: StatsSnapshot = {
  patch: "16.23",
  rank: "ALL",
  total_matches: 100_000,
  bans: [],
  rows: all.map((l) => ({ champion: l.champion, role: l.role, games: 5_000, wins: 2_500 })),
  lengths: all,
};
const picks = (ids: number[]) => ids.map((champion) => ({ champion, role: "MIDDLE" as const }));

describe("Forecast", () => {
  it("shows each team's win rate at each game length, the turn, and who the clock matters to", () => {
    const { getByRole, getAllByRole, queryByText } = render(() => (
      <Forecast allies={picks([ahri, 2, 3])} enemies={picks([4, 5, 6])} snapshot={snapshot} catalog={catalog} />
    ));
    const section = getByRole("region", { name: "The clock" });
    expect(section.textContent).toContain(
      "Your five win more of the games that end before 30:00. Past it, their five do.",
    );
    const rows = getAllByRole("row").map((r) => r.textContent);
    expect(rows[1]).toBe("Before 20:0056.0%44.0%");
    expect(rows[5]).toBe("35:00 on45.0%56.0%");
    expect(section.querySelectorAll("td.more")).toHaveLength(4);
    expect(section.textContent).toContain(
      `Your ${first?.name} wins 56.0% of games that end before 20:00, 45.0% of games that run past 35:00.`,
    );
    expect(queryByText("Now")).toBeNull();
  });

  it("marks the length the running game is in", () => {
    const { getByText } = render(() => (
      <Forecast
        allies={picks([ahri, 2, 3])}
        enemies={picks([4, 5, 6])}
        snapshot={snapshot}
        catalog={catalog}
        at={1_630}
      />
    ));
    const row = getByText("Now").closest("tr");
    expect(row?.getAttribute("aria-current")).toBe("true");
    expect(row?.textContent).toContain("25:00 to 30:00");
  });

  it("shows nothing before both teams have three champions", () => {
    const { queryByRole } = render(() => (
      <Forecast allies={picks([ahri, 2, 3])} enemies={picks([4, 5])} snapshot={snapshot} catalog={catalog} />
    ));
    expect(queryByRole("region", { name: "The clock" })).toBeNull();
  });
});
