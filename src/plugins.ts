// Phase 7 — layered plugins: shared vs per-profile, injected at launch via
// claude's repeatable `--plugin-dir`. No filesystem changes, just launch flags.
import { existsSync } from "fs";
import { type Registry, type PluginEntry, listProfiles, getProfile, saveRegistry } from "./config";
import { expandPath, appliesTo, scopeLabel } from "./scope";
import { c, table } from "./ui";

function die(msg: string): never {
  console.error(c.red("✗ ") + msg);
  process.exit(1);
}

// Flags injected at launch: one --plugin-dir per applicable plugin.
export function pluginArgs(reg: Registry, name: string): string[] {
  const flags: string[] = [];
  for (const p of reg.plugins ?? []) {
    if (appliesTo(p.profiles, name)) flags.push("--plugin-dir", expandPath(p.path));
  }
  return flags;
}

// ── ccx plugin list | add <dir> [--profiles a,b] | rm <path|index>
export function cmdPlugin(reg: Registry, args: string[]): void {
  const sub = args[0] ?? "list";
  reg.plugins = reg.plugins ?? [];

  if (sub === "list") {
    if (!reg.plugins.length) {
      return void console.log(`No plugins registered. Add one: ${c.cyan("ccx plugin add <dir>")}`);
    }
    const rows = reg.plugins.map((p, i) => [
      c.dim(String(i + 1)),
      existsSync(expandPath(p.path)) ? p.path : p.path + c.red(" (missing)"),
      scopeLabel(p.profiles),
    ]);
    console.log(table(["#", "Plugin dir", "Scope"], rows));
    return;
  }

  if (sub === "add") {
    const rest = args.slice(1);
    let path: string | undefined;
    let profiles: string[] | undefined;
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === "--profiles") profiles = (rest[++i] ?? "").split(",").filter(Boolean);
      else if (rest[i] === "--shared") profiles = undefined;
      else if (!path) path = rest[i];
    }
    if (!path) die("usage: ccx plugin add <dir> [--profiles a,b]");
    if (profiles) for (const p of profiles) getProfile(reg, p);
    if (!existsSync(expandPath(path))) console.log(c.yellow(`⚠ path not found yet: ${expandPath(path)}`));
    const entry: PluginEntry = { path, ...(profiles ? { profiles } : {}) };
    const idx = reg.plugins.findIndex((p) => p.path === path);
    if (idx !== -1) reg.plugins[idx] = entry;
    else reg.plugins.push(entry);
    saveRegistry(reg);
    console.log(c.green("✓ ") + `Plugin "${path}" → ${scopeLabel(entry.profiles)}`);
    return;
  }

  if (sub === "rm" || sub === "remove") {
    const key = args[1];
    if (!key) die("usage: ccx plugin rm <path|index>");
    const idx = Number(key);
    let removed: PluginEntry | undefined;
    if (Number.isInteger(idx) && idx >= 1 && idx <= reg.plugins.length) {
      removed = reg.plugins.splice(idx - 1, 1)[0];
    } else {
      const at = reg.plugins.findIndex((p) => p.path === key);
      if (at === -1) die(`Plugin not found: "${key}"`);
      removed = reg.plugins.splice(at, 1)[0];
    }
    saveRegistry(reg);
    console.log(c.green("✓ ") + `Plugin "${removed?.path}" removed.`);
    return;
  }

  die("usage: ccx plugin list | add <dir> [--profiles a,b] | rm <path|index>");
}
