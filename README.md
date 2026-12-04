# Rift

A light, fast League of Legends companion for Windows.

Rift shows champion win, pick and ban rates by role and rank. It is a native Tauri app of a few megabytes, not a bundled browser and not an Overwolf app.

> **Status: early development.** Champion data is real, from Data Dragon. Win, pick and ban rates are **mock data** until the Rift stats server exists. The app labels them as such.

## Planned

- Champion pages with abilities, builds, runes and skill order
- Live picks and bans during champion select, with one-click rune and summoner spell import
- Rank and recent form of every player on the loading screen
- An in-game overlay with your build path, skill order and CS per minute
- Player profiles and match history, and Rift accounts through Riot Sign On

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
| `crates/rift-types` | Wire types shared with the future stats server |
| `scripts` | The policy check and the release bot's token helper |

## License

[AGPL-3.0](LICENSE).

Rift isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
