// Phase 9 — macOS menu bar plugin (SwiftBar / xbar).
// ccx never owns a menu bar app: instead `ccx menubar` emits the SwiftBar plugin
// format on stdout, and a tiny wrapper script (menubar/ccx.30s.sh) lets SwiftBar
// render it. Same bet as `ccx ui`: ccx produces data, a host displays it — no
// second toolchain, no code signing, still a single binary.
//
// Clicking an item re-invokes `ccx open <args…>`, which launches the configured
// terminal (Terminal.app / iTerm2) running the real interactive command.
import { basename, join } from "path";
import { homedir } from "os";
import { existsSync, mkdirSync, writeFileSync, chmodSync, rmSync } from "fs";
import { type Registry, type Profile, listProfiles, CCX_DIR } from "./config";
import { getIdentity, type Identity } from "./identity";
import { listSessions, type SessionInfo } from "./sessions";
import { usageRows, type UsageRow } from "./usage";
import { loadState, cooldownRemaining } from "./state";
import { c, relTime, truncate } from "./ui";

const GRAY = "#8a8a8a";
const MAX_SESSIONS = 8;
const SWIFTBAR_BUNDLE = "com.ambar.SwiftBar";

function die(msg: string): never {
  console.error(c.red("✗ ") + msg);
  process.exit(1);
}

// The ccx executable to re-invoke from menu actions. When installed (a compiled
// binary) process.execPath IS ccx; in dev (bun run …) fall back to the PATH name.
export function ccxBin(): string {
  const p = process.execPath;
  return p && basename(p) === "ccx" ? p : "ccx";
}

// ── SwiftBar line building ────────────────────────────────────────────────────
type ParamVal = string | number | boolean;

