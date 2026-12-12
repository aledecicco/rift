import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, test } from "vitest";
import { BadgeChips, BadgeRuns, YourBadges } from "./BadgePlates";
import { rarities } from "./badges";
import { own } from "./testing/timelines";
import { tipOf } from "./testing/tips";

afterEach(() => {
  cleanup();
  clearMocks();
});

const badge = (id: string, title = id) => ({ id, title, description: `${title} happened` });

describe("YourBadges", () => {
  test("tallies every badge with its runs, most earned first", () => {
    const [penta, dance, thief] = [badge("penta", "Penta"), badge("dance", "Dance Partner"), badge("thief", "Thief")];
    render(() => (
      <YourBadges
        games={[own(1, { badges: [penta] }), own(2, { badges: [penta, dance, thief] }), own(3, { badges: [penta] })]}
        rarity={new Map()}
      />
    ));
    const yours = screen.getByRole("region", { name: "Your badges" });
    expect(
      within(yours)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Penta×3Penta happened3 in a row", "Dance Partner×1Dance Partner happened", "Thief×1Thief happened"]);
  });

  test("shows a best run that has ended, and nothing without a badge", () => {
    const penta = { id: "penta", title: "Penta", description: "" };
    render(() => (
      <YourBadges
        games={[own(1, { badges: [penta] }), own(2, { badges: [penta] }), own(3, { badges: null })]}
        rarity={new Map()}
      />
    ));
    expect(screen.getByRole("region", { name: "Your badges" }).querySelector("li")?.textContent).toBe(
      "Penta×2Best run 2",
    );
    cleanup();

    const { container } = render(() => <YourBadges games={[own(1)]} rarity={new Map()} />);
    expect(container.textContent).toBe("");
  });
});

describe("YourBadges with rarity", () => {
  test("names how rare each badge is, and the ones still to earn by tier", async () => {
    const [penta, dance, thief, baron] = [
      badge("penta", "Penta"),
      badge("dance", "Dance Partner"),
      badge("thief", "Thief"),
      badge("solo-baron", "Solo Baron"),
    ];
    const rarity = rarities([
      { badge: penta, games: 8, of: 12_000 },
      { badge: dance, games: 60, of: 12_000 },
      { badge: thief, games: 400, of: 12_000 },
      { badge: baron, games: 2, of: 12_000 },
    ]);
    render(() => <YourBadges games={[own(1, { badges: [dance] }), own(2, { badges: [penta] })]} rarity={rarity} />);

    const yours = screen.getByRole("region", { name: "Your badges" });
    const shelf = within(yours).getAllByRole("list")[0] as HTMLElement;
    expect(
      within(shelf)
        .getAllByRole("listitem")
        .map((li) => li.querySelector(".rarity")?.textContent),
    ).toEqual(["epic1 in 200 games", "legendary1 in 1,500 games"]);
    const toEarn = within(yours).getByRole("list", { name: "Badges still to earn" });
    expect([...toEarn.children].map((tier) => tier.textContent)).toEqual([
      "rareThief 1 in 30 games",
      "legendarySolo Baron 1 in 6,000 games",
    ]);
    expect(await tipOf(toEarn.querySelector(".to-earn-badge")), "its name, then what it takes").toBe(
      "ThiefThief happened",
    );
  });

  test("shows no rarity without the stats server's counts", () => {
    render(() => <YourBadges games={[own(1, { badges: [badge("penta", "Penta")] })]} rarity={new Map()} />);
    const yours = screen.getByRole("region", { name: "Your badges" });
    expect(yours.querySelector(".rarity")).toBeNull();
    expect(within(yours).queryByRole("list", { name: "Badges still to earn" })).toBeNull();
  });
});

test("BadgeChips shortens a game's badges to a count of the rest", async () => {
  const { container } = render(() => <BadgeChips badges={[badge("A"), badge("B"), badge("C")]} max={2} />);
  expect(container.textContent).toBe("AB+1");
  expect(await tipOf(container.querySelector(".badge-chip"))).toBe("AA happened");
});

describe("BadgeRuns", () => {
  /** Six games, oldest first: each badge is earned in its run's length of last games; "Ended" only in the first two. */
  const runs: Record<string, number> = { Five: 5, Four: 4, Three: 3, Two: 2, One: 1 };
  const sixGames = () =>
    Array.from({ length: 6 }, (_, i) =>
      own(i + 1, {
        badges: [
          ...Object.entries(runs)
            .filter(([, length]) => i >= 6 - length)
            .map(([id]) => badge(id)),
          ...(i < 2 ? [badge("Ended")] : []),
        ],
      }),
    );

  test("shows the three longest runs up to the latest game", async () => {
    mockIPC((cmd) => {
      if (cmd === "timelines") return { available: true, missing: 0, games: sixGames() };
      throw new Error(`unexpected ${cmd}`);
    });
    render(() => <BadgeRuns />);
    const section = await screen.findByRole("region", { name: "Badge runs" });
    expect([...section.querySelectorAll(".third")].map((t) => t.textContent)).toEqual([
      "Five5 in a row",
      "Four4 in a row",
      "Three3 in a row",
    ]);
    expect(await tipOf(section.querySelector(".third"))).toBe("FiveFive happened");
  });

  test("stays away without a run, or without the Crit server", async () => {
    mockIPC((cmd) => {
      if (cmd === "timelines") return { available: true, missing: 0, games: [own(1, { badges: [badge("One")] })] };
      throw new Error(`unexpected ${cmd}`);
    });
    const { container } = render(() => <BadgeRuns />);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(container.textContent).toBe("");
    cleanup();

    mockIPC(() => {
      throw "no server";
    });
    const failed = render(() => <BadgeRuns />);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(failed.container.textContent).toBe("");
  });
});
