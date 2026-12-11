# Rift

A light, fast League of Legends companion for Windows.

Rift shows champion win, pick and ban rates by role and rank. It is a native Tauri app of a few megabytes, not a bundled browser and not an Overwolf app.

> **Status: early development.** Champion data is real, from Data Dragon. Stats, builds and profiles come from the Rift server (`apps/server`) when `RIFT_STATS_URL` and `RIFT_SERVER_URL` point at it, and from labelled mock data otherwise.

## What it does

- Champion tier list by role and rank, and champion pages with abilities, the most played build, runes and skill order
- Live picks and bans during champion select, with one-click import of runes, summoner spells and an item set
- Rank of every visible player from the loading screen on
- Your own games, recorded on your computer, with each death explained
- An in-game overlay with your build path, the next skill to level and CS per minute
- A live screen for a second monitor while you play: your numbers, CS and gold against the usual, a timeline of your takedowns, deaths, objectives and items, and the badges you earn as you earn them
- Player profiles and match history by Riot ID

And what no other app has:

- **Honest numbers.** Every win rate shows its margin, and tiers rank by what the games prove, not by lucky small samples.
- **Patch notes for your champions.** The exact changes this patch, with the champions you play first.
- **Pace.** Your CS against what players on the same champion and role have by that second, live in the overlay.
- **Draft help from your own pool.** Three picks from the champions you play, each with its reason.
- **Focus goals.** One goal per game, tracked live, with a streak.
- **Death review.** Each death explained after the game, with one click into the replay just before it.
- **Matchup journal.** Your notes and record against a lane opponent, back in champ select when you meet them again.
- **Tilt guard.** Your own record after losing streaks, in long sessions and late at night, shown before you queue when it matters.
- **The one thing.** The biggest gap in each game, and one click to make it your next goal.

No ads, no Overwolf, and no game memory reads.

[PLAN.md](PLAN.md) has the data sources, the Riot policy review behind each feature, and the build order.

## Playing by Riot's rules

Rift is built to stay within the [Riot Games developer policies](https://developer.riotgames.com/policies/general):

- It never reads game memory and never injects into the game. The overlay is separate windows over the game.
- It reads only what the League client and the game expose locally, plus Riot's public APIs through the Rift backend. The Riot API key never ships inside the app, and CI fails if one does.
- It never identifies players the game hides, such as allies in ranked champion select.

## Development

You need Rust 1.100, Node 26 and pnpm 12. The app builds and runs on Linux for UI work, but League itself, and so champion select and the overlay, only run on Windows.

```bash
cd apps/desktop
pnpm install
pnpm tauri dev
```

Set `RIFT_STATS_URL` to point the app at a stats server. Without it, the app uses mock stats.

Checks, the same ones CI runs:

```bash
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo llvm-cov --workspace --fail-under-lines 90
cd apps/desktop && pnpm lint && pnpm coverage
```

The `e2e` job runs end-to-end tests (`apps/desktop/e2e`) against a debug Windows build through tauri-driver and msedgedriver. Locally, set `RIFT_APP`, `TAURI_DRIVER` and `MSEDGEDRIVER` and run `pnpm e2e`.

Every change lands through a pull request, and `frontend`, `rust`, `build` and `e2e` must pass before merging.

| Path | What it holds |
|---|---|
| `apps/desktop/src` | The Solid UI |
| `apps/desktop/src-tauri` | The Rust core: Data Dragon, stats source, commands |
| `apps/server` | The Rift server: holds the Riot API key, serves profiles, crawls ranked games for stats, builds, pace and matchups |
| `crates/rift-types` | Wire types shared by the app and the server |
| `crates/lcu` | Reading the League client and the live game API |
| `tools/kit-survey` | Reads every champion's abilities for a patch and reports what Rift could work out |
| `scripts` | The policy check, the release bot's token helper, and `rift-dev`, which runs Rift on your development key |

## When a patch lands

Nothing needs doing by hand. The app and the server read Riot's data for the patch that is current: champions, items and tooltips from Data Dragon, and each champion's ability formulas from the game's own files as CommunityDragon unpacks them (the patch's folder, or `latest` until it exists). The math in `crates/rift-model` holds no number of any champion or item, only the game's own rules (how resists reduce damage, how stats grow with level).

What can change without notice is the shape of Riot's files. `tools/kit-survey` reads every champion's abilities the way Rift does and reports how many it could work out, which ones it could not, and any damage number worth a look:

```bash
cargo run -p kit-survey
```

It takes a patch, such as `16.24`, to survey an older one. The `kits` workflow runs it every day and fails when fewer than 80% of the abilities that state damage are worked out, so a patch that breaks the reading shows up as a failed run, not as wrong numbers in the app. When a file cannot be read, the app shows what it showed before abilities were counted.

The fixtures the tests use are recorded once and do not need refreshing each patch: `scripts/ddragon-fixture.sh` records Data Dragon's, and `crates/rift-model/fixtures` holds three champions' files cut down to what the model reads.

## Run Rift with your development key

Until Rift has a production key, its server runs on your own PC with your Riot development key. One script starts the server and opens the installed Rift against it. Every feature that needs the server then works, except Sign in with Riot, which waits on Riot.

1. Sign in at [developer.riotgames.com](https://developer.riotgames.com) and copy your development key, which starts with `RGAPI-`. The key expires 24 hours after you make it, so click **Regenerate API Key** each day you play.
2. On the PC you play on, open the latest [`ci` run on `main`](https://github.com/aledecicco/rift/actions/workflows/ci.yml?query=branch%3Amain), download the `rift-server-windows` artifact, and unzip it into one folder. It holds `rift-server.exe`, `rift-dev.ps1` and `rift-dev.cmd`.
3. Double-click `rift-dev.cmd`, and paste the key when it asks. The key stays hidden as you paste it.

The script starts the server, closes Rift if it is open, and opens Rift against the server. It asks before it closes Rift, and it refuses while a game runs. Keep the window open while you play. Closing it, or Ctrl+C, stops the server.

- The key stays in memory and goes only into the server's environment. Nothing shows, logs or saves it.
- The server listens on `127.0.0.1:8787`, so no other computer can reach it.
- The server crawls ranked games on the platform your League client is signed in to (it asks when League is closed). To pick one yourself, run `.\rift-dev.cmd -Region LA2` in a terminal in that folder.
- Crawled games stay in `%LOCALAPPDATA%\Rift\dev\rift.db` between runs. Stats and builds fill in as the crawler stores games, at most about 1,000 an hour on a development key.
- When the server's log says that Riot refused the key, the key expired. Regenerate it and run the script again.

On Linux or macOS, `scripts/rift-dev.sh [platform]` does the same from a checkout. It builds the server and runs `pnpm tauri dev` against it.

## License

[AGPL-3.0](LICENSE).

Rift isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
