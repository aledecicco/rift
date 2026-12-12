import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test } from "vitest";
import { ChampionIcon, ItemIcon, ItemSlots, RuneIcon, SpellIcon } from "./GameIcons";
import { catalog } from "./testing/fixtures";
import { tipOf } from "./testing/tips";

beforeEach(() => mockIPC((cmd) => (cmd === "items" ? [] : Promise.reject(new Error(`unexpected ${cmd}`)))));
afterEach(cleanup);

const cap = { id: 3089, name: "Rabadon's Deathcap", gold: 3500 };
const img = () => screen.getByRole("img") as HTMLImageElement;

test("an item icon names itself, says more on hover, and leaves a square when Riot has no such file", async () => {
  render(() => <ItemIcon item={cap} version="16.23.1" size={32} class="big" />);
  expect([img().alt, img().width, img().className]).toEqual(["Rabadon's Deathcap", 32, "game-icon big"]);
  expect(await tipOf(img())).toContain("Rabadon's Deathcap");
  fireEvent.error(img());
  expect(img().classList.contains("missing")).toBe(true);
});

test("an icon beside its own name is skipped by a screen reader, and one in a tipped row has no tooltip", async () => {
  const { container } = render(() => <ItemIcon item={cap} version="16.23.1" size={32} decorative tip={false} />);
  const icon = container.querySelector("img") as HTMLImageElement;
  expect(icon.alt).toBe("");
  expect(await tipOf(icon)).toBe("");
});

test("item slots hold six places and the trinket's open", () => {
  const { container, unmount } = render(() => <ItemSlots items={[cap]} trinket={null} version="16.23.1" />);
  expect([...container.querySelectorAll("li")].map((li) => li.className)).toEqual([
    "",
    "slot",
    "slot",
    "slot",
    "slot",
    "slot",
    "slot trinket",
  ]);
  unmount();
  const ward = { id: 3340, name: "Stealth Ward" };
  const worn = render(() => <ItemSlots items={[]} trinket={ward} version="16.23.1" />);
  expect(worn.container.querySelector("li.trinket img")?.getAttribute("alt")).toBe("Stealth Ward");
});

test("a champion icon is Riot's portrait or a skin's tile, and says who it is", async () => {
  const { unmount } = render(() => <ChampionIcon catalog={catalog} slug="Ahri" size={40} />);
  expect(img().src).toContain("/16.23.1/img/champion/Ahri.png");
  expect(await tipOf(img())).toBe("AhriMage · AssassinThe Nine-Tailed Fox");
  unmount();

  const skin = render(() => <ChampionIcon catalog={catalog} slug="Ahri" skin={14} size={40} />);
  expect(img().src).toContain("tiles/Ahri_14.jpg");
  skin.unmount();

  render(() => <ChampionIcon catalog={catalog} slug="Nobody" skin={null} size={40} />);
  expect(img().alt, "a champion the catalog does not know keeps its slug").toBe("Nobody");
  expect(await tipOf(img())).toBe("");
});

test("a rune and a summoner spell say what they do", async () => {
  const rune = { id: 8112, name: "Electrocute", icon: "perk-images/Styles/Domination/Electrocute/Electrocute.png" };
  const first = render(() => (
    <RuneIcon rune={{ ...rune, summary: "Hitting a champion with 3 separate attacks deals bonus damage." }} size={28} />
  ));
  expect(await tipOf(img())).toBe("ElectrocuteHitting a champion with 3 separate attacks deals bonus damage.");
  first.unmount();

  const flash = { id: 4, name: "Flash", image: "SummonerFlash.png" };
  const full = render(() => (
    <SpellIcon
      spell={{ ...flash, cooldown: "300", summary: "Teleports a short distance." }}
      version="16.23.1"
      size={22}
    />
  ));
  expect(await tipOf(img())).toBe("Flash300s cooldownTeleports a short distance.");
  full.unmount();

  render(() => <SpellIcon spell={{ ...flash, cooldown: "", summary: "" }} version="16.23.1" size={22} />);
  expect(await tipOf(img())).toBe("Flash");
});
