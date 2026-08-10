// Construction de l'environnement enfant : le cœur du pari « env + exec ».
// On repart de l'env courant, on PURGE toute variable d'auth ambiante (pour ne
// pas fuiter le compte du terminal courant), puis on pose CLAUDE_CONFIG_DIR du
// profil + d'éventuels secrets stockés dans <dir>/.ccx-env.
import { join } from "path";
import { existsSync, readFileSync } from "fs";
import type { Profile } from "./config";

// Variables qui pilotent l'auth Claude Code — on les remet à zéro puis on
// redéfinit uniquement ce que le profil déclare.
const AUTH_VARS = [
  "CLAUDE_CONFIG_DIR",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "CLAUDE_CODE_OAUTH_TOKEN",
];

// Parse un fichier KEY=VALUE simple (# commentaires, lignes vides ignorées).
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
