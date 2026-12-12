import { cleanup, fireEvent, render, screen, within } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, test } from "vitest";
import type { Rarity } from "./badges";
import {
  LiveAgainst,
  LiveBadges,
  LiveBoard,
  LiveDeaths,
  LiveItems,
  LivePace,
  LiveThirds,
  LiveTimeline,
} from "./LiveScreen";
import { liveView } from "./testing/fixtures";
import type { Against, ItemEffect, LiveView } from "./types";

afterEach(cleanup);

const name = (slug: string) => (slug === "MonkeyKing" ? "Wukong" : slug);
const texts = (list: HTMLElement) =>
  within(list)
    .getAllByRole("listitem")
    .map((li) => li.textContent);

describe("LiveThirds", () => {
  test("sets the player's numbers now as lower thirds, the respawn countdown first while dead", () => {
    render(() => <LiveThirds view={liveView()} />);
    const thirds = () => [...screen.getByRole("region", { name: "Your numbers" }).children].map((t) => t.textContent);
    expect(thirds()).toEqual(["K / D / A3 / 2 / 1", "CS72", "Gold4,630", "Vision11", "Level9"]);

    cleanup();
    render(() => <LiveThirds view={liveView({ respawn: 12 })} />);
    expect(thirds()[0]).toBe("Respawn0:12");
  });
});

describe("LivePace", () => {
  test("puts CS and gold now against the expected, with a gap only outside the middle half, over both lines", async () => {
    render(() => <LivePace pace={liveView().pace} />);
    const [cs, gold] = screen.getAllByRole("figure");
    expect(cs?.querySelector("figcaption")?.textContent).toBe("CS7211Expected 61");
    expect(within(cs as HTMLElement).getByRole("img", { name: "ahead" })).toBeTruthy();
    expect(gold?.querySelector("figcaption")?.textContent).toBe("Gold4,630−170Expected 4,800");
    expect(cs?.querySelectorAll("polyline")).toHaveLength(2);
    expect(cs?.querySelector(".you")?.getAttribute("points")).toBe("29.5,64 59,57 300,0");
    // The pointer reads the minute under it: the player's number, and the expected where there is one.
    const chart = cs?.querySelector("svg.line-chart") as SVGSVGElement;
    chart.getBoundingClientRect = () => ({ left: 0, width: 300 }) as DOMRect;
    fireEvent.pointerEnter(chart, { clientX: 30 });
    await new Promise((shown) => setTimeout(shown, 200));
    flush();
    const first = screen.getByRole("tooltip").textContent ?? "";
    expect(first).toMatch(/^1:00 · \d+( · expected \d+)?$/);
    fireEvent.pointerMove(chart, { clientX: 299 });
    flush();
    expect(screen.getByRole("tooltip").textContent).toMatch(/^10:10 · 72/);
    fireEvent.pointerLeave(chart);
  });

  test("holds the line and the expected until there is something to draw and compare", () => {
    const first = { you: [{ at: 61, value: 8 }], usual: [], standing: null };
    render(() => <LivePace pace={{ cs: first, gold: first }} />);
    const cs = screen.getAllByRole("figure")[0] as HTMLElement;
    expect(cs.textContent).toBe("CS8");
    expect(cs.querySelector("svg")).toBeNull();

    cleanup();
    const none = { you: [], usual: [], standing: null };
    render(() => <LivePace pace={{ cs: none, gold: none }} />);
    expect(screen.getAllByRole("figure")[0]?.textContent).toBe("CS0");
  });
});

describe("LiveTimeline", () => {
  test("lists the game newest first, each line with its time and its champion, item or objective", () => {
    render(() => <LiveTimeline view={liveView()} version="16.23.1" name={name} skin={() => 5} />);
    const lines = texts(screen.getByRole("list"));
    expect(lines.slice(0, 4)).toEqual([
      "9:20Lost a tower",
      "9:00Executed",
      "8:20Killed WukongDouble killAce",
      "8:00Built Luden's Echo",
    ]);
    const marks = [...screen.getByRole("list").querySelectorAll(".mark img")].map((img) => img.getAttribute("src"));
    expect(marks[0]).toContain("tiles/MonkeyKing_5.jpg");
    expect(marks[1]).toContain("/16.23.1/img/item/6655.png");
    expect(screen.getByRole("list").querySelectorAll(".mark svg")).toHaveLength(4);
  });

  test("shows only its heading before anything has happened", () => {
    render(() => (
      <LiveTimeline
        view={liveView({ feed: [], deaths: [], built: [] })}
        version="16.23.1"
        name={name}
        skin={() => null}
      />
    ));
    expect(screen.getByRole("heading", { name: "Timeline" })).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
  });
});