// Render one menu line "title | key=val key=\"val with space\"". `depth` prefixes
// `--` per level to nest under the previous top-level item (SwiftBar submenus).
export function item(title: string, params: Record<string, ParamVal> = {}, depth = 0): string {
  const safe = title.replace(/\|/g, "¦").replace(/[\r\n]+/g, " ");
  const parts = Object.entries(params).map(([k, v]) => {
    const val = String(v);
    return /[\s"]/.test(val) ? `${k}="${val.replace(/"/g, '\\"')}"` : `${k}=${val}`;
  });
  const prefix = "--".repeat(depth);
  return prefix + (parts.length ? `${safe} | ${parts.join(" ")}` : safe);
}

// A menu action that re-invokes ccx (never opens a terminal itself: `ccx open`
// does). refresh=true re-runs the plugin right after so the menu updates.
function action(ccx: string, args: string[]): Record<string, ParamVal> {
  const params: Record<string, ParamVal> = { bash: ccx };
  args.forEach((a, i) => (params[`param${i}`] = a));
  params.terminal = false;
  params.refresh = true;
  return params;
}

export interface MenubarAccount {
  profile: Profile;
  id: Identity;
  sessions: number;
  cooldownMs: number;
}

export interface MenubarData {
  ccx: string;
  accounts: MenubarAccount[];
  sessions: SessionInfo[];
  usage: UsageRow[];
}

// Pure renderer — takes gathered data, returns the SwiftBar plugin text.
export function renderMenubar(d: MenubarData): string {
  const { ccx } = d;
  const loggedIn = d.accounts.filter((a) => a.id.loggedIn).length;
  const anyCooldown = d.accounts.some((a) => a.cooldownMs > 0);
  const lines: string[] = [];

  // Title (menu bar). SF Symbol adapts to light/dark; number = logged-in count.
  const titleParams: Record<string, ParamVal> = { sfimage: "person.2.fill" };
  if (!loggedIn) titleParams.color = "#d05050";
  else if (anyCooldown) titleParams.color = "orange";
  lines.push(item(`${loggedIn}`, titleParams));
  lines.push("---");

  // Accounts.
  lines.push(item("Accounts", { color: GRAY, size: 11 }));
  for (const a of d.accounts) {
    if (a.id.loggedIn) {
      const plan = a.id.subscriptionType ?? a.id.authMethod ?? "—";
      const cd = a.cooldownMs > 0 ? ` · cooldown ${Math.ceil(a.cooldownMs / 60000)}m` : "";
      lines.push(
        item(`● ${a.profile.name} · ${plan} · ${a.sessions} sess${cd}`, {
          color: a.cooldownMs > 0 ? "orange" : "green",
          ...action(ccx, ["open", "use", a.profile.name]),
        })
      );
      const email = a.id.email ?? a.id.orgName;
      if (email) lines.push(item(email, { color: GRAY, size: 11 }, 1));
      lines.push(item("Resume latest…", action(ccx, ["open", "resume"]), 1));
    } else {
      lines.push(item(`○ ${a.profile.name} · logged out`, { color: GRAY }));
      lines.push(item("Sign in", action(ccx, ["open", "login", a.profile.name]), 1));
    }
  }
  lines.push("---");

  // Recent sessions across all accounts.
  lines.push(item("Recent sessions", { color: GRAY, size: 11 }));
  if (!d.sessions.length) {
    lines.push(item("no sessions yet", { color: GRAY, disabled: true }));
  } else {
    for (const s of d.sessions.slice(0, MAX_SESSIONS)) {
      const project = s.cwd ? basename(s.cwd) : s.slug ?? "session";
      const branch = s.gitBranch && s.gitBranch !== "HEAD" ? ` · ${s.gitBranch}` : "";
      const label = `${truncate(project, 22)}${branch} · ${relTime(s.mtime)} (${s.profile})`;
      lines.push(item(label, action(ccx, ["open", "resume", s.sessionId])));
    }
  }
  lines.push("---");

  // Usage summary + per-account breakdown.
  const today = d.usage.reduce((n, u) => n + u.today, 0);
  const last7 = d.usage.reduce((n, u) => n + u.last7, 0);
  lines.push(item(`Usage · today ${today} · 7d ${last7}`, { color: GRAY, size: 11 }));
  for (const u of d.usage) {
    lines.push(
      item(`${u.name} · today ${u.today} · 7d ${u.last7} · rl ${u.rlHits}`, { size: 12 }, 1)
    );
  }
  lines.push("---");

  // Global actions.
  lines.push(item("Open ccx ui", action(ccx, ["open", "ui"])));
  lines.push(item("Refresh", { refresh: true }));
  return lines.join("\n") + "\n";
}

// ── ccx menubar [install|uninstall] ───────────────────────────────────────────
// Bare `ccx menubar` prints the plugin (what SwiftBar runs). The subcommands
// automate the whole SwiftBar setup so users never touch it by hand.
export async function cmdMenubar(reg: Registry, args: string[] = []): Promise<void> {
  const sub = args[0];
  if (sub === "install") return void menubarInstall(args.slice(1));
  if (sub === "uninstall" || sub === "remove") return void menubarUninstall();
  return emitPlugin(reg);
}

async function emitPlugin(reg: Registry): Promise<void> {
  const profiles = listProfiles(reg);
  const [ids, sessions] = await Promise.all([
    Promise.all(profiles.map(getIdentity)),
    listSessions(profiles),
  ]);
  const state = loadState();
  const counts: Record<string, number> = {};
  for (const s of sessions) counts[s.profile] = (counts[s.profile] ?? 0) + 1;
  const accounts: MenubarAccount[] = profiles.map((p, i) => ({
    profile: p,
    id: ids[i],
    sessions: counts[p.name] ?? 0,
    cooldownMs: cooldownRemaining(state, p.name),
  }));
  const data: MenubarData = {
    ccx: ccxBin(),
    accounts,
    sessions,
    usage: usageRows(reg, state),
  };
  process.stdout.write(renderMenubar(data));
}

// ── ccx open <ccx-args…> : run a ccx command in a fresh terminal window ────────
// Used by menu actions: `ccx open use personal` opens the configured terminal
// running `ccx use personal`. Terminal app is configurable (registry.menubar).
export function cmdOpen(reg: Registry, args: string[]): void {
  if (!args.length) die("usage: ccx open <ccx-args…>");
  const app = (reg.menubar?.terminal ?? "terminal").toLowerCase();
  const command = [ccxBin(), ...args].map(shQuote).join(" ");
  launchTerminal(app, command);
}

function shQuote(s: string): string {
  return /^[\w./:@=-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
}

// Open a new terminal window running `command`, via AppleScript.
function launchTerminal(app: string, command: string): void {
  const esc = command.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  const script =
    app === "iterm" || app === "iterm2"
      ? `tell application "iTerm"\n  activate\n  create window with default profile command "${esc}"\nend tell`
      : `tell application "Terminal"\n  activate\n  do script "${esc}"\nend tell`;
  Bun.spawn(["osascript", "-e", script], { stdout: "ignore", stderr: "ignore", stdin: "ignore" });
}

// ── one-command setup: `ccx menubar install` ──────────────────────────────────
// The wrapper SwiftBar/xbar runs. Embedded (not read from the repo) so the
// compiled binary can write it out on its own. Kept byte-identical to
// menubar/ccx.30s.sh (a test enforces that).
export const WRAPPER = `#!/usr/bin/env bash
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
`;

function sh(cmd: string[]): { code: number; out: string } {
  const r = Bun.spawnSync(cmd, { stdout: "pipe", stderr: "ignore", stdin: "ignore" });
  return { code: r.exitCode ?? 1, out: new TextDecoder().decode(r.stdout).trim() };
}

function ok(msg: string): void {
  console.log(c.green("✓ ") + msg);
}
function info(msg: string): void {
  console.log(c.dim("→ ") + msg);
}

// Locate SwiftBar.app (standard folders, then Spotlight by bundle id).
function findSwiftBar(): string | undefined {
  for (const p of ["/Applications/SwiftBar.app", join(homedir(), "Applications/SwiftBar.app")]) {
    if (existsSync(p)) return p;
  }
  const { code, out } = sh(["mdfind", `kMDItemCFBundleIdentifier == '${SWIFTBAR_BUNDLE}'`]);
  return code === 0 && out ? out.split("\n")[0] : undefined;
}

// SwiftBar's configured plugin directory (empty on a fresh install).
function readPluginDir(): string | undefined {
  const { code, out } = sh(["defaults", "read", SWIFTBAR_BUNDLE, "PluginDirectory"]);
  return code === 0 && out ? out : undefined;
}

function installLoginItem(app: string): void {
  const script = `tell application "System Events"
  if exists login item "SwiftBar" then delete login item "SwiftBar"
  make login item at end with properties {path:"${app}", hidden:false}
end tell`;
  try {
    Bun.spawnSync(["osascript", "-e", script], { stdout: "ignore", stderr: "ignore", stdin: "ignore" });
  } catch {
    // best-effort — SwiftBar also has its own "Launch at Login" toggle.
  }
}

function menubarInstall(args: string[]): void {
  if (process.platform !== "darwin") die("`ccx menubar install` is macOS-only (SwiftBar).");
  const assumeYes = args.includes("-y") || args.includes("--yes");

  // 1. Ensure SwiftBar (the menu-bar host).
  let app = findSwiftBar();
  if (!app) {
    const brew = Bun.which("brew");
    if (!brew) {
      die(
        "SwiftBar isn't installed and Homebrew wasn't found.\n" +
          "  Install SwiftBar from https://github.com/swiftbar/SwiftBar then re-run `ccx menubar install`."
      );
    }
    const proceed =
      assumeYes ||
      (process.stdin.isTTY
        ? confirm("Install SwiftBar (the menu-bar host) now via 'brew install --cask swiftbar'?")
        : false);
    if (!proceed) {
      die(
        "SwiftBar is required. Install it, or re-run with --yes:\n" +
          "  brew install --cask swiftbar   (then: ccx menubar install)"
      );
    }
    info("Installing SwiftBar via Homebrew…");
    const r = Bun.spawnSync([brew, "install", "--cask", "swiftbar"], {
      stdout: "inherit",
      stderr: "inherit",
      stdin: "inherit",
    });
    if (r.exitCode !== 0) die("Homebrew failed to install SwiftBar.");
    app = findSwiftBar();
    if (!app) die("SwiftBar installed but couldn't be located. Open it once, then re-run.");
  }

  // 2. Choose the plugin directory: reuse SwiftBar's if already set (don't hide
  //    the user's other plugins), otherwise a dedicated ccx folder we own.
  let dir = readPluginDir();
  let dirWasSet = false;
  if (!dir) {
    dir = join(CCX_DIR, "menubar");
    dirWasSet = true;
  }
  mkdirSync(dir, { recursive: true });

  // 3. Write the plugin and make it executable.
  const target = join(dir, "ccx.30s.sh");
  writeFileSync(target, WRAPPER);
  chmodSync(target, 0o755);
  ok(`Plugin installed: ${c.dim(target)}`);

  // 4. Point SwiftBar at our folder if it had none.
  if (dirWasSet) {
    sh(["defaults", "write", SWIFTBAR_BUNDLE, "PluginDirectory", "-string", dir]);
    info(`SwiftBar plugin folder set to ${c.dim(dir)}`);
  }

  // 5. Launch, add to login items, refresh.
  installLoginItem(app);
  sh(["open", "-a", "SwiftBar"]);
  sh(["open", `swiftbar://refreshallplugins`]); // no-op if SwiftBar ignores the scheme

  console.log();
  ok("ccx is now in your menu bar. 🎉");
  console.log(
    c.dim(
      "If you don't see it, click the SwiftBar icon → Preferences and set the\n" +
        `plugin folder to ${dir}. macOS may ask to allow controlling System Events (login item).`
    )
  );
}

function menubarUninstall(): void {
  if (process.platform !== "darwin") die("`ccx menubar uninstall` is macOS-only.");
  const dir = readPluginDir() ?? join(CCX_DIR, "menubar");
  const target = join(dir, "ccx.30s.sh");
  if (existsSync(target)) {
    rmSync(target);
    ok(`Removed ${c.dim(target)}`);
  } else {
    info("No ccx plugin found; nothing to remove.");
  }
  sh(["open", `swiftbar://refreshallplugins`]);
  console.log(c.dim("SwiftBar itself was left installed (you may use it for other plugins)."));
}
