import { cleanup, render, screen, within } from "@solidjs/testing-library";
import userEvent from "@testing-library/user-event";
import { createSignal } from "solid-js";
import { afterEach, describe, expect, test, vi } from "vitest";
import { TierList } from "./TierList";
import { tierRows } from "./tier";
import type { Catalog, RankFilter, Role, StatsSnapshot } from "./types";

const catalog: Catalog = {
  version: "16.23.1",
  patch: "16.23",
  champions: [
    { id: 103, slug: "Ahri", name: "Ahri", title: "", tags: ["Mage"], ratings: { attack: 3, magic: 8, defense: 4 } },
    {
      id: 62,
      slug: "MonkeyKing",
      name: "Wukong",
      title: "",
      tags: ["Fighter"],
      ratings: { attack: 8, magic: 2, defense: 5 },
    },
    { id: 238, slug: "Zed", name: "Zed", title: "", tags: ["Assassin"], ratings: { attack: 9, magic: 1, defense: 2 } },
  ],
};

// Ahri wins most, Wukong is played most, Zed is banned most and has too few games for a tier.
const snapshot: StatsSnapshot = {
  patch: "16.23",
  rank: "ALL",
  total_matches: 100_000,
  bans: [[238, 9_000]],
  rows: [
    { champion: 103, role: "MIDDLE", games: 20_000, wins: 10_800 },
    { champion: 62, role: "TOP", games: 40_000, wins: 19_600 },
    { champion: 238, role: "MIDDLE", games: 60, wins: 31 },
  ],
};

afterEach(cleanup);

function show(onRank = vi.fn<(rank: RankFilter) => void>(), onOpen = vi.fn<(slug: string) => void>()) {
  const [role, setRole] = createSignal<Role | null>(null);
  render(() => (
    <TierList
      catalog={catalog}
      rows={tierRows(catalog, snapshot)}
      role={role()}
      onRole={setRole}
      rank="ALL"
      onRank={onRank}
      onOpen={onOpen}
    />
  ));
  return { onRank, onOpen, user: userEvent.setup() };
}

const order = () =>
  screen
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getByRole("button").textContent?.trim());

const header = (name: string) => screen.getByRole("columnheader", { name });

describe("TierList", () => {
  test("opens on the tiers, best first, with rows too thin to place at the bottom", () => {
    show();
    expect(order()).toEqual(["Ahri", "Wukong", "Zed"]);
    expect(header("Tier").getAttribute("aria-sort")).toBe("descending");
    expect(header("Win rate").getAttribute("aria-sort")).toBe("none");
    expect(screen.queryByRole("columnheader", { name: "Games" }), "pick already says how often").toBeNull();
  });

  test("sorts a column high to low on the first click and low to high on the second", async () => {
    const { user } = show();

    await user.click(within(header("Pick")).getByRole("button"));
    expect(order()).toEqual(["Wukong", "Ahri", "Zed"]);
    expect(header("Pick").getAttribute("aria-sort")).toBe("descending");
    expect(header("Tier").getAttribute("aria-sort")).toBe("none");

    await user.click(within(header("Pick")).getByRole("button"));
    expect(order()).toEqual(["Zed", "Ahri", "Wukong"]);
    expect(header("Pick").getAttribute("aria-sort")).toBe("ascending");

    await user.click(within(header("Ban")).getByRole("button"));
    expect(order()[0]).toBe("Zed");
    expect(header("Ban").getAttribute("aria-sort")).toBe("descending");
  });

  test("shows each row's role, tier and rates as plain percentages", () => {
    show();
    const ahri = screen.getAllByRole("row")[1] as HTMLElement;
    expect(within(ahri).getByText("Mid")).toBeTruthy();
    expect(within(ahri).getByText("S")).toBeTruthy();
    expect(within(ahri).getByText("54.0%")).toBeTruthy();
    expect(within(ahri).getByText("20.0%")).toBeTruthy();
    expect(screen.queryByText(/±/)).toBeNull();
  });

  test("picks a rank in one click, with every rank on screen", async () => {
    const { user, onRank } = show();
    const ranks = within(screen.getByRole("group", { name: "Rank" }));
    expect(ranks.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "All ranks",
      "Iron",
      "Bronze",
      "Silver",
      "Gold",
      "Platinum",
      "Emerald",
      "Diamond",
      "Master",
      "Grandmaster",
      "Challenger",
    ]);
    expect(ranks.getByRole("button", { name: "All ranks" }).getAttribute("aria-pressed")).toBe("true");
    await user.click(ranks.getByRole("button", { name: "Grandmaster" }));
    expect(onRank).toHaveBeenCalledWith("GRANDMASTER");
  });

  test("opens a champion", async () => {
    const { user, onOpen } = show();
    await user.click(screen.getByRole("button", { name: "Wukong" }));
    expect(onOpen).toHaveBeenCalledWith("MonkeyKing");
  });
});
