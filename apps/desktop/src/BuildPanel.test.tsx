import { cleanup, render, screen, within } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test } from "vitest";
import { BuildPanel, maxOrder } from "./BuildPanel";
import { ahriBuild } from "./testing/fixtures";
import type { Role } from "./types";

afterEach(() => {
  cleanup();
  clearMocks();
});

function serve(fail?: string, importError?: string, replaced: string | null = null) {
  const asked: unknown[] = [];
  mockIPC((cmd, args) => {
    if (cmd === "import_runes" || cmd === "import_spells" || cmd === "import_items") {
      asked.push({ cmd, ...(args as object) });
      if (importError) throw importError;
      return cmd === "import_runes" ? replaced : null;
    }
    if (cmd !== "build") throw new Error(`unexpected command ${cmd}`);
    asked.push(args);
    if (fail) throw fail;
    return ahriBuild((args as { role: Role }).role);
  });
  return asked;
}

const names = (list: string) =>
  within(screen.getByRole("list", { name: list }))
    .getAllByRole("listitem")
    .map((li) => li.textContent?.trim());

describe("BuildPanel", () => {
  test("shows runes, spells, items and skill order for the most played role", async () => {
    const asked = serve();
    render(() => <BuildPanel slug="Ahri" version="16.23.1" rank="GOLD" roles={["MIDDLE", "UTILITY"]} canImport />);

    const main = await screen.findByRole("tab", { selected: true });
    expect(main.textContent).toBe("52.5%Main4,000 games");
    expect(asked).toEqual([{ slug: "Ahri", role: "MIDDLE", rank: "GOLD" }]);
    expect(names("Sorcery")).toEqual(["Sorcery", "Summon Aery", "Manaflow Band", "Transcendence", "Scorch"]);
    expect(names("Inspiration")).toEqual(["Inspiration", "Biscuit Delivery", "Cosmic Insight"]);
    expect(names("Shards")).toEqual(["Adaptive Force", "Adaptive Force", "Health"]);
    expect(names("Starting items")).toEqual(["Doran's Ring", "Health Potion"]);
    expect(names("Core items")).toEqual(["Luden's Echo", "Sorcerer's Shoes", "Rabadon's Deathcap", "Void Staff"]);
    expect(screen.getByText("Ignite")).toBeTruthy();
    expect(screen.getByText("Q › E › W")).toBeTruthy();

    const ultimate = screen.getByRole("rowheader", { name: "R" }).closest("tr") as HTMLElement;
    const levels = [...ultimate.querySelectorAll("td.taken")].map((td) => td.textContent);
    expect(levels).toEqual(["6", "11", "16"]);

    const srcs = [...document.querySelectorAll(".build img")].map((img) => img.getAttribute("src"));
    expect(srcs).toContain("https://ddragon.leagueoflegends.com/cdn/img/perk-images/Styles/7202_Sorcery.png");
    expect(srcs).toContain("https://ddragon.leagueoflegends.com/cdn/16.23.1/img/item/3089.png");
    expect(srcs).toContain("https://ddragon.leagueoflegends.com/cdn/16.23.1/img/spell/SummonerFlash.png");
  });

  test("offers the alternatives after the main build, each with its own numbers", async () => {
    serve();
    const user = userEvent.setup();
    render(() => <BuildPanel slug="Ahri" version="16.23.1" rank="ALL" roles={["MIDDLE"]} canImport={false} />);

    const tabs = await screen.findAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["52.5%Main4,000 games", "46.0%1,500 games", "54.0%900 games"]);
    const path = (tab: HTMLElement) => [...tab.querySelectorAll("img")].map((img) => img.alt);
    expect(path(tabs[1] as HTMLElement)).toEqual([
      "Arcane Comet",
      "Luden's Echo",
      "Sorcerer's Shoes",
      "Rabadon's Deathcap",
      "Void Staff",
    ]);

    await user.click(tabs[1] as HTMLElement);
    expect(names("Sorcery")[1]).toBe("Arcane Comet");
    expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe("build-1");

    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(tabs[2]);
    expect(names("Core items")[0]).toBe("Malignance");
    expect(names("Sorcery")[1]).toBe("Summon Aery");
    await user.keyboard("{ArrowRight}");
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    await user.keyboard("{ArrowLeft}{Enter}");
    expect(tabs[2]?.getAttribute("aria-selected")).toBe("true");
    await user.keyboard("{ArrowUp}");
    expect(tabs[2]?.getAttribute("aria-selected"), "only left and right move between builds").toBe("true");
  });

  test("switches role from the tabs", async () => {
    const asked = serve();
    const user = userEvent.setup();
    render(() => <BuildPanel slug="Ahri" version="16.23.1" rank="ALL" roles={["MIDDLE", "TOP"]} canImport />);
    await screen.findByText("Ignite");

    await user.click(screen.getByRole("button", { name: "Top" }));
    expect(await screen.findByText("Teleport")).toBeTruthy();
    expect(asked).toContainEqual({ slug: "Ahri", role: "TOP", rank: "ALL" });
  });

  test("has no tabs for a single role", async () => {
    serve();
    render(() => <BuildPanel slug="Ahri" version="16.23.1" rank="ALL" roles={["MIDDLE"]} canImport />);
    await screen.findByText("Ignite");
    expect(screen.queryByRole("button", { name: "Mid" })).toBeNull();
  });

  test("reports a build that cannot load", async () => {
    serve("unexpected data: unknown rune style");
    render(() => <BuildPanel slug="Ahri" version="16.23.1" rank="ALL" roles={["MIDDLE"]} canImport />);
    expect(await screen.findByText(/Could not load the build\. .*unknown rune style/)).toBeTruthy();
  });
});

