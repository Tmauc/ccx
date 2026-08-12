// Command handlers.
import { mkdirSync } from "fs";
import { basename, join } from "path";
import {
  type Registry,
  type Profile,
  type Rule,
  getProfile,
  listProfiles,
  saveRegistry,
  DEFAULT_PROFILES,
  PROFILES_ROOT,
  REGISTRY_PATH,
} from "./config";
import { buildChildEnv, claudeBin } from "./env";
import { ensureOnboarded } from "./onboarding";
import { getIdentity } from "./identity";
import { listSessions, findOwner, type SessionInfo } from "./sessions";
import { resolveAccount } from "./routing";
import { getPool, pickPoolMember } from "./pool";
import { bumpUse } from "./state";
import { launchArgs } from "./launch";
import { c, table, relTime, truncate } from "./ui";

function die(msg: string): never {
  console.error(c.red("✗ ") + msg);
  process.exit(1);
}

function ensureDir(profile: Profile): void {
  mkdirSync(profile.dir, { recursive: true });
}

// Launch `claude` inheriting the current terminal ("exec") on the profile's account.
async function execClaude(profile: Profile, args: string[]): Promise<number> {
  ensureDir(profile);
  ensureOnboarded(profile);
  const proc = Bun.spawn([claudeBin(), ...args], {
    env: buildChildEnv(profile),
    stdio: ["inherit", "inherit", "inherit"],
  });
  return await proc.exited;
}

function parseFlags(args: string[]): { flags: Record<string, string | boolean>; pos: string[] } {
  const flags: Record<string, string | boolean> = {};
  const pos: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags[key] = next;
        i++;
      } else flags[key] = true;
    } else pos.push(a);
  }
  return { flags, pos };
}

// ── ccx init ────────────────────────────────────────────────────────────────
export function cmdInit(reg: Registry): void {
  for (const p of DEFAULT_PROFILES) {
    if (!reg.profiles[p.name]) reg.profiles[p.name] = p;
    mkdirSync(p.dir, { recursive: true });
  }
  if (!reg.defaultProfile) reg.defaultProfile = DEFAULT_PROFILES[0].name;
  saveRegistry(reg);
  console.log(c.green("✓ ") + `Registry initialized: ${c.dim(REGISTRY_PATH)}`);
  console.log("\nProfiles created:");
  for (const p of DEFAULT_PROFILES) {
    console.log(`  ${c.bold(p.name)}  ${c.dim(p.dir)}  (${p.auth})`);
  }
  console.log("\nNext steps:");
  console.log(`  ${c.cyan("ccx login personal")}   ${c.dim("# open the OAuth login for this account")}`);
  console.log(`  ${c.cyan("ccx login work")}`);
  console.log(
    `  ${c.dim("# automation: drop a secret in")} ${join(PROFILES_ROOT, "automation", ".ccx-env")} ${c.dim("(ANTHROPIC_API_KEY=... or CLAUDE_CODE_OAUTH_TOKEN=...)")}`
  );
}

// ── ccx add <name> [--dir p] [--auth oauth|token|apikey] [--note ...] ─────────
export function cmdAdd(reg: Registry, args: string[]): void {
  const { flags, pos } = parseFlags(args);
  const name = pos[0];
  if (!name) die("usage: ccx add <name> [--dir <path>] [--auth oauth|token|apikey]");
  const dir = (flags.dir as string) || join(PROFILES_ROOT, name);
  const auth = ((flags.auth as string) || "oauth") as Profile["auth"];
  reg.profiles[name] = { name, dir, auth, note: flags.note as string | undefined };
  mkdirSync(dir, { recursive: true });
  saveRegistry(reg);
  console.log(c.green("✓ ") + `Profile "${name}" added -> ${c.dim(dir)} (${auth})`);
  if (auth === "oauth") console.log(`  Then: ${c.cyan(`ccx login ${name}`)}`);
}

// ── ccx remove <name> ─────────────────────────────────────────────────────────
// Removes a profile from the registry. Does NOT delete the directory (data kept).
export function cmdRemove(reg: Registry, args: string[]): void {
  const name = args[0];
  if (!name) die("usage: ccx remove <name>");
  if (!reg.profiles[name]) die(`Unknown profile: "${name}"`);
  delete reg.profiles[name];
  if (reg.defaultProfile === name) reg.defaultProfile = Object.keys(reg.profiles)[0];
  saveRegistry(reg);
  console.log(c.green("✓ ") + `Profile "${name}" removed from the registry (directory kept).`);
}

