#!/bin/sh
# ccx installer — downloads a prebuilt binary from GitHub Releases.
#
#   curl -fsSL https://raw.githubusercontent.com/Tmauc/ccx/main/install.sh | sh
#
# Options (environment):
#   CCX_VERSION   version tag to install (default: latest), e.g. v0.5.0
#   CCX_BIN_DIR   install directory (default: ~/.local/bin)
set -eu

REPO="Tmauc/ccx"
VERSION="${CCX_VERSION:-latest}"
BIN_DIR="${CCX_BIN_DIR:-$HOME/.local/bin}"

os="$(uname -s)"
arch="$(uname -m)"
case "$os" in
  Darwin) os="darwin" ;;
  Linux) os="linux" ;;
  *) echo "ccx: unsupported OS: $os" >&2; exit 1 ;;
esac
case "$arch" in
  arm64 | aarch64) arch="arm64" ;;
  x86_64 | amd64) arch="x64" ;;
  *) echo "ccx: unsupported architecture: $arch" >&2; exit 1 ;;
esac
asset="ccx-${os}-${arch}"

if [ "$VERSION" = "latest" ]; then
  base="https://github.com/$REPO/releases/latest/download"
else
  base="https://github.com/$REPO/releases/download/$VERSION"
fi

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

echo "ccx: downloading $asset ($VERSION)..."
curl -fSL "$base/$asset" -o "$tmp/ccx"

# Best-effort checksum verification.
if curl -fsSL "$base/SHA256SUMS" -o "$tmp/SHA256SUMS" 2>/dev/null; then
  want="$(grep "  $asset\$" "$tmp/SHA256SUMS" | awk '{print $1}')"
  if [ -n "$want" ]; then
    if command -v sha256sum >/dev/null 2>&1; then
      got="$(sha256sum "$tmp/ccx" | awk '{print $1}')"
    else
      got="$(shasum -a 256 "$tmp/ccx" | awk '{print $1}')"
    fi
    if [ "$want" != "$got" ]; then
      echo "ccx: checksum mismatch (expected $want, got $got)" >&2
      exit 1
    fi
    echo "ccx: checksum verified."
  fi
fi

mkdir -p "$BIN_DIR"
chmod +x "$tmp/ccx"
mv "$tmp/ccx" "$BIN_DIR/ccx"
echo "ccx: installed to $BIN_DIR/ccx"

case ":$PATH:" in
  *":$BIN_DIR:"*) ;;
  *) echo "ccx: add $BIN_DIR to your PATH to run 'ccx'." ;;
esac
