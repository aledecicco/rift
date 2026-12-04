#!/usr/bin/env bash
# Cuts live game fixtures out of an lcu-recorder recording: early, mid and late game, trimmed to the
# fields crates/lcu/src/live.rs reads. Player IDs become "me" and "player-<n>".
# Usage: scripts/live-fixtures.sh rift-recording-*.jsonl
set -euo pipefail

recording=$1
out="$(dirname "$0")/../crates/lcu/fixtures/live"
mkdir -p "$out"

snapshots() {
  jq -c 'select(.source == "live" and .data.activePlayer != null) | .data
    | .activePlayer.riotId as $me
    | {gameData: {gameTime: .gameData.gameTime},
       activePlayer: {riotId: "me", level: .activePlayer.level,
         abilities: (.activePlayer.abilities | with_entries(select(.key != "Passive")) | map_values({abilityLevel}))},
       allPlayers: [.allPlayers | to_entries[] | .key as $i | .value
         | {riotId: (if .riotId == $me then "me" else "player-\($i)" end), rawChampionName, position, team,
            scores: {creepScore: .scores.creepScore}, items: [.items[] | {itemID}]}]}' "$recording"
}

# Snapshots nearest 1, 10 and 30 minutes in.
for pair in early:60 mid:600 late:1800; do
  name=${pair%%:*} at=${pair##*:}
  snapshots | jq -s --argjson at "$at" 'min_by((.gameData.gameTime - $at) | fabs)' >"$out/$name.json"
done
wc -c "$out"/*.json
