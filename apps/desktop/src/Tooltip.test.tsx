import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { createSignal, flush, Show } from "solid-js";
import { afterEach, describe, expect, test } from "vitest";
import { itemTip, runeTip, tip } from "./Tooltip";
import { tipOf } from "./testing/tips";
import type { ItemDetail } from "./types";

const rest = () => new Promise((done) => setTimeout(done, 200));
const tooltip = () => screen.queryByRole("tooltip");

afterEach(() => {
  cleanup();
  clearMocks();
});

describe("tip", () => {
  test("shows once the pointer rests, describes its anchor, and leaves with the pointer", async () => {
    render(() => (
      <button type="button" ref={tip(() => "Champion level")}>
        16
      </button>
    ));
    const anchor = screen.getByRole("button");

    fireEvent.pointerEnter(anchor);
    flush();
    expect(tooltip(), "not at a pointer passing over").toBeNull();
    await rest();
    flush();
    expect(tooltip()?.textContent).toBe("Champion level");
    expect(anchor.getAttribute("aria-describedby")).toBe(tooltip()?.id);

    fireEvent.pointerLeave(anchor);
    flush();
    expect(tooltip()).toBeNull();
    expect(anchor.hasAttribute("aria-describedby")).toBe(false);
  });

  test("moves to the next anchor at once, and Escape or a press puts it away", async () => {
    render(() => (
      <>
        <span ref={tip(() => "One")}>1</span>
        <span ref={tip(() => "Two")}>2</span>
      </>
    ));
    fireEvent.pointerEnter(screen.getByText("1"));
    await rest();
    fireEvent.pointerLeave(screen.getByText("1"));
    fireEvent.pointerEnter(screen.getByText("2"));
    flush();
    expect(tooltip()?.textContent).toBe("Two");

    fireEvent.keyDown(document.body, { key: "Escape" });
    flush();
    expect(tooltip()).toBeNull();

    fireEvent.pointerEnter(screen.getByText("1"));
    flush();
    expect(tooltip()?.textContent).toBe("One");
    fireEvent.pointerDown(screen.getByText("1"));
    flush();
    expect(tooltip()).toBeNull();
  });

  test("shows nothing without content, and goes when its anchor does", async () => {
    const [there, setThere] = createSignal(true);
    render(() => (
      <>
        <span ref={tip(() => undefined)}>bare</span>
        <Show when={there()}>
          <span ref={tip(() => "Here")}>anchor</span>
        </Show>
      </>
    ));
    expect(await tipOf(screen.getByText("bare"))).toBe("");

    fireEvent.pointerEnter(screen.getByText("anchor"));
    await rest();
    flush();
    expect(tooltip()?.textContent).toBe("Here");
    setThere(false);
    flush();
    expect(tooltip()).toBeNull();
  });

  test("shows for keyboard focus", async () => {
    render(() => (
      <button type="button" ref={tip(() => "Settings")}>
        cog
      </button>
    ));
    screen.getByRole("button").focus();
    await rest();
    flush();
    expect(tooltip()?.textContent).toBe("Settings");
    screen.getByRole("button").blur();
    flush();
    expect(tooltip()).toBeNull();
  });
});

test("an item's tooltip gives its price, then its stats and passives from the store", async () => {
  const cleaver: ItemDetail = {
    id: 3071,
    name: "Black Cleaver",
    gold: 3000,
    blurb: "Shreds armor",
    stats: ["45 Attack Damage", "400 Health"],
    passives: [
      { name: "Carve", active: false, text: "Reduces Armor." },
      { name: "Time Stop", active: true, text: "Enter Stasis." },
      { name: "", active: false, text: "Unnamed." },
    ],
  };
  mockIPC((cmd) => (cmd === "items" ? [cleaver] : null));
  render(() => (
    <>
      <span ref={itemTip({ id: 3071, name: "Black Cleaver", gold: 3000 })}>cleaver</span>
      <span ref={itemTip({ id: 1, name: "Not in the store" })}>other</span>
    </>
  ));

  fireEvent.pointerEnter(screen.getByText("cleaver"));
  await rest();
  flush();
  expect(await screen.findByRole("list", { name: "Stats" })).toBeTruthy();
  expect([...(tooltip()?.querySelectorAll("p, li") ?? [])].map((line) => line.textContent)).toEqual([
    "Black Cleaver3,000 gold",
    "Shreds armor",
    "45 Attack Damage",
    "400 Health",
    "CarveReduces Armor.",
    "Time StopActiveEnter Stasis.",
    "PassiveUnnamed.",
  ]);
  fireEvent.pointerLeave(screen.getByText("cleaver"));

  expect(await tipOf(screen.getByText("other")), "the name alone for what the store does not sell").toBe(
    "Not in the store",
  );
});

test("a rune's tooltip names it over what it does", async () => {
  const rune = { id: 8112, name: "Electrocute", icon: "e.png", summary: "Three hits deal bonus damage." };
  render(() => <span ref={runeTip(rune)}>rune</span>);
  expect(await tipOf(screen.getByText("rune"))).toBe("ElectrocuteThree hits deal bonus damage.");
});

test("sits above its anchor when there is no room below, and stays put when asked for again", async () => {
  render(() => (
    <button type="button" ref={tip(() => "Low on the page")}>
      Low
    </button>
  ));
  const anchor = screen.getByRole("button");
  anchor.getBoundingClientRect = () => ({ top: 700, bottom: 720, left: 100, width: 40 }) as DOMRect;
  const height = window.innerHeight;
  Object.defineProperty(window, "innerHeight", { value: 724, configurable: true });
  fireEvent.pointerEnter(anchor);
  await rest();
  flush();
  const panel = tooltip() as HTMLElement;
  Object.defineProperty(panel, "offsetHeight", { value: 30, configurable: true });
  fireEvent.pointerEnter(anchor);
  window.dispatchEvent(new Event("resize"));
  flush();
  expect(panel.textContent).toBe("Low on the page");
  expect(Number.parseInt(panel.style.top, 10)).toBeLessThanOrEqual(724);
  fireEvent.pointerLeave(anchor);
  Object.defineProperty(window, "innerHeight", { value: height, configurable: true });
});
