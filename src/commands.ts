// Handlers de commandes.
import { mkdirSync } from "fs";
import { basename, join } from "path";
import {
  type Registry,
  type Profile,
  getProfile,
  listProfiles,
  saveRegistry,
  DEFAULT_PROFILES,
  PROFILES_ROOT,
  REGISTRY_PATH,
} from "./config";
import { buildChildEnv } from "./env";
import { getIdentity } from "./identity";
import { listSessions, findOwner, type SessionInfo } from "./sessions";
import { c, table, relTime, truncate } from "./ui";

function die(msg: string): never {
  console.error(c.red("✗ ") + msg);
  process.exit(1);
}

function ensureDir(profile: Profile): void {
  mkdirSync(profile.dir, { recursive: true });
}

// Lance `claude` en héritant du terminal courant (« exec ») sur le compte du profil.
async function execClaude(profile: Profile, args: string[]): Promise<number> {
  ensureDir(profile);
  const proc = Bun.spawn(["claude", ...args], {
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
  if (!reg.defaultProfile) reg.defaultProfile = "perso";
  saveRegistry(reg);
  console.log(c.green("✓ ") + `Registre initialisé: ${c.dim(REGISTRY_PATH)}`);
  console.log("\nProfils créés:");
  for (const p of DEFAULT_PROFILES) {
    console.log(`  ${c.bold(p.name)}  ${c.dim(p.dir)}  (${p.auth})`);
  }
  console.log("\nProchaines étapes:");
  console.log(`  ${c.cyan("ccx login perso")}   ${c.dim("# ouvre le login OAuth pour ce compte")}`);
  console.log(`  ${c.cyan("ccx login pro")}`);
  console.log(
    `  ${c.dim("# auto: dépose ta clé dans")} ${join(PROFILES_ROOT, "auto", ".ccx-env")} ${c.dim("(ANTHROPIC_API_KEY=... ou CLAUDE_CODE_OAUTH_TOKEN=...)")}`
  );
}

// ── ccx add <name> [--dir p] [--auth oauth|token|apikey] [--note ...] ─────────
export function cmdAdd(reg: Registry, args: string[]): void {
  const { flags, pos } = parseFlags(args);
  const name = pos[0];
  if (!name) die("usage: ccx add <nom> [--dir <chemin>] [--auth oauth|token|apikey]");
  const dir = (flags.dir as string) || join(PROFILES_ROOT, name);
  const auth = ((flags.auth as string) || "oauth") as Profile["auth"];
  reg.profiles[name] = { name, dir, auth, note: flags.note as string | undefined };
  mkdirSync(dir, { recursive: true });
  saveRegistry(reg);
  console.log(c.green("✓ ") + `Profil "${name}" ajouté -> ${c.dim(dir)} (${auth})`);
  if (auth === "oauth") console.log(`  Ensuite: ${c.cyan(`ccx login ${name}`)}`);
}

// ── ccx remove <name> ─────────────────────────────────────────────────────────
// Retire un profil du registre. Ne supprime PAS le dossier (données préservées).
export function cmdRemove(reg: Registry, args: string[]): void {
  const name = args[0];
  if (!name) die("usage: ccx remove <profil>");
  if (!reg.profiles[name]) die(`Profil inconnu: "${name}"`);
  delete reg.profiles[name];
  if (reg.defaultProfile === name) reg.defaultProfile = Object.keys(reg.profiles)[0];
  saveRegistry(reg);
  console.log(c.green("✓ ") + `Profil "${name}" retiré du registre (dossier conservé).`);
}

// ── ccx accounts ──────────────────────────────────────────────────────────────
export async function cmdAccounts(reg: Registry): Promise<void> {
  const profiles = listProfiles(reg);
  if (!profiles.length) return void console.log(`Aucun profil. Lance ${c.cyan("ccx init")}.`);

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
    const email = id.loggedIn ? id.email ?? c.dim("—") : c.dim(id.error ? "non connecté" : "non connecté");
    const plan = id.loggedIn ? c.yellow(id.subscriptionType ?? id.authMethod ?? "—") : c.dim("—");
    return [`${dot} ${p.name}${isDefault}`, email, plan, String(counts[p.name] ?? 0), c.dim(p.dir)];
  });

  console.log(table(["Compte", "Email", "Plan", "Sessions", "Dossier"], rows));
  console.log(c.dim(`\n● connecté · ○ déconnecté · * profil par défaut`));
}

