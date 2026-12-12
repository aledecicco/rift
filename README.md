<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/crit-horizontal-on-dark.svg" />
  <img src="docs/brand/crit-horizontal.svg" alt="Crit" height="64" />
</picture>

# Crit

A light, fast League of Legends companion for Windows. Until December 2026 it was called Rift.

Crit follows you through each game, from the queue to the review. It shows champion stats and builds, helps in champion select, puts a small overlay over the game, and turns your own games into one concrete thing to work on next. It is a native app of a few megabytes, not a bundled browser and not an Overwolf app. It is free, has no ads, and is open source under AGPL-3.0.

Crit is for every League player who wants builds and imports without ads, for ranked players who want to improve from their own games, and for players who chase exact numbers such as jungle clear times and badges.

<!-- screenshots -->

## What it does

### Before the game

- Home follows the League client: your Riot ID and rank, your focus goal, your last game, and this patch's changes to the champions you play.
- **Play** queues for your two roles through the client, and **Accept** and **Decline** answer a found match. Each acts only on a click.
- Session form beside **Play** reads fresh, cold, warmed up, steady, tilted or tired from your own win rate in the same situation, such as your first game, after a losing streak or late at night, and says why in a sentence. It reports past games and never blocks a game.
- A tier list by role and rank, and a page for each champion with its abilities, its most played build and the alternatives, runes, skill order, and your CS at 10, 15 and 20 minutes beside the usual.
- Patch notes compared from Data Dragon, with your champions first. Beside each changed champion, the win rate Crit called from the patch's numbers and the win rate the patch's games then showed.
- Player profiles and match history by Riot ID.

### Champion select

- Picks and bans as the client shows them, with your teammates' hovered bans.
- Rune, summoner spell and item set import from the main build or an alternative, each on a click.
- Picks from your own champions and bans for your lane, each with the reason and the win rate behind it: who it beats, who it wins with.
- On the draft: each team's win rate in games of each length this patch, and how each team's damage splits into physical and magic.
- Your notes and your record against your lane opponent.

### In game

- From the loading screen on, the rank and recent record of each player whose name the game shows.
- An overlay of six small windows over the game, each where you drag it while holding Tab, each always showing the same rows:
  - Your numbers: CS per minute, your focus goal, CS against the usual for your champion and role, and vision.
  - Lane: your level and CS against your lane opponent's, as the Tab scoreboard shows them.
  - Jungle, when you jungle: your first clear timed camp by camp, and when its camps and buffs come back.
  - Power spikes: a warning when your lane opponent finishes a legendary item or their ultimate comes or grows.
  - Build: the next skill, the next item with its parts, and the build path.
  - Death recap, while you are dead: the respawn countdown, your killer, and what the scoreboard showed of the death.
- A faint ring on League's own Q, W, E or R button for the skill to level, while a skill point waits.
- A live screen for a second monitor: your numbers, CS and gold against the usual, a timeline of your kills, deaths, objectives and items, badges as the game proves them, and what each item of your build changes against the enemy team.

### After the game

- The result, both teams' scoreboard, how your focus goal went, and the badges the game earned.
- A review of each death from what the scoreboard showed, and the one thing to work on next. One click makes it your focus goal.
- A note for the next time you meet that lane opponent, shown again in champion select.
- How the game went, from Riot's record of it: your team's largest lead or deficit, your lane at 10:00, and the minutes where the gold moved most.
- **Watch from** opens the replay just before a death or a lost lead.
- Insights from your own games: the early numbers that go with your wins, the habits that cost you, where your leads slipped, and build experiments you run on yourself.
- Groups: the players you keep queuing with, found in your match history, with your record together.
- Your own profile, opened from your icon at the right of the header, adds your year, your badges, your champions and your form, with a link to Insights.

### Under construction

These are built but shut in the app. Duels and Boards open on an **Under construction** screen, Sign in with Riot is left out, and highlight clips show an **Under construction** line in their place.

- Duels: 1v1 custom games between two Crit players, with a record against each opponent.
- Boards: each player's best ranked games by role, from Riot's record of them.
- Sign in with Riot: your Riot ID beside your places on the boards.
- Highlight clips: your kill streaks, filmed from the replay.

Duels, Boards and Sign in with Riot wait on Riot's production key, Riot Sign On and a hosted server. Highlight clips wait on a check on a Windows client.

## How Crit follows Riot's policies

