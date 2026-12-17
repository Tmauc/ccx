# ccx — Claude Context eXchange

[![ci](https://github.com/Tmauc/ccx/actions/workflows/ci.yml/badge.svg)](https://github.com/Tmauc/ccx/actions/workflows/ci.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

<p align="center">
  <img src="demo/ccx-ui.gif" alt="ccx interactive UI — accounts, sessions and usage views" width="820">
</p>

A **terminal-agnostic, multi-account control plane** for Claude Code.
Launch a `claude` session on the account of your choice in **any** terminal
(plain tmux, iTerm, Ghostty, cmux, SSH, cron), list your accounts, and browse
your sessions across every account at once.

## Features

- **Run several accounts at once** — one per terminal, fully isolated; no more `/login` clobbering the previous session.
- **Terminal-agnostic** — works in any terminal (tmux, iTerm, Ghostty, cmux, SSH, cron): it only sets env and execs `claude`.
- **Cross-account sessions** — list and resume sessions from every account; `resume` auto-binds the owning account.
- **Path routing** — "this repo → this account" rules; `ccx use` with no args picks the right one.
- **Layered config** — shared vs per-profile **MCP servers, plugins, settings and skills** (e.g. Notion on a different workspace per account).
- **Automation pools** — group accounts and rotate on rate limits for headless runs.
- **Interactive TUI** — live-refreshing picker for accounts, sessions and usage.
- **Diagnostics & usage** — `ccx doctor` and a usage dashboard with sparklines.

## The bet: "env + exec"

`ccx` never owns the terminal. Every action boils down to:
_set `CLAUDE_CONFIG_DIR` (+ an optional token), then `exec claude`._
That is what makes it universal — where GUI-locked tools cannot go.

Two properties follow:

- **Full per-account isolation.** `CLAUDE_CONFIG_DIR` partitions settings,
  `.claude.json`, session history **and** the OAuth Keychain login (CLI ≥ 2.1.144).
  One directory = one account.
- **Intrinsic account↔session link.** A session's transcript lives inside its
  account's directory → `resume` finds the right account **with no database**.

> ⚠️ The Keychain login is scoped by the **value** of `CLAUDE_CONFIG_DIR`. So each
> account signs in **once** under its profile's directory (`ccx login <profile>`).
> You cannot "adopt" the default `~/.claude` login just by pointing at it.

## Requirements

- **[Claude Code](https://code.claude.com) CLI** ≥ 2.1.144 (config-dir-scoped credentials).
- **macOS or Linux** (skills use symlinks; the `tmux` command needs `tmux`).
- **[Bun](https://bun.sh) ≥ 1.0** to run from source or build — the prebuilt binaries need nothing.
- *Optional:* the Swift toolchain (`xcode-select --install`) only if you want the macOS menu bar app.

## Install

**Homebrew** (recommended):

```sh
brew install Tmauc/tap/ccx
brew upgrade ccx          # update later
```

**Install script** (macOS/Linux, no Homebrew):

```sh
curl -fsSL https://raw.githubusercontent.com/Tmauc/ccx/main/install.sh | sh
# pin a version:  CCX_VERSION=v0.5.0  (installs to ~/.local/bin by default)
```

Or download a binary from [Releases](https://github.com/Tmauc/ccx/releases)
(`ccx-darwin-arm64`, `ccx-darwin-x64`, `ccx-linux-arm64`, `ccx-linux-x64`; checksums in `SHA256SUMS`).

**From source** (Bun, for development):

```sh
git clone https://github.com/Tmauc/ccx && cd ccx
bun install
bun link              # `ccx` runs your working copy (live edits)
bun run build         # or build a standalone binary -> dist/ccx
```

## Getting started

```sh
ccx init                 # create the personal / work / automation profiles
ccx login personal       # OAuth login (browser) for the personal account
ccx login work           # same for the work account
# automation: drop a secret in ~/.claude-profiles/automation/.ccx-env
#   ANTHROPIC_API_KEY=sk-ant-...        (or)
#   CLAUDE_CODE_OAUTH_TOKEN=...         (via `claude setup-token`)

ccx accounts             # who is signed in, which plan, how many sessions
```

## Daily usage

```sh
# Terminal 1
ccx use work

# Terminal 2 (in parallel, isolated)
ccx use personal

ccx use work -- --model opus    # args after `--` go to claude
ccx sessions                    # sessions across all accounts, newest first
ccx sessions --account personal
ccx resume                      # picker, auto-binds the right account
ccx resume <sessionId>
```

## Interactive UI

```sh
ccx ui
```

A zero-dependency, full-screen terminal picker:

- **Accounts**, **Sessions** and **Usage** views — cycle with `Tab`.
- Navigate with `↑/↓` or `j/k`, jump with `g`/`G`.
- `/` to search (live filter), `Enter` to open:
  - on an account → launch claude on it;
  - on a session → resume it on its owning account.
- Auto-refreshes every few seconds; `r` forces a full refresh (re-reads identities).
- `q` / `Esc` / `Ctrl-C` to quit.

No Ink/React — it renders raw ANSI, so it ships inside the single compiled binary.

## Menu bar (macOS)

Keep your accounts, recent sessions and usage one click away in the macOS menu
bar. **One command sets everything up:**

```sh
ccx menubar install
```

That builds **CCXBar** — a tiny native menu bar app — installs it to
`~/Applications`, adds it to your Login Items and launches it. No third-party
app, no plugin folders. Remove it any time with `ccx menubar uninstall`.

> Requires the Swift toolchain to build the app (`xcode-select --install`, a
> one-time step). The `ccx` CLI itself needs none of this. A menu-bar icon needs
> a native host app to run, so ccx ships one — same bet as `ccx ui`: `ccx
> menubar` just emits JSON, the app renders it.

The menu shows, per account, its plan and live session count, recent sessions
across all accounts, and a usage summary. Clicking an item opens a **new terminal
window** running the real interactive command:

- an account → `ccx use <account>` (or `ccx login` if it's logged out)
- a session → `ccx resume <id>` (auto-binds the owning account)
- **Open ccx ui** → the full-screen picker

Pick which terminal opens on click (default Terminal.app):

```jsonc
// ~/.config/ccx/profiles.json
{ "menubar": { "terminal": "iterm" } }   // "terminal" (Terminal.app) | "iterm"
```

<details>
<summary>Build it yourself</summary>

The app is a single Swift file — see `menubar/CCXBar.swift`. Build a standalone
bundle without installing:

```sh
cd menubar && ./build.sh      # produces CCXBar.app
open CCXBar.app
```

`ccx menubar` prints the JSON the app consumes; clicks call `ccx open <args…>`.
The source is also embedded in the `ccx` binary (regenerate with
`bun scripts/embed-menubar.ts`) so `ccx menubar install` works without the repo.

</details>

## Shared & per-profile MCP servers

Some MCP servers you want everywhere, some only on one account (a Notion server
signed into a *different* workspace on `personal` vs `work`). `ccx` layers them
and injects the result at launch via claude's `--mcp-config` — it never edits
claude's own config.

```
~/.config/ccx/mcp/shared.json      # servers shared across all profiles
~/.config/ccx/mcp/<profile>.json   # unique to / overriding for that profile
```

- A server only in a profile file → **unique** to that profile.
- A server in both → the profile's version **wins** (same-name override).
- `ccx mcp strict on` → use **only** these layers, ignoring claude's other MCP config.

```sh
ccx mcp list                        # what's shared vs per-profile
ccx mcp import ~/.claude.json       # bootstrap shared layer from an existing config
ccx mcp edit --shared               # edit the shared layer ($EDITOR)
ccx mcp edit personal               # edit the personal layer
```

Then `ccx use <profile>` / `resume` / `run` automatically launch claude with
`--mcp-config shared.json <profile>.json`.

## Shared & per-profile skills

Same idea as MCP, but skills must physically live in a profile's `skills/`
directory, so `ccx` **symlinks** a single canonical source into the profiles in
scope. A skill can be shared with everyone or scoped to one account.

```sh
ccx skill add ~/.claude/skills/my-helper                 # shared with all profiles
ccx skill add ~/dev/secret-skill --profiles personal     # only on personal
ccx skill add ~/dev/team-tool --profiles work,automation # a subset
ccx skill list
ccx skill sync            # re-materialize symlinks (also runs on add/rm)
ccx skill rm my-helper
```

ccx **owns the symlinks** under each profile's `skills/` — real skill directories
you put there yourself are never touched.

## Plugins, settings & doctor

Plugins and settings layer the same way as MCP — composed at launch, never
editing claude's own config:

```sh
ccx plugin add ~/dev/my-plugin                  # shared plugin (--plugin-dir)
ccx plugin add ~/dev/work-plugin --profiles work
ccx setting edit --shared                        # base settings for all profiles
ccx setting edit personal                        # per-profile overrides (deep-merged)
```

`ccx use/resume/run/ui` inject `--mcp-config`, `--plugin-dir` and `--settings`
for the chosen profile automatically.

```sh
ccx doctor      # environment + per-profile identity, MCP, skills, plugins, settings
ccx usage       # per-profile launches, rate-limit hits, cooldown, 14-day sparkline
```

`ccx use` / `resume` / `run` / `ui` record a launch per profile, so `ccx usage`
(and the TUI's Usage view) show where your activity goes over time.

## Routing: "this repo → this account"

Map a path to an account. First matching rule wins; otherwise the default account.

```sh
ccx rule add ~/work/acme work
ccx rule add ~/personal personal
ccx rule list

ccx which                       # which account applies here, and why
ccx use                         # no profile -> resolves from the current dir, then launches
```

## Commands

| Command | Purpose |
|---|---|
| `ccx ui` | Interactive full-screen picker (accounts, sessions, usage) |
| `ccx init` | Create the default profiles (personal, work, automation) |
| `ccx add <name> [--dir p] [--auth oauth\|token\|apikey]` | Add a profile |
| `ccx remove <name>` | Remove a profile from the registry (directory kept) |
| `ccx login <profile>` | Interactive OAuth login for an account |
| `ccx accounts` (`ls`) | Live identity + plan + session count per account |
| `ccx use [<profile>] [-- ...]` | Launch claude; without a profile, resolve via the current dir |
| `ccx which` | Which account applies to the current dir, and why |
| `ccx rule list\|add\|rm` | Manage routing rules |
| `ccx mcp list\|edit\|import\|strict` | Layered MCP: shared + per-profile servers |
| `ccx skill list\|add\|rm\|sync` | Layered skills: shared vs per-profile (symlinks) |
| `ccx plugin list\|add\|rm` | Layered plugins: shared vs per-profile (--plugin-dir) |
| `ccx setting list\|edit` | Layered settings: shared base + per-profile overrides |
| `ccx doctor` | Diagnose setup: identity, MCP, skills, plugins, settings |
| `ccx usage` | Usage dashboard: launches, rate-limits, 14-day sparkline |
| `ccx menubar install` | Build & install the native macOS menu bar app |
| `ccx sessions [--account X] [--all]` | Cross-account sessions |
| `ccx resume [<sessionId>]` | Resume a session (auto-bind) |
| `ccx tmux [<profile>...]` | tmux dashboard: default account, or the ones passed as args |
| `ccx pool list\|add\|rm` | Manage account pools (rotation for automation) |
| `ccx run <pool> [-- ...]` | Headless run with rate-limit-aware rotation |

## tmux

```sh
ccx tmux                  # dashboard with the DEFAULT account only
ccx tmux personal work    # dashboard with exactly those accounts (one window each)
ccx tmux automation       # if the dashboard exists, add the missing window
```

Each window is a **ready shell** pre-bound (`CLAUDE_CONFIG_DIR` + `CCX_ACCOUNT`
exported, `.ccx-env` sourced) — **nothing runs**, no `claude` is launched until you
type it. Pane border colored per account, with **email + plan**. Secrets come from
`.ccx-env` (never on argv).

To **leave** the dashboard without closing anything: detach with `Ctrl-b d`
(`ccx tmux` re-attaches everything intact). `exit` closes the current account window.

## Pools & rotation (automation)

For automation workloads, group several accounts into a **pool** and let `ccx`
rotate across them. When a member hits a rate limit, `run` rotates to the next
one; members are picked least-recently-used and skipped while in cooldown.

```sh
ccx pool add bots bot-a bot-b bot-c
ccx pool list                       # per-member state: uses, last used, cooldown
ccx run bots -- "summarize this repo"   # headless (auto -p), rotates on rate limit
ccx use bots                            # interactive: picks the least-recently-used member
```

Rate-limit detection is **best-effort** (heuristic on claude's output). Runtime
state lives in `~/.config/ccx/state.json` (cooldown defaults to 15 min).

## Files

- Registry: `~/.config/ccx/profiles.json`
- Profiles: `~/.claude-profiles/<name>/` (= `CLAUDE_CONFIG_DIR`)
- Per-profile secrets: `~/.claude-profiles/<name>/.ccx-env` (KEY=VALUE, chmod 600)

## Roadmap

- ✅ **Phase 0–1** — profiles, `use`, `accounts`, `sessions`, `resume`.
- ✅ **Phase 2** — tmux orchestration: one window/pane per account + colored border.
- ✅ **Phase 3** — path routing ("this repo → this account"), `which`, `rule`.
- ✅ **Phase 3b** — account pools + rate-limit-aware rotation (`pool`, `run`).
- ✅ **Phase 4** — interactive TUI (`ui`), zero-dependency raw-ANSI.
- ✅ **Phase 5** — layered MCP: shared + per-profile servers (`mcp`), injected at launch.
- ✅ **Phase 6** — layered skills: shared vs per-profile (`skill`), via symlinks.
- ✅ **Phase 7** — layered plugins + settings (`plugin`, `setting`) and `doctor`.
- ✅ **Phase 8** — usage dashboard (`usage`, sparklines) + live-refreshing TUI with a Usage view.
- ✅ **Phase 9** — native macOS menu bar app (`menubar install`): accounts, sessions & usage a click away.

## Development

Use Bun 1.3.10, the version pinned in `package.json` (CI reads it from there); npm is refused.

```sh
bun run typecheck    # tsc --noEmit
bun test             # unit + integration tests
bun run check        # typecheck + test
```

No runtime dependencies; tests isolate their config into a temp dir (they never
touch your real `~/.config/ccx`). CI runs typecheck + tests on every push; tagged
`v*` commits cross-compile binaries for macOS/Linux and publish a release.

`bunfig.toml` refuses package versions published less than 7 days ago and never runs
install scripts. For an urgent security fix, list the package under
`minimumReleaseAgeExcludes` in the PR that bumps it, and remove it once the 7 days are over.

## License

MIT

