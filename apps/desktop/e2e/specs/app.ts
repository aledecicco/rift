import { $, $$, browser, expect } from "@wdio/globals";

describe("Rift", () => {
  it("lists every champion with mock stats and the Riot notice", async () => {
    await expect($("span=Mock stats")).toBeDisplayed();
    await expect($(".play-button")).toBeDisplayed();
    await expect($('nav[aria-label="Sections"] button*=Patch')).toHaveText(/^PATCH \d+\.\d+$/i);
    await expect($("footer")).toHaveText(expect.stringContaining("isn't endorsed by Riot Games"));
    await $('nav[aria-label="Sections"] button=Champions').click();
    await browser.waitUntil(async () => (await $$("main tbody tr").length) > 150, {
      timeoutMsg: "the tier list never filled",
    });
  });

  it("opens a champion page with its kit and build, then goes back", async () => {
    await $('input[placeholder="Search champion"]').setValue("Ahri");
    await $("button.link=Ahri").click();

    await expect($("h2=Ahri")).toBeDisplayed();
    await expect($$(".abilities li")).toBeElementsArrayOfSize(5);
    await expect($(".build .meta")).toHaveText(/win rate · [\d,]+ games$/);
    await expect($$('[aria-label="Core items"] li')).toBeElementsArrayOfSize(4);
    await expect($$(".skills td.taken")).toBeElementsArrayOfSize(18);
    await expect($(".max-order")).toHaveText(/^[QWE] › [QWE] › [QWE]$/);

    await $("button.back").click();
    await expect($("button.link=Ahri")).toBeDisplayed();
  });

  it("finds a player and lists their recent games", async () => {
    await $('input[aria-label="Riot ID"]').setValue("Caps#EUW");
    await $('button[aria-label="Find player"]').click();

    // Headings render in capitals, and WebDriver reads the rendered text.
    await expect($(".profile-header h2")).toHaveText("Caps #EUW", { ignoreCase: true });
    await expect($$(".matches > li")).toBeElementsArrayOfSize(20);
    await expect($(".matches > li:first-child .spells + .score")).toHaveText(/^\d+ \/ \d+ \/ \d+/);

    await $("button.back").click();
    await expect($("main table")).toBeDisplayed();
  });
});
