import { cleanup, render, screen, within } from "@solidjs/testing-library";
import userEvent from "@testing-library/user-event";
import { createSignal } from "solid-js";
import { afterEach, describe, expect, test, vi } from "vitest";
import { PlayerSearch } from "./PlayerSearch";
import type { Region } from "./types";

afterEach(cleanup);

const tag = () => screen.getByRole("button", { name: /^Region/ });

describe("PlayerSearch", () => {
  test("looks on the player's own region, and nobody up without a Riot ID", async () => {
    const onFind = vi.fn();
    const user = userEvent.setup();
    render(() => <PlayerSearch region="NA1" onFind={onFind} />);

    expect(tag().textContent).toBe("NA");
    await user.click(screen.getByRole("button", { name: "Find player" }));
    expect(onFind).not.toHaveBeenCalled();

    await user.type(screen.getByRole("searchbox", { name: "Riot ID" }), " Caps#EUW {Enter}");
    expect(onFind).toHaveBeenCalledWith("NA1", "Caps#EUW");
  });

  test("gives a name typed alone the region's default tag", async () => {
    const onFind = vi.fn();
    const user = userEvent.setup();
    render(() => <PlayerSearch region="LA2" onFind={onFind} />);
    await user.type(screen.getByRole("searchbox", { name: "Riot ID" }), "OyeTranqilo{Enter}");
    expect(onFind).toHaveBeenCalledWith("LA2", "OyeTranqilo#LAS");
  });

  test("shows every region at once and keeps the one picked", async () => {
    const onFind = vi.fn();
    const user = userEvent.setup();
    const [own, setOwn] = createSignal<Region>("EUW1");
    render(() => <PlayerSearch region={own()} onFind={onFind} />);

    await user.click(tag());
    expect(tag().getAttribute("aria-expanded")).toBe("true");
    const grid = within(screen.getByRole("group", { name: "Region" }));
    expect(grid.getAllByRole("button")).toHaveLength(15);
    expect(grid.getByRole("button", { name: "EUW" }).getAttribute("aria-pressed")).toBe("true");

    await user.click(grid.getByRole("button", { name: "KR" }));
    expect(screen.queryByRole("group", { name: "Region" })).toBeNull();
    expect(tag().textContent).toBe("KR");
    expect(document.activeElement).toBe(screen.getByRole("searchbox", { name: "Riot ID" }));

    setOwn("BR1");
    await user.type(screen.getByRole("searchbox", { name: "Riot ID" }), "Faker#KR1{Enter}");
    expect(onFind).toHaveBeenCalledWith("KR", "Faker#KR1");
  });

  test("closes the regions on Escape, on a second click, and when focus leaves", async () => {
    const user = userEvent.setup();
    render(() => (
      <>
        <PlayerSearch region="EUW1" onFind={() => {}} />
        <button type="button">Elsewhere</button>
      </>
    ));
    const regions = () => screen.queryByRole("group", { name: "Region" });

    await user.click(tag());
    await user.keyboard("{Escape}");
    expect(regions()).toBeNull();

    await user.click(tag());
    await user.click(tag());
    expect(regions()).toBeNull();

    await user.click(tag());
    await user.click(screen.getByRole("button", { name: "Elsewhere" }));
    expect(regions()).toBeNull();
  });
});
