// Phase 9 — macOS menu bar plugin (SwiftBar / xbar).
// ccx never owns a menu bar app: instead `ccx menubar` emits the SwiftBar plugin
// format on stdout, and a tiny wrapper script (menubar/ccx.30s.sh) lets SwiftBar
// render it. Same bet as `ccx ui`: ccx produces data, a host displays it — no
// second toolchain, no code signing, still a single binary.
//
// Clicking an item re-invokes `ccx open <args…>`, which launches the configured
// terminal (Terminal.app / iTerm2) running the real interactive command.
import { basename } from "path";
import { type Registry, type Profile, listProfiles } from "./config";
import { getIdentity, type Identity } from "./identity";
import { listSessions, type SessionInfo } from "./sessions";
import { usageRows, type UsageRow } from "./usage";
import { loadState, cooldownRemaining } from "./state";
import { c, relTime, truncate } from "./ui";

const GRAY = "#8a8a8a";
const MAX_SESSIONS = 8;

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

// ── ccx menubar : gather data, print the plugin ───────────────────────────────
export async function cmdMenubar(reg: Registry): Promise<void> {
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