describe("LiveAgainst", () => {
  test("tells what each item of the build changes against the enemy team as it stands", () => {
    const none: ItemEffect = {
      physical_dealt: null,
      magic_dealt: null,
      physical_taken: null,
      magic_taken: null,
      health: null,
    };
    const against: Against = {
      armor: 86,
      magic_resist: 52,
      options: [
        {
          item: { id: 6694, name: "Serylda's Grudge", gold: 3_000 },
          effect: { ...none, physical_dealt: { before: 147.6, after: 171.2 } },
        },
        {
          item: { id: 3142, name: "Youmuu's Ghostblade", gold: 2_800 },
          effect: { ...none, physical_dealt: { before: 120, after: 150 } },
        },
        {
          item: { id: 3071, name: "Black Cleaver", gold: 3_000 },
          effect: { ...none, magic_dealt: { before: 0, after: 80 } },
        },
        {
          item: { id: 3075, name: "Thornmail", gold: 2_450 },
          effect: { ...none, physical_taken: { before: 500, after: 440 }, health: { before: 2_000, after: 2_200 } },
        },
      ],
    };
    const { getByRole } = render(() => <LiveAgainst view={liveView({ against })} version="16.23.1" />);
    const section = getByRole("region", { name: "Against their five" });
    expect(section.querySelector("p")?.textContent).toBe("Their five have 86 armor and 52 magic resist each.");
    expect([...section.querySelectorAll(".against-options > li")].map((li) => li.textContent)).toEqual([
      "Serylda's Grudge3,000 goldYour AD after their armor148 to 171 (+16%)",
      "Youmuu's Ghostblade2,800 goldYour AD after their armor120 to 150 (+25%)",
      "Black Cleaver3,000 goldYour AP after their magic resist0 to 80",
      "Thornmail2,450 goldTheir AD after your armor−12%Your health2,000 to 2,200 (+10%)",
    ]);
  });

  test("with their damage split, shows it and marks the resist that takes the most off it for its gold", () => {
    const none: ItemEffect = {
      physical_dealt: null,
      magic_dealt: null,
      physical_taken: null,
      magic_taken: null,
      health: null,
    };
    const against: Against = {
      armor: 60,
      magic_resist: 40,
      options: [
        {
          item: { id: 3075, name: "Thornmail", gold: 2_450 },
          effect: { ...none, physical_taken: { before: 500, after: 440 } },
        },
        {
          item: { id: 4401, name: "Force of Nature", gold: 2_800 },
          effect: { ...none, magic_taken: { before: 400, after: 300 } },
        },
      ],
    };
    const { getByRole } = render(() => (
      <LiveAgainst view={liveView({ against })} version="16.23.1" theirs={{ physical: 0.7, magic: 0.3, pure: 0 }} />
    ));
    const section = getByRole("region", { name: "Against their five" });
    expect(section.querySelector(".damage-split")?.textContent).toBe(
      "Their damage in ranked games70% physical30% magic",
    );
    expect([...section.querySelectorAll(".against-options > li")].map((li) => li.textContent)).toEqual([
      "Thornmail2,450 goldTakes the most off their damage for its goldTheir AD after your armor−12%",
      "Force of Nature2,800 goldTheir AP after your magic resist−25%",
    ]);
  });

  test("is absent until the game shows the enemy team's items", () => {
    const { queryByRole } = render(() => <LiveAgainst view={liveView({ against: null })} version="16.23.1" />);
    expect(queryByRole("region", { name: "Against their five" })).toBeNull();
  });
});

