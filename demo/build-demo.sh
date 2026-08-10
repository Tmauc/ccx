#!/usr/bin/env bash
# Build an isolated, anonymized demo config and export env for it.
# Source this from the repo root (the VHS tape does): `source demo/build-demo.sh`.
# (No `set -e` — this file is sourced into the caller's shell.)

ROOT="$PWD"
DEMO="$ROOT/demo/.demo-home"

rm -rf "$DEMO"
bun "$ROOT/demo/seed.ts" "$DEMO" >/dev/null
chmod +x "$ROOT/demo/fake-claude.sh"

export XDG_CONFIG_HOME="$DEMO/.config"
export CCX_CLAUDE_BIN="$ROOT/demo/fake-claude.sh"
export CLICOLOR_FORCE=1
