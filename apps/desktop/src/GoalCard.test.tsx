import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test } from "vitest";
import { FocusGoal, GoalCard } from "./GoalCard";
import { tipOf } from "./testing/tips";
import type { Goal, GoalSummary } from "./types";

afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
  clearMocks();
});

const csAt10: Goal = { kind: "cs_at_ten", target: 70 };

function serve(summary: GoalSummary, failSave = false) {
  const saved: unknown[] = [];
  let current = summary;
  mockIPC(
    (cmd, args) => {
      if (cmd === "goals") return current;
      if (cmd === "set_goal") {
        if (failSave) throw "could not save: disk full";
        const goal = (args as { goal: Goal | null }).goal;
        saved.push(goal);
        current = { ...current, goal };
        return current;
      }
      throw new Error(`unexpected ${cmd}`);
    },
    { shouldMockEvents: true },
  );
  return saved;
}

describe("GoalCard", () => {
  test("invites a first goal, then saves the one picked", async () => {
    const saved = serve({ goal: null, results: [], streak: 0 });
    const user = userEvent.setup();
    render(() => <GoalCard />);

    expect(await screen.findByText("Pick one thing to work on.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Set a goal" }));
    const kinds = within(screen.getByRole("group", { name: "Goal" }));
    expect(kinds.getByRole("button", { name: "CS at 10 minutes" }).getAttribute("aria-pressed")).toBe("true");
    await user.click(kinds.getByRole("button", { name: "Deaths before 10 minutes" }));
    expect(kinds.getByRole("button", { name: "Deaths before 10 minutes" }).getAttribute("aria-pressed")).toBe("true");
    expect((screen.getByRole("spinbutton", { name: "At most" }) as HTMLInputElement).value).toBe("0");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(saved).toEqual([{ kind: "deaths_before_ten", max: 0 }]);
    expect(await screen.findByText("No deaths before 10 minutes")).toBeTruthy();
  });

  test("shows the goal, the streak and recent games, and can drop the goal", async () => {
    const results = Array.from({ length: 12 }, (_, i) => ({ goal: csAt10, value: 60 + i, met: i !== 8 }));
    const saved = serve({ goal: csAt10, results, streak: 3 });
    const user = userEvent.setup();
    render(() => <GoalCard />);

    expect(await screen.findByText("70 CS by 10 minutes")).toBeTruthy();
    expect(screen.getByText("· 3 in a row")).toBeTruthy();
    const dots = within(screen.getByRole("list", { name: "Recent games" })).getAllByRole("listitem");
    expect(dots).toHaveLength(10);
    expect(dots.map((d) => d.textContent).slice(-4)).toEqual(["Missed", "Met", "Met", "Met"]);
    expect(await tipOf(dots.at(-1))).toBe("70 CS by 10 minutes: 71");

    await user.click(screen.getByRole("button", { name: "Change" }));
    expect((screen.getByRole("spinbutton", { name: "Target" }) as HTMLInputElement).value).toBe("70");
    await user.click(screen.getByRole("button", { name: "No goal" }));
    expect(saved).toEqual([null]);
    expect(await screen.findByText("Pick one thing to work on.")).toBeTruthy();
  });

  test("updates after a game, and cancelling keeps the goal", async () => {
    serve({ goal: csAt10, results: [], streak: 0 });
    const user = userEvent.setup();
    render(() => <GoalCard />);
    await screen.findByText("70 CS by 10 minutes");

    await emit("goals", { goal: csAt10, results: [{ goal: csAt10, value: 74, met: true }], streak: 1 });
    expect(await screen.findByText("· 1 in a row")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Change" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("70 CS by 10 minutes")).toBeTruthy();
  });

  test("says when the goal cannot be saved", async () => {
    serve({ goal: null, results: [], streak: 0 }, true);
    const user = userEvent.setup();
    render(() => <GoalCard />);
    await user.click(await screen.findByRole("button", { name: "Set a goal" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("could not save: disk full")).toBeTruthy();
  });
});

describe("FocusGoal", () => {
  test("shows the goal, its streak and recent games, with nothing to change", async () => {
    const results = [true, false, true, true].map((met) => ({ goal: csAt10, value: met ? 72 : 61, met }));
    serve({ goal: csAt10, results, streak: 2 });
    render(() => <FocusGoal />);

    const goal = await screen.findByRole("region", { name: "Focus goal" });
    expect(within(goal).getByText("Focus goal").parentElement?.textContent).toBe("Focus goal70 CS by 10 minutes");
    expect(within(goal).getByText("2 in a row")).toBeTruthy();
    const dots = within(goal)
      .getAllByRole("listitem")
      .map((d) => d.textContent);
    expect(dots).toEqual(["Met", "Missed", "Met", "Met"]);
    expect(screen.queryByRole("button")).toBeNull();
  });

  test("leaves out the streak before the first met game, and stays away without a goal", async () => {
    serve({ goal: csAt10, results: [], streak: 0 });
    render(() => <FocusGoal />);
    const goal = await screen.findByRole("region", { name: "Focus goal" });
    expect(goal.textContent).toBe("Focus goal70 CS by 10 minutes");
    cleanup();

    serve({ goal: null, results: [], streak: 0 });
    const { container } = render(() => <FocusGoal />);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(container.textContent).toBe("");
  });
});
