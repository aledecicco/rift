import { render, waitFor } from "@solidjs/testing-library";
import { mockIPC } from "@tauri-apps/api/mocks";
import { describe, expect, it } from "vitest";
import { LaneLevels } from "./LaneLevels";
import { catalog } from "./testing/fixtures";

describe("LaneLevels", () => {
  it("sets both laners' damage side by side at each level, the larger marked", async () => {
    mockIPC((cmd, args) => {
      if (cmd !== "lane_levels") throw new Error(`unexpected ${cmd}`);
      expect(args).toEqual({ mine: 103, theirs: 62 });
      return [
        { level: 1, yours: 110.4, theirs: 151.2 },
        { level: 6, yours: 633, theirs: 640 },
      ];
    });
    const { getByRole, getAllByRole } = render(() => <LaneLevels mine={103} theirs={62} catalog={catalog} />);
    await waitFor(() => getByRole("region", { name: "Your lane, level by level" }));
    const rows = getAllByRole("row").map((r) => [...r.children].map((cell) => cell.textContent));
    expect(rows).toEqual([
      ["Level", "Your Ahri", "Their Wukong"],
      ["1", "110", "151"],
      ["6", "633", "640"],
    ]);
    const marked = getAllByRole("row").map((r) => [...r.querySelectorAll("td.more")].map((cell) => cell.textContent));
    expect(marked).toEqual([[], ["151"], []]);
  });

  it("shows nothing when a laner cannot be worked out", async () => {
    mockIPC(() => null);
    const { queryByRole } = render(() => <LaneLevels mine={103} theirs={62} catalog={catalog} />);
    await Promise.resolve();
    expect(queryByRole("region", { name: "Your lane, level by level" })).toBeNull();
  });
});
