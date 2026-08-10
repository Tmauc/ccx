// Registre des profils : source de vérité qui mappe un nom de compte -> un dossier
// CLAUDE_CONFIG_DIR isolé. Zéro dépendance (JSON natif).
import { homedir } from "os";
import { join } from "path";
import { mkdirSync, existsSync, readFileSync, writeFileSync } from "fs";

export type AuthKind = "oauth" | "token" | "apikey";

export interface Profile {
  name: string;
  dir: string; // valeur de CLAUDE_CONFIG_DIR pour ce compte
  auth: AuthKind; // oauth = login interactif ; token/apikey = via <dir>/.ccx-env
  note?: string;
}

export interface Registry {
  profiles: Record<string, Profile>;
  defaultProfile?: string;
}

const CONFIG_HOME = process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
export const CCX_DIR = join(CONFIG_HOME, "ccx");
export const REGISTRY_PATH = join(CCX_DIR, "profiles.json");
export const PROFILES_ROOT = join(homedir(), ".claude-profiles");

// Profils créés par `ccx init`.
export const DEFAULT_PROFILES: Profile[] = [
  { name: "perso", dir: join(PROFILES_ROOT, "perso"), auth: "oauth", note: "Compte personnel" },
  { name: "pro", dir: join(PROFILES_ROOT, "pro"), auth: "oauth", note: "Compte pro (boîte)" },
  { name: "auto", dir: join(PROFILES_ROOT, "auto"), auth: "token", note: "Automations (clé/token, sans login interactif)" },
];

export function loadRegistry(): Registry {
  if (!existsSync(REGISTRY_PATH)) return { profiles: {} };
  try {
    const raw = JSON.parse(readFileSync(REGISTRY_PATH, "utf8"));
    return { profiles: raw.profiles ?? {}, defaultProfile: raw.defaultProfile };
  } catch (e) {
    throw new Error(`Registre illisible (${REGISTRY_PATH}): ${(e as Error).message}`);
  }
}

export function saveRegistry(reg: Registry): void {
  mkdirSync(CCX_DIR, { recursive: true });
  writeFileSync(REGISTRY_PATH, JSON.stringify(reg, null, 2) + "\n");
}

export function getProfile(reg: Registry, name: string): Profile {
  const p = reg.profiles[name];
  if (!p) {
    const avail = Object.keys(reg.profiles).join(", ") || "(aucun — lance `ccx init`)";
    throw new Error(`Profil inconnu: "${name}". Disponibles: ${avail}`);
  }
  return p;
}

export function listProfiles(reg: Registry): Profile[] {
  return Object.values(reg.profiles);
}
