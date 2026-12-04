#!/usr/bin/env bash
# Prints a one-hour installation token for the Rift GitHub App.
#   GH_TOKEN=$(scripts/bot-token.sh) gh pr create ...
# Needs the lol-rift-bot private key at ~/.config/lol-rift-bot/app.pem (or RIFT_BOT_KEY).
set -euo pipefail

app_id="${RIFT_BOT_APP_ID:-6061919}"
key="${RIFT_BOT_KEY:-$HOME/.config/lol-rift-bot/app.pem}"
repo="${RIFT_BOT_REPO:-aledecicco/rift}"
api="${GITHUB_API_URL:-https://api.github.com}"

b64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }

now=$(date +%s)
header=$(printf '{"alg":"RS256","typ":"JWT"}' | b64url)
# GitHub allows at most 10 minutes; backdate 60s for clock drift.
payload=$(printf '{"iat":%d,"exp":%d,"iss":"%s"}' $((now - 60)) $((now + 540)) "$app_id" | b64url)
signature=$(printf '%s.%s' "$header" "$payload" | openssl dgst -sha256 -sign "$key" -binary | b64url)
jwt="$header.$payload.$signature"

auth=(-H "Authorization: Bearer $jwt" -H "Accept: application/vnd.github+json")
installation=$(curl -fsS "${auth[@]}" "$api/repos/$repo/installation" | jq -r .id)
curl -fsS -X POST "${auth[@]}" "$api/app/installations/$installation/access_tokens" | jq -r .token
