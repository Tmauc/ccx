#!/usr/bin/env bash
# Regenerate the Homebrew formula for a ccx release and push it to the tap.
# Usage: scripts/update-tap-formula.sh [vX.Y.Z]   (default: latest release)
set -euo pipefail

REPO="Tmauc/ccx"
TAP="Tmauc/homebrew-tap"
here="$(cd "$(dirname "$0")" && pwd)"

tag="${1:-$(gh release view --repo "$REPO" --json tagName -q .tagName)}"

work="$(mktemp -d)"
git clone -q "git@github.com:$TAP.git" "$work"
mkdir -p "$work/Formula"
bash "$here/gen-formula.sh" "$tag" > "$work/Formula/ccx.rb"

cd "$work"
git add Formula/ccx.rb
if git diff --cached --quiet; then
  echo "Formula already up to date for $tag."
  exit 0
fi
git commit -q -m "ccx ${tag#v}"
git push -q
echo "Pushed ccx ${tag#v} to $TAP"