// ── ccx accounts ──────────────────────────────────────────────────────────────
export async function cmdAccounts(reg: Registry): Promise<void> {
  const profiles = listProfiles(reg);
  if (!profiles.length) return void console.log(`No profiles. Run ${c.cyan("ccx init")}.`);

  const [ids, sessions] = await Promise.all([
    Promise.all(profiles.map(getIdentity)),
    listSessions(profiles),
  ]);
  const counts: Record<string, number> = {};
  for (const s of sessions) counts[s.profile] = (counts[s.profile] ?? 0) + 1;

  const rows = profiles.map((p, i) => {
    const id = ids[i];
    const dot = id.loggedIn ? c.green("●") : c.gray("○");
    const isDefault = reg.defaultProfile === p.name ? c.dim(" *") : "";
    const email = id.loggedIn ? id.email ?? c.dim("—") : c.dim("logged out");
    const plan = id.loggedIn ? c.yellow(id.subscriptionType ?? id.authMethod ?? "—") : c.dim("—");
    return [`${dot} ${p.name}${isDefault}`, email, plan, String(counts[p.name] ?? 0), c.dim(p.dir)];
  });

  console.log(table(["Account", "Email", "Plan", "Sessions", "Directory"], rows));
  console.log(c.dim(`\n● logged in · ○ logged out · * default profile`));
}

// ── ccx use [<profile>] [-- <claude args>] ────────────────────────────────────
// Without an explicit profile: resolve the account from the current directory (rules).
export async function cmdUse(reg: Registry, args: string[]): Promise<void> {
  const first = args[0];
  let profile: Profile;
  let claudeArgs: string[];
  if (!first || first === "--") {
    const r = resolveAccount(reg, process.cwd());
    if (!r.profile) die("No account resolved. Run `ccx init` then `ccx login`.");
    profile = r.profile;
    claudeArgs = first === "--" ? args.slice(1) : [];
    console.error(c.dim(`→ claude on "${profile.name}" (${r.reason})`));
  } else {
    claudeArgs = args[1] === "--" ? args.slice(2) : args.slice(1);
    const pool = getPool(reg, first);
    if (pool) {
      const name = pickPoolMember(reg, pool);
      profile = getProfile(reg, name);
      console.error(c.dim(`→ claude on "${name}" (pool "${first}")`));
    } else {
      profile = getProfile(reg, first);
      console.error(c.dim(`→ claude on "${profile.name}" (${profile.dir})`));
    }
  }
  bumpUse(profile.name);
  process.exit(await execClaude(profile, [...launchArgs(reg, profile.name), ...claudeArgs]));
}

// ── ccx login <profile> ────────────────────────────────────────────────────────
export async function cmdLogin(reg: Registry, args: string[]): Promise<void> {
  const name = args[0];
  if (!name) die("usage: ccx login <profile>");
  // Auto-create: `ccx login <name>` creates the profile if it doesn't exist yet.
  let profile = reg.profiles[name];
  if (!profile) {
    profile = { name, dir: join(PROFILES_ROOT, name), auth: "oauth" };
    reg.profiles[name] = profile;
    saveRegistry(reg);
    console.log(c.dim(`+ profile "${name}" created -> ${profile.dir}`));
  }
  ensureDir(profile);
  if (profile.auth !== "oauth") {
    const envPath = join(profile.dir, ".ccx-env");
    console.log(`Profile "${name}" is in ${c.yellow(profile.auth)} mode (no interactive login).`);
    console.log(`Drop your secret in ${c.cyan(envPath)}:`);
    console.log(c.dim("  ANTHROPIC_API_KEY=sk-ant-...      # or"));
    console.log(c.dim("  CLAUDE_CODE_OAUTH_TOKEN=...       # via `claude setup-token`"));
    console.log(`Then check with ${c.cyan(`ccx accounts`)}.`);
    return;
  }
  console.error(c.dim(`→ claude auth login on "${profile.name}"`));
  process.exit(await execClaude(profile, ["auth", "login"]));
}

// ── render a numbered list of sessions ────────────────────────────────────────
function renderSessions(sessions: SessionInfo[]): void {
  const rows = sessions.map((s, i) => [
    c.dim(String(i + 1)),
    c.cyan(s.profile),
    relTime(s.mtime),
    s.cwd ? basename(s.cwd) : c.dim("—"),
    s.gitBranch && s.gitBranch !== "HEAD" ? s.gitBranch : c.dim("—"),
    s.slug ?? s.sessionId.slice(0, 8),
    s.firstPrompt ? truncate(s.firstPrompt, 46) : c.dim("—"),
  ]);
  console.log(table(["#", "Account", "Age", "Project", "Branch", "Session", "Preview"], rows));
}