// ── ccx use <profil> [-- <args claude>] ───────────────────────────────────────
export async function cmdUse(reg: Registry, args: string[]): Promise<void> {
  const name = args[0];
  if (!name) die("usage: ccx use <profil> [-- <args claude>]");
  const profile = getProfile(reg, name);
  let claudeArgs = args.slice(1);
  if (claudeArgs[0] === "--") claudeArgs = claudeArgs.slice(1);
  console.error(c.dim(`→ claude sur "${profile.name}" (${profile.dir})`));
  process.exit(await execClaude(profile, claudeArgs));
}

// ── ccx login <profil> ────────────────────────────────────────────────────────
export async function cmdLogin(reg: Registry, args: string[]): Promise<void> {
  const name = args[0];
  if (!name) die("usage: ccx login <profil>");
  // Auto-création : `ccx login patate` crée le profil s'il n'existe pas encore.
  let profile = reg.profiles[name];
  if (!profile) {
    profile = { name, dir: join(PROFILES_ROOT, name), auth: "oauth" };
    reg.profiles[name] = profile;
    saveRegistry(reg);
    console.log(c.dim(`+ profil "${name}" créé -> ${profile.dir}`));
  }
  ensureDir(profile);
  if (profile.auth !== "oauth") {
    const envPath = join(profile.dir, ".ccx-env");
    console.log(`Le profil "${name}" est en mode ${c.yellow(profile.auth)} (pas de login interactif).`);
    console.log(`Dépose ton secret dans ${c.cyan(envPath)} :`);
    console.log(c.dim("  ANTHROPIC_API_KEY=sk-ant-...      # ou"));
    console.log(c.dim("  CLAUDE_CODE_OAUTH_TOKEN=...       # via `claude setup-token`"));
    console.log(`Puis vérifie avec ${c.cyan(`ccx accounts`)}.`);
    return;
  }
  console.error(c.dim(`→ claude auth login sur "${profile.name}"`));
  process.exit(await execClaude(profile, ["auth", "login"]));
}

// ── rendu d'une liste numérotée de sessions ───────────────────────────────────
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
  console.log(table(["#", "Compte", "Âge", "Projet", "Branche", "Session", "Aperçu"], rows));
}

// ── ccx sessions [--account <profil>] [--all] ────────────────────────────────
export async function cmdSessions(reg: Registry, args: string[]): Promise<void> {
  const { flags } = parseFlags(args);
  let profiles = listProfiles(reg);
  if (flags.account) profiles = [getProfile(reg, flags.account as string)];
  if (!profiles.length) return void console.log(`Aucun profil. Lance ${c.cyan("ccx init")}.`);

  const sessions = await listSessions(profiles);
  if (!sessions.length) return void console.log("Aucune session trouvée.");
  const limit = flags.all ? sessions.length : 30;
  renderSessions(sessions.slice(0, limit));
  if (sessions.length > limit) {
    console.log(c.dim(`\n… ${sessions.length - limit} de plus. ${c.cyan("ccx sessions --all")} pour tout voir.`));
  }
  console.log(c.dim(`\nReprendre: ${c.cyan("ccx resume")} (picker) ou ${c.cyan("ccx resume <sessionId>")}`));
}

// ── ccx resume [<sessionId>] ─────────────────────────────────────────────────
export async function cmdResume(reg: Registry, args: string[]): Promise<void> {
  const profiles = listProfiles(reg);
  let id = args[0];
  let owner: Profile | undefined;

  if (!id) {
    const sessions = await listSessions(profiles);
    if (!sessions.length) die("Aucune session à reprendre.");
    const shown = sessions.slice(0, 30);
    renderSessions(shown);
    const ans = prompt(c.bold("\nNuméro de session à reprendre ?"));
    const idx = Number(ans) - 1;
    if (!Number.isInteger(idx) || idx < 0 || idx >= shown.length) die("Sélection invalide.");
    const chosen = shown[idx];
    id = chosen.sessionId;
    owner = getProfile(reg, chosen.profile);
  } else {
    owner = await findOwner(profiles, id);
    if (!owner) die(`Session "${id}" introuvable dans les profils connus.`);
  }

  console.error(c.dim(`→ claude --resume ${id.slice(0, 8)} sur "${owner.name}"`));
  process.exit(await execClaude(owner, ["--resume", id]));
}
