// Building the child environment: the heart of the "env + exec" bet.
// Start from the current env, PURGE any ambient auth variable (so we never leak
// the current terminal's account), then set the profile's CLAUDE_CONFIG_DIR plus
// any secrets stored in <dir>/.ccx-env.
import { join } from "path";
import { existsSync, readFileSync } from "fs";
import type { Profile } from "./config";

// Variables that drive Claude Code auth — we reset them, then redefine only what
// the profile declares.
const AUTH_VARS = [
  "CLAUDE_CONFIG_DIR",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "CLAUDE_CODE_OAUTH_TOKEN",
];

// Parse a simple KEY=VALUE file (# comments and blank lines ignored).
export function loadProfileEnv(profile: Profile): Record<string, string> {
  const envFile = join(profile.dir, ".ccx-env");
  if (!existsSync(envFile)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(envFile, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key) out[key] = val;
  }
  return out;
}

// The claude binary to invoke. Overridable via CCX_CLAUDE_BIN (useful for tests
// and for pinning a specific install).
export function claudeBin(): string {
  return process.env.CCX_CLAUDE_BIN || "claude";
}

export function buildChildEnv(profile: Profile): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined) env[k] = v;
  }
  for (const k of AUTH_VARS) delete env[k];
  env.CLAUDE_CONFIG_DIR = profile.dir;
  Object.assign(env, loadProfileEnv(profile));
  return env;
}
