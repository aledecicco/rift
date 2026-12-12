#!/usr/bin/env bash
# Cuts live game fixtures out of an lcu-recorder recording: loading screen, early, mid and late game, trimmed to the
# fields crates/lcu/src/live.rs reads. Riot IDs become "Myself#CRIT" and "Player<n>#CRIT".
# Usage: scripts/live-fixtures.sh crit-recording-*.jsonl
set -euo pipefail

recording=$1
out="$(dirname "$0")/../crates/lcu/fixtures/live"
mkdir -p "$out"

snapshots() {
  jq -c 'select(.source == "live" and .data.activePlayer != null) | .data
    | .activePlayer.riotId as $me
    | {gameData: {gameTime: .gameData.gameTime},
       activePlayer: {riotId: "Myself#CRIT", level: .activePlayer.level,
         abilities: (.activePlayer.abilities | with_entries(select(.key != "Passive")) | map_values({abilityLevel}))},
       allPlayers: [.allPlayers | to_entries[] | .key as $i | .value
         | {riotId: (if .riotId == $me then "Myself#CRIT" else "Player\($i)#CRIT" end), isBot, rawChampionName,
            skinID, rawSkinName, position, team,
            scores: {creepScore: .scores.creepScore}, items: [.items[] | {itemID}]}]}' "$recording"
}

# The loading screen, then snapshots nearest 1, 10 and 30 minutes in.
for pair in loading:0 early:60 mid:600 late:1800; do
  name=${pair%%:*} at=${pair##*:}
  snapshots | jq -s --argjson at "$at" 'min_by((.gameData.gameTime - $at) | fabs)' >"$out/$name.json"
done
# The first snapshot where a player wears another champion's skin, as while Viego possesses one, when the game has one.
snapshots | jq -s 'def champ: sub("^game_character_(skin_)?displayname_"; "") | sub("_[0-9]+$"; "");
    map(select(any(.allPlayers[]; (.rawSkinName | champ) != (.rawChampionName | champ))))[0] // empty' >"$out/possessed.json"
[ -s "$out/possessed.json" ] || rm "$out/possessed.json"
wc -c "$out"/*.json
