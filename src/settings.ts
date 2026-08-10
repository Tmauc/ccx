// Phase 7 — layered settings: a shared base merged with per-profile overrides,
// injected at launch via claude's `--settings` (accepts a JSON string).
import { join } from "path";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "fs";
import { CCX_DIR, type Registry, listProfiles } from "./config";
import { c, table } from "./ui";

const SETTINGS_DIR = join(CCX_DIR, "settings");
export const SHARED_SETTINGS = join(SETTINGS_DIR, "shared.json");
export const profileSettingsPath = (name: string) => join(SETTINGS_DIR, `${name}.json`);

type Json = Record<string, unknown>;

function readJson(path: string): Json {
  if (!existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return {};
  }
}

function isObj(x: unknown): x is Json {
  return !!x && typeof x === "object" && !Array.isArray(x);
}

// Deep merge b over a (objects merge recursively; arrays/scalars from b win).
export function mergeDeep(a: Json, b: Json): Json {
  const out: Json = { ...a };
  for (const k of Object.keys(b)) {
    out[k] = isObj(a[k]) && isObj(b[k]) ? mergeDeep(a[k] as Json, b[k] as Json) : b[k];
  }
  return out;
}

export function effectiveSettings(name: string): Json {
  return mergeDeep(readJson(SHARED_SETTINGS), readJson(profileSettingsPath(name)));
}

// Flag injected at launch: --settings <merged json string> (only if non-empty).
export function settingsArgs(_reg: Registry, name: string): string[] {
  const merged = effectiveSettings(name);
  return Object.keys(merged).length ? ["--settings", JSON.stringify(merged)] : [];
}

function writeJson(path: string, data: Json): void {
  mkdirSync(SETTINGS_DIR, { recursive: true });
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
}

// ── ccx setting list | edit [--shared|<profile>]
export function cmdSetting(reg: Registry, args: string[]): void {
  const sub = args[0] ?? "list";

  if (sub === "list") {
    const keys = (p: string) => {
      const k = Object.keys(readJson(p));
      return k.length ? k.join(", ") : c.dim("—");
    };
    const rows: string[][] = [["shared", keys(SHARED_SETTINGS)]];
    for (const p of listProfiles(reg)) rows.push([p.name, keys(profileSettingsPath(p.name))]);
    console.log(table(["Layer", "Settings keys"], rows));
    console.log(c.dim("\nEffective per profile = shared deep-merged with own (own wins)."));
    return;
  }

  if (sub === "edit") {
    const which = args[1];
    const path = !which || which === "--shared" ? SHARED_SETTINGS : profileSettingsPath(which);
    if (!existsSync(path)) writeJson(path, {});
    const editor = process.env.EDITOR || process.env.VISUAL;
    if (editor) Bun.spawnSync([editor, path], { stdio: ["inherit", "inherit", "inherit"] });
    else console.log(`Edit ${c.cyan(path)} (set $EDITOR to open automatically).`);
    return;
  }

  console.error(c.red("✗ ") + "usage: ccx setting list | edit [--shared|<profile>]");
  process.exit(1);
}
