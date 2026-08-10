// Phase 2 — orchestration tmux.
// `ccx tmux`               -> dashboard avec le compte PAR DÉFAUT uniquement.
// `ccx tmux perso pro`     -> dashboard avec exactement ces comptes (une fenêtre chacun).
// Si le dashboard existe déjà, on y ajoute les comptes demandés qui manquent, puis on attache.
//
// Chaque pane exporte CLAUDE_CONFIG_DIR + CCX_ACCOUNT et source <dir>/.ccx-env
// (secret jamais passé en argv -> invisible dans `ps`). La bordure de pane affiche
// le compte (coloré), l'email et le plan, pour qu'on sache toujours où l'on tape.
// Rien ne « tourne » : chaque fenêtre est juste un shell prêt (pas de claude lancé).
import { type Registry, type Profile, listProfiles, getProfile } from "./config";
import { getIdentity, type Identity } from "./identity";
import { c } from "./ui";

const SESSION = "ccx";
// Dégradé d'oranges : distinct par compte, mais cohérent visuellement.
const COLORS = ["colour208", "colour214", "colour172", "colour202", "colour220", "colour166"];

function sq(s: string): string {
  return "'" + s.replace(/'/g, `'\\''`) + "'";
}

// Snippet shell exécuté au démarrage du pane : purge l'auth ambiante, pose le
// compte, charge les secrets du profil, puis rend la main à un shell interactif.
function paneCommand(p: Profile): string {
  const dir = sq(p.dir);
  const name = sq(p.name);
  return [
    "unset ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN CLAUDE_CODE_OAUTH_TOKEN",
    `export CLAUDE_CONFIG_DIR=${dir} CCX_ACCOUNT=${name}`,
    `[ -f ${dir}/.ccx-env ] && { set -a; . ${dir}/.ccx-env; set +a; }`,
    `clear`,
    `exec "$SHELL"`,
  ].join("; ");
}

function tmux(args: string[]): { code: number; out: string } {
  const res = Bun.spawnSync(["tmux", ...args], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  return { code: res.exitCode ?? 1, out: new TextDecoder().decode(res.stdout).trim() };
}

function tmuxInherit(args: string[]): number {
  const res = Bun.spawnSync(["tmux", ...args], { stdio: ["inherit", "inherit", "inherit"] });
  return res.exitCode ?? 0;
}

function hasSession(name: string): boolean {
  return tmux(["has-session", "-t", name]).code === 0;
}

function existingWindows(): Set<string> {
  const r = tmux(["list-windows", "-t", SESSION, "-F", "#{window_name}"]);
  return new Set(r.code === 0 && r.out ? r.out.split("\n") : []);
}

// "#" est spécial dans les formats tmux -> on l'échappe.
function esc(s: string): string {
  return s.replace(/#/g, "##");
}

// Couleur stable par compte (position dans le registre complet).
function colorFor(name: string, all: Profile[]): string {
  const i = all.findIndex((p) => p.name === name);
  return COLORS[(i < 0 ? 0 : i) % COLORS.length];
}

// Bordure : "● compte   email · plan   /chemin/courant".
function borderFormat(name: string, color: string, id?: Identity): string {
  const who = id?.loggedIn
    ? `${id.email ?? "—"} · ${id.subscriptionType ?? id.authMethod ?? "—"}`
    : "non connecté";
  return (
    ` #[fg=${color},bold]● ${esc(name)}#[default]` +
    `  #[fg=colour244]${esc(who)}#[default]` +
    `  #[fg=colour240]#{pane_current_path}#[default] `
  );
}

function styleWindow(target: string, name: string, color: string, id?: Identity): void {
  tmux(["set-option", "-w", "-t", target, "pane-border-status", "top"]);
  tmux(["set-option", "-w", "-t", target, "pane-border-format", borderFormat(name, color, id)]);
}

async function identityMap(profiles: Profile[]): Promise<Record<string, Identity>> {
  const ids = await Promise.all(profiles.map(getIdentity));
  const m: Record<string, Identity> = {};
  profiles.forEach((p, i) => (m[p.name] = ids[i]));
  return m;
}

// Résout la liste demandée : args explicites, sinon le compte par défaut.
function resolveRequested(reg: Registry, args: string[]): Profile[] {
  if (args.length) return args.map((a) => getProfile(reg, a));
  const def = reg.defaultProfile ?? Object.keys(reg.profiles)[0];
  if (!def) die(`Aucun profil. Lance ${c.cyan("ccx init")}.`);
  return [getProfile(reg, def)];
}

async function createSessionWith(requested: Profile[], all: Profile[]): Promise<void> {
  const ids = await identityMap(requested);
  const [first, ...rest] = requested;
  tmux(["new-session", "-d", "-s", SESSION, "-n", first.name, "sh", "-c", paneCommand(first)]);
  styleWindow(`${SESSION}:${first.name}`, first.name, colorFor(first.name, all), ids[first.name]);
  for (const p of rest) {
    tmux(["new-window", "-t", SESSION, "-n", p.name, "sh", "-c", paneCommand(p)]);
    styleWindow(`${SESSION}:${p.name}`, p.name, colorFor(p.name, all), ids[p.name]);
  }
}

// Ajoute au dashboard existant les comptes demandés qui n'ont pas encore de fenêtre.
async function ensureWindows(requested: Profile[], all: Profile[]): Promise<void> {
  const existing = existingWindows();
  const missing = requested.filter((p) => !existing.has(p.name));
  if (!missing.length) return;
  const ids = await identityMap(missing);
  for (const p of missing) {
    tmux(["new-window", "-t", SESSION, "-n", p.name, "sh", "-c", paneCommand(p)]);
    styleWindow(`${SESSION}:${p.name}`, p.name, colorFor(p.name, all), ids[p.name]);
  }
}

function attach(): never {
  const inside = !!process.env.TMUX;
  const code = tmuxInherit(inside ? ["switch-client", "-t", SESSION] : ["attach-session", "-t", SESSION]);
  process.exit(code);
}

export async function cmdTmux(reg: Registry, args: string[]): Promise<void> {
  if (!Bun.which("tmux")) die("tmux introuvable. Installe-le (brew install tmux).");
  const all = listProfiles(reg);
  if (!all.length) die(`Aucun profil. Lance ${c.cyan("ccx init")}.`);

  const requested = resolveRequested(reg, args);
  const names = requested.map((p) => p.name).join(", ");

  if (!hasSession(SESSION)) {
    console.error(c.dim(`→ dashboard tmux "${SESSION}" : ${names}`));
    await createSessionWith(requested, all);
  } else {
    console.error(c.dim(`→ dashboard "${SESSION}" présent — assure ${names}, attache`));
    await ensureWindows(requested, all);
  }
  tmux(["select-window", "-t", `${SESSION}:${requested[0].name}`]);
  attach();
}

function die(msg: string): never {
  console.error(c.red("✗ ") + msg);
  process.exit(1);
}
