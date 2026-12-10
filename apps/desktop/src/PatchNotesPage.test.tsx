import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { PatchNotesPage } from "./PatchNotesPage";
import { catalog } from "./testing/fixtures";
import { game } from "./testing/games";
import type { GameRecord, PatchNotes } from "./types";

afterEach(() => {
  cleanup();
  clearMocks();
});

const notes: PatchNotes = {
  from: "16.22",
  to: "16.23",
  earlier: ["16.22", "16.21"],
  champions: [
    {
      id: 103,
      slug: "Ahri",
      name: "Ahri",
      new: false,
      changes: [{ what: "Base armor", before: "21", after: "18", verdict: "nerf" }],
    },
    {
      id: 62,
      slug: "MonkeyKing",
      name: "Wukong",
      new: false,
      changes: [
        { what: "Q cooldown", before: "9/8/7", after: "8/7/6", verdict: "buff" },
        { what: "R text", before: null, after: null, verdict: "changed" },
      ],
    },
  ],
  items: [
    {
      id: 3089,
      name: "Rabadon's Deathcap",
      new: false,
      changes: [{ what: "Cost", before: "3600", after: "3500", verdict: "buff" }],
    },
    { id: 6700, name: "New Item", new: true, changes: [] },
  ],
};

const older: PatchNotes = {
  from: "16.21",
  to: "16.22",
  earlier: ["16.21"],
  champions: [
    {
      id: 62,
      slug: "MonkeyKing",
      name: "Wukong",
      new: false,
      changes: [{ what: "E cooldown", before: "10", after: "9", verdict: "buff" }],
    },
  ],
  items: [],
};

function serve(mine: number[] | string, games: GameRecord[] = []) {
  mockIPC((cmd, args) => {
    if (cmd === "patch_notes") {
      const patch = (args as { patch: string | null }).patch;
      if (patch === "16.21") throw "Data Dragon did not answer";
      return patch === "16.22" ? older : notes;
    }
    if (cmd === "games") return [...games];
    if (cmd === "my_champions") {
      if (typeof mine === "string") throw mine;
      return mine;
    }
    throw new Error(`unexpected ${cmd}`);
  });
}

const page = (onOpen = () => {}) => render(() => <PatchNotesPage catalog={catalog} onOpen={onOpen} />);

const section = (name: string) => within(screen.getByRole("region", { name }));

describe("PatchNotesPage", () => {
  test("puts the champions you play first, with exact numbers and a verdict", async () => {
    serve([103, 1]);
    page();

    expect(await screen.findByText("What changed in 16.23")).toBeTruthy();
    const yours = section("Your champions");
    expect(yours.getByText("Ahri")).toBeTruthy();
    expect(yours.queryByText("Wukong")).toBeNull();
    const armor = yours.getByText("Base armor", { exact: false });
    expect(armor.className).toBe("change nerf");
    expect(armor.textContent).toBe("Nerf Base armor: 21 → 18");

    const others = section("Other champions");
    expect(others.getByText("Q cooldown", { exact: false }).textContent).toBe("Buff Q cooldown: 9/8/7 → 8/7/6");
    expect(others.getByText("R text", { exact: false }).textContent, "no numbers for a text change").toBe(
      "Changed R text",
    );
  });

  test("lists items, new ones included", async () => {
    serve([]);
    page();
    const items = await screen.findByRole("region", { name: "Items" });
    expect(within(items).getByText("Cost", { exact: false }).textContent).toBe("Buff Cost: 3600 → 3500");
    expect(within(items).getByText("New this patch")).toBeTruthy();
  });

  test("without a client, asks for it and lists every champion", async () => {
    serve([]);
    page();
    expect(await screen.findByText("Open the League client to see the champions you play here first.")).toBeTruthy();
    expect(section("Other champions").getByRole("heading", { name: "Champions" })).toBeTruthy();
  });

  test("says when none of your champions changed, and a client error counts as no client", async () => {
    serve([1]);
    const { unmount } = page();
    expect(await screen.findByText("None of your recent champions changed.")).toBeTruthy();
    unmount();

    serve("the client did not answer");
    page();
    expect(await screen.findByText("Open the League client to see the champions you play here first.")).toBeTruthy();
  });

  test("opens a champion's page", async () => {
    serve([]);
    const onOpen = vi.fn();
    page(onOpen);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Wukong" }));
    expect(onOpen).toHaveBeenCalledWith("MonkeyKing");
  });

  test("shows what the patch did to the player, on their own games either side of it", async () => {
    const played = (patch: string, results: boolean[], cs: number) =>
      results.map((won) => game({ patch, won, cs: Array.from({ length: 12 }, (_, i) => ((i + 1) * cs) / 10) }));
    serve(
      [103],
      [
        ...played("16.22", [true, true, true, false, true], 80),
        ...played("16.23", [false, false, true, false, false], 70),
        ...[...played("16.22", [true], 70), ...played("16.23", [true], 70)].map((g) => ({
          ...g,
          champion: "MonkeyKing",
        })),
      ],
    );
    page();
    const effect = await screen.findByRole("region", { name: "What it did to you" });
    expect(
      within(effect)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
      "a game a side says nothing yet, so Wukong is left out",
    ).toEqual(["AhriWin rate 80.0% → 20.0%CS at 10 80 → 705 games on 16.22 · 5 on 16.23"]);
  });

  test("lists earlier patches under this one, each opening its own changes", async () => {
    serve([103]);
    const onOpen = vi.fn();
    const user = userEvent.setup();
    page(onOpen);

    const earlier = await screen.findByRole("region", { name: "Earlier patches" });
    const heads = within(earlier).getAllByRole("button");
    expect(heads.map((b) => b.textContent)).toEqual(["Patch 16.22", "Patch 16.21"]);
    expect(heads[0]?.getAttribute("aria-expanded")).toBe("false");

    await user.click(heads[0] as HTMLElement);
    expect(heads[0]?.getAttribute("aria-expanded")).toBe("true");
    const patch = within(await screen.findByRole("region", { name: "Patch 16.22" }));
    expect((await patch.findByText("E cooldown", { exact: false })).textContent).toBe("Buff E cooldown: 10 → 9");
    expect(patch.getByText("None of your recent champions changed.")).toBeTruthy();
    await user.click(patch.getByRole("button", { name: "Wukong" }));
    expect(onOpen).toHaveBeenCalledWith("MonkeyKing");

    await user.click(heads[1] as HTMLElement);
    expect(
      await within(await screen.findByRole("region", { name: "Patch 16.21" })).findByText(
        "Could not compare patches. Data Dragon did not answer",
      ),
    ).toBeTruthy();

    await user.click(heads[0] as HTMLElement);
    expect(screen.queryByRole("region", { name: "Patch 16.22" })).toBeNull();
  });

  test("leaves the section out when the player has no games either side", async () => {
    serve([103], [game({ patch: null }), game({ patch: "16.23" })]);
    page();
    await screen.findByText("What changed in 16.23");
    expect(screen.queryByRole("region", { name: "What it did to you" })).toBeNull();
  });
});
