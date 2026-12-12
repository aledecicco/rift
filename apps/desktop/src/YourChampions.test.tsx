import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { afterEach, describe, expect, test, vi } from "vitest";
import { catalog, snapshot } from "./testing/fixtures";
import { game } from "./testing/games";
import type { GameRecord } from "./types";
import { YourChampions } from "./YourChampions";

afterEach(cleanup);

/** Games on a champion, oldest first, CS at 10 rising by 2 a game up to `top`. */
const learning = (champion: string, count: number, top: number, role: GameRecord["role"] = "MIDDLE") =>
  Array.from({ length: count }, (_, i) =>
    game({ champion, role, ended_at: i, won: i % 2 === 0, cs: [...Array(9).fill(0), Math.min(50 + i * 2, top)] }),
  );

describe("YourChampions", () => {
  test("draws each champion's curve, says when it clicked, and doctors the pool", () => {
    const games = [...learning("Ahri", 30, 76), ...learning("MonkeyKing", 40, 90, "TOP")].reverse();
    const onOpen = vi.fn();
    render(() => <YourChampions games={games} catalog={catalog} snapshot={snapshot} onOpen={onOpen} />);
    // The same cards as Home's, each with where its curve stands.
    const cards = [...document.querySelectorAll(".pool-card")];
    expect(cards.map((card) => card.textContent)).toEqual([
      "Wukong40 games50.0%Clicked around game 19",
      "Ahri30 games50.0%Clicked around game 13",
    ]);
    (cards[0] as HTMLElement).click();
    expect(onOpen).toHaveBeenCalledWith("MonkeyKing");
    expect(document.querySelectorAll(".sparkline polyline")).toHaveLength(2);
    expect(screen.getByText("A new champion usually clicks for you around game 13.")).toBeTruthy();
    const doctor = within(screen.getByRole("heading", { name: "Your Top pool" }).parentElement as HTMLElement);
    expect(doctor.getByText(/One champion in your Top pool/)).toBeTruthy();
  });

  test("says when the pool has no gap, and leaves supports' farm out", () => {
    const games = [
      ...learning("Ahri", 12, 70, "UTILITY"),
      ...learning("MonkeyKing", 4, 70, "UTILITY"),
      ...learning("Lux", 4, 70, "UTILITY"),
    ];
    const wide = {
      ...catalog,
      champions: [
        ...catalog.champions,
        { id: 99, slug: "Lux", name: "Lux", title: "", tags: ["Mage"], ratings: { attack: 2, magic: 9, defense: 2 } },
      ],
    };
    render(() => <YourChampions games={games} catalog={wide} snapshot={{ ...snapshot, bans: [] }} />);
    expect(screen.getByText("No gaps.")).toBeTruthy();
    expect(document.querySelectorAll(".curve .progress")).toHaveLength(0);
    expect(document.querySelector(".sparkline")).toBeNull();
  });

  test("tells climbing and steady curves apart, and names a champion to try", () => {
    const steady = Array.from({ length: 12 }, (_, i) =>
      game({ champion: "Lux", ended_at: 100 + i, won: true, cs: [...Array(9).fill(0), 70] }),
    );
    const games = [...learning("Ahri", 14, 200), ...steady].reverse();
    const wide = {
      ...catalog,
      champions: [
        ...catalog.champions,
        { id: 99, slug: "Lux", name: "Lux", title: "", tags: ["Mage"], ratings: { attack: 2, magic: 9, defense: 2 } },
        {
          id: 238,
          slug: "Zed",
          name: "Zed",
          title: "",
          tags: ["Mage", "Assassin"],
          ratings: { attack: 9, magic: 1, defense: 2 },
        },
      ],
    };
    const rows = [...snapshot.rows, { champion: 238, role: "MIDDLE" as const, games: 5_000, wins: 2_600 }];
    const { unmount } = render(() => (
      <YourChampions games={games} catalog={wide} snapshot={{ ...snapshot, bans: [], rows }} />
    ));
    expect(screen.queryByText(/^Try/)).toBeNull();
    unmount();

    render(() => <YourChampions games={games} catalog={wide} snapshot={{ ...snapshot, bans: [], rows }} online />);
    expect(screen.getByText("Still climbing")).toBeTruthy();
    expect(screen.getByText("Steady from the start")).toBeTruthy();
    expect(screen.getByText(/All your Mid champions deal mostly magic damage/)).toBeTruthy();
    expect(screen.getByText("Zed").closest("p")?.textContent).toBe(
      "Try Zed. A mage like Ahri, deals physical damage, and wins 52.0% as Mid this patch.",
    );
  });
});
