# Crit server

Holds the Riot API key and serves the desktop app what it needs from the Riot Web API.
The key never reaches the desktop app, as Riot requires.

## Run it locally

`scripts/crit-dev.sh` does all of the steps below in one command. It asks for the key without showing it, starts the server with the crawler, and runs the desktop app against it. On Windows, `crit-dev.ps1` in CI's `crit-server-windows` artifact does the same for the installed Crit. To run the steps yourself:

1. Sign in at [developer.riotgames.com](https://developer.riotgames.com) and copy your development key. Keep it out of the repo and out of chat.
2. Start the server with the key in its environment:

   ```bash
   RIOT_API_KEY=<your key> cargo run -p crit-server
   ```

   It listens on `127.0.0.1:8787`. Set `CRIT_BIND` to change that.
3. Start the desktop app with `CRIT_SERVER_URL=http://127.0.0.1:8787`. Profiles and loading-screen ranks then come from Riot, and the "Mock profile" label disappears.

4. To crawl ranked games for stats and builds, also set `CRIT_CRAWL_REGION` to a platform such as `EUW1`, then start the desktop app with `CRIT_STATS_URL=http://127.0.0.1:8787`. Stats appear once the crawler has stored games of the current patch.

A development key expires after 24 hours. When it does, lookups fail and the server logs that Riot refused the key.

## Deploy it

The image runs on any host with Docker. Build it from the repository root:

```bash
docker build -f apps/server/Dockerfile -t crit-server .
```

Then run it with the key and a volume for the crawled games:

```bash
docker run -d --name crit -p 8787:8787 -v crit-data:/data -e RIOT_API_KEY=<your key> -e CRIT_CRAWL_REGION=EUW1 crit-server
```

In the image the server listens on all interfaces and keeps its database in `/data`. It stops cleanly on `docker stop`. Put it behind HTTPS (a reverse proxy, or the host's load balancer) before the desktop app points at it.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `RIOT_API_KEY` | required | The Riot key. Never logged |
| `CRIT_BIND` | `127.0.0.1:8787` | Address to listen on |
| `RIOT_RATE_LIMITS` | `20:1,100:120` | The key's limits as `requests:seconds`, comma separated. Set a production key's limits here |
| `CRIT_CRAWL_REGION` | unset | Platform to crawl, such as `EUW1` or `KR`. Unset means no crawler |
| `CRIT_DB` | `crit.db` | SQLite file for crawled games, the boards and sign-in sessions |
| `RSO_CLIENT_ID` | unset | Riot Sign On client id. Signing in is off until all three `RSO_` variables are set |
| `RSO_CLIENT_SECRET` | unset | Riot Sign On client secret. Never logged |
| `RSO_REDIRECT_URI` | unset | This server's public callback URL, as registered with Riot, such as `https://crit.example/v1/auth/callback` |

## Crawler

Each round takes a few players from every tier through league-v4, then walks their ranked solo matches (queue 420) back to the start of the current patch. A game is tagged with the tier of the player it was found through. Remakes and early surrenders are skipped. Each pick stores its runes, spells, skill order, starting items, first four core items and when they were bought, and its CS and gold at each of the first 30 minutes; a build is the most common choice of each. Players are crawled again after 24 hours.

Each pick also stores the badges it earned, so the crawl shows how rare each badge is. To list them, rarest first, after the crawler has stored some games:

```bash
curl -s 'http://127.0.0.1:8787/v1/badges/rarity?patch=16.23' | jq -r 'sort_by(.games)[] | "\(.games)/\(.of)  \(.badge.title)"'
```

The crawler uses at most 70% of each rate-limit window, so profile lookups always have room. Restarting is safe: stored matches are not fetched again.

## Routes

| Route | Answer |
|---|---|
| `GET /healthz` | `ok` |
| `GET /v1/profiles/{region}/{name}/{tag}` | A `crit_types::Profile`. `404` for an unknown player, `400` for a malformed Riot ID or region, `503` with `Retry-After` when Riot's rate limit holds, `502` when Riot fails |

| `GET /v1/stats?patch=16.23&rank=GOLD` | A `crit_types::StatsSnapshot`: pick, win and ban rates per champion and role. `rank` defaults to `ALL` |
| `GET /v1/builds/{champion}/{role}?patch=16.23&rank=ALL` | A `crit_types::ChampionBuild`. `404` until a game with that pick is crawled |
| `GET /v1/matchups/{champion}/{role}?patch=16.23&rank=ALL` | A `crit_types::Matchups`: games and wins against each lane opponent, with each teammate and against each enemy in any lane, most played first |
| `GET /v1/benchmarks/{champion}/{role}?patch=16.23&rank=ALL` | A `crit_types::Benchmark`: the middle half of CS and gold by each minute, and core item timings. `404` until 3 games with timelines are crawled |
| `GET /v1/boards/{role}?puuid=&champion=` | The role's `crit_types::Board`s, of every champion or one, with where the signed-in player (`Authorization: Bearer`), or else `puuid`, stands |
| `POST /v1/boards` | Takes a `crit_types::GameClaim` and reads the player's numbers from the match's challenges. Answers the role's boards, `404` while Riot has not published the game, `422` for an unranked game, a remake, or no role |
| `GET /v1/badges?puuid=&champion=` | A `crit_types::BadgeBoard` per badge: who earned it in the most games put on the boards, on every champion or one |
| `GET /v1/badges/rarity?patch=16.23&rank=ALL` | A `crit_types::BadgeRarity` per badge: how many crawled picks earned it, out of the picks read for badges |
| `POST /v1/auth/start` | A `crit_types::SignInStart`: Riot's sign-in page for the player's browser, and a handle. `503` while signing in is off |
| `GET /v1/auth/callback?code&state` | Where Riot sends the browser back. Answers a page that sends the player back to Crit |
| `POST /v1/auth/finish` | Takes a `crit_types::SignInFinish`. `200` with a `crit_types::Session` once, `202` while the player has not signed in, `404` for an unknown or expired handle |
| `GET`, `DELETE /v1/auth/session` | With `Authorization: Bearer`: the `crit_types::Account`, or `401`; `DELETE` signs out |

A profile costs four calls plus one per match (20 matches), and matches are cached for good. A development key allows 100 calls every 2 minutes, so a cold profile uses about a quarter of that. Profiles are reused for 2 minutes.

## Riot policy

- Custom games are never served. Only the player can see their own, through RSO.
- No MMR or Elo estimates, only league-v4's official ranks.
- A public deployment needs a production key, which Riot grants after it reviews a working prototype.
