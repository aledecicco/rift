import { render, waitFor } from "@solidjs/testing-library";
import { mockIPC } from "@tauri-apps/api/mocks";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { GroupsPage } from "./GroupsPage";
import { catalog } from "./testing/fixtures";
import type { Groups } from "./types";

const found = (name: string | null): Groups => ({
  groups: [
    {
      key: "mako",
      name,
      members: [
        { name: "Me", me: true, role: "MIDDLE", champions: [{ champion: 103, games: 5, wins: 3 }] },
        { name: "Mako", me: false, role: "TOP", champions: [{ champion: 62, games: 4, wins: 3 }] },
      ],
      record: { games: 5, wins: 3 },
      lineups: [{ picks: [103, 62], games: 3, wins: 2 }],
      last_played: 0,
      streak: 2,
    },
  ],
  alone: { games: 10, wins: 4 },
});

describe("GroupsPage", () => {
  it("shows each group's record, run and what its members play, and names it", async () => {
    const user = userEvent.setup();
    let name: string | null = null;
    mockIPC((cmd, args) => {
      if (cmd === "groups") return found(name);
      if (cmd === "name_group") {
        expect(args).toEqual({ key: "mako", name: "Thursdays" });
        name = "Thursdays";
        return null;
      }
      throw new Error(`unexpected ${cmd}`);
    });
    const { getByRole, getByText, getAllByRole, getByLabelText } = render(() => <GroupsPage catalog={catalog} />);
    const card = await waitFor(() => getByRole("region", { name: "With Mako" }));
    expect(getByText("On your own: 10 games, 40% won.")).toBeTruthy();
    expect(card.querySelector(".record")?.textContent).toBe("5 games together: 3 won, 2 lost (60%) · 2 wins in a row");
    const rows = getAllByRole("row").map((r) => [...r.children].map((c) => c.textContent?.trim()));
    expect(rows.slice(1)).toEqual([
      ["You", "Mid", "Ahri 3–2"],
      ["Mako", "Top", "Wukong 3–1"],
    ]);

    expect(card.querySelector(".lineups")?.textContent).toBe("Played more than onceAhri, Wukong 2–1");
    expect(card.querySelector(".best")?.textContent).toBe("Best here: your Ahri 3–2, Mako's Wukong 3–1.");

    await user.click(getByRole("button", { name: "Name it" }));
    await user.type(getByLabelText("Group name"), "Thursdays");
    await user.click(getByRole("button", { name: "Save" }));
    await waitFor(() => getByRole("region", { name: "Thursdays" }));
    expect(getByRole("button", { name: "Rename" })).toBeTruthy();
  });

  it("says so when a name cannot be saved, and keeps the name that stands", async () => {
    const user = userEvent.setup();
    mockIPC((cmd) => {
      if (cmd === "groups") return found("Thursdays");
      throw new Error("disk full");
    });
    const { getByRole, getByLabelText, findByRole } = render(() => <GroupsPage catalog={catalog} />);
    await user.click(await findByRole("button", { name: "Rename" }));
    const field = getByLabelText("Group name") as HTMLInputElement;
    await waitFor(() => expect(document.activeElement).toBe(field));
    await user.clear(field);
    await user.type(field, "Fridays{Enter}");
    expect((await findByRole("alert")).textContent).toBe("Could not save the group's name.");
    expect(getByRole("region", { name: "Thursdays" })).toBeTruthy();
  });

  it("stands in plainly for a member without a name or a role and a champion it does not know", async () => {
    const bare = found(null);
    const group = bare.groups[0];
    if (!group) throw new Error("no group");
    group.members = [
      { name: "", me: false, role: null, champions: [{ champion: 9999, games: 4, wins: 1 }] },
      { name: "Mako", me: false, role: "TOP", champions: [] },
    ];
    group.lineups = [{ picks: [9999, 62], games: 3, wins: 1 }];
    group.streak = 0;
    mockIPC(() => bare);
    const { findAllByRole, container } = render(() => <GroupsPage catalog={catalog} />);
    const rows = (await findAllByRole("row")).map((r) => [...r.children].map((cell) => cell.textContent?.trim()));
    expect(rows.slice(1)).toEqual([
      ["A player", "", "#9999 1–3"],
      ["Mako", "Top", ""],
    ]);
    expect(container.textContent).toContain("#9999, Wukong 1–2");
  });

  it("shows no groups when the match history cannot be read", async () => {
    mockIPC(() => Promise.reject(new Error("client closed")));
    const { findByText, container } = render(() => <GroupsPage catalog={catalog} />);
    expect(await findByText("No groups yet")).toBeTruthy();
    expect(container.textContent).not.toContain("client closed");
  });

  it("says when there are no groups", async () => {
    mockIPC(() => ({ groups: [], alone: { games: 0, wins: 0 } }));
    const { findByText } = render(() => <GroupsPage catalog={catalog} />);
    expect(await findByText("No groups yet")).toBeTruthy();
  });
});
