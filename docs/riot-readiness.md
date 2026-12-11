# Ready for Riot: what is left

What stands between Rift as it is on 2026-12-11 and a production key application Riot is likely to approve. Checked against Riot's [general policies](https://developer.riotgames.com/policies/general) (updated 2025-05-29), the [League of Legends docs](https://developer.riotgames.com/docs/lol) and the [Developer Portal docs](https://developer.riotgames.com/docs/portal), read on 2026-12-11.

Riot judges two things: whether the use case is approved, and whether the developer shows they will deliver it. The lists below are ordered by how much each item threatens one of the two.

## 1. Blockers: fix before you apply

| # | What | Why Riot cares | Who |
|---|---|---|---|
| 1 | **A website.** Built in `site/`: one page with screenshots, download, Riot's rules and the legal notice, plus the privacy policy and terms. It is not live yet. | The portal docs say an incomplete website makes approval unlikely, and the application must link to a site, prototype or rendering "where it is easy to understand the user flows". | You turn on GitHub Pages (Settings, Pages, Source: GitHub Actions) and run the `site` workflow. Replace the preview screenshots with real ones when you have them. |
| 2 | **A privacy policy.** `PRIVACY.md` and `TERMS.md` are adapted from Basecamp's open-source policies (CC BY 4.0), `SECURITY.md` from Tauri's, `CODE_OF_CONDUCT.md` is the Contributor Covenant 2.1, and `CONTRIBUTING.md` follows Nadia Eghbal's template. The facts about Rift in them come from what the code stores. | The server keeps PUUIDs, Riot IDs of signed-in players, and crawled matches. Riot's reviewers and SignPath both look for one. | You read them, fill in the contact address and where the server is hosted, and remove the draft line. Turn on private vulnerability reporting, which SECURITY.md points to. |
| 3 | **Screenshots and a short video from a real game on Windows.** The application has a placeholder. | Riot must see the user flow: opening Rift, champion select, loading, in game with the overlay, after the game. | You. Record with your own account, and crop or blur other players' names. |
| 4 | **A release that matches the application.** v0.8.0 predates the Under construction gate, the new logo and the copy pass. | A reviewer who installs Rift should see what the application describes, and nothing half-built. | Claude prepares it; the tag needs your go. |
| 5 | **A Windows pass on the release build.** Section 4 lists what has never been confirmed on a real client. | "A new app that is fully functional and testable by Riot" is the strongest form of evidence. A demo that breaks is the weakest. | You play one ranked game and one replay with the release build and send `rift.log`. |

## 2. Policy risks: decide before you apply

Each of these is something a reviewer could refuse. They are ordered by risk. The application doc discloses every one of them; hiding a feature from the audit is worse than being told no.

| Risk | Feature | The rule it touches | Recommendation |
|---|---|---|---|
| **High** | **Duels ladder.** Ratings start at 1200 and "move as in Elo"; a regional and a world ladder; the queue pairs players by rating. | "Products cannot create alternatives for official skill ranking systems such as the ranked ladder. Prohibited alternatives include MMR or ELO calculators." The rule is about what the thing is, a standing order of players by skill, so another name or another formula does not get around it. Custom-game results also may not be shown publicly without the player's opt-in. | Now under construction and out of this application. Rebuild it on what Riot does approve: head-to-head records between two signed-in players, and 1v1 events run as tournaments (a start and an end, 20 players or more, tournament codes, standings for that event only), with the queue pairing by Riot's own rank tier. Question 14 asks Riot. |
| **High** | **Against their five.** Damage dealt to and taken from the enemy five, worked out from their visible items and levels, with the item that "adds the most for its gold" marked. | "Products may not provide any game-session-specific information that would be previously unknown to the player." Marking one item also leans toward dictating a decision. | Never asked of Riot until now; question 11 in the application asks it. Be ready to move it behind the gate (one line in `construction.ts` plus the panel) if Riot says no. Dropping the "most for its gold" mark would lower the risk today. |
| **Medium** | **Boards.** Global boards of match-v5 challenge values per role, with names of signed-in players. | The approved leaderboard use case is "Official Ladder Leaderboards". A board of one stat is not a skill ranking, but it is a public ranking of named players. | Now under construction. Keep question 9. It needs the production key, RSO and a hosted server anyway. |
| **Medium** | **Skill glow.** A ring on League's own Q, W, E or R button for the skill to level. | It shows one choice, drawn over the game's HUD. Static pre-game data is approved; "apps that dictate player decisions" are not. | Disclosed as question 12. It has a setting and is on by default; consider off by default until Riot answers. |
| **Medium** | **Lane opponent on the overlay.** Their level while above yours, and a legendary item they finished, for 20 seconds. | Same rule as Against their five, but it repeats the Tab scoreboard without computing anything. | Already question 10. You chose to keep it on (2026-12-10). |
| **Medium** | **CommunityDragon and Riot's CDN.** Ability formulas and lane icons come from CommunityDragon; ability clips play from `lol.dyn.riotcdn.net`. | "Products should use supported services from Riot Games for data ingestion", and the approved asset sources are Data Dragon and the Press Kit. | Disclosed as question 13. Most stats sites do the same, but nobody has told Rift it may. |
| **Low** | **Play, Accept and Decline** through the League client; rune, spell and item-set import. | The League client API is unsupported; Riot asks products to say which endpoints they use and how. Nothing forbids these on a click. | The application now lists every endpoint with its method and what triggers it. Nothing is automatic. |
| **Low** | **Jungle camp countdown** on the overlay, for the camps of the player's own first clear. | Information must be available in regular play. The game shows these timers itself once a camp is seen cleared. | Disclosed in the feature list. |
| **Low** | **The clock, Level 6 and Your lane** in champion select. | They state aggregate win rates by game length and damage from static data. The clock could be read as a prediction. | The copy says what past games showed and never a chance of winning. Disclosed. |
| **Medium** | **The name.** "Rift" is half of Summoner's Rift and of Wild Rift, RIFT is a registered trademark of an unrelated online game, and other League tools already use it (Rift Companion, Riftly, RiftStats). | Riot: products "cannot closely resemble Riot's games or products in style or function". Trademark law is its own question. | Nothing in Riot's pages bans the word, but it is crowded and hard to own. Claude cannot clear a trademark. Pick a name before the logo, the site and the bundle identifier are final; a rename after players install moves their data folder. |

