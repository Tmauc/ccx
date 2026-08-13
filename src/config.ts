// Profile registry: the source of truth mapping an account name to an isolated
// CLAUDE_CONFIG_DIR. Zero dependencies (native JSON).
import { homedir } from "os";
import { join } from "path";
import { mkdirSync, existsSync, readFileSync, writeFileSync } from "fs";

export type AuthKind = "oauth" | "token" | "apikey";

export interface Profile {
  name: string;
  dir: string; // value of CLAUDE_CONFIG_DIR for this account
  auth: AuthKind; // oauth = interactive login; token/apikey = via <dir>/.ccx-env
  note?: string;
}

// Routing rule: a path pattern -> an account. First match wins.
export interface Rule {
  pattern: string; // e.g. "~/work/acme" or "~/personal/**"
  profile: string;
}

// Pool: a virtual account grouping several profiles, rotated by policy.
export interface Pool {
  name: string;
  members: string[];
}

// Skill entry: a source skill directory, symlinked into the profiles in scope.
export interface SkillEntry {
  name: string;
  source: string; // path to the skill directory (supports ~)
  profiles?: string[]; // profile names; empty/undefined/["*"] = shared with all
}

// Plugin entry: a plugin directory injected at launch via --plugin-dir.
export interface PluginEntry {
  path: string;
  profiles?: string[]; // empty/undefined/["*"] = shared with all
}

export interface Registry {
  profiles: Record<string, Profile>;
  defaultProfile?: string;
  rules?: Rule[];
  pools?: Pool[];
  mcp?: { strict?: boolean };
  skills?: SkillEntry[];
  plugins?: PluginEntry[];
  menubar?: {
    terminal?: string; // which terminal `ccx open` launches ("terminal" | "iterm")
    icon?: string; // SF Symbol name for the menu bar icon (e.g. "cpu.fill")
  };
}

const CONFIG_HOME = process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
export const CCX_DIR = join(CONFIG_HOME, "ccx");
export const REGISTRY_PATH = join(CCX_DIR, "profiles.json");
export const PROFILES_ROOT = join(homedir(), ".claude-profiles");

// Starter profiles created by `ccx init`. Generic examples — rename freely.
export const DEFAULT_PROFILES: Profile[] = [
  { name: "personal", dir: join(PROFILES_ROOT, "personal"), auth: "oauth", note: "Personal account" },
  { name: "work", dir: join(PROFILES_ROOT, "work"), auth: "oauth", note: "Work account" },
  { name: "automation", dir: join(PROFILES_ROOT, "automation"), auth: "token", note: "Automation (API key / token, no interactive login)" },
];

export function loadRegistry(): Registry {
  if (!existsSync(REGISTRY_PATH)) return { profiles: {} };
  try {
    const raw = JSON.parse(readFileSync(REGISTRY_PATH, "utf8"));
    return {
      profiles: raw.profiles ?? {},
      defaultProfile: raw.defaultProfile,
      rules: raw.rules ?? [],
      pools: raw.pools ?? [],
      mcp: raw.mcp,
      skills: raw.skills ?? [],
      plugins: raw.plugins ?? [],
      menubar: raw.menubar,
    };
  } catch (e) {
    throw new Error(`Cannot read registry (${REGISTRY_PATH}): ${(e as Error).message}`);
  }
}

export function saveRegistry(reg: Registry): void {
  mkdirSync(CCX_DIR, { recursive: true });
  writeFileSync(REGISTRY_PATH, JSON.stringify(reg, null, 2) + "\n");
}

export function getProfile(reg: Registry, name: string): Profile {
  const p = reg.profiles[name];
  if (!p) {
    const avail = Object.keys(reg.profiles).join(", ") || "(none — run `ccx init`)";
    throw new Error(`Unknown profile: "${name}". Available: ${avail}`);
  }
  return p;
}

export function listProfiles(reg: Registry): Profile[] {
  return Object.values(reg.profiles);
}
