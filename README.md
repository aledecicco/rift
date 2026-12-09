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
- Player profiles and match history by Riot ID

And what no other app has:

- **Honest numbers.** Every win rate shows its margin, and tiers rank by what the games prove, not by lucky small samples.
- **Patch notes for your champions.** The exact changes this patch, with the champions you play first.
- **Pace.** Your CS against players on the same champion and role, live in the overlay.
- **Draft help from your own pool.** Three picks from the champions you play, each with its reason.
- **Focus goals.** One goal per game, tracked live, with a streak.
- **Death review.** Each death explained after the game, with one click into the replay just before it.
- **Ghost.** Race your own best game on the champion, live in the overlay.
- **Matchup journal.** Your notes and record against a lane opponent, back in champ select when you meet them again.
- **Tilt guard.** Your own record after losing streaks, in long sessions and late at night, shown before you queue when it matters.
- **The one thing.** The biggest gap in each game, and one click to make it your next goal.

No ads, no Overwolf, and no game memory reads.

[PLAN.md](PLAN.md) has the data sources, the Riot policy review behind each feature, and the build order.

## Playing by Riot's rules

Rift is built to stay within the [Riot Games developer policies](https://developer.riotgames.com/policies/general):

- It never reads game memory and never injects into the game. The overlay is a separate window.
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
| `scripts` | The policy check and the release bot's token helper |

## License

[AGPL-3.0](LICENSE).

Rift isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
