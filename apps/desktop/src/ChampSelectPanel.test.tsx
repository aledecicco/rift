import { cleanup, render, screen, within } from "@solidjs/testing-library";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ChampSelectPanel } from "./ChampSelectPanel";
import { catalog, midDraft } from "./testing/fixtures";
import { tipOf } from "./testing/tips";

afterEach(cleanup);

const rows = (team: string) =>
  within(screen.getByRole("list", { name: team }))
    .getAllByRole("listitem")
    .map((li) =>
      [...li.children]
        // A lane reads by its icon's name.
        .map((cell) => (cell.querySelector("[role=img]")?.getAttribute("aria-label") ?? cell.textContent)?.trim())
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

  test("says who is banning, and shows a teammate's hovered ban before it locks", async () => {
    const draft = midDraft();
    const select = {
      ...draft,
      allies: draft.allies.map((p, i) => ({ ...p, acting: "ban" as const, banning: i === 1 ? 62 : null })),
      enemies: draft.enemies.map((p) => ({ ...p, acting: "ban" as const })),
    };
    render(() => <ChampSelectPanel select={select} catalog={catalog} onOpen={() => {}} />);

    expect(rows("Your team").slice(0, 2)).toEqual(["Top Ahri Banning… · You", "Jungle Banning Wukong"]);
    expect(rows("Enemy team")[1]).toBe("Banning…");
    const hovered = screen.getByRole("list", { name: "Your bans" }).querySelector(".hovered");
    expect(await tipOf(hovered)).toBe("Wukong (hovered)");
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
    await user.click(within(screen.getByRole("list", { name: "Enemy bans" })).getByRole("button", { name: "Ahri" }));
    expect(onOpen.mock.calls).toEqual([["Ahri"], ["MonkeyKing"], ["Ahri"]]);
  });

  test("shows each teammate in the skin they chose and every enemy in the default", () => {
    render(() => <ChampSelectPanel select={midDraft()} catalog={catalog} onOpen={() => {}} />);

    const art = (team: string) =>
      [...screen.getByRole("list", { name: team }).querySelectorAll("img")].map((img) => img.getAttribute("src"));
    const tile = "https://ddragon.leagueoflegends.com/cdn/img/champion/tiles";
    expect(art("Your team")).toEqual([`${tile}/Ahri_14.jpg`, `${tile}/MonkeyKing_0.jpg`]);
    expect(art("Enemy team")).toEqual([`${tile}/MonkeyKing_0.jpg`]);
  });

  test("has no build shortcut before the player has a champion", () => {
    const select = midDraft();
    select.allies = select.allies.map((p) => (p.is_me ? { ...p, champion: null, pick: "none" } : p));
    render(() => <ChampSelectPanel select={select} catalog={catalog} onOpen={() => {}} />);
    expect(screen.queryByRole("button", { name: /build$/ })).toBeNull();
  });
});
