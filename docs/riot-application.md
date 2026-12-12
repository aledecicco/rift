# Riot production key application

A draft for the Developer Portal's product registration ("Register Product", large-scale product, League of Legends). Copy each section into the form's matching field, or attach this page. Anything in [brackets] is yours to fill in before you submit. [riot-readiness.md](riot-readiness.md) lists what to finish first.

Riot asks two things of an application: is the use case approved, and does the developer show they will deliver it. Sections 1 to 4 answer the first, sections 5 to 9 the second.

## 1. At a glance

| | |
|---|---|
| Product name | Rift |
| What it is | A free, open-source League of Legends companion app for Windows |
| Key requested | Production, Standard APIs. No Tournaments API. Riot Sign On later (section 4) |
| Price | Free. No ads, no paid tier, no in-app purchases |
| Website | https://aledecicco.github.io/rift/ |
| Source | [github.com/aledecicco/rift](https://github.com/aledecicco/rift), AGPL-3.0 |
| Download | [github.com/aledecicco/rift/releases](https://github.com/aledecicco/rift/releases) |
| Region at launch | [one region, such as EUW1] |
| Contact | [your email] |

## 2. Product description

Rift helps a player get better from their own games. It shows champion builds and win rates by role and rank, follows the player through champion select and the game, and after each game turns what happened into one thing to work on.

It is a native desktop app of a few megabytes. It never reads game memory and never injects into the game. It reads the League client and the game's Live Client Data API on the player's own computer, and Riot's web APIs only through Rift's server, which holds the API key. The key never ships in the app.

**How it helps players, measurably.** A player picks one focus goal (such as 70 CS by 10 minutes); Rift tracks it in every game and keeps the run of games that met it. After each game it explains each death from what the scoreboard showed, names the largest gap to the player's own usual, and offers it as the next goal. Insights show which early numbers go with the player's wins. All of it comes from the player's own games, recorded on their computer.

## 3. User flow

No account and no setup. The player installs Rift and opens it beside the League client.

1. **Home.** Rift reads who is signed in to the League client and shows their Riot ID and rank, their focus goal, their last game, the patch's changes to the champions they play, and their recent games. A Play button joins the queue through the client, as the client's own button does. [screenshot]
2. **Champion select.** Rift follows the picks and bans the client shows. It opens the build for the player's champion and lane, with alternatives, and imports runes, summoner spells and an item set when the player clicks. It suggests picks from the player's own champions and bans for their lane, each with the win rate behind it. [screenshot]
3. **Loading.** The player's champion and both teams as champion select left them. Once the game names the players, the rank of each visible player. [screenshot]
4. **In game.** Three small overlay windows over the game, read in a glance: the player's CS per minute against the usual for their champion, the build path with finished items checked off, the next skill. The app's own window, on a second monitor, is a live screen of the player's numbers, a timeline of the kill feed's lines that involve them, and their build. [screenshot]
5. **After the game.** The result, both teams' scoreboard, how the focus goal went, the badges the game earned, and the review: each death explained, the one thing to work on, a note for the next time against that lane opponent. [screenshot]
6. **Between games.** Champions (the tier list by role and rank, and each champion's page), Games (every game with its review), Insights, Groups (the people the player keeps queueing with), patch notes, and any player's profile by Riot ID.

[A link to a two-minute video of one game, from Home to the review.]

## 4. Not in this application

Four features are built but shut in the app behind an Under construction screen. None of them can be reached in the release this application points to. Each will be submitted for audit on the product's page before it opens.

| Feature | What it would do | What it waits on |
|---|---|---|
| Sign in with Riot | Riot Sign On, `openid` scope, so a player can put their Riot ID beside their places on the boards. The server uses Riot's tokens once to read `accounts/me`, then discards them; it keeps the PUUID, the Riot ID and a hash of its own session token | The production key, then an RSO client |
| Boards | Global boards per role of match-v5 challenge values (such as jungle CS by 10 minutes). A player sends only which ranked game to add; the server reads every number from match-v5. Names show only for signed-in players | RSO, a hosted server, and Riot's answer to question 9 |
| Duels | 1v1 custom games between two Rift players who both signed in, with a record against each opponent. Ranked play is a monthly tournament per region: players join (from three days before the month, or at any time during it), play starts on the first once 20 have joined, the queue pairs only that tournament's players, and its standings by points (3 a win, 1 off a loss) end with the month. Nothing carries over but past placements. No rating, no Elo, and no ladder outside a tournament | RSO, a hosted server, the Tournaments API for tournament codes, and Riot's answer to question 14 |
| Highlight clips | Films the player's kill streaks from a replay through the game's Replay API and saves them to their Videos folder | A check on a Windows client |

## 5. Features in this application

**Champions.** A tier list by role and rank with win, pick and ban rates, from ranked solo games (queue 420) of the current patch. Champion pages: abilities from Data Dragon; the most played build and its alternatives with runes, spells and skill order, each with its own win rate; the usual CS at 10, 15 and 20 minutes.

**Champion select.** The picks and bans the client already shows. Rune, spell and item-set import, each on a click, never without one, from the main build or an alternative the player picks. Up to three picks from the player's own champions and up to three bans for their lane, each with its win rate. Three panels of aggregate and static data about the draft: the win rate of each team's champions in games of each length this patch; the champions whose damage grows most at level 6; and the player's champion beside the likely lane opponent's at levels 1 to 6, 9 and 13, before items. They state what past games and the champions' own numbers show, never a chance of winning this game. Allies' names, which ranked hides, are never read or looked up.

**Loading screen.** Rank and recent results for players whose names the loading screen shows. Hidden players are never looked up.

**Overlay.** Three separate always-on-top windows. They do not inject into the game.

- *Your numbers:* CS per minute; the focus goal; CS against the usual for the champion and role at this second; from 3:00, vision score against the player's own usual.
- *Build:* the pre-game build path with finished items checked off; the next item with its recipe parts, their shop price, and which the player's gold covers; the pre-game skill order with the next skill.
- *Lane:* two things the Tab scoreboard shows of the lane opponent, beside the player's own: their level and their CS.
- *Jungle:* for junglers, the first clear timed camp by camp from the player's own gold against their fastest, then a countdown to when those camps come back, from Riot's respawn times (the game shows the same timers once a camp is seen cleared).
- *Power spikes:* for 20 seconds after the Tab scoreboard shows it, a legendary item the lane opponent just finished, or their reaching level 6, 11 or 16. No cooldowns and no timers on enemy abilities or summoner spells.
- *While dead:* the respawn countdown, the killer's champion, how many enemies took part, the killer's level against the player's and the gold the player carried unspent, from the kill feed and the scoreboard.
- *Skill glow:* while a skill point waits, a faint ring on League's own Q, W, E or R button for the skill the pre-game build levels next. It is a separate window placed from the game's window size and HUD scale. It shows nothing in exclusive fullscreen, and can be turned off.

**Live screen.** The app's own window while a game runs, read from the Live Client Data API once a second: the player's K / D / A, CS, vision score, level and gold earned; CS and gold against the usual; a timeline of the kill feed's lines that involve the player and the objectives either team took; the items the player finished; their deaths; the badges the game has proven; the build path. One panel, "against their five", takes the items of the build the player does not hold yet and states for each what it changes against the enemy team as the Tab scoreboard shows it: the player's damage after each enemy's armor and magic resist, the enemy five's damage to the player, and the player's health, from champion base stats, levels and visible items. Nothing on the live screen states enemy gold, positions, timers or cooldowns.

**After the game and Games.** The scoreboard as the client's end-of-game screen showed it. The review: each death with what the scoreboard showed of it; the one thing; a note per lane opponent, which names champions and never players. With the server: how the game went, minute by minute, from the match-v5 timeline of the player's own game. "Watch from" opens the replay at a death or a lost lead through the client's replay endpoints and the game's Replay API.

**Insights.** From the player's own games: which early numbers go with their wins, recurring mistakes, where leads slipped, and build experiments the player runs on themselves.

**Play button.** Joins and leaves the queue and accepts or declines a ready check through the client's lobby endpoints, each on a click. Beside it, session form: the player's own win rate in their current situation (their first game, after losses, deep in a session, late at night), worded fresh, cold, warmed up, steady, tilted or tired, with both win rates in a sentence under it. It reports the past and never predicts or blocks a game.

**Badges.** Rare things a player did in a game, such as a pentakill, read from match-v5's challenges and participant stats. Seven that the game's own scoreboard and kill feed already show are read from the Live Client Data API, so a game shows them before Riot has it.

**Groups.** The players who were on the player's side in three or more games in the client's match history, with the group's record together. Computed and kept on the player's computer.

**Profiles.** Rank and match history by Riot ID. Custom games are never served.

**Patch notes.** Data Dragon compared between patches, with the player's champions first, and for each changed champion its win rate before and after.

**Replays.** League ships the Replay API off, and Riot's docs turn it on with `EnableReplayApi=1` under `[General]` in `Config/game.cfg` ([Replay API](https://developer.riotgames.com/docs/lol#game-client-api_replay-api)), as League Director does. Rift writes that one line when the player clicks to watch a replay, never while a game runs, and leaves the rest of the file as it was.

## 6. Data sources

### Riot web APIs, called only by Rift's server

| API | Use |
|---|---|
| `account-v1` by Riot ID | Profiles and loading-screen lookups |
| `summoner-v4` by PUUID | Profile icon and level |
| `league-v4` entries by PUUID | Ranks on profiles and the loading screen |
| `league-v4` entries by tier and division, and the apex leagues | Seeding the stats crawler |
| `match-v5` ids, match and timeline | Match history; ranked solo games of the current patch for aggregate stats, builds, pace and matchups |
| `match-v5` match and timeline of the player's own games | "How the game went", Insights and badges. The app sends the PUUID the client gives it |

Responses are cached: matches for good, profiles for 2 minutes. The server counts every rate-limit window itself and backs off on a 429. Background crawling uses at most 70% of each window, so player lookups always fit.

### League client API (LCU), on the player's computer

Rift knows this API is unsupported and may change without notice. A failed call disables the feature that needed it and nothing else. Every write follows a click.

| Endpoint | Method | Use |
|---|---|---|
| `/lol-summoner/v1/current-summoner`, `/lol-ranked/v1/current-ranked-stats`, `/lol-chat/v1/me`, `/riotclient/region-locale`, `/lol-platform-config/v1/namespaces/LoginDataPacket/platformId` | GET | Who is signed in, their rank and their region |
| `/lol-gameflow/v1/gameflow-phase`, `/lol-gameflow/v1/session` | GET | Which screen the player is on |
| `/lol-champ-select/v1/session` | GET, WebSocket | Picks and bans as the client shows them |
| `/lol-champ-select/v1/session/my-selection` | PATCH | Summoner spell import, on a click |
| `/lol-perks/v1/pages`, `/lol-perks/v1/pages/{id}`, `/lol-perks/v1/inventory`, `/lol-perks/v1/currentpage` | GET, POST, PUT, DELETE | Rune page import, on a click. When every slot is taken it overwrites the selected page |
| `/lol-item-sets/v1/item-sets/{summonerId}/sets` | GET, PUT | Item set import, on a click |
| `/lol-lobby/v2/lobby`, `/lol-lobby/v2/lobby/members/localMember/position-preferences`, `/lol-lobby/v2/lobby/matchmaking/search` | GET, POST, PUT, DELETE | The Play button: make a ranked lobby with the player's two roles, start and stop the search, each on a click |
| `/lol-matchmaking/v1/ready-check`, `.../accept`, `.../decline` | GET, POST | Accept and Decline, each on a click. Rift never accepts on its own |
| `/lol-end-of-game/v1/eog-stats-block` | GET | The scoreboard after a game |
| `/lol-match-history/v1/products/lol/current-summoner/matches`, `/lol-match-history/v1/games/{id}` | GET | The player's own match history, and Groups |
| `/lol-champion-mastery/v1/local-player/champion-mastery` | GET | The player's champions |
| `/lol-replays/v1/metadata/{id}`, `.../create`, `/lol-replays/v1/rofls/{id}/download`, `.../watch` | GET, POST | Download and open a replay, on a click |
| `/lol-game-settings/v1/game-settings` | PATCH | Turn on the Replay API, on the same click |

Duels, which are not in this application, would add `/lol-lobby/v2/lobby/invitations`, `/lol-lobby/v2/received-invitations`, `/lol-lobby/v1/lobby/custom/start-champ-select` and `/lol-summoner/v2/summoners/puuid/{puuid}`. The code is in the repo and cannot run while the feature is shut.

### Game client APIs, on the player's computer

- **Live Client Data API** (port 2999): read once a second while a game runs, and four times a second only while the player jungles before 6:00, for the clear timer.
- **Replay API** (same port, while a replay runs): `/replay/playback`, `/replay/render`, `/replay/recording`.

### Static data

- **Data Dragon**: champions, items, runes, summoner spells, images.
- **CommunityDragon**: each champion's ability formulas from the game's files, for damage numbers Data Dragon gives only as text, and the lane position icons. See question 13.
- **Riot's CDN** (`lol.dyn.riotcdn.net`): ability preview clips, played from Riot's own address and never rehosted.

## 7. Data handling

- **On the player's computer:** their recorded games (their own numbers each minute, each death, the end-of-game scoreboard as the game showed it), notes, goals, settings, and a diagnostic log that holds no player names and no game snapshots. Kept per League account. None of it is sent anywhere.
- **On Rift's server:** Riot's responses for matches and profiles, and aggregates built from ranked matches. No account is needed and nothing is stored about a player beyond what Riot's API returns for a lookup.
- **Never:** MMR or Elo estimates, lookups of players the game hides, custom-game data, or data sold or passed to a third party.
- The Riot API key stays on the server. `scripts/check-policy.sh` runs in CI and fails any desktop build that contains a Riot API host or key.
- Until a production key is granted, the server runs only on the developer's own PC, on a development key that is typed in at each start and never saved. Public releases do not include the server, and show clearly labelled mock stats in its place.
- Privacy policy: https://aledecicco.github.io/rift/privacy.html.

## 8. Policy points

| Rule | How Rift meets it |
|---|---|
| No unfair advantage; nothing a player could not learn in regular play | The overlay and live screen show the player's own numbers, pre-game static data, and what the Tab scoreboard and kill feed show. No enemy gold, positions, cooldowns or ultimate timers. Questions 10 to 12 ask about the three places Rift repeats or combines visible data |
| Do not dictate decisions | Builds show alternatives; picks and bans come in threes with their numbers; nothing is imported, queued or accepted without a click |
| No alternative to the ranked ladder; no MMR or Elo | Only league-v4's official ranks. The duel ladder Rift was first built with is gone; duels are ranked only inside a monthly tournament (question 14) |
| Do not de-anonymize or analyze hidden players | Ranked allies in champion select are never read. Loading-screen lookups use only names the game shows |
| No Arena or Augment win rates | None |
| Custom games | Never served or shown |
| Riot IDs, not summoner names | Riot IDs everywhere |
| No ads in Riot properties; a free tier | No ads anywhere; free |
| Legal notice | In the app's footer on every screen, in the README and on the site |
| API key not in a distributed binary | Server only, checked in CI |
| One product per key | Rift only |

## 9. Working prototype

- **Install:** the latest installer from [Releases](https://github.com/aledecicco/rift/releases). [It is not code-signed yet, so Windows SmartScreen asks before it runs; signing through SignPath Foundation is in progress.]
- **What a reviewer sees:** every feature of section 5 that reads the League client or the game works as described. Stats, builds and profiles show made-up numbers under a "Mock stats" label, because the server is not hosted until there is a key to host it with.
- **With real numbers:** [a hosted test server's address, once there is one], or the README's "Run Rift with your development key", which runs the server on the reviewer's own PC.
- **Tests:** unit and component tests at 90% line coverage and end-to-end tests against a Windows build run on every pull request.

## 10. Questions for Riot

1. Is an estimated enemy gold difference, computed from items visible on the scoreboard, allowed? Rift does not show one.
2. Is a build overlay with checked-off progress and the next item's recipe acceptable, given that the build and its alternatives are chosen before the game?
3. Do loading-screen ranks for visible players meet the hidden-player rule?
4. Is import of runes, spells and item sets through the League client, on a click, acceptable for this product?
5. Is session form acceptable? It is the player's own win rate in the same situation, worded fresh, cold, warmed up, steady, tilted or tired, and never a prediction.
6. May Rift's server fetch match-v5 timelines of a player's own games when their app asks, with the PUUID the client gives the app?
7. May Rift set `EnableReplayApi=1` in `game.cfg` when the player clicks to watch a replay, as Riot's docs describe? And later, may clips be recorded through the Replay API to the player's disk?
8. What does a Riot Sign On client need, for the `openid` scope and a redirect to Rift's server?
9. Are global boards per role of match-v5 challenge values acceptable, showing names only for players who signed in and added their own games?
10. May the overlay repeat what the Tab scoreboard shows of the lane opponent: their level while above the player's, and a legendary item they just finished, for 20 seconds, with no advice attached?
11. May the live screen state damage dealt to and taken from the enemy team, worked out from champion base stats, levels and the items the Tab scoreboard shows, beside each item of the player's pre-game build?
12. May a separate window draw a ring over the game's own skill button for the skill the pre-game build levels next?
13. May Rift read ability formulas and position icons from CommunityDragon, and play ability clips from Riot's CDN?
14. Later, and not in this application: may Rift run monthly 1v1 tournaments under the tournament policy? Each month is one tournament per region with sign-up through Riot Sign On, a fixed start and end, 20 players or more with no upper limit, late entry allowed, free entry and no prizes or wagers. During it, a player who joined queues and is paired with another player of the same tournament on similar points; every game would be made from a tournament code, so Riot's servers report the result. The only ranking is that tournament's standings table (3 points a win, 1 off a loss), shown to its players and ended with the month. Nothing carries over but a player's past placements. It holds no rating, no Elo and no ladder outside a tournament. Is that a tournament in Riot's eyes, or an alternative to the ranked ladder? If the second, what would have to change?

## 11. Rate limits

The standard production limits are enough. Covering a patch on one region at around 100,000 ranked games over two weeks takes about 2 calls a game (match and timeline) plus the id lists, about 0.2 requests a second on average. A cold profile lookup takes about 25 calls and is cached after that.

## 12. Before you submit

- [ ] The website is live and section 1 links to it
- [ ] The privacy policy is live and section 7 links to it
- [ ] Screenshots are in section 3, with other players' names cropped or blurred, and the video is linked
- [ ] The release on GitHub is the one this page describes
- [ ] Region and contact are filled in
- [ ] Every bracket on this page is gone
