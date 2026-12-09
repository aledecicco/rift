#!/usr/bin/env bash
# Fails when two tracked paths differ only in letter case, counting TypeScript and JavaScript
# modules by the name they are imported as, without the extension. Windows treats such names as
# one file, so the build breaks there while Linux CI stays green.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
clashes=$(git ls-files | sed -E 's/\.(tsx?|jsx?|mjs|cjs)$//' | sort -u | sort -f | uniq -Di)
if [ -n "$clashes" ]; then
  echo "Paths that differ only in case:" >&2
  echo "$clashes" >&2
  exit 1
fi
