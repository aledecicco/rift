# Rift server

Holds the Riot API key and serves the desktop app what it needs from the Riot Web API.
The key never reaches the desktop app, as Riot requires.

## Run it locally

1. Sign in at [developer.riotgames.com](https://developer.riotgames.com) and copy your development key. Keep it out of the repo and out of chat.
2. Start the server with the key in its environment:

   ```bash
   RIOT_API_KEY=<your key> cargo run -p rift-server
   ```

   It listens on `127.0.0.1:8787`. Set `RIFT_BIND` to change that.
3. Start the desktop app with `RIFT_SERVER_URL=http://127.0.0.1:8787`. Profiles and loading-screen ranks then come from Riot, and the "Mock profile" label disappears.

A development key expires after 24 hours. When it does, lookups fail and the server logs that Riot refused the key.

## Routes

| Route | Answer |
|---|---|
| `GET /healthz` | `ok` |
| `GET /v1/profiles/{region}/{name}/{tag}` | A `rift_types::Profile`. `404` for an unknown player, `400` for a malformed Riot ID or region, `503` with `Retry-After` when Riot's rate limit holds, `502` when Riot fails |

A profile costs four calls plus one per match (20 matches), and matches are cached for good. A development key allows 100 calls every 2 minutes, so a cold profile uses about a quarter of that. Profiles are reused for 2 minutes.

## Riot policy

- Custom games are never served. Only the player can see their own, through RSO.
- No MMR or Elo estimates, only league-v4's official ranks.
- A public deployment needs a production key, which Riot grants after it reviews a working prototype.
