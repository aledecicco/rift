# Privacy policy

Last updated: 2026-12-11. [Draft: the owner reads and approves this before it is published.]

Rift is a free, open-source companion app for League of Legends. This page says what Rift reads, what it keeps, where it keeps it, and what leaves your computer. The code is public, so every line here can be checked against it: [github.com/aledecicco/rift](https://github.com/aledecicco/rift).

## The short version

- Rift has no ads, no analytics, no telemetry and no crash reporting.
- You need no account to use it.
- What Rift records about your games stays on your computer.
- Rift never sells or shares data with anyone.

## What stays on your computer

Rift reads the League client and the game through the local interfaces Riot provides. It never reads game memory. From them it keeps, in its own data folder (`%APPDATA%\gg.rift.desktop` on Windows):

| File | What it holds |
|---|---|
| `games.json` | Your recorded games: your own numbers minute by minute, each death, your build, and the scoreboard the game showed every player at the end, with Riot IDs as the game showed them |
| `goals.json` | Your focus goal and how each game went against it |
| `groups.json` | The players who were on your team in three or more of your games, and the names you gave those groups |
| `settings.json`, `player.json`, `account.json` | Your settings, which League account each of them belongs to, and your sign-in to Rift if you made one |
| `rift.log` | A diagnostic log for bug reports. It holds no player names and nothing the game showed, and never grows past two files of 1 MB |

Each League account that plays on the computer has its own games, goals, groups and settings. Nothing in these files is sent anywhere. Deleting the folder, or uninstalling Rift and deleting it, removes all of it.

Rift never looks up a player the game hides, such as your teammates in ranked champion select.

## What leaves your computer

**To Riot and to public data sources.** Rift downloads champion, item and rune data and images from Riot's Data Dragon (`ddragon.leagueoflegends.com`), ability clips from Riot's CDN (`lol.dyn.riotcdn.net`) and ability data from CommunityDragon (`raw.communitydragon.org`). These requests carry no information about you beyond what any download does, such as your IP address.

**To GitHub.** Rift asks GitHub whether a new version exists, and downloads it when you click to update.

**To the Rift server**, when Rift is connected to one. The server is what calls Riot's API, since Riot's API key may never be inside an app. Rift sends it:

- the rank and role filters you pick, to get champion stats and builds;
- the Riot ID you search for, or the Riot IDs of the players the loading screen shows, to get their rank and match history;
- your own account's identifier (the PUUID the League client gives Rift), to get Riot's record of your own games for the review and Insights.

## What the Rift server keeps

- **Ranked matches from Riot's API**, to count win rates, builds and pace. For each match it keeps the champions, roles, results, builds and timings. It keeps a list of the account identifiers (PUUIDs) it has read matches from, so it does not read them twice. It does not keep names with them.
- **Profiles and match histories you look up**, in memory for two minutes, so that a second lookup does not call Riot again. They are not written to disk.
- **No request log.** The server writes only error messages, which hold no player data. The company that hosts it may keep standard connection logs, such as IP addresses, for a short time.

Three features are not open yet. When they open, the server will also keep the following, and this page will be updated before they do:

- **Sign in with Riot:** your PUUID, your Riot ID and a hash of Rift's own session token. Riot's tokens are used once to read which account signed in and are then discarded. Signing out deletes the session.
- **Boards:** for a ranked game you choose to add, the match, your PUUID, your champion and the number on the board. Your name shows only while you are signed in.
- **Shared group names:** the name you give a group, and the PUUIDs of its members, visible only to those members.

## Other players

Rift shows information about other players only as the game or Riot's public API shows it: the scoreboard of a game you played, and the rank and match history of a Riot ID. It builds no profile of a player beyond what Riot's API returns, estimates no hidden rating, and never shows custom games.

## Your choices

- Everything on your computer is yours to delete.
- To have data about your account removed from the Rift server, or to ask what it holds, write to [contact email].
- Riot's own handling of your data is covered by [Riot's privacy notice](https://www.riotgames.com/en/privacy-notice).

## Children

Rift is not directed at children under 13, and collects no personal information from anyone through an account of its own.

## Changes

Changes to this page are made in the public repository, where its history shows every version.

Rift isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
