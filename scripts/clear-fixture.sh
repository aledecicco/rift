#!/usr/bin/env bash
# Cuts a jungle clear fixture out of an lcu-recorder recording: for each live snapshot of the first seven
# minutes, the local player's game time, gold in hand, deaths, and kills plus assists. Nothing else, no names.
# Usage: scripts/clear-fixture.sh rift-recording-*.jsonl <name>
set -euo pipefail

recording=$1
out="$(dirname "$0")/../apps/desktop/src-tauri/fixtures/clear/$2.jsonl"
mkdir -p "$(dirname "$out")"

jq -c 'select(.source == "live" and .data.activePlayer != null) | .data
  | select(.gameData.gameTime < 420)
  | .activePlayer.riotId as $me
  | (.allPlayers[] | select(.riotId == $me)) as $mine
  | [.gameData.gameTime, .activePlayer.currentGold, $mine.scores.deaths, $mine.scores.kills + $mine.scores.assists]' \
  "$recording" >"$out"
wc -l "$out"
