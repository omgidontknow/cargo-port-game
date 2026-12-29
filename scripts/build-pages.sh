#!/usr/bin/env bash
# Build the GitHub Pages site: main at the root, every other branch at preview/<branch>/.
# A branch that fails to build is skipped (main must build).
set -euo pipefail
OUT="$(realpath -m "${1:-site}")"
rm -rf "$OUT" && mkdir -p "$OUT/preview"
git fetch --no-tags --prune origin '+refs/heads/*:refs/remotes/origin/*'
WT="$(mktemp -d)"
build() { # ref dest label
  local ref="$1" dest="$2" label="$3" dir="$WT/$(echo "$ref" | tr '/' '_')"
  git worktree add --detach "$dir" "$ref" >/dev/null 2>&1
  ( cd "$dir" && npm ci --no-audit --no-fund --loglevel=error && BUILD_LABEL="$label" npx vite build --outDir "$dest" --emptyOutDir ) 
}
build origin/main "$OUT/main" "main@$(git rev-parse --short origin/main)"
cp -r "$OUT/main/." "$OUT/" && rm -rf "$OUT/main"
LIST=""
for ref in $(git for-each-ref --format='%(refname:short)' refs/remotes/origin | grep -v -e '^origin/main$' -e '^origin/HEAD$' -e '^origin$'); do
  b="${ref#origin/}"; slug="$(echo "$b" | tr '/' '-')"
  # A branch already merged into main (its tip is in main's history) adds nothing: no preview build (owner, 2026-12-29).
  if git merge-base --is-ancestor "$ref" origin/main; then echo "skip $b: merged into main"; continue; fi
  if build "$ref" "$OUT/preview/$slug" "$b@$(git rev-parse --short "$ref")"; then
    LIST="$LIST<li><a href=\"./$slug/?dev=1\">$b</a> <small>$(git log -1 --format='%cs %s' "$ref" | sed 's/</\&lt;/g')</small></li>"
  else
    echo "::warning::preview build failed for $b (skipped)"
  fi
done
cat > "$OUT/preview/index.html" <<HTML
<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Stack Overflow previews</title><body style="font-family:system-ui;background:#0f1418;color:#d9e2ea;padding:16px">
<h2>Branch previews</h2><p><a style="color:#56b4e9" href="../">main (playtest)</a></p><ul>$LIST</ul></body>
HTML
touch "$OUT/.nojekyll"
git worktree prune
