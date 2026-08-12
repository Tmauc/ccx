// Phase 3b — account pools + rate-limit-aware rotation.
// A pool is a set of member profiles. `ccx run <pool>` picks a member, runs
// claude headlessly, and if it hits a rate limit rotates to the next member.
// Rate-limit detection is best-effort (heuristic on claude's output).
import { type Registry, type Pool, getProfile, saveRegistry } from "./config";
import { buildChildEnv, claudeBin } from "./env";
import {
  loadState,
  saveState,
  recordUse,
  recordRateLimit,
  inCooldown,
  cooldownRemaining,
  type State,
} from "./state";
import { launchArgs } from "./launch";
import { ensureOnboarded } from "./onboarding";
import { c, table, relTime } from "./ui";

const RL_RE = /rate.?limit|usage limit|too many requests|\b429\b|overloaded|quota exceeded/i;

function die(msg: string): never {
  console.error(c.red("✗ ") + msg);
  process.exit(1);
}

export function getPool(reg: Registry, name: string): Pool | undefined {
  return (reg.pools ?? []).find((p) => p.name === name);
}

// Order members to try: available first (not in cooldown), each group sorted
// least-recently-used. If everything is cooling down, still return all members
// (least-recently rate-limited first) so we never hard-fail.
export function memberOrder(members: string[], state: State): string[] {
  const byLru = (a: string, b: string) =>
    (state.profiles[a]?.lastUsed ?? 0) - (state.profiles[b]?.lastUsed ?? 0);
  const byRl = (a: string, b: string) =>
    (state.profiles[a]?.lastRateLimited ?? 0) - (state.profiles[b]?.lastRateLimited ?? 0);
  const avail = members.filter((m) => !inCooldown(state, m)).sort(byLru);
  const cooled = members.filter((m) => inCooldown(state, m)).sort(byRl);
  return [...avail, ...cooled];
}

// Resolve a target name to the list of member profile names (a pool, or a single profile).
function resolveMembers(reg: Registry, target: string): string[] {
  const pool = getPool(reg, target);
  if (pool) {
    if (!pool.members.length) die(`Pool "${target}" is empty.`);
    return pool.members;
  }
  getProfile(reg, target); // validate it exists as a profile
  return [target];
}

// ── ccx run <pool|profile> [-- <claude args>] ─────────────────────────────────
// Headless runner with rotation. Auto-adds `-p` (print) if absent.
export async function cmdRun(reg: Registry, args: string[]): Promise<void> {
  const target = args[0];
  if (!target) die("usage: ccx run <pool|profile> [-- <claude args>]");

  let claudeArgs = args.slice(1);
  if (claudeArgs[0] === "--") claudeArgs = claudeArgs.slice(1);
  if (!claudeArgs.includes("-p") && !claudeArgs.includes("--print")) {
    claudeArgs = ["-p", ...claudeArgs]; // run = headless
  }

  const members = resolveMembers(reg, target);
  const state = loadState();
  const order = members.length > 1 ? memberOrder(members, state) : members;
  const bin = claudeBin();
  let lastCode = 1;

  for (let i = 0; i < order.length; i++) {
    const name = order[i];
    const profile = getProfile(reg, name);
    console.error(c.dim(`→ run on "${name}" (${i + 1}/${order.length})`));
    ensureOnboarded(profile);

    const proc = Bun.spawn([bin, ...launchArgs(reg, name), ...claudeArgs], {
      env: buildChildEnv(profile),
      stdin: "inherit",
      stdout: "pipe",
      stderr: "pipe",
    });
    const [out, err, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);

    const rateLimited = RL_RE.test(out) || RL_RE.test(err);

    if (rateLimited) {
      recordRateLimit(state, name);
      saveState(state);
      console.error(c.yellow(`⚠ rate limit on "${name}", rotating…`));
      lastCode = code || 429;
      continue;
    }

    // Not rate-limited: this member handled the request (success or a real error).
    recordUse(state, name);
    saveState(state);
    process.stdout.write(out);
    if (err) process.stderr.write(err);
    process.exit(code);
  }

  console.error(c.red("✗ all members rate-limited or unavailable"));
  process.exit(lastCode);
}

// ── ccx pool list | add <name> <member>... | rm <name> ────────────────────────
export function cmdPool(reg: Registry, args: string[]): void {
  const sub = args[0] ?? "list";
  reg.pools = reg.pools ?? [];

  if (sub === "list") {
    if (!reg.pools.length) {
      return void console.log(`No pools. Add one: ${c.cyan("ccx pool add <name> <member>...")}`);
    }
    const state = loadState();
    for (const p of reg.pools) {
      console.log(c.bold(p.name) + c.dim(`  (${p.members.length} members)`));
      const rows = p.members.map((m) => {
        const known = !!reg.profiles[m];
        const st = state.profiles[m] ?? {};
        const cd = cooldownRemaining(state, m);
        const status = cd > 0 ? c.yellow(`cooldown ${Math.ceil(cd / 60000)}m`) : c.green("ready");
        const last = st.lastUsed ? relTime(new Date(st.lastUsed)) : c.dim("never");
        return [
          "  " + (known ? c.cyan(m) : c.red(`${m} (unknown)`)),
          status,
          `used ${st.uses ?? 0}`,
          `last ${last}`,
          `rl ${st.rlHits ?? 0}`,
        ];
      });
      console.log(table(["  Member", "Status", "Uses", "Last used", "RL"], rows));
    }
    return;
  }

  if (sub === "add") {
    const name = args[1];
    const members = args.slice(2);
    if (!name || !members.length) die("usage: ccx pool add <name> <member>...");
    for (const m of members) if (!reg.profiles[m]) die(`Unknown account: "${m}"`);
    const existing = reg.pools.find((p) => p.name === name);
    if (existing) existing.members = members;
    else reg.pools.push({ name, members });
    saveRegistry(reg);
    console.log(c.green("✓ ") + `Pool "${name}" = ${members.join(", ")}`);
    return;
  }

  if (sub === "rm" || sub === "remove") {
    const name = args[1];
    if (!name) die("usage: ccx pool rm <name>");
    const at = reg.pools.findIndex((p) => p.name === name);
    if (at === -1) die(`Pool not found: "${name}"`);
    reg.pools.splice(at, 1);
    saveRegistry(reg);
    console.log(c.green("✓ ") + `Pool "${name}" removed.`);
    return;
  }

  die("usage: ccx pool list | add <name> <member>... | rm <name>");
}

// Pick a member of a pool for interactive use (least-recently-used, skip cooldown).
export function pickPoolMember(reg: Registry, pool: Pool): string {
  const state = loadState();
  const order = memberOrder(pool.members, state);
  return order[0];
}
