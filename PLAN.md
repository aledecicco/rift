# Rift: data sources, compliance, and build plan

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

- **Never put the API key in the desktop app.** All Riot Web API calls go through your backend.
- **Never inject into the game or read its memory.** Vanguard runs at kernel level. Overlays are a separate transparent always-on-top window, which works over borderless or windowed games. No Overwolf.
- **Register the product** on the Developer Portal before players use it, and get every new feature audited.
- **Post the Riot disclaimer** where players can see it. Copy the exact text from the General policy.
- **Money:** a free tier is mandatory. No ads in game, on the loading screen, or in the Riot Client. Paid content must add something new.

## Platform

Windows only. Development happens on Linux. The app also runs there for UI work, but Linux is not a supported target. The LCU and port 2999 exist only on a Windows PC running League, so champ select, import, loading screen, and overlay are tested on a separate Windows machine.

## Stack

All versions were the latest stable on 2026-12-04.

| Layer | Choice |
|---|---|
| Toolchain | Rust 1.100.1, Node 26.14.0 LTS, pnpm 12.26.0 |
| Desktop shell | Tauri 2.13. Uses WebView2 on Windows and ships no browser |
| UI | SolidJS 2.0.4, Vite 8.4, TypeScript 7.0 |
| HTTP | reqwest 0.13 with native TLS, which is SChannel on Windows (no bundled crypto) |
| Shared types | `crates/rift-types`, used by the app now and by the stats server later |
| Installer | NSIS, per-user install, no admin prompt. Downloads WebView2 only if missing |

Layout:

```
crates/rift-types/        wire types: Role, RankFilter, StatsSnapshot, ChampionBuild
apps/desktop/src/         Solid UI
apps/desktop/src-tauri/   Rust core: Data Dragon, stats source, commands
.github/workflows/        Windows build, signed on version tags
```

## Stats server

Winrates come from our own crawler, `match-v5` on a production key, built later. Its contract is `StatsSnapshot` in `rift-types`, served at `GET /v1/stats?patch=&rank=`. Until it exists the app generates mock snapshots with the same shape (`apps/desktop/src-tauri/src/stats.rs`). Setting `RIFT_STATS_URL` switches the app to a real server with no other change. Cost depends on crawl volume. One region, Emerald and above, one patch is a sensible first budget.

## Testing

Every change lands through a PR whose checks pass. CI enforces all of it, so none of it depends on anyone remembering.

| Layer | Tooling | Gate |
|---|---|---|
| Rust core | `cargo test`, `wiremock` fake servers for Data Dragon and the stats server | clippy pedantic with `-D warnings`, `rustfmt`, line coverage of at least 90% |
| Frontend | Vitest, happy-dom, Solid Testing Library, Tauri `mockIPC` | Biome, `tsc` strict, coverage of at least 95% lines and 90% branches |
| App end to end | `tauri-driver` with WebdriverIO against the real built app on the Windows runner | All specs pass (next PR) |
| LoL client (LCU) | A fake LCU in the test suite: a lockfile, self-signed HTTPS REST and a WAMP WebSocket, replaying fixtures recorded from a real client | Built with the champ select feature |
| Live game (port 2999) | A fake Live Client server replaying recorded `allgamedata` timelines | Built with the overlay feature |

LoL fixtures are recorded once on the Windows test machine, then checked in. Tests never need League running.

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
3. **Champion pages.** Abilities and descriptions from Data Dragon, mock build and runes from `ChampionBuild`.
4. **Profiles and match history.** Needs a small backend to hold the API key.
5. **Champ select** with one-click rune and spell import. Tested on Windows.
6. **Loading screen stats.**
7. **Overlay** with build path, skill order, and CS per minute.
8. **Crawler** once the production key is granted.

## Open questions for Riot

Ask on the Developer Portal or the [developer Discord](https://discord.gg/riotgamesdevrel):

1. Is an estimated enemy gold diff, computed from items visible on the scoreboard, allowed?
2. Is a build overlay with checked-off progress and 2 or 3 options acceptable, compared with a single "next item" pick?
3. Do loading-screen stats on visible players meet the hidden-player rule?
4. Is LCU auto-import of runes, spells, and item sets acceptable for this product?