Crit is built to stay within the [Riot Games developer policies](https://developer.riotgames.com/policies/general).

- It never reads game memory and never injects into the game. The overlay is separate windows over the game.
- On your computer, it reads only what the League client and the game expose through their local APIs. Only the Crit server calls Riot's web APIs, and only the server holds the API key.
- The API key never ships in the app. `scripts/check-policy.sh` runs in CI and fails if the desktop app's code holds a Riot API key or calls Riot's web API.
- It never identifies players the game hides, such as allies in ranked champion select. Loading-screen lookups use only the names the game shows.
- It never estimates MMR or Elo. The only ranks it shows are Riot's own.
- It shows no Arena or Augment win rates.
- It imports runes, spells and item sets, queues, and accepts a match only when you click.
- Your recorded games, notes and settings stay on your computer, kept per League account.
- It has no ads and no paid tier.

## Status

Crit is in early development and is applying to Riot for a production API key.

Champion data is real, from Data Dragon, and so is everything Crit reads from the League client and the game. Stats, builds, profiles, Insights, How the game went and Crit's patch calls need Riot's data, which only the Crit server fetches. Until Riot grants the production key, the server is not hosted. Without it, stats, builds and profiles come from mock data, labelled **Mock stats**, and Insights, How the game went and the patch calls stay off. To see real numbers, [run Crit with your development key](#run-crit-with-your-development-key).

## Install

1. Download the latest installer from [Releases](https://github.com/aledecicco/crit/releases).
2. Run it. The installer is not code-signed yet, so Windows SmartScreen asks before it runs.
3. Open Crit beside the League client. There is no account and nothing to set up.

Crit offers each new version in the app with **Update and restart**.

## Development

You need Rust 1.100, Node 26 and pnpm 12. The app builds and runs on Linux for UI work, but League itself, and so champion select and the overlay, only run on Windows.

```bash
cd apps/desktop
pnpm install
pnpm tauri dev
```

Set `CRIT_STATS_URL` to point the app at a stats server. Without it, the app uses mock stats.

Checks, the same ones CI runs:

```bash
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo llvm-cov --workspace --fail-under-lines 90
cd apps/desktop && pnpm lint && pnpm coverage
```

The `e2e` job runs end-to-end tests (`apps/desktop/e2e`) against a debug Windows build through tauri-driver and msedgedriver. Locally, set `CRIT_APP`, `TAURI_DRIVER` and `MSEDGEDRIVER` and run `pnpm e2e`.

Every change lands through a pull request, and `frontend`, `rust`, `build` and `e2e` must pass before merging.

| Path | What it holds |
|---|---|
| `apps/desktop/src` | The Solid UI |
| `apps/desktop/src-tauri` | The Rust core: Data Dragon, stats source, commands |
| `apps/server` | The Crit server: holds the Riot API key, serves profiles, crawls ranked games for stats, builds, pace and matchups |
| `crates/crit-types` | Wire types shared by the app and the server |
| `crates/lcu` | Reading the League client and the live game API |
| `tools/kit-survey` | Reads every champion's abilities for a patch and reports what Crit could work out |
| `site` | The website: one page, plus the privacy policy and terms built from `PRIVACY.md` and `TERMS.md` by `site/build.py` |
| `scripts` | The policy check, the release bot's token helper, and `crit-dev`, which runs Crit on your development key |

[PLAN.md](PLAN.md) has the data sources, the Riot policy review behind each feature, and the build order.

## When a patch lands

Nothing needs doing by hand. The app and the server read Riot's data for the current patch: champions, items and tooltips from Data Dragon, and each champion's ability formulas from the game's own files as CommunityDragon unpacks them (the patch's folder, or `latest` until that folder exists). The math in `crates/crit-model` holds no number of any champion or item, only the game's own rules, such as how resists reduce damage and how stats grow with level.

The shape of Riot's files can change without notice. `tools/kit-survey` reads every champion's abilities the way Crit does. It reports how many it could work out, which ones it could not, and any damage number worth a look:

```bash
cargo run -p kit-survey
```

Pass a patch, such as `16.24`, to survey an older one. The `kits` workflow runs the survey every day and fails when Crit works out fewer than 80% of the abilities that state damage. A patch that breaks the reading then shows up as a failed run, not as wrong numbers in the app. When a file cannot be read, the app shows what it showed before it counted abilities.

The test fixtures are recorded once and do not need a refresh each patch. `scripts/ddragon-fixture.sh` records Data Dragon's files, and `crates/crit-model/fixtures` holds three champions' files cut down to what the model reads.

## Run Crit with your development key

Until Crit has a production key, its server runs on your own PC with your Riot development key. One script starts the server and opens the installed Crit against it. Every feature that needs the server then works, except the ones under construction.

1. Sign in at [developer.riotgames.com](https://developer.riotgames.com) and copy your development key, which starts with `RGAPI-`. The key expires 24 hours after you make it, so click **Regenerate API Key** each day you play.
2. On the PC you play on, open the latest [`ci` run on `main`](https://github.com/aledecicco/crit/actions/workflows/ci.yml?query=branch%3Amain), download the `crit-server-windows` artifact, and unzip it into one folder. It holds `crit-server.exe`, `crit-dev.ps1` and `crit-dev.cmd`.
3. Double-click `crit-dev.cmd`, and paste the key when it asks. The key stays hidden as you paste it.

The script starts the server, closes Crit if it is open, and opens Crit against the server. It asks before it closes Crit, and it refuses while a game runs. Keep the window open while you play. Closing it, or pressing Ctrl+C, stops the server.

- The key stays in memory and goes only into the server's environment. Nothing shows, logs or saves it.
- The server listens on `127.0.0.1:8787`, so no other computer can reach it.
- The server crawls ranked games on the platform your League client is signed in to, and asks for one when League is closed. To pick one yourself, run `.\crit-dev.cmd -Region LA2` in a terminal in that folder.
- Crawled games stay in `%LOCALAPPDATA%\Crit\dev\crit.db` between runs. Stats and builds fill in as the crawler stores games, at most about 1,000 an hour on a development key.
- When the server's log says that Riot refused the key, the key expired. Regenerate it and run the script again.

On Linux or macOS, `scripts/crit-dev.sh [platform]` does the same from a checkout. It builds the server and runs `pnpm tauri dev` against it.

## License

[AGPL-3.0](LICENSE). See also the [privacy policy](PRIVACY.md), the [terms of use](TERMS.md), [SECURITY.md](SECURITY.md), [CONTRIBUTING.md](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md).

Crit isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
