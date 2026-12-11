import { $, $$, browser, expect } from "@wdio/globals";

// Names render in capitals and WebDriver's text match reads the rendered text, so match the DOM text.
const ahri = () => $('//button[contains(@class, "name") and normalize-space()="Ahri"]');

describe("Rift", () => {
  it("lists every champion with mock stats and the Riot notice", async () => {
    await expect($("span=Mock stats")).toBeDisplayed();
    await expect($(".play-button")).toBeDisplayed();
    await expect($("button.tab*=Patch")).toHaveText(/^PATCH \d+\.\d+$/i);
    await expect($("footer")).toHaveText(expect.stringContaining("isn't endorsed by Riot Games"));
    await $("button.tab=Champions").click();
    await browser.waitUntil(async () => (await $$("main tbody tr").length) > 150, {
      timeoutMsg: "the tier list never filled",
    });
  });

  it("opens a champion page with its kit and build, then goes back", async () => {
    await $('input[placeholder="Search champion"]').setValue("Ahri");
    await ahri().click();

    await expect($("h1=Ahri")).toBeDisplayed();
    await expect($$('[aria-label="Abilities"] [role="tab"]')).toBeElementsArrayOfSize(5);
    // The main build is the selected tab on open: its win rate and games, in capitals on screen.
    await expect($('[aria-label="Builds"] [role="tab"][aria-selected="true"]')).toHaveText(
      /\d+\.\d%[\s\S]*[\d,]+ games/i,
    );
    await expect($$('[aria-label="Core items"] li')).toBeElementsArrayOfSize(4);
    await expect($$(".skills td.taken")).toBeElementsArrayOfSize(18);
    await expect($(".max-order")).toHaveText(/^[QWE] › [QWE] › [QWE]$/);

    await $("button.back").click();
    await expect(ahri()).toBeDisplayed();
  });

  it("finds a player and lists their recent games", async () => {
    await $('input[aria-label="Riot ID"]').setValue("Caps#EUW");
    await $('button[aria-label="Find player"]').click();

    // Headings render in capitals, and WebDriver reads the rendered text.
    await expect($(".profile-header h2")).toHaveText("Caps #EUW", { ignoreCase: true });
    const history = '[aria-label="Match history"] > li';
    await expect($$(history)).toBeElementsArrayOfSize(20);
    await expect($(`${history}:first-child .kda b`)).toHaveText(/^\d+ \/ \d+ \/ \d+/);

    await $("button.back").click();
    await expect($("main table")).toBeDisplayed();
  });
});
