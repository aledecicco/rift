import { cleanup, render, screen, within } from "@solidjs/testing-library";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ChampSelectPanel } from "./ChampSelectPanel";
import { catalog, midDraft } from "./testing/fixtures";

afterEach(cleanup);

const rows = (team: string) =>
  within(screen.getByRole("list", { name: team }))
    .getAllByRole("listitem")
    .map((li) =>
      [...li.children]
        .map((cell) => cell.textContent?.trim())
        .filter(Boolean)
        .join(" "),
    );

describe("ChampSelectPanel", () => {
  test("shows both teams with what each player has locked, hovered or planned", () => {
    render(() => <ChampSelectPanel select={midDraft()} catalog={catalog} onOpen={() => {}} />);

    expect(screen.getByText("Bans and picks")).toBeTruthy();
    expect(rows("Your team")).toEqual([
      "Top Ahri Hovering · You",
      "Jungle Picking…",
      "Mid Wukong Planned",
      "Bot Locked",
      "Support",
    ]);
    expect(rows("Enemy team")).toEqual(["Wukong Locked", "", "", "", ""]);
  });

  test("shows bans for each team, with a placeholder for unknown champions", () => {
    render(() => <ChampSelectPanel select={midDraft()} catalog={catalog} onOpen={() => {}} />);

    expect(within(screen.getByRole("list", { name: "Your bans" })).getByAltText("Wukong")).toBeTruthy();
    const enemy = within(screen.getByRole("list", { name: "Enemy bans" }));
    expect(enemy.getByAltText("Ahri")).toBeTruthy();
    expect(enemy.getByText("?")).toBeTruthy();
  });

  test("opens the build of the player's own champion and of any shown champion", async () => {
    const onOpen = vi.fn();
    const user = userEvent.setup();
    render(() => <ChampSelectPanel select={midDraft()} catalog={catalog} onOpen={onOpen} />);

    await user.click(screen.getByRole("button", { name: "Ahri build" }));
    await user.click(within(screen.getByRole("list", { name: "Enemy team" })).getByRole("button", { name: "Wukong" }));
    expect(onOpen.mock.calls).toEqual([["Ahri"], ["MonkeyKing"]]);
  });

  test("has no build shortcut before the player has a champion", () => {
    const select = midDraft();
    select.allies = select.allies.map((p) => (p.is_me ? { ...p, champion: null, pick: "none" } : p));
    render(() => <ChampSelectPanel select={select} catalog={catalog} onOpen={() => {}} />);
    expect(screen.queryByRole("button", { name: /build$/ })).toBeNull();
  });
});
