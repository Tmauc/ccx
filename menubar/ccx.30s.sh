#!/usr/bin/env bash
#
# SwiftBar / xbar plugin for ccx — shows accounts, sessions and usage in the
# macOS menu bar. The number in the filename (30s) is the refresh interval.
#
# <xbar.title>ccx</xbar.title>
# <xbar.version>v1.0</xbar.version>
# <xbar.author>ccx</xbar.author>
# <xbar.desc>Multi-account Claude Code control plane in the menu bar.</xbar.desc>
# <xbar.dependencies>ccx</xbar.dependencies>
# <swiftbar.hideAbout>false</swiftbar.hideAbout>
# <swiftbar.hideRunInTerminal>true</swiftbar.hideRunInTerminal>
# <swiftbar.hideLastUpdated>false</swiftbar.hideLastUpdated>
#
# Install: copy this file into your SwiftBar/xbar plugin folder (or symlink it),
# make it executable, and refresh. See the README "Menu bar" section.

# SwiftBar runs plugins with a minimal PATH; add the common install locations.
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$HOME/.bun/bin:$PATH"

if ! command -v ccx >/dev/null 2>&1; then
  echo ":exclamationmark.triangle: ccx | sfimage=exclamationmark.triangle color=orange"
  echo "---"
  echo "ccx not found on PATH | color=#8a8a8a"
  echo "Install it: https://github.com/Tmauc/ccx | href=https://github.com/Tmauc/ccx"
  exit 0
fi

exec ccx menubar