## 3. Done in this pass

- **Under construction gate.** Duels, Boards, Sign in with Riot and highlight clips are shut behind one list, `apps/desktop/src/construction.ts`. The two tabs open on an Under construction screen; the parts inside other pages are left out or replaced by one line.
- **Loading in.** The screen between champion select and the game now holds the game's stage with both teams, in place of two words on an empty panel.
- **Application doc** rewritten around Riot's two questions, with the user flow, every Riot API, every League client endpoint, data handling, and the features left out of this audit: [riot-application.md](riot-application.md).
- **README** rewritten for a reviewer and a first-time visitor, and the app's copy tightened.
- **Logo.** Four options drawn in the current brand, in [brand/concepts](brand/concepts/concepts.png). The rollout to the app icon, header, installer, README and site waits on your pick.

## 4. Never confirmed on a Windows client

From PRODUCT.md's open list. Each is a thing a reviewer could hit in the first ten minutes.

- The overlay: live updates, holding Tab, dragging a widget without focus, and the WebView2 transparency switches.
- Where the skill glow lands at each resolution, window mode and HUD scale.
- Replays: the client's download states, the jump to a moment, the camera following the player. "Watch from" is still open in the app; highlight clips are gated because a run on your PC failed and the log from the retry never came back.
- That closing the main window quits Rift and closes the overlay.
- The client's end-of-game stats and match history, read in the shape of the 16.21 schema and never checked against a recording.
- A reconnect, read from the gameflow phases as Riot names them.
- The live screen's rarer kill-feed lines: quadra and penta kills, and the Elder, Infernal, Mountain and Chemtech dragons.

If any of these fails in your pass, the fix is either a repair or one more line in `construction.ts`.

## 5. Smaller things

- **Code signing.** The installer is unsigned, so Windows SmartScreen warns a reviewer before they see Rift. The plan is SignPath Foundation, which needs its own application and a privacy policy. Say so in the application until it is signed.
- **Mock stats.** Without the server every number is made up and labelled "Mock stats". That is honest, but tell the reviewer in the application, so they do not read the tier list as real.
- **Repo page.** The GitHub description, website and topics are empty. They need an owner's hand, or the bot given that permission.
- **PLAN.md is out of date.** It still describes 95% intervals, a removed feature, and a feature table that predates half the app. It now opens with a note that says so and points to PRODUCT.md and the application doc. Delete it once nothing in it is still needed.
- **Two lines of copy lean past the voice.** Champion select's team tips are imperative ("Ward deeper and move together"), which reads closer to dictating than the rest of Rift, and the one thing shows a range ("usually have 62–78"), which the voice bans. Both are wording decisions with a behaviour change behind them, so they were left for you.
- **Bundle identifier.** `gg.rift.desktop` implies the domain rift.gg, which is not yours. Changing it moves every player's data folder, so leave it unless the name changes.
- **Sign in with Riot** has never run against Riot. It cannot until Riot grants the RSO client, which comes after the production key.

## 6. What Claude needs from you

1. A logo pick (A to D, or changes).
2. A yes or no on a GitHub Pages site and a drafted privacy policy.
3. One game and one replay on the release build, with `rift.log`.
4. Screenshots or a video for the application.
5. Decisions on the two high risks above, if you disagree with the recommendation.
6. Your go for the release that the application will point to.
