// Runtime state (separate from config): per-profile usage and rate-limit tracking.
// Stored in ~/.config/ccx/state.json so config (profiles.json) stays stable.
import { join } from "path";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "fs";
import { CCX_DIR } from "./config";

export const STATE_PATH = join(CCX_DIR, "state.json");
export const DEFAULT_COOLDOWN_MS = 15 * 60 * 1000; // 15 min

export interface ProfileState {
  lastUsed?: number;
  lastRateLimited?: number;
  uses?: number;
  rlHits?: number;
}

export interface State {
  profiles: Record<string, ProfileState>;
}

export function loadState(): State {
  if (!existsSync(STATE_PATH)) return { profiles: {} };
  try {
    const raw = JSON.parse(readFileSync(STATE_PATH, "utf8"));
    return { profiles: raw.profiles ?? {} };
  } catch {
    return { profiles: {} };
  }
}

export function saveState(s: State): void {
  mkdirSync(CCX_DIR, { recursive: true });
  writeFileSync(STATE_PATH, JSON.stringify(s, null, 2) + "\n");
}

function entry(s: State, name: string): ProfileState {
  return (s.profiles[name] ??= {});
}

export function recordUse(s: State, name: string): void {
  const e = entry(s, name);
  e.lastUsed = Date.now();
  e.uses = (e.uses ?? 0) + 1;
}

export function recordRateLimit(s: State, name: string): void {
  const e = entry(s, name);
  e.lastRateLimited = Date.now();
  e.rlHits = (e.rlHits ?? 0) + 1;
}

export function inCooldown(s: State, name: string, cooldownMs = DEFAULT_COOLDOWN_MS): boolean {
  const e = s.profiles[name];
  return !!e?.lastRateLimited && Date.now() - e.lastRateLimited < cooldownMs;
}

export function cooldownRemaining(s: State, name: string, cooldownMs = DEFAULT_COOLDOWN_MS): number {
  const e = s.profiles[name];
  if (!e?.lastRateLimited) return 0;
  return Math.max(0, cooldownMs - (Date.now() - e.lastRateLimited));
}
