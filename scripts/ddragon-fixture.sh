#!/usr/bin/env bash
# Regenerates the Data Dragon test fixtures from a live patch, trimmed to the fields Crit reads
# (of an item's description, only its stat block).
# Usage: scripts/ddragon-fixture.sh [version]   (default: latest)
set -euo pipefail

base=https://ddragon.leagueoflegends.com
version=${1:-$(curl -fsS "$base/api/versions.json" | jq -r '.[0]')}
out="$(dirname "$0")/../apps/desktop/src-tauri/fixtures/ddragon"
mkdir -p "$out"
data="$base/cdn/$version/data/en_US"

curl -fsS "$data/runesReforged.json" |
  jq '[.[] | {id, key, icon, name, slots: [.slots[] | {runes: [.runes[] | {id, key, icon, name, shortDesc}]}]}]' \
    >"$out/runesReforged.json"

# Every Summoner's Rift store item, plus one Arena copy and one champion-only item so the filter stays tested.
curl -fsS "$data/item.json" |
  jq '{data: (.data | with_entries(select(
        (.value.maps["11"] and .value.gold.purchasable and (.key | tonumber) < 10000)
        or .key == "323003" or .value.requiredChampion != null
      )) | map_values({name, description: ((.description | capture("(?<stats><stats>.*?</stats>)").stats) // null), gold: {total: .gold.total, purchasable: .gold.purchasable}, tags,
        maps: {"11": .maps["11"]}, from, into, depth, requiredChampion, requiredAlly, inStore}
        | with_entries(select(.value != null))))}' >"$out/item.json"

curl -fsS "$data/summoner.json" |
  jq '{data: (.data | map_values({key, name, modes, image: {full: .image.full}}))}' >"$out/summoner.json"

echo "$version" >"$out/VERSION"
wc -c "$out"/*
