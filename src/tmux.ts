// Phase 2 — orchestration tmux.
// `ccx tmux`            -> session "dashboard" : une fenêtre par compte, chaque
//                          shell pré-branché sur le bon CLAUDE_CONFIG_DIR.
// `ccx tmux <compte>`   -> ouvre une fenêtre sur ce compte (dans la session courante
//                          si on est déjà sous tmux, sinon dans le dashboard).
//
// Chaque pane exporte CLAUDE_CONFIG_DIR + CCX_ACCOUNT et source <dir>/.ccx-env
// (secret jamais passé en argv -> invisible dans `ps`). La bordure de pane affiche
// le compte (coloré), l'email et le plan, pour qu'on sache toujours où l'on tape.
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

// "#" est spécial dans les formats tmux -> on l'échappe.
function esc(s: string): string {
  return s.replace(/#/g, "##");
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
  const tgt = target ? ["-t", target] : []; // "" -> fenêtre courante
  tmux(["set-option", "-w", ...tgt, "pane-border-status", "top"]);
  tmux(["set-option", "-w", ...tgt, "pane-border-format", borderFormat(name, color, id)]);
}

async function identityMap(profiles: Profile[]): Promise<Record<string, Identity>> {
  const ids = await Promise.all(profiles.map(getIdentity));
  const m: Record<string, Identity> = {};
  profiles.forEach((p, i) => (m[p.name] = ids[i]));
  return m;
}

async function createDashboard(profiles: Profile[]): Promise<void> {
  const ids = await identityMap(profiles);
  const [first, ...rest] = profiles;
  tmux(["new-session", "-d", "-s", SESSION, "-n", first.name, "sh", "-c", paneCommand(first)]);
  styleWindow(`${SESSION}:${first.name}`, first.name, COLORS[0], ids[first.name]);
  rest.forEach((p, i) => {
    tmux(["new-window", "-t", SESSION, "-n", p.name, "sh", "-c", paneCommand(p)]);
    styleWindow(`${SESSION}:${p.name}`, p.name, COLORS[(i + 1) % COLORS.length], ids[p.name]);
  });
  tmux(["select-window", "-t", `${SESSION}:${first.name}`]);
}

function attach(): never {
  const inside = !!process.env.TMUX;
  const code = tmuxInherit(inside ? ["switch-client", "-t", SESSION] : ["attach-session", "-t", SESSION]);
  process.exit(code);
}

export async function cmdTmux(reg: Registry, args: string[]): Promise<void> {
  if (!Bun.which("tmux")) die("tmux introuvable. Installe-le (brew install tmux).");
  const profiles = listProfiles(reg);
  if (!profiles.length) die(`Aucun profil. Lance ${c.cyan("ccx init")}.`);

  const target = args[0];

  // ── ccx tmux <compte> ──────────────────────────────────────────────────────
  if (target) {
    const p = getProfile(reg, target);
    const color = COLORS[Math.max(0, profiles.findIndex((x) => x.name === p.name)) % COLORS.length];
    if (process.env.TMUX) {
      const id = await getIdentity(p);
      tmux(["new-window", "-n", p.name, "sh", "-c", paneCommand(p)]);
      styleWindow("", p.name, color, id); // "" = fenêtre courante (la nouvelle)
      console.log(c.green("✓ ") + `Fenêtre "${p.name}" ouverte (compte ${c.cyan(p.name)}).`);
      return;
    }
    if (!hasSession(SESSION)) await createDashboard(profiles);
    tmux(["select-window", "-t", `${SESSION}:${p.name}`]);
    attach();
  }

  // ── ccx tmux (dashboard) ────────────────────────────────────────────────────
  if (!hasSession(SESSION)) {
    console.error(c.dim(`→ création du dashboard tmux "${SESSION}" (${profiles.length} comptes)`));
    await createDashboard(profiles);
  } else {
    console.error(c.dim(`→ dashboard "${SESSION}" déjà présent — attache`));
  }
  attach();
}

function die(msg: string): never {
  console.error(c.red("✗ ") + msg);
  process.exit(1);
}