// ── ccx sessions [--account <profile>] [--all] ───────────────────────────────
export async function cmdSessions(reg: Registry, args: string[]): Promise<void> {
  const { flags } = parseFlags(args);
  let profiles = listProfiles(reg);
  if (flags.account) profiles = [getProfile(reg, flags.account as string)];
  if (!profiles.length) return void console.log(`No profiles. Run ${c.cyan("ccx init")}.`);

  const sessions = await listSessions(profiles);
  if (!sessions.length) return void console.log("No sessions found.");
  const limit = flags.all ? sessions.length : 30;
  renderSessions(sessions.slice(0, limit));
  if (sessions.length > limit) {
    console.log(c.dim(`\n… ${sessions.length - limit} more. ${c.cyan("ccx sessions --all")} to see everything.`));
  }
  console.log(c.dim(`\nResume: ${c.cyan("ccx resume")} (picker) or ${c.cyan("ccx resume <sessionId>")}`));
}

// ── ccx resume [<sessionId>] ─────────────────────────────────────────────────
export async function cmdResume(reg: Registry, args: string[]): Promise<void> {
  const profiles = listProfiles(reg);
  let id = args[0];
  let owner: Profile | undefined;

  if (!id) {
    const sessions = await listSessions(profiles);
    if (!sessions.length) die("No session to resume.");
    const shown = sessions.slice(0, 30);
    renderSessions(shown);
    const ans = prompt(c.bold("\nSession number to resume?"));
    const idx = Number(ans) - 1;
    if (!Number.isInteger(idx) || idx < 0 || idx >= shown.length) die("Invalid selection.");
    const chosen = shown[idx];
    id = chosen.sessionId;
    owner = getProfile(reg, chosen.profile);
  } else {
    owner = await findOwner(profiles, id);
    if (!owner) die(`Session "${id}" not found in any known profile.`);
  }

  console.error(c.dim(`→ claude --resume ${id.slice(0, 8)} on "${owner.name}"`));
  bumpUse(owner.name);
  process.exit(await execClaude(owner, [...launchArgs(reg, owner.name), "--resume", id]));
}

// ── ccx which ─────────────────────────────────────────────────────────────────
// Shows which account applies to the current directory, and why (without launching).
export function cmdWhich(reg: Registry): void {
  const cwd = process.cwd();
  const r = resolveAccount(reg, cwd);
  console.log(c.dim(cwd));
  if (!r.profile) return void console.log(c.red("→ no account") + c.dim(` (${r.reason})`));
  console.log(`→ ${c.bold(c.cyan(r.profile.name))}  ${c.dim(r.reason)}`);
}

// ── ccx rule list | add <pattern> <account> | rm <index|pattern> ──────────────
export function cmdRule(reg: Registry, args: string[]): void {
  const sub = args[0] ?? "list";
  reg.rules = reg.rules ?? [];

  if (sub === "list") {
    if (!reg.rules.length) {
      console.log(`No rules. Add one: ${c.cyan("ccx rule add <pattern> <account>")}`);
    } else {
      const rows = reg.rules.map((r, i) => [
        c.dim(String(i + 1)),
        r.pattern,
        c.cyan(r.profile) + (reg.profiles[r.profile] ? "" : c.red(" (unknown)")),
      ]);
      console.log(table(["#", "Pattern", "Account"], rows));
    }
    const def = reg.defaultProfile ?? Object.keys(reg.profiles)[0];
    console.log(c.dim(`\nOtherwise → default account: ${def ?? "—"}`));
    return;
  }

  if (sub === "add") {
    const [, pattern, profile] = args;
    if (!pattern || !profile) die("usage: ccx rule add <pattern> <account>");
    if (!reg.profiles[profile]) die(`Unknown account: "${profile}"`);
    reg.rules.push({ pattern, profile });
    saveRegistry(reg);
    console.log(c.green("✓ ") + `Rule added: "${pattern}" → ${c.cyan(profile)}`);
    return;
  }

  if (sub === "rm" || sub === "remove") {
    const key = args[1];
    if (!key) die("usage: ccx rule rm <index|pattern>");
    const idx = Number(key);
    let removed: Rule | undefined;
    if (Number.isInteger(idx) && idx >= 1 && idx <= reg.rules.length) {
      removed = reg.rules.splice(idx - 1, 1)[0];
    } else {
      const at = reg.rules.findIndex((r) => r.pattern === key);
      if (at === -1) die(`Rule not found: "${key}"`);
      removed = reg.rules.splice(at, 1)[0];
    }
    saveRegistry(reg);
    console.log(c.green("✓ ") + `Rule removed: "${removed?.pattern}"`);
    return;
  }

  die("usage: ccx rule list | add <pattern> <account> | rm <index|pattern>");
}
