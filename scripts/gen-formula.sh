#!/usr/bin/env bash
# Print the Homebrew formula for a given ccx release tag (reads checksums from
# the release's SHA256SUMS via gh). Usage: scripts/gen-formula.sh <vX.Y.Z>
set -euo pipefail

REPO="Tmauc/ccx"
tag="${1:?usage: gen-formula.sh <vX.Y.Z>}"

sums="$(gh release download "$tag" --repo "$REPO" -p SHA256SUMS -O -)"
sha() { echo "$sums" | awk -v a="ccx-$1" '$2 == a { print $1 }'; }

cat <<EOF
class Ccx < Formula
  desc "Terminal-agnostic, multi-account control plane for Claude Code"
  homepage "https://github.com/$REPO"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/$REPO/releases/download/$tag/ccx-darwin-arm64"
      sha256 "$(sha darwin-arm64)"
    end
    on_intel do
      url "https://github.com/$REPO/releases/download/$tag/ccx-darwin-x64"
      sha256 "$(sha darwin-x64)"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/$REPO/releases/download/$tag/ccx-linux-arm64"
      sha256 "$(sha linux-arm64)"
    end
    on_intel do
      url "https://github.com/$REPO/releases/download/$tag/ccx-linux-x64"
      sha256 "$(sha linux-x64)"
    end
  end

  def install
    bin.install Dir["ccx-*"].first => "ccx"
  end

  test do
    assert_match "Claude Context eXchange", shell_output("#{bin}/ccx help")
  end
end
EOF
