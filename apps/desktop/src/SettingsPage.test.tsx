import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import userEvent from "@testing-library/user-event";
import { createSignal } from "solid-js";
import { afterEach, expect, test, vi } from "vitest";
import { SettingsPage } from "./SettingsPage";
import { DEFAULT_PREFS } from "./settings";
import type { Me, Prefs } from "./types";

afterEach(() => {
  cleanup();
  clearMocks();
});

const me: Me = { riot_id: { game_name: "Fennec", tag_line: "EUW" }, level: 31, profile_icon: 7, solo: null };

/** The page over settings that keep what is pressed, as the app does. */
function page(reset: () => void = () => {}) {
  mockIPC((cmd) => {
    if (cmd === "reset_overlay") return reset();
    return null;
  });
  const [prefs, setPrefs] = createSignal<Prefs>(DEFAULT_PREFS);
  const changes = vi.fn((next: Prefs) => setPrefs(next));
  render(() => <SettingsPage prefs={prefs()} me={me} onChange={changes} />);
  return { prefs, changes, user: userEvent.setup() };
}

const pressed = (group: string) =>
  within(screen.getByRole("group", { name: group }))
    .getAllByRole("button")
    .filter((b) => b.getAttribute("aria-pressed") === "true")
    .map((b) => b.textContent);

test("says whose settings they are and opens on Rift as it is", () => {
  page();
  expect(screen.getByText("Fennec#EUW")).toBeTruthy();
  for (const group of [
    "Your numbers",
    "Lane",
    "Jungle",
    "Build",
    "Power spikes",
    "Death recap",
    "Skill glow",
    "Follow the game",
  ])
    expect(pressed(group), group).toEqual(["On"]);
  expect(pressed("Visibility")).toEqual(["Normal"]);
  expect(pressed("Champion stats rank")).toEqual(["All ranks"]);
});

test("keeps each choice as it is pressed, leaving the others as they were", async () => {
  const { prefs, changes, user } = page();
  const press = (group: string, name: string) =>
    user.click(within(screen.getByRole("group", { name: group })).getByRole("button", { name }));

  await press("Lane", "Off");
  expect(changes).toHaveBeenLastCalledWith({ ...DEFAULT_PREFS, overlay_lane: false });
  expect(pressed("Lane")).toEqual(["Off"]);

  await press("Visibility", "Solid");
  await press("Skill glow", "Off");
  await press("Death recap", "Off");
  await press("Follow the game", "Off");
  await press("Champion stats rank", "Emerald");
  await press("Lane", "On");
  expect(prefs()).toEqual({
    ...DEFAULT_PREFS,
    overlay_rest: "solid",
    skill_glow: false,
    death_recap: false,
    follow_game: false,
    stats_rank: "EMERALD",
  });
});

test("puts the overlay's widgets back, and says when it could not", async () => {
  const reset = vi.fn();
  const { user } = page(reset);
  await user.click(screen.getByRole("button", { name: "Reset positions" }));
  expect(reset).toHaveBeenCalledOnce();
  expect((await screen.findByRole("status")).textContent).toBe("Positions reset.");

  reset.mockImplementation(() => {
    throw new Error("no window");
  });
  await user.click(screen.getByRole("button", { name: "Reset positions" }));
  expect(await screen.findByText("Could not reset positions.")).toBeTruthy();
});
