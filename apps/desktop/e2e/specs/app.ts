import { $, $$, browser, expect } from "@wdio/globals";

describe("Rift", () => {
  it("lists every champion with mock stats and the Riot notice", async () => {
    await expect($("span=Mock stats")).toBeDisplayed();
    await expect($("header .meta")).toHaveText(/^Patch \d+\.\d+$/);
    await expect($("footer")).toHaveText(expect.stringContaining("isn't endorsed by Riot Games"));
    await browser.waitUntil(async () => (await $$("main tbody tr").length) > 150, {
      timeoutMsg: "the tier list never filled",
    });
  });

  it("opens a champion page with its kit and build, then goes back", async () => {
    await $('input[type="search"]').setValue("Ahri");
    await $("button.link=Ahri").click();

    await expect($("h2=Ahri")).toBeDisplayed();
    await expect($$(".abilities li")).toBeElementsArrayOfSize(5);
    await expect($(".build .meta")).toHaveText(/win rate · [\d,]+ games$/);
    await expect($$('[aria-label="Core items"] li')).toBeElementsArrayOfSize(4);
    await expect($$(".skills td.taken")).toBeElementsArrayOfSize(18);
    await expect($(".max-order")).toHaveText(/^[QWE] › [QWE] › [QWE]$/);

    await $("button=← All champions").click();
    await expect($("button.link=Ahri")).toBeDisplayed();
  });
});
