// Phase 9 — native macOS menu bar app (CCXBar).
// ccx owns no menu bar logic: `ccx menubar` prints JSON, and the tiny native
// app (menubar/CCXBar.swift) renders it — clicking an item runs `ccx open
// <args…>`, which opens a terminal on the real interactive command. Same bet as
// `ccx ui`: ccx produces the data, a host displays it. No third-party menu bar
// host, no folder pickers — just a self-contained .app built with `swiftc`.
import { basename, join } from "path";
import { homedir, tmpdir } from "os";
import { existsSync, mkdirSync, writeFileSync, rmSync } from "fs";
import { type Registry, listProfiles, saveRegistry } from "./config";
import { getIdentity, type Identity } from "./identity";
import { listSessions, type SessionInfo } from "./sessions";
import { usageRows } from "./usage";
import { loadState, cooldownRemaining } from "./state";
import { c, relTime, truncate } from "./ui";
// Native app source, embedded (base64) so the compiled binary can build it
// without the repo. Regenerate with `bun scripts/embed-menubar.ts`.
import { SWIFT_SRC, INFO_PLIST } from "./menubar-embed";

export { SWIFT_SRC, INFO_PLIST };

const MAX_SESSIONS = 8;
const DEFAULT_ICON = "cpu.fill"; // SF Symbol; robot/machine vibe. Change with `ccx menubar icon`.

function die(msg: string): never {
  console.error(c.red("✗ ") + msg);
  process.exit(1);
}
function ok(msg: string): void {
  console.log(c.green("✓ ") + msg);
}
function info(msg: string): void {
  console.log(c.dim("→ ") + msg);
}
function sh(cmd: string[]): { code: number; out: string; err: string } {
  const r = Bun.spawnSync(cmd, { stdout: "pipe", stderr: "pipe", stdin: "ignore" });
  return {
    code: r.exitCode ?? 1,
    out: new TextDecoder().decode(r.stdout).trim(),
    err: new TextDecoder().decode(r.stderr).trim(),
  };
}

// The ccx executable to re-invoke. When installed (a compiled binary)
// process.execPath IS ccx; in dev (bun run …) fall back to the PATH name.
export function ccxBin(): string {
  const p = process.execPath;
  return p && basename(p) === "ccx" ? p : "ccx";
}

// ── data feed: `ccx menubar` → JSON consumed by CCXBar.app ─────────────────────
export interface MenubarEntry {
  label: string;
  args: string[]; // passed to `ccx open <args…>` on click
}
export interface MenubarJson {
  icon: string; // SF Symbol name for the menu bar icon
  loggedIn: number;
  accounts: MenubarEntry[];
  sessions: MenubarEntry[];
  usageTitle: string;
  usageLines: string[];
}

// Pure formatters (exported for tests).
export function accountEntry(
  name: string,
  id: Identity,
  sessions: number,
  cooldownMs: number
): MenubarEntry {
  if (!id.loggedIn) return { label: `○ ${name} — logged out`, args: ["login", name] };
  const plan = id.subscriptionType ?? id.authMethod ?? "—";
  const cd = cooldownMs > 0 ? ` · cooldown ${Math.ceil(cooldownMs / 60000)}m` : "";
  return { label: `● ${name} — ${plan}${cd} · ${sessions} sess`, args: ["use", name] };
}

export function sessionEntry(s: SessionInfo): MenubarEntry {
  const project = s.cwd ? basename(s.cwd) : s.slug ?? "session";
  const branch = s.gitBranch && s.gitBranch !== "HEAD" ? ` · ${s.gitBranch}` : "";
  const label = `${truncate(project, 22)}${branch} · ${relTime(s.mtime)} (${s.profile})`;
  return { label, args: ["resume", s.sessionId] };
}

export async function buildMenubarData(reg: Registry): Promise<MenubarJson> {
  const profiles = listProfiles(reg);
  const [ids, sessions] = await Promise.all([
    Promise.all(profiles.map(getIdentity)),
    listSessions(profiles),
  ]);
  const state = loadState();
  const counts: Record<string, number> = {};
  for (const s of sessions) counts[s.profile] = (counts[s.profile] ?? 0) + 1;

  const accounts = profiles.map((p, i) =>
    accountEntry(p.name, ids[i], counts[p.name] ?? 0, cooldownRemaining(state, p.name))
  );
  const sessionEntries = sessions.slice(0, MAX_SESSIONS).map(sessionEntry);

  const usage = usageRows(reg, state);
  const today = usage.reduce((n, u) => n + u.today, 0);
  const last7 = usage.reduce((n, u) => n + u.last7, 0);
  const usageLines = usage.map(
    (u) => `${u.name} · today ${u.today} · 7d ${u.last7} · rl ${u.rlHits}`
  );

  return {
    icon: reg.menubar?.icon ?? DEFAULT_ICON,
    loggedIn: accounts.filter((a) => a.args[0] === "use").length,
    accounts,
    sessions: sessionEntries,
    usageTitle: `today ${today} · 7d ${last7}`,
    usageLines,
  };
}

// ── ccx menubar [install|uninstall] ───────────────────────────────────────────
// Bare `ccx menubar` prints the JSON the app consumes. Subcommands build/remove
// the native app.
export async function cmdMenubar(reg: Registry, args: string[] = []): Promise<void> {
  const sub = args[0];
  if (sub === "install") return void menubarInstall();
  if (sub === "uninstall" || sub === "remove") return void menubarUninstall();
  if (sub === "icon") return void menubarIcon(reg, args[1]);
  const data = await buildMenubarData(reg);
  process.stdout.write(JSON.stringify(data) + "\n");
}

