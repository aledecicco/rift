import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ProfilePage } from "./ProfilePage";
import { caps, catalog } from "./testing/fixtures";
import type { ProfileView } from "./types";

afterEach(() => {
  cleanup();
  clearMocks();
});

function serve(profile: ProfileView | string) {
  const calls: unknown[] = [];
  mockIPC((cmd, args) => {
    if (cmd !== "profile") throw new Error(`unexpected ${cmd}`);
    calls.push(args);
    if (typeof profile === "string") throw profile;
    return profile;
  });
  return calls;
}

const page = (onOpen = () => {}, onBack = () => {}) =>
  render(() => <ProfilePage region="EUW1" riotId="Caps#EUW" catalog={catalog} onBack={onBack} onOpen={onOpen} />);

describe("ProfilePage", () => {
  test("looks the player up and shows their rank", async () => {
    const calls = serve(caps());
    page();

    expect(await screen.findByText("#EUW")).toBeTruthy();
    expect(calls).toEqual([{ region: "EUW1", riotId: "Caps#EUW" }]);
    expect(screen.getByText("Level 412 · EUW1")).toBeTruthy();
    expect(screen.queryByText("Mock profile"), "a real profile").toBeNull();
    const solo = within(screen.getByRole("region", { name: "Ranked Solo/Duo" }));
    expect(solo.getByText("Gold II · 54 LP")).toBeTruthy();
    expect(solo.getByText("120W 110L · 52.2%")).toBeTruthy();
  });

  test("lists recent games newest first with result, score, farm and build", async () => {
    serve(caps());
    page();

    const games = within(await screen.findByRole("list", { name: "Match history" })).getAllByRole("listitem", {
      name: (_, el) => el.classList.contains("match"),
    });
    expect(games.map((g) => g.className)).toEqual(["match win", "match loss"]);
    const [won, lost] = games.map((g) => within(g as HTMLElement));
    expect(won?.getByText("Victory")).toBeTruthy();
    expect(won?.getByText("Ranked Solo/Duo")).toBeTruthy();
    expect(won?.getByText("28:14 · 1 h ago")).toBeTruthy();
    expect(won?.getByText("5 / 2 / 9")).toBeTruthy();
    expect(won?.getByText("7.0 KDA")).toBeTruthy();
    expect(won?.getByText("7.5/min")).toBeTruthy();
    expect(won?.getByAltText("Ignite")).toBeTruthy();
    expect(
      within(won?.getByRole("list", { name: "Items" }) as HTMLElement)
        .getAllByRole("img")
        .map((i) => i.getAttribute("alt")),
    ).toEqual(["Rabadon's Deathcap", "Stealth Ward"]);
    expect(lost?.getByText("ARAM")).toBeTruthy();
    expect(lost?.getByText("Perfect KDA")).toBeTruthy();
    expect(lost?.getByText("20:00 · 1 d ago")).toBeTruthy();
    expect(screen.getByText("1W 1L")).toBeTruthy();
  });

  test("opens a played champion and goes back", async () => {
    serve(caps());
    const onOpen = vi.fn();
    const onBack = vi.fn();
    const user = userEvent.setup();
    page(onOpen, onBack);

    await user.click(await screen.findByRole("button", { name: /Wukong/ }));
    await user.click(screen.getByRole("button", { name: "← All champions" }));
    expect(onOpen).toHaveBeenCalledWith("MonkeyKing");
    expect(onBack).toHaveBeenCalledOnce();
  });

  test("marks remakes and leaves them out of the record", async () => {
    const profile = caps();
    profile.matches[1] = { ...profile.matches[1], remake: true } as (typeof profile.matches)[number];
    serve(profile);
    page();

    expect(await screen.findByText("Remake")).toBeTruthy();
    expect(screen.getByText("Remake").closest("li")?.className).toBe("match remake");
    expect(screen.getByText("1W 0L")).toBeTruthy();
  });

  test("labels made-up profiles", async () => {
    serve({ ...caps(), mocked: true });
    page();
    expect(await screen.findByText("Mock profile")).toBeTruthy();
  });

  test("says when a player is unranked or has no games", async () => {
    serve({ ...caps(), ranked: [], matches: [] });
    page();
    expect(await screen.findByText("Unranked this season")).toBeTruthy();
    expect(screen.getByText("No recent games")).toBeTruthy();
  });

  test("shows the server's reason when the lookup fails", async () => {
    serve("no player Caps#EUW on this server");
    page();
    expect(await screen.findByText("Could not load this player. no player Caps#EUW on this server")).toBeTruthy();
  });
});
