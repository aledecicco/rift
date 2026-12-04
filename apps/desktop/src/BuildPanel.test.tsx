import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test } from "vitest";
import { BuildPanel, maxOrder } from "./BuildPanel";
import { ahriBuild } from "./testing/fixtures";
import type { Role } from "./types";

afterEach(() => {
  cleanup();
  clearMocks();
});

function serve(fail?: string) {
  const asked: unknown[] = [];
  mockIPC((cmd, args) => {
    if (cmd !== "build") throw new Error(`unexpected command ${cmd}`);
    asked.push(args);
    if (fail) throw fail;
    return ahriBuild((args as { role: Role }).role);
  });
  return asked;
}

const names = (list: string) =>
  within(screen.getByRole("list", { name: list }))
    .getAllByRole("listitem")
    .map((li) => li.textContent?.trim());

describe("BuildPanel", () => {
  test("shows runes, spells, items and skill order for the most played role", async () => {
    const asked = serve();
    render(() => <BuildPanel slug="Ahri" version="16.23.1" rank="GOLD" roles={["MIDDLE", "UTILITY"]} />);

    expect(await screen.findByText("52.5% win rate · 4,000 games")).toBeTruthy();
    expect(asked).toEqual([{ slug: "Ahri", role: "MIDDLE", rank: "GOLD" }]);
    expect(names("Sorcery")).toEqual(["Sorcery", "Summon Aery", "Manaflow Band", "Transcendence", "Scorch"]);
    expect(names("Inspiration")).toEqual(["Inspiration", "Biscuit Delivery", "Cosmic Insight"]);
    expect(names("Shards")).toEqual(["Adaptive Force", "Adaptive Force", "Health"]);
    expect(names("Starting items")).toEqual(["Doran's Ring", "Health Potion"]);
    expect(names("Core items")).toEqual(["Luden's Echo", "Sorcerer's Shoes", "Rabadon's Deathcap", "Void Staff"]);
    expect(screen.getByText("Ignite")).toBeTruthy();
    expect(screen.getByText("Q › E › W")).toBeTruthy();

    const ultimate = screen.getByRole("rowheader", { name: "R" }).closest("tr") as HTMLElement;
    const levels = [...ultimate.querySelectorAll("td.taken")].map((td) => td.textContent);
    expect(levels).toEqual(["6", "11", "16"]);

    const srcs = [...document.querySelectorAll(".build img")].map((img) => img.getAttribute("src"));
    expect(srcs).toContain("https://ddragon.leagueoflegends.com/cdn/img/perk-images/Styles/7202_Sorcery.png");
    expect(srcs).toContain("https://ddragon.leagueoflegends.com/cdn/16.23.1/img/item/3089.png");
    expect(srcs).toContain("https://ddragon.leagueoflegends.com/cdn/16.23.1/img/spell/SummonerFlash.png");
  });

  test("switches role from the tabs", async () => {
    const asked = serve();
    const user = userEvent.setup();
    render(() => <BuildPanel slug="Ahri" version="16.23.1" rank="ALL" roles={["MIDDLE", "TOP"]} />);
    await screen.findByText("Ignite");

    await user.click(screen.getByRole("button", { name: "Top" }));
    expect(await screen.findByText("Teleport")).toBeTruthy();
    expect(asked).toContainEqual({ slug: "Ahri", role: "TOP", rank: "ALL" });
  });

  test("has no tabs for a single role", async () => {
    serve();
    render(() => <BuildPanel slug="Ahri" version="16.23.1" rank="ALL" roles={["MIDDLE"]} />);
    await screen.findByText("Ignite");
    expect(screen.queryByRole("button", { name: "Mid" })).toBeNull();
  });

  test("reports a build that cannot load", async () => {
    serve("unexpected data: unknown rune style");
    render(() => <BuildPanel slug="Ahri" version="16.23.1" rank="ALL" roles={["MIDDLE"]} />);
    expect(await screen.findByText(/Could not load the build\. .*unknown rune style/)).toBeTruthy();
  });
});

describe("maxOrder", () => {
  test("ranks basic abilities by when they reach rank 5", () => {
    expect(maxOrder(ahriBuild().skill_order)).toEqual(["Q", "E", "W"]);
    expect(maxOrder(["W", "W", "W", "W", "W", "E", "E", "E", "E", "E", "Q"])).toEqual(["W", "E", "Q"]);
  });

  test("puts abilities that never max last", () => {
    expect(maxOrder(["E", "Q"])).toEqual(["Q", "W", "E"]);
  });
});