// Suggested icons (all verified to exist as SF Symbols).
const ICON_SUGGESTIONS = [
  "cpu.fill",
  "memorychip.fill",
  "brain.filled.head.profile",
  "apple.intelligence",
  "sparkles",
  "person.2.fill",
];

// ── ccx menubar icon [<sf-symbol>] : change the menu bar icon (live) ───────────
function menubarIcon(reg: Registry, name?: string): void {
  const current = reg.menubar?.icon ?? DEFAULT_ICON;
  if (!name) {
    console.log(`Current menu bar icon: ${c.cyan(current)}`);
    console.log(c.dim("Set another SF Symbol:  ") + c.cyan("ccx menubar icon <name>"));
    console.log(c.dim("Suggestions: ") + ICON_SUGGESTIONS.map((s) => c.cyan(s)).join(c.dim(", ")));
    console.log(c.dim("Browse names in Apple's free SF Symbols app."));
    return;
  }
  reg.menubar = { ...reg.menubar, icon: name };
  saveRegistry(reg);
  ok(`Menu bar icon set to ${c.cyan(name)}.`);
  console.log(c.dim("It updates within ~20s (or open the menu to refresh now)."));
}

// ── ccx open <ccx-args…> : run a ccx command in a fresh terminal window ────────
export function cmdOpen(reg: Registry, args: string[]): void {
  if (!args.length) die("usage: ccx open <ccx-args…>");
  const app = (reg.menubar?.terminal ?? "terminal").toLowerCase();
  const command = [ccxBin(), ...args].map(shQuote).join(" ");
  launchTerminal(app, command);
}

function shQuote(s: string): string {
  return /^[\w./:@=-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
}

function launchTerminal(app: string, command: string): void {
  const esc = command.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  const script =
    app === "iterm" || app === "iterm2"
      ? `tell application "iTerm"\n  activate\n  create window with default profile command "${esc}"\nend tell`
      : `tell application "Terminal"\n  activate\n  do script "${esc}"\nend tell`;
  Bun.spawn(["osascript", "-e", script], { stdout: "ignore", stderr: "ignore", stdin: "ignore" });
}

// ── one-command native install: `ccx menubar install` ─────────────────────────
const APP_PATH = () => join(homedir(), "Applications", "CCXBar.app");

function menubarInstall(): void {
  if (process.platform !== "darwin") die("The menu bar app is macOS-only.");
  if (!Bun.which("swiftc")) {
    die(
      "The Swift toolchain (swiftc) isn't installed — it builds the tiny menu bar app.\n" +
        "  Install it once:  xcode-select --install\n" +
        "  then re-run:      ccx menubar install"
    );
  }
  const dest = APP_PATH();
  mkdirSync(join(homedir(), "Applications"), { recursive: true });
  sh(["killall", "CCXBar"]); // stop a previous instance if we're updating

  info("Building the menu bar app (swiftc)…");
  buildApp(dest);
  ok(`Installed ${c.dim(dest)}`);

  // Register the Login Item explicitly so `install` always delivers it (the
  // app's own first-launch heuristic is skipped once you've toggled it before).
  const loginBin = join(dest, "Contents", "MacOS", "CCXBar");
  const reg = sh([loginBin, "--enable-login"]);
  if (reg.out && reg.out !== "enabled") {
    info(`Login item: ${reg.out} (enable it in System Settings → General → Login Items if needed)`);
  }

  sh(["open", dest]);
  console.log();
  ok("ccx is now in your menu bar. 🎉");
  console.log(
    c.dim(
      "It added itself to Login Items, so it comes back after a reboot.\n" +
        "Remove it any time with `ccx menubar uninstall`."
    )
  );
}

function buildApp(dest: string): void {
  const macos = join(dest, "Contents", "MacOS");
  mkdirSync(macos, { recursive: true });

  // Bake the resolved ccx path into the source so the GUI app (minimal PATH)
  // can always find it; if unknown (dev), the app falls back to a path search.
  const baked = SWIFT_SRC.replaceAll("@@CCX_BIN@@", ccxBin());
  const tmp = join(tmpdir(), `CCXBar-${process.pid}.swift`);
  writeFileSync(tmp, baked);
  const bin = join(macos, "CCXBar");
  const r = sh(["swiftc", "-O", "-swift-version", "5", tmp, "-o", bin]);
  rmSync(tmp, { force: true });
  if (r.code !== 0) die("swiftc failed to build the menu bar app:\n" + r.err);

  writeFileSync(join(dest, "Contents", "Info.plist"), INFO_PLIST);
  sh(["codesign", "--force", "--deep", "--sign", "-", dest]); // ad-hoc, best-effort
}

function menubarUninstall(): void {
  if (process.platform !== "darwin") die("The menu bar app is macOS-only.");
  const dest = APP_PATH();
  const bin = join(dest, "Contents", "MacOS", "CCXBar");
  if (existsSync(bin)) sh([bin, "--disable-login"]); // deregister from Login Items
  sh(["killall", "CCXBar"]);
  if (existsSync(dest)) {
    rmSync(dest, { recursive: true, force: true });
    ok(`Removed ${c.dim(dest)}`);
  } else {
    info("CCXBar.app not found; nothing to remove.");
  }
}

