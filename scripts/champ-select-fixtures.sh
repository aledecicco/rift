#!/usr/bin/env bash
# Cuts champion select fixtures out of an lcu-recorder recording, keeping only the fields
# crates/lcu/src/champ_select.rs reads, so no player identity reaches the repo.
# Usage: scripts/champ-select-fixtures.sh rift-recording-*.jsonl
set -euo pipefail

recording=$1
out="$(dirname "$0")/../crates/lcu/fixtures/champ-select"
mkdir -p "$out"

sessions() {
  jq -c 'select(.source == "lcu" and .event.uri == "/lol-champ-select/v1/session" and .event.eventType != "Delete")
    | .event.data
    | {localPlayerCellId, queueId, timer: {phase: .timer.phase},
       myTeam: [.myTeam[] | {cellId, assignedPosition, championId, championPickIntent, spell1Id, spell2Id, selectedSkinId}],
       theirTeam: [.theirTeam[] | {cellId, assignedPosition, championId, selectedSkinId}],
       actions: [.actions[] | [.[] | {actorCellId, championId, completed, isInProgress, isAllyAction, type}]]}' "$recording"
}

# The first snapshot of each phase, and the first mid-draft one with bans revealed and a teammate hovering.
sessions | jq -s '[.[] | select(.timer.phase == "PLANNING")][0]' >"$out/planning.json"
sessions | jq -s '[.[] | select(.timer.phase == "BAN_PICK"
    and ([.actions[][] | select(.type == "ban" and .completed)] | length) == 10
    and any(.actions[][]; .isInProgress and .isAllyAction and .championId != 0 and .type == "pick"))][0]' \
  >"$out/ban-pick.json"
sessions | jq -s '[.[] | select(.timer.phase == "FINALIZATION")][0]' >"$out/finalization.json"
# The last snapshot, with every skin chosen.
sessions | jq -s 'last' >"$out/skins.json"

for f in "$out"/*.json; do
  [ "$(jq -r 'type' "$f")" = object ] || { echo "no snapshot for $f" >&2; exit 1; }
done
wc -c "$out"/*.json
