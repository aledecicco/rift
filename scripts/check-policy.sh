#!/usr/bin/env bash
# Fails when the desktop app could talk to the Riot Web API directly.
# The API key may only live on our backend (Riot policy: never ship it in a client).
set -euo pipefail
cd "$(dirname "$0")/.."

status=0
grep -rniE 'RGAPI-|api\.riotgames\.com|X-Riot-Token' \
  apps/desktop/src apps/desktop/src-tauri/src apps/desktop/src-tauri/tauri.conf.json || status=$?

case $status in
  1) ;;
  0) echo "error: the desktop app must not call the Riot Web API or hold a Riot API key" >&2; exit 1 ;;
  *) echo "error: policy scan failed; a scanned path may have moved" >&2; exit "$status" ;;
esac
