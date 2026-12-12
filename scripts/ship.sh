#!/usr/bin/env bash
# ship.sh <worktree> <branch> <title> <body-file> [upstream]
# Rebases on main (dropping commits up to <upstream> once, if given), checks formatting, opens or
# updates the bot's PR, waits for CI and squash-merges. Runs one at a time; a PR that fell behind
# main is rebased and tried again. Needs the lol-crit-bot App's key for scripts/bot-token.sh.
here=$(cd "$(dirname "$0")" && pwd)
dir=$1 branch=$2 title=$3 body=$4 upstream=${5:-}
R=aledecicco/crit
exec 9>"${XDG_RUNTIME_DIR:-/tmp}/crit-ship.lock"; flock 9
cd "$dir" || exit 1
tok() { "$here/bot-token.sh"; }
push() { T=$(tok); git -c http.https://github.com/.extraheader="AUTHORIZATION: basic $(printf 'x-access-token:%s' "$T" | base64 -w0)" push -q --force-with-lease -u origin "$branch"; }
for attempt in 1 2 3 4; do
  git fetch -q origin
  if [ -n "$upstream" ]; then git rebase -q --onto origin/main "$upstream"; else git rebase -q origin/main; fi \
    || { echo "rebase of $branch conflicts"; git rebase --abort; exit 1; }
  upstream=
  cargo fmt --all -- --check >/dev/null || { echo "cargo fmt needed"; exit 1; }
  (cd apps/desktop && pnpm -s lint >/dev/null 2>&1) || { echo "pnpm lint needed"; exit 1; }
  bash scripts/check-paths.sh >/dev/null || { echo "two paths differ only in case"; exit 1; }
  push || { echo "push failed"; exit 1; }
  T=$(tok)
  pr=$(GH_TOKEN=$T gh pr list -R $R --head "$branch" --json number --jq '.[0].number')
  if [ -z "$pr" ]; then
    GH_TOKEN=$T gh pr create -R $R --head "$branch" --base main --title "$title" --body-file "$body" >/dev/null
    pr=$(GH_TOKEN=$T gh pr list -R $R --head "$branch" --json number --jq '.[0].number')
  fi
  echo "PR #$pr for $branch (attempt $attempt)"
  sleep 20
  for _ in $(seq 1 90); do
    checks=$(GH_TOKEN=$(tok) gh pr checks "$pr" -R $R --json name,bucket 2>/dev/null)
    pending=$(echo "$checks" | jq '[.[] | select(.bucket=="pending")] | length')
    if [ -n "$checks" ] && [ "$checks" != "[]" ] && [ "$pending" = 0 ]; then break; fi
    # A PR closed under us never gets checks: stop instead of holding the queue for 45 minutes.
    [ "$(GH_TOKEN=$(tok) gh pr view "$pr" -R $R --json state --jq .state)" = OPEN ] || { echo "#$pr is no longer open"; exit 1; }
    sleep 30
  done
  failed=$(echo "$checks" | jq -r '[.[] | select(.bucket=="fail" or .bucket=="cancel") | .name] | join(", ")')
  [ -n "$failed" ] && { echo "CI failed on #$pr: $failed"; exit 1; }
  echo "CI green on #$pr"
  GH_TOKEN=$(tok) gh pr merge "$pr" -R $R --squash --delete-branch >/dev/null 2>&1
  state=$(GH_TOKEN=$(tok) gh pr view "$pr" -R $R --json state --jq .state)
  [ "$state" = MERGED ] && { echo "merged #$pr"; exit 0; }
  echo "#$pr not merged ($state), retrying"
done
exit 1
