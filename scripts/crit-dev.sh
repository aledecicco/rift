#!/usr/bin/env bash
# Runs Crit's server on this computer with your Riot development key, then `pnpm tauri dev` against it.
# The key is read without echo and goes only into the server's environment. It is never printed or saved.
# The server listens on 127.0.0.1 only. Closing Crit, Ctrl+C or closing the terminal stops the server.
# Usage: scripts/crit-dev.sh [platform to crawl, EUW1 by default]
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
region=$(printf '%s' "${1:-EUW1}" | tr '[:lower:]' '[:upper:]')
url=http://127.0.0.1:8787
data=${XDG_DATA_HOME:-$HOME/.local/share}/crit/dev
server=

stop_server() {
  [[ -n $server ]] || return 0
  kill "$server" 2>/dev/null || true
  wait "$server" 2>/dev/null || true
  echo "Server stopped."
}
trap stop_server EXIT
trap 'exit 130' INT TERM HUP

if curl -fs --max-time 1 "$url/healthz" >/dev/null; then
  echo "Something already answers on $url. Stop it, then run this again." >&2
  exit 1
fi

read -rsp "Riot development key (hidden): " key
echo
key=${key//[[:space:]]/}
if [[ ! $key =~ ^RGAPI-[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$ ]]; then
  echo "That is not a Riot key. Copy the key that starts with RGAPI- from developer.riotgames.com." >&2
  exit 1
fi

# Built before the key is in any environment, so build scripts never see it.
cargo build --locked -p crit-server --manifest-path "$root/Cargo.toml"
# Games crawled when Crit was called Rift come along.
before=${XDG_DATA_HOME:-$HOME/.local/share}/rift/dev
if [[ -d $before && ! -e $data ]]; then
  mkdir -p "$(dirname "$data")"
  mv "$before" "$data"
  [[ -f $data/rift.db ]] && mv "$data/rift.db" "$data/crit.db"
fi
mkdir -p "$data"

# Unset, RIOT_RATE_LIMITS falls back to a development key's limits.
# The log filter hides anything shaped like a key, should the server ever print one.
unset RIOT_RATE_LIMITS
RIOT_API_KEY=$key CRIT_BIND=127.0.0.1:8787 CRIT_DB=$data/crit.db CRIT_CRAWL_REGION=$region \
  "${CARGO_TARGET_DIR:-$root/target}/debug/crit-server" \
  > >(awk '{ gsub(/RGAPI-[0-9A-Fa-f-]+/, "RGAPI-***"); print "server | " $0; fflush() }') 2>&1 &
server=$!
unset key

ready=
for _ in $(seq 60); do
  curl -fs --max-time 1 "$url/healthz" >/dev/null && { ready=1; break; }
  kill -0 "$server" 2>/dev/null || break
  sleep 0.5
done
if [[ -z $ready ]]; then
  echo "The server did not start. Its log above says why." >&2
  exit 1
fi
echo "Server ready on $url, crawling $region. Starting Crit..."

desktop=$root/apps/desktop
[[ -d $desktop/node_modules ]] || pnpm --dir "$desktop" install --frozen-lockfile
env -u RIOT_API_KEY CRIT_STATS_URL=$url CRIT_SERVER_URL=$url pnpm --dir "$desktop" tauri dev
