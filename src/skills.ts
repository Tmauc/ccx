// Phase 6 — layered skills: shared vs per-profile, via symlinks.
// Unlike MCP (injected at launch), skills must physically live in a profile's
// skills/ directory. ccx keeps one canonical source and symlinks it into the
// profiles in scope. A skill scoped to one profile = symlink only there.
import { join, resolve, basename } from "path";
import { homedir } from "os";
import {
  existsSync,
  mkdirSync,
  lstatSync,
  readlinkSync,
  symlinkSync,
  rmSync,
  readdirSync,
} from "fs";
import {
  type Registry,
  type SkillEntry,
  listProfiles,
  getProfile,
  saveRegistry,
} from "./config";
import { c, table } from "./ui";

function die(msg: string): never {
  console.error(c.red("✗ ") + msg);
  process.exit(1);
}

function expand(p: string): string {
  if (p === "~") return homedir();
  if (p.startsWith("~/")) return resolve(homedir(), p.slice(2));
  return resolve(p);
}

function appliesTo(entry: SkillEntry, profileName: string): boolean {
  const ps = entry.profiles;
  return !ps || ps.length === 0 || ps.includes("*") || ps.includes(profileName);
}

function scopeLabel(entry: SkillEntry): string {
  const ps = entry.profiles;
  return !ps || ps.length === 0 || ps.includes("*") ? "shared" : ps.join(", ");
}

export interface SyncReport {
  profile: string;
  linked: string[];
  skipped: string[];
  removed: string[];
}

// Materialize symlinks for one or all profiles. ccx owns the *symlinks* under a
// profile's skills/ directory; real directories are the user's and never touched.
export function syncSkills(reg: Registry, only?: string): SyncReport[] {
  const skills = reg.skills ?? [];
  const profiles = only ? [getProfile(reg, only)] : listProfiles(reg);
  const reports: SyncReport[] = [];

  for (const p of profiles) {
    const skillsDir = join(p.dir, "skills");
    mkdirSync(skillsDir, { recursive: true });
    const linked: string[] = [];
    const skipped: string[] = [];
    const removed: string[] = [];

    const desired = skills.filter((s) => appliesTo(s, p.name));
    const desiredNames = new Set(desired.map((s) => s.name));

    for (const s of desired) {
      const src = expand(s.source);
      const link = join(skillsDir, s.name);
      if (!existsSync(src)) {
        skipped.push(`${s.name} (source missing)`);
        continue;
      }
      let st: ReturnType<typeof lstatSync> | null = null;
      try {
        st = lstatSync(link);
      } catch {
        st = null;
      }
      if (st && !st.isSymbolicLink()) {
        skipped.push(`${s.name} (real dir exists)`);
        continue;
      }
      if (st && st.isSymbolicLink()) {
        if (readlinkSync(link) === src) continue; // already correct
        rmSync(link);
      }
      symlinkSync(src, link);
      linked.push(s.name);
    }

    // Cleanup: remove symlinks that are no longer desired for this profile.
    // Only symlinks are ever removed — real skill directories are left alone.
    for (const entry of readdirSync(skillsDir)) {
      if (desiredNames.has(entry)) continue;
      const link = join(skillsDir, entry);
      try {
        if (lstatSync(link).isSymbolicLink()) {
          rmSync(link);
          removed.push(entry);
        }
      } catch {
        // ignore
      }
    }

    reports.push({ profile: p.name, linked, skipped, removed });
  }
  return reports;
}

function printReports(reports: SyncReport[]): void {
  for (const r of reports) {
    const parts: string[] = [];
    if (r.linked.length) parts.push(c.green(`+${r.linked.length}`) + ` ${r.linked.join(", ")}`);
    if (r.removed.length) parts.push(c.red(`-${r.removed.length}`) + ` ${r.removed.join(", ")}`);
    if (r.skipped.length) parts.push(c.yellow(`skip: ${r.skipped.join(", ")}`));
    console.log(`  ${c.cyan(r.profile)}  ${parts.length ? parts.join("  ") : c.dim("up to date")}`);
  }
}

// ── ccx skill list | add <source> [--name X] [--profiles a,b] | rm <name> | sync [profile]
export function cmdSkill(reg: Registry, args: string[]): void {
  const sub = args[0] ?? "list";
  reg.skills = reg.skills ?? [];

  if (sub === "list") {
    if (!reg.skills.length) {
      return void console.log(`No skills registered. Add one: ${c.cyan("ccx skill add <path>")}`);
    }
    const rows = reg.skills.map((s) => [
      c.cyan(s.name),
      existsSync(expand(s.source)) ? s.source : s.source + c.red(" (missing)"),
      scopeLabel(s),
    ]);
    console.log(table(["Skill", "Source", "Scope"], rows));
    return;
  }

  if (sub === "add") {
    const rest = args.slice(1);
    let source: string | undefined;
    let name: string | undefined;
    let profiles: string[] | undefined;
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === "--name") name = rest[++i];
      else if (rest[i] === "--profiles") profiles = (rest[++i] ?? "").split(",").filter(Boolean);
      else if (rest[i] === "--shared") profiles = undefined;
      else if (!source) source = rest[i];
    }
    if (!source) die("usage: ccx skill add <source-path> [--name X] [--profiles a,b]");
    name = name || basename(expand(source));
    if (profiles) for (const p of profiles) getProfile(reg, p); // validate
    if (!existsSync(expand(source))) console.log(c.yellow(`⚠ source not found yet: ${expand(source)}`));

    const idx = reg.skills.findIndex((s) => s.name === name);
    const entry: SkillEntry = { name, source, ...(profiles ? { profiles } : {}) };
    if (idx !== -1) reg.skills[idx] = entry;
    else reg.skills.push(entry);
    saveRegistry(reg);
    console.log(c.green("✓ ") + `Skill "${name}" → ${scopeLabel(entry)}`);
    printReports(syncSkills(reg));
    return;
  }

  if (sub === "rm" || sub === "remove") {
    const name = args[1];
    if (!name) die("usage: ccx skill rm <name>");
    const idx = reg.skills.findIndex((s) => s.name === name);
    if (idx === -1) die(`Skill not found: "${name}"`);
    reg.skills.splice(idx, 1);
    saveRegistry(reg);
    console.log(c.green("✓ ") + `Skill "${name}" removed.`);
    printReports(syncSkills(reg)); // cleanup dangling symlinks
    return;
  }

  if (sub === "sync") {
    printReports(syncSkills(reg, args[1]));
    return;
  }

  die("usage: ccx skill list | add <source> [--name X] [--profiles a,b] | rm <name> | sync [profile]");
}