describe("importing into the client", () => {
  test("imports the chosen build for the chosen role on click", async () => {
    const asked = serve();
    const user = userEvent.setup();
    render(() => <BuildPanel slug="Ahri" version="16.23.1" rank="GOLD" roles={["MIDDLE", "TOP"]} canImport />);
    await screen.findByText("Ignite");

    await user.click(screen.getByRole("tab", { name: /1,500 games/ }));
    await user.click(screen.getByRole("button", { name: "Import runes" }));
    expect(await screen.findByRole("status")).toHaveProperty("textContent", "Rune page imported into the client.");
    await user.click(screen.getByRole("tab", { name: /900 games/ }));
    expect(screen.queryByRole("status")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Top" }));
    expect(await screen.findByText("Teleport")).toBeTruthy();
    expect(screen.getByRole("tab", { selected: true }).textContent, "another role opens on its main build").toContain(
      "Main",
    );
    await user.click(screen.getByRole("button", { name: "Import spells" }));
    expect(await screen.findByText("Summoner spells set.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Import items" }));
    expect(await screen.findByText("Item set added to the shop.")).toBeTruthy();

    expect(asked).toContainEqual({ cmd: "import_runes", slug: "Ahri", role: "MIDDLE", rank: "GOLD", choice: 1 });
    expect(asked).toContainEqual({ cmd: "import_spells", slug: "Ahri", role: "TOP", rank: "GOLD", choice: 0 });
    expect(asked).toContainEqual({ cmd: "import_items", slug: "Ahri", role: "TOP", rank: "GOLD", choice: 0 });
  });

  test("names the player's page the runes were written over when every slot was taken", async () => {
    serve(undefined, undefined, "My Ahri");
    const user = userEvent.setup();
    render(() => <BuildPanel slug="Ahri" version="16.23.1" rank="ALL" roles={["MIDDLE"]} canImport />);
    await screen.findByText("Ignite");
    await user.click(screen.getByRole("button", { name: "Import runes" }));
    expect(await screen.findByText("Runes written over your page “My Ahri”.")).toBeTruthy();
  });

  test("offers no imports outside champion select", async () => {
    const asked = serve();
    render(() => <BuildPanel slug="Ahri" version="16.23.1" rank="ALL" roles={["MIDDLE"]} canImport={false} />);
    await screen.findByText("Ignite");
    expect(screen.queryByRole("button", { name: /^Import/ })).toBeNull();
    expect(asked).toEqual([{ slug: "Ahri", role: "MIDDLE", rank: "ALL" }]);
  });

  test("shows why an import failed", async () => {
    serve(undefined, "the League client is not running");
    const user = userEvent.setup();
    render(() => <BuildPanel slug="Ahri" version="16.23.1" rank="ALL" roles={["MIDDLE"]} canImport />);

    await user.click(await screen.findByRole("button", { name: "Import runes" }));
    expect(await screen.findByText("the League client is not running")).toBeTruthy();
  });
});

describe("maxOrder", () => {
  test("ranks basic abilities by when they reach rank 5", () => {
    expect(maxOrder(ahriBuild().skill_order)).toEqual(["Q", "E", "W"]);
    expect(maxOrder(["W", "W", "W", "W", "W", "E", "E", "E", "E", "E", "Q"])).toEqual(["W", "E", "Q"]);
  });

  test("puts abilities that never max last", () => {
    expect(maxOrder(["E", "Q"])).toEqual(["Q", "W", "E"]);
  });
});
