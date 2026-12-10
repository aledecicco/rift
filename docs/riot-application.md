# Riot production key application

A draft for the Developer Portal's product registration. Copy the sections into the form. Anything in brackets is yours to fill in before you submit.

## Product name

Rift

## Product description

Rift is a free, open-source League of Legends companion app for Windows (AGPL-3.0, [github.com/aledecicco/rift](https://github.com/aledecicco/rift)). It has:

- **Champion pages:** abilities and descriptions from Data Dragon, plus the most common runes, spells, skill order and items, with win, pick and ban rates per role and rank.
- **Champ select:** shows the picks and bans the client already shows. The player can import a build's runes, spells and item set with one click. Nothing is imported without a click.
- **Loading screen:** rank and recent results for players whose names the loading screen shows. Hidden players are never looked up.
- **In-game overlay:** a separate always-on-top window that does not inject into the game. It shows the pre-game build path with finished items checked off, the next item's recipe parts with their price and which of them the player's gold covers, the skill order chart with the current level highlighted, the player's own CS per minute, CS against the usual for the champion and role, and vision score against their own usual from their recorded games. It repeats two things the Tab scoreboard shows of the lane opponent: their level while it is above the player's, and a legendary item they just finished, for 20 seconds. While the player is dead, it shows the respawn countdown and what surrounded the death, from the kill feed and the scoreboard: the killer's champion, how many enemies took part, the killer's level against the player's, and the gold the player carried unspent.
- **Live screen:** while a game runs, the app's own window (which players keep on a second monitor) shows the game as the player sees it, once a second, from the same Live Client Data API reading as the overlay: the player's K / D / A, CS, vision score, level and gold earned (their gold in hand and the shop price of the items they hold, plus each rise of the two); their CS and gold against the usual for the champion and role this patch; a timeline of the kill feed's lines that involve the player (their kills, assists and deaths) and the objectives either team took (dragons, the Herald, Baron, voidgrubs, towers, inhibitors), with the items the player finished; their deaths with the killer, the enemies on the kill, the levels and their unspent gold; the badges the game has proven; and the build path with when each item came. Nothing on it is computed about anything the game hides: no enemy gold, positions, timers or cooldowns.
- **Profiles:** rank and recent match history, looked up by Riot ID.
- **Play button:** joins the queue through the client's own lobby endpoints, the same as the client's button. Around it, the player's own record in their current situation (a losing streak, a long session, late at night) is read as session form: fresh, steady or tired. It reports only what the player's past games show. It never predicts the next game.
- **Your games and Insights:** the player's own games, read minute by minute from match-v5 timelines. They show what early numbers go with the player's wins, recurring mistakes, where leads slipped, and build experiments the player runs on themselves. Each links to the moment in the client's replay.
- **Jungle clear timer:** times the player's own first clear camp by camp from their gold in the Live Client Data API, and compares it with their fastest. Once that clear is over, it shows when those camps come back, from Riot's respawn times. The clear stays on the player's computer.
- **Boards:** global boards per role, such as jungle CS by 10 minutes or vision score per minute for supports. A player sends only which of their ranked games to add. The server reads every number from match-v5's own challenges for that game, so the boards hold nothing Rift estimated and nothing a player typed. The jungle boards include the fastest level 4 reached on monsters alone, read from the timeline's level-up event, exact to the millisecond, and only when the timeline shows no kill, assist or death before it and no minion CS in its frames up to it. Boards can be narrowed to one champion.
- **Badges:** rare things a player did in a game, such as a pentakill or living through a fight on single-digit health, read from match-v5's challenges and participant stats. A few that the game's own scoreboard and kill feed already show the player (a pentakill, no deaths, a stolen epic monster, a solo Baron, a comeback) are also read on the player's computer from the Live Client Data API, so a game shows them before Riot has it. Each of the player's games shows its badges, with how often they earned each one and their runs of games in a row. A badge board ranks who earned each one most often, in games put on the boards.
- **Sign in with Riot:** optional, through Riot Sign On. Signed-in players' Riot IDs show next to their places on the boards, and leave them when they sign out. Rift's server uses Riot's tokens once to read the account, then discards them. It keeps the PUUID, the Riot ID, and a hash of its own session token.
- **Highlight clips:** films the player's kill streaks from a replay through the game's Replay API. The kill moments are the player's own, from the kill, multikill and ace events the Live Client Data API announces during the game, or from the game's match-v5 timeline when the server has it. The camera follows the player, or closes in on where the timeline places the kill, and the slow motion is scripted. The recording is saved to the player's Videos folder.
- **Replays:** "Watch from" on a death or a lost lead, and "Make highlight clips", each take one click. The client's own replay endpoints download the replay when needed and open it, and the Replay API jumps to the moment or films it. League ships the Replay API off, and Riot's docs turn it on with `EnableReplayApi=1` under `[General]` in the game's `Config/game.cfg` ([Replay API](https://developer.riotgames.com/docs/lol#game-client-api_replay-api)), as Riot's League Director does. Rift writes that one line on the player's click, never while a game runs, and leaves the rest of the file as it was.

Rift is free, with no ads and no paid tier.

## How it uses the Riot API

The API key stays on our server (`apps/server`) and never reaches the desktop app. CI fails any desktop build that contains a Riot API host or key. Until a production key is granted, the development key runs only on the developer's own PC. There, `scripts/rift-dev.ps1` asks for the key at each start, keeps it in memory, and runs the server on 127.0.0.1 for the developer's own Rift. Public releases do not include the server.

| API | Use |
|---|---|
| `account-v1` by Riot ID | Profiles and loading-screen lookups |
| `summoner-v4` by PUUID | Profile icon and level |
| `league-v4` entries by PUUID | Ranks on profiles and the loading screen |
| `league-v4` entries by tier and division, apex leagues | Seeding the stats crawler |
| `match-v5` ids, match, timeline | Match history, and ranked solo games (queue 420) of the current patch for aggregate stats |
| `match-v5` match, timeline, for the player's own games | Insights and highlight clips |
| Riot Sign On, `account-v1` `accounts/me` | Signing in, for names on the boards |
| `match-v5` match, and timeline for junglers, for a ranked game a player puts on the boards | The boards: every number on them is a match-v5 challenge or a timeline event's time |

Responses are cached: matches for good, profiles for 2 minutes. The server keeps its own count of every rate-limit window. Background crawling uses at most 70% of each window, so player lookups always fit.

## Policy points we have designed for

- No MMR or Elo estimates. Only league-v4's official ranks.
- No Arena or Augment stats.
- No lookups of players hidden in champ select.
- Custom games are never served.
- The overlay shows only static, pre-game data, the player's own visible stats, and the lane opponent's level and finished items as the Tab scoreboard shows them. The live screen in the app's window adds only the kill feed's lines that involve the player and the objectives the feed announces to both teams. No live "buy this now" prompts, and no enemy gold estimate until Riot says it is allowed.
- Imports happen only on a click, and every build shows alternatives.
- Replays open only on the player's click, through the client's own replay endpoints. Rift turns on the Replay API in `game.cfg` at that click, only while no game runs, and changes nothing else in the file.
- The Riot legal notice is shown in the app.
- The Play button shows no win prediction, for the next game or for the match. It describes only the player's own past games in the same situation.
- In game, the overlay says nothing about the enemy that the Tab scoreboard does not show, and attaches no advice to it: the lane opponent's level while it is above the player's, and the name and icon of a legendary item they finished, for 20 seconds. No other enemy, no timers, cooldowns, gold or positions.
- The Live Client Data API is read once a second, and four times a second only while the player jungles before 6:00, for the clear timer, which uses only the player's own gold, deaths, kills and assists.
- The boards show a player's name only while that player is signed in with Riot Sign On. Everyone else shows as their champion and number.
- Only ranked games go on the boards, and remakes never do.

## Questions for Riot

1. Is an estimated enemy gold diff, computed from items visible on the scoreboard, allowed?
2. Is a build overlay with checked-off progress and 2 or 3 options acceptable, compared with a single "next item" pick?
3. Do loading-screen stats on visible players meet the hidden-player rule?
4. Is LCU auto-import of runes, spells and item sets acceptable for this product?
5. Is the Play button's session form acceptable? It is the player's own win rate in the same situation, worded as fresh, steady or tired. It is never a prediction for the next game.
6. May Rift's server fetch match-v5 timelines of a player's own games when their app asks? The app sends the PUUID it reads from the client.
7. May highlight clips be filmed through the Replay API's sequence and recording endpoints and saved to the player's disk? And may Rift set `EnableReplayApi=1` in `game.cfg` when the player clicks to watch or film a replay, as Riot's docs describe?
8. We would like a Riot Sign On client, with the `openid` scope and a redirect to our server's `/v1/auth/callback`, so that players can put their names on the boards. Sign-in is built and waits on the client. What does the RSO application need?
9. Are global boards per role of match-v5 challenge values and timeline event times acceptable? They show names only for players who signed in with Riot Sign On and put their own games on.
10. May the overlay repeat what the Tab scoreboard shows of the lane opponent: their level while it is above the player's, and a legendary item they just finished, named with its icon for 20 seconds? It adds no advice, timer or prediction.

## Rate limits requested

[One region at first, such as EUW1.] The current crawl rate is modest. Covering a patch on one region at around 100,000 ranked games over two weeks takes roughly 2 calls per game (match and timeline) plus the id lists, which comes to about 0.2 requests per second on average. Profile lookups take about 25 calls cold and are cached after that. The standard production limits are enough.

## Working prototype

- Source: [github.com/aledecicco/rift](https://github.com/aledecicco/rift)
- Releases: [github.com/aledecicco/rift/releases](https://github.com/aledecicco/rift/releases)
- [Screenshots or a short video of champ select, the overlay and a profile, recorded on your Windows machine.]
- [Where the server is hosted, once it is.]
