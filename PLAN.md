# Rift: data sources, compliance, and build plan

> **History.** This is the plan Rift started from on 2026-12-04, kept for its notes on data sources and Riot's policies. Parts of it are out of date. [PRODUCT.md](PRODUCT.md) says what Rift does today, and [docs/riot-application.md](docs/riot-application.md) what Riot is asked to approve.

Goal: a League of Legends companion app (builds, winrates, champ select, loading screen, auto-import, overlays, profiles) that stays within Riot's developer policies.

Policy pages read on 2026-12-04: [General policies](https://developer.riotgames.com/policies/general) (updated 2025-05-29) and the [LoL docs and game policy](https://developer.riotgames.com/docs/lol#game-policy). Lines marked *inferred* are my reading of industry practice, not policy text. Confirm them with Riot before you ship.

## Where the data comes from

There is no shared API behind op.gg, u.gg, Blitz, or Mobalytics. Each one uses the same Riot sources, then builds its own aggregates.

| Source | What it gives you | Access |
|---|---|---|
| **Data Dragon** (`ddragon.leagueoflegends.com`) | Champions, ability names and text, items, runes, summoner spells, images, per patch | Public, no key |
| **CommunityDragon** (`communitydragon.org`) | Raw game files: exact ability numbers, extra art. Fills gaps in Data Dragon | Public, community-run, not an official Riot source |
| **Riot Web API** | `account-v1` (Riot ID to PUUID), `summoner-v4`, `league-v4` (ranks and ladder), `match-v5` (match history and timelines), `champion-mastery-v4`, `spectator-v5` | API key from the Developer Portal |
| **League Client API (LCU)** | Local REST and WebSocket on the player's PC. Champ select session, gameflow phase, rune pages, summoner spells, item sets | Local only. Riot says it is unsupported, and the product must be registered |
| **Live Client Data API** (`https://127.0.0.1:2999/liveclientdata/`) | During a game: your gold, level, abilities, runes, and every player's items, level, and score (CS, KDA) | Local only, no key |

### Winrates per role and rank

Riot has no winrate endpoint. Stats sites crawl matches and aggregate them:

1. `league-v4` lists players per tier and division, which gives you PUUIDs.
2. `match-v5` by PUUID gives you ranked Solo/Duo match IDs (queue 420).
3. `match-v5` match detail gives you `teamPosition`, `win`, items, runes, spells, and skill order (from the timeline).
4. Aggregate per patch, champion, role, and tier. Tag each match with the average tier of the players you sampled. Everyone does an approximation like this, since a match has no rank field.

Pulling from u.gg's or op.gg's internal endpoints breaks their terms, can break at any time, and Riot's LoL policy forbids acting as a data broker between the API and a third party. Build your own crawler.

Volume. Development and personal keys allow roughly 100 requests per 2 minutes (*from memory, check the portal*). That is enough for a prototype on one region and one patch, not for per-rank stats on every champion. Per-rank stats need a **production key**. Riot grants one after it reviews a working prototype, so the crawler on a small key is also your application evidence.

## Feature by feature

| Feature | Verdict | How to build it compliantly |
|---|---|---|
| Builds, winrates, abilities | Allowed. Aggregate stats are an approved use case | Data Dragon for text, your crawler for stats. Never show Arena or Augment winrates (explicitly banned) |
| Winrates per role and rank | Allowed | Crawler above. Do not compute your own MMR or Elo for players (banned) |
| Champ select picks and bans | Allowed for what the client already shows (*inferred*) | LCU `/lol-champ-select/v1/session` over the WebSocket. In ranked, ally names are hidden, so never resolve or look up hidden players (banned: "identify or analyze players who are deliberately hidden") |
| Loading screen summoner stats | Allowed in practice (*inferred*, Porofessor and others ship it) | Names are visible from the loading screen on. Read `playerlist` from port 2999, then fetch rank and recent matches through your backend. Skip players whose names are hidden |
| Auto-import runes, items, spells | Common in practice (*inferred*), needs LCU registration | Rune page through `/lol-perks/v1/pages`, spells through a `PATCH` to `/lol-champ-select/v1/session/my-selection`, item sets through `/lol-item-sets`. Import only on a user click, and offer 2 or 3 builds. Policy says products may "highlight decisions" and "give multiple choices" but not remove them |
| Overlay: next item | Risky as described | Explicitly approved: overlays with "static data that is available prior to the game". Show the pre-game build path with completed items checked off, plus 2 or 3 options. A live engine that says "buy X now" reads as "dictating player decisions", which is banned |
| Overlay: skill order | Allowed as static data | Show the pre-game skill order chart and highlight the current level |
| Overlay: gold diff | Highest risk. Leave out of the first release | The LoL policy bans info "not already accessible through regular gameplay". Enemy gold is not shown in game. Estimating it from visible items may or may not count. Ask Riot first |
| Overlay: CS per minute | Allowed (*inferred*) | Your own `creepScore` and game time from port 2999, both visible in game |
| Profiles and match history | Allowed | `account-v1` then `match-v5`. Custom-game history stays private unless the player opts in |

### Rules that apply everywhere

Enforced by CI, so not repeated here: no Riot API key or Riot API host in the desktop app (`scripts/check-policy.sh`), no `unsafe` code, which rules out reading game memory from our own code (workspace lints), and the Riot legal notice on screen (`App.test.tsx`).

Judgment calls that no check catches:

- **Never inject into the game.** Overlays are a separate transparent always-on-top window. No Overwolf.
- **Register the product** on the Developer Portal before players use it, and get every new feature audited.
- **Money:** a free tier is mandatory. No ads in game, on the loading screen, or in the Riot Client. Paid content must add something new.

## Platform

Windows only. The LCU and port 2999 exist only on a Windows PC running League, so champ select, import, loading screen and overlay are tested on a separate Windows machine.

Winrates will come from our own crawler on a production key. Until then the app serves mock snapshots of the same shape, and `RIFT_STATS_URL` switches it to a real server. Cost depends on crawl volume. One region, Emerald and above, one patch is a sensible first budget.

## Testing

Current gates live in `.github/workflows/ci.yml`, `Cargo.toml` lints and `apps/desktop/vite.config.ts` thresholds. Planned, and not yet built:

- **End to end:** `tauri-driver` with WebdriverIO against the built app on the Windows runner.
- **LoL client (LCU):** a fake LCU in the test suite (lockfile, self-signed HTTPS REST, WAMP WebSocket) replaying fixtures recorded once from a real client.
- **Live game (port 2999):** a fake Live Client server replaying recorded `allgamedata` timelines.

Tests never need League running.

## Releases and updates

- **Repo:** public. Changes land only through PRs opened by the Rift GitHub App (`scripts/bot-token.sh` mints its one-hour tokens).
- **Channel:** GitHub Releases on the same repo. Each `v*` tag builds the NSIS installer and `latest.json`, and the app checks `releases/latest/download/latest.json`.
- **Update signing:** the Tauri updater only installs bundles signed with our updater key. The private key lives in a GitHub secret. Losing it means installed copies can never update again, so you keep a backup.
- **Code signing, at no cost.** Every release gets signed in CI, and we pay no certificate vendor. The free route that Windows trusts is the **SignPath Foundation**, which signs open-source projects for free from GitHub Actions. Its conditions: an OSI-approved license, a public repo, builds that run in CI from that repo, and an application that SignPath reviews. A self-signed certificate is also free but changes nothing for SmartScreen, so it is not worth doing. Until SignPath approves us, releases ship unsigned, and first installs show the SmartScreen prompt.

## Riot Sign On (RSO) and Rift accounts

Rift will have accounts, and RSO is how a player proves which Riot account is theirs. That needs:

- **a production key.** Riot only grants RSO with one, and sets up the integration after approving it.
- **a backend** that runs the RSO OAuth flow, stores Rift accounts, and holds the API key. The same backend serves profiles and, later, the stats crawler.

Until then, profile pages and match history work without login, looked up by Riot ID. The desktop app already knows the signed-in player from the local client. Custom-game history is the one thing only RSO can show, and only to its own player.

API keys matter sooner. Development keys expire every 24 hours, and personal keys may not run a public product, open alpha or beta included. Anything shipped to other people that calls the Riot API needs the production key first. Data Dragon, the local client and the live game API need no key.

## Build order

0. **Register** on the Developer Portal and send Riot the open questions below.
1. **Scaffold** (done). Tier list with role and rank filters, real Data Dragon champions, mock stats, strict tests.
2. **GitHub** repo, CI, updater, first release `v0.1.0`, end-to-end tests.
3. **Champion pages** (done). Abilities and descriptions from Data Dragon, mock build and runes from `ChampionBuild`.
4. **Profiles and match history** (done). `apps/server` holds the API key and serves profiles from account-v1, summoner-v4, league-v4 and match-v5. The desktop app uses it when `RIFT_SERVER_URL` is set and the mock otherwise. Hosting it publicly waits on the production key.
5. **Champ select** with one-click rune, spell and item set import (done). Still to try against a real client on Windows.
6. **Loading screen stats** (done against the mock). Players come from port 2999, which answers from the loading screen on. Bots are skipped.
7. **Overlay** with build path, skill order, and CS per minute (done). Gold diff waits on Riot.
8. **Crawler** (done against recorded matches). `apps/server` seeds players per tier from league-v4, stores ranked solo games of the current patch in SQLite, and serves `/v1/stats` and `/v1/builds`. The desktop app uses them when `RIFT_STATS_URL` is set. A development key expires daily, so a lasting crawl waits on the production key.

## What makes Rift different

Other apps share the same complaints: heavy ads, freezes mid-game, and slow pages. Most of them run through Overwolf or read game memory, and Riot starts blocking memory access by default on 2026-10-06. Rift is ad-free and native, and uses only official APIs, so none of that applies to it. On top of that, five features no one else has:

1. **Honest numbers** (done). Every win rate shows its 95% interval, and tiers rank by the win rate the games prove, so a champion on a lucky 40 games never tops the list. Rows with too few games say so instead of guessing.
2. **Patch notes for your champions** (done). Rift diffs Data Dragon between patches and lists the exact number changes (cooldowns, costs, ranges, base stats, item gold and stats), each marked buff or nerf. The champions you played lately, read from the client, come first. Damage and scaling live in tooltip text that Data Dragon does not break down, so those show as "text changed"; CommunityDragon could fill that in later.
3. **Pace** (done). The crawler keeps CS and gold at every minute and when each core item was bought. The overlay shows your CS against the middle half of players on your champion and role at that minute, and champion pages show the usual CS, gold and item timings.
4. **Draft help from your own pool** (done). In champ select, three picks from the champions you played lately, ranked by their record against the likely lane opponent (blended with their record overall, so a small matchup sample moves it only a little), each with its reason. Ranked hides enemy roles, so the opponent is the enemy pick most played in your role.
5. **Focus goals** (done). Pick one goal: CS by 10 minutes, CS per minute, deaths before 10 minutes, or deaths in the game. The overlay tracks it live, with the pace for CS by 10, and Rift keeps your streak and the last ten games.

A second five builds on a log of the player's own games, which Rift records on their computer from the Live Client Data API: CS at each minute, each death with its killer, the enemies credited, levels and unspent gold, the lane opponent and the result. Nothing in it leaves the computer.

6. **Death review** (done). After the game, each death with what the scoreboard showed: enemies on you, a killer levels up, a lost duel, a turret, gold unspent. A repeated cause becomes one line. One click opens the replay through the client and jumps to 15 seconds before the death through the game's Replay API, which Rift turns on at the click with `EnableReplayApi=1` in `game.cfg`, downloading the replay first when the client lacks it. The replay endpoints are not yet checked against a recording.
7. **Ghost** (done, then removed). The overlay raced your CS against your own best game on the champion, at the same second. It left the overlay for CS against the expected: the live game gives CS only in tens, so the gap between two such numbers swung by up to nine.
8. **Matchup journal** (done). After a game, one line for the next time against that lane opponent. When champ select points to them again, Rift shows your record against them and your latest notes. Notes name champions, never players.
9. **Tilt guard** (done). From your own games: how you do in the first game of a session, on a losing streak, deep in a session, and late at night; where a streak and a long session start is read from your own games. Before the next game, when you are in one of those situations and your record there is clearly worse, the home page says so. It never blocks a game.
10. **The one thing** (done). After each game, the biggest gap (CS at 10, mid-game farm, early deaths or many deaths) in one sentence with the numbers, and one click to make it your focus goal.

Each one uses only data the player could see, their own games, or static data from before the game, as Riot's policy asks.

## Open questions for Riot

Ask on the Developer Portal or the [developer Discord](https://discord.gg/riotgamesdevrel):

1. Is an estimated enemy gold diff, computed from items visible on the scoreboard, allowed?
2. Is a build overlay with checked-off progress and 2 or 3 options acceptable, compared with a single "next item" pick?
3. Do loading-screen stats on visible players meet the hidden-player rule?
4. Is LCU auto-import of runes, spells, and item sets acceptable for this product?
