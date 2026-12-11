import { render, waitFor } from "@solidjs/testing-library";
import { mockIPC } from "@tauri-apps/api/mocks";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { DuelButton } from "./DuelButton";
import { DuelChallenge } from "./DuelChallenge";
import { DuelsPage } from "./DuelsPage";
import { catalog } from "./testing/fixtures";
import type { Duel, DuelView } from "./types";

const duel = (over: Partial<Duel> = {}): Duel => ({
  id: "d1",
  challenger: { puuid: "them", name: "Mako" },
  opponent: { puuid: "me", name: "Fennec" },
  terms: { rule: "FIRST_BLOOD", champions: { kind: "mirror", champion: 103 }, runes: null },
  state: "pending",
  ranked: false,
  created_at: 1000,
  winner: null,
  void_reason: null,
  rating_change: null,
  ...over,
});

const view = (home: Partial<DuelView["home"]> = {}): DuelView => ({
  me: "me",
  stage: null,
  home: {
    incoming: [],
    outgoing: [],
    active: null,
    last: null,
    queued: false,
    standing: { player: { puuid: "me", name: "Fennec" }, rating: 1284, record: { wins: 9, losses: 5 }, rank: 12 },
    record: { wins: 14, losses: 8 },
    versus: [{ opponent: { puuid: "them", name: "Mako" }, record: { wins: 2, losses: 1 }, last_at: 0 }],
    ...home,
  },
});

describe("duels", () => {
  it("shows a challenge over the app, with its terms, the record and a minute to answer", async () => {
    const user = userEvent.setup();
    const answers: unknown[] = [];
    mockIPC((cmd, args) => {
      if (cmd === "duel_answer") {
        answers.push(args);
        return duel({ state: "accepted" });
      }
      throw new Error(`unexpected ${cmd}`);
    });
    const { getByRole, getByText, queryByRole } = render(() => (
      <DuelChallenge view={view({ incoming: [duel()] })} catalog={catalog} now={() => 1_020_000} />
    ));
    expect(getByRole("alertdialog", { name: "Duel challenge from Mako" })).toBeTruthy();
    expect(getByText("First kill wins")).toBeTruthy();
    expect(getByText("Both on Ahri")).toBeTruthy();
    expect(getByText("You are 2–1 against them")).toBeTruthy();
    expect(getByRole("timer", { name: "40 seconds to answer" })).toBeTruthy();
    await user.click(getByRole("button", { name: "Accept" }));
    expect(answers).toEqual([{ id: "d1", answer: "accept" }]);

    const none = render(() => <DuelChallenge view={view()} catalog={catalog} />);
    expect(none.container.querySelector(".duel-card")).toBeNull();
    expect(queryByRole("alertdialog")).toBeTruthy();
  });

  it("shows the standing, queues for a ranked duel and reads the ladder", async () => {
    const user = userEvent.setup();
    const queued: unknown[] = [];
    mockIPC((cmd, args) => {
      if (cmd === "duel_ladder") {
        const world = (args as { world: boolean }).world;
        return {
          top: [
            {
              player: { puuid: "p", name: world ? "Pidge" : "Sol" },
              rating: 1700,
              record: { wins: 30, losses: 9 },
              rank: 1,
            },
          ],
          me: { player: { puuid: "me", name: "Fennec" }, rating: 1284, record: { wins: 9, losses: 5 }, rank: 12 },
        };
      }
      if (cmd === "duel_queue") {
        queued.push(args);
        return null;
      }
      throw new Error(`unexpected ${cmd}`);
    });
    const last = duel({ state: "finished", ranked: true, winner: "me", rating_change: [-18, 18] });
    const { getByRole, getByText, findByText } = render(() => <DuelsPage view={view({ last })} />);
    expect(getByText("1284")).toBeTruthy();
    expect(getByText("Rating · #12 in your region")).toBeTruthy();
    expect(getByText("You beat Mako. +18 rating.")).toBeTruthy();
    expect(await findByText("Sol")).toBeTruthy();
    expect(getByText("Fennec")).toBeTruthy();
    await user.click(getByRole("button", { name: "World" }));
    expect(await findByText("Pidge")).toBeTruthy();
    await user.click(getByRole("button", { name: "Find a duel" }));
    expect(queued).toEqual([{ wait: true }]);
  });

  it("tells what duels need when the player has none to show", () => {
    const { getByText } = render(() => <DuelsPage view={null} />);
    expect(getByText(/They need the Rift server and your Riot sign-in/)).toBeTruthy();
  });

  it("tells where the duel that is on stands", () => {
    const active = duel({ state: "accepted", ranked: true });
    const { getByText } = render(() => <DuelsPage view={{ ...view({ active }), stage: "playing" }} />);
    expect(getByText("Ranked duel against Mako · First blood")).toBeTruthy();
    expect(getByText("Playing. Rift is refereeing.")).toBeTruthy();
  });

  it("challenges the lane opponent after a game, set to what the player picks", async () => {
    const user = userEvent.setup();
    const sent: unknown[] = [];
    mockIPC((cmd, args) => {
      if (cmd === "duel_target") {
        return {
          player: { puuid: "them", name: "Mako" },
          champion: 62,
          mine: 103,
          presence: { on_rift: true, online: true, record: { wins: 0, losses: 0 } },
        };
      }
      if (cmd === "duel_runes") return [8112, 5008];
      if (cmd === "duel_challenge") {
        sent.push(args);
        return duel();
      }
      throw new Error(`unexpected ${cmd}`);
    });
    const { findByRole, getByRole, getByLabelText, findByText } = render(() => (
      <DuelButton gameId={7} catalog={catalog} />
    ));
    await user.click(await findByRole("button", { name: "Duel Mako" }));
    await user.click(getByRole("button", { name: "100 CS" }));
    await user.click(getByRole("button", { name: "Both Ahri" }));
    await user.click(getByLabelText(/Both wear the rune page/));
    await user.click(getByRole("button", { name: "Send challenge" }));
    await waitFor(() =>
      expect(sent).toEqual([
        {
          opponent: "them",
          terms: { rule: "HUNDRED_CS", champions: { kind: "mirror", champion: 103 }, runes: [8112, 5008] },
        },
      ]),
    );
    expect(await findByText("Challenge sent. Mako has a minute to answer.")).toBeTruthy();
  });

  it("offers no duel when the lane opponent is not on Rift", async () => {
    mockIPC((cmd) => {
      if (cmd === "duel_target") {
        return {
          player: { puuid: "them", name: "Mako" },
          champion: 62,
          mine: 103,
          presence: { on_rift: false, online: false, record: { wins: 0, losses: 0 } },
        };
      }
      throw new Error(`unexpected ${cmd}`);
    });
    const { container } = render(() => <DuelButton gameId={7} catalog={catalog} />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container.querySelector(".duel-compose")).toBeNull();
  });
});