describe("LiveItems", () => {
  test("shows the path with when each item came, then the next one's parts as the shop prices them", () => {
    render(() => <LiveItems view={liveView()} version="16.23.1" />);
    const path = screen.getByRole("list", { name: "Build path" });
    expect(texts(path)).toEqual(["1Luden's Echo8:00", "2Sorcerer's Shoes–", "3Rabadon's Deathcap–"]);
    expect(
      within(path)
        .getAllByRole("listitem")
        .map((li) => li.className),
    ).toEqual(["owned", "next", "later"]);
    expect(screen.getByText("450 gold to go")).toBeTruthy();
    expect(screen.getByText("Next").parentElement?.textContent).toBe("NextSorcerer's Shoes");
    const parts = screen.getByRole("list", { name: "Its parts" });
    expect(texts(parts)).toEqual(["300", "Held"]);
    expect(
      within(parts)
        .getAllByRole("listitem")
        .map((li) => li.className),
    ).toEqual(["affordable", "held"]);
  });

  test("says an item held from before Crit watched is held, and shows nothing without a path", () => {
    const held = liveView().path.map((step, i) => (i === 0 ? { ...step, at: null } : step));
    render(() => <LiveItems view={liveView({ path: held, next: null })} version="16.23.1" />);
    expect(texts(screen.getByRole("list", { name: "Build path" }))[0]).toBe("1Luden's EchoHeld");
    expect(screen.queryByText("Next")).toBeNull();

    cleanup();
    const covered = { gold: 0, parts: liveView().next?.parts ?? [] };
    render(() => <LiveItems view={liveView({ next: covered })} version="16.23.1" />);
    expect(screen.getByText("Gold in hand"), "as the overlay says it").toBeTruthy();

    cleanup();
    render(() => <LiveItems view={liveView({ path: [] })} version="16.23.1" />);
    expect(screen.queryByRole("region", { name: "Items" })).toBeNull();
  });
});

describe("LiveDeaths", () => {
  test("explains each death newest first, as the after-game review does", () => {
    render(() => <LiveDeaths view={liveView()} name={name} />);
    expect(screen.getByRole("heading").textContent).toBe("Deaths 2");
    const deaths = screen.getAllByRole("listitem").filter((li) => li.parentElement?.classList.contains("deaths"));
    expect(deaths.map((d) => d.textContent)).toEqual([
      "9:00ExecutedKilled by a turret or monster",
      "5:30Killed by Wukong2 enemies on youWukong was 2 levels up1,500 gold unspent",
    ]);

    cleanup();
    render(() => <LiveDeaths view={liveView({ deaths: [] })} name={name} />);
    expect(screen.queryByRole("region", { name: "Deaths" })).toBeNull();
  });
});

describe("LiveBadges", () => {
  test("adds each badge to the shelf as it is proven, leaving the plates already there in place", () => {
    const [view, setView] = createSignal<LiveView>(liveView({ badges: [] }));
    const penta = liveView().badges[0] as LiveView["badges"][number];
    const rarity = new Map<string, Rarity>([
      ["penta", { badge: penta, tier: "epic", share: 1 / 900, text: "1 in 900 games" }],
    ]);
    render(() => <LiveBadges view={view()} rarity={rarity} />);
    expect(screen.queryByRole("list", { name: "Badges this game" })).toBeNull();

    setView(liveView());
    flush();
    const first = screen.getByRole("listitem");
    expect(first.textContent).toBe("Pentaepic1 in 900 gamesA pentakill");
    const runs = { id: "assist-machine", title: "Assist Machine", description: "12 assists in a row without dying" };
    setView(liveView({ at: 700, badges: [...liveView().badges, runs] }));
    flush();
    const plates = screen.getAllByRole("listitem");
    expect(plates.map((p) => p.querySelector("b")?.textContent)).toEqual(["Penta", "Assist Machine"]);
    expect(plates[0]).toBe(first);
  });
});

describe("LiveBoard", () => {
  test("puts the pace first, then the timeline beside the badges, items and deaths", () => {
    render(() => <LiveBoard view={liveView()} version="16.23.1" rarity={new Map()} name={name} skin={() => null} />);
    const regions = [...document.querySelectorAll(".live-board [aria-label]")]
      .filter((el) => el.tagName === "SECTION" || el.classList.contains("shelf"))
      .map((el) => el.getAttribute("aria-label"));
    expect(regions).toEqual(["Pace", "Timeline", "Badges this game", "Items", "Deaths"]);
  });
});
