// Seed a profile's .claude.json so a fresh CLAUDE_CONFIG_DIR skips Claude Code's
// first-run onboarding wizard. `ccx login` authenticates the account, but a brand
// new config dir is not marked as onboarded, so the first interactive `claude`
// would otherwise show the setup/login screen even though auth is already done.
import { join } from "path";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "fs";
import type { Profile } from "./config";
import { claudeBin } from "./env";

let cachedVersion: string | undefined;
function claudeVersion(): string {
  if (cachedVersion) return cachedVersion;
  try {
    const r = Bun.spawnSync([claudeBin(), "--version"], { stdout: "pipe", stderr: "ignore", stdin: "ignore" });
    const m = new TextDecoder().decode(r.stdout).match(/(\d+\.\d+\.\d+)/);
    cachedVersion = m ? m[1] : "2.1.0";
  } catch {
    cachedVersion = "2.1.0";
  }
  return cachedVersion;
}

export function ensureOnboarded(profile: Profile): void {
  mkdirSync(profile.dir, { recursive: true });
  const path = join(profile.dir, ".claude.json");
  let data: Record<string, unknown> = {};
  if (existsSync(path)) {
    try {
      data = JSON.parse(readFileSync(path, "utf8"));
    } catch {
      return; // never clobber an unparseable file
    }
  }
  if (data.hasCompletedOnboarding === true) return; // idempotent
  data.hasCompletedOnboarding = true;
  if (data.lastOnboardingVersion === undefined) data.lastOnboardingVersion = claudeVersion();
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
}
