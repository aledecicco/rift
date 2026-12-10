import { cleanup, render, screen } from "@solidjs/testing-library";
import { afterEach, describe, expect, test } from "vitest";
import { death, game } from "./testing/games";
import { YourYear } from "./YourYear";

afterEach(cleanup);

const NOW = Date.UTC(2026, 11, 9, 12);
const name = (slug: string) => (slug === "MonkeyKing" ? "Wukong" : slug);

describe("YourYear", () => {
  test("shows the year as cards, each only when there is something to show", () => {
    const games = Array.from({ length: 20 }, (_, i) =>
      game({
        ended_at: Date.UTC(2026, 3, 1 + i, 12),
        champion: i < 6 ? "MonkeyKing" : "Ahri",
        won: i < 6 || i % 3 === 0,
        seconds: 1800,
        opponent: "Zed",
        deaths: [death({ killer: "Zed" })],
        first_clear: i === 0 ? [1, 2, 3, 4, 5, 191.2] : [],
      }),
    );
    render(() => <YourYear games={games} name={name} now={NOW} />);
    expect(screen.getByRole("heading").textContent).toBe("Your 2026");
    const cards = screen.getAllByRole("listitem").map((li) => li.textContent);
    // Zed is beaten 11 of 20 times: no nemesis.
    expect(cards).toEqual([
      "Games2010 hours",
      "Won55.0%11 games",
      "Your mainAhri14 games, 35.7% won",
      "Your bestWukong100.0% won in 6 games",
      "Longest win streak7games in a row",
      "Busiest monthApril20 games",
      "Killed you mostZed20 times",
      "Fastest full clear3:11.2on Wukong",
    ]);
  });

  test("names a nemesis the player rarely beats", () => {
    const games = Array.from({ length: 20 }, (_, i) =>
      game({ ended_at: Date.UTC(2026, 3, 1 + i, 12), won: i >= 4, opponent: i < 4 ? "Zed" : null, deaths: [] }),
    );
    render(() => <YourYear games={games} name={name} now={NOW} />);
    expect(screen.getByText("Your nemesis").parentElement?.textContent).toBe("Your nemesisZedbeaten 0 of 4 times");
  });

  test("shows nothing before twenty games this year", () => {
    const { container } = render(() => <YourYear games={[game()]} name={name} now={NOW} />);
    expect(container.textContent).toBe("");
  });
});
