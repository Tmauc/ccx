// Phase 2 — orchestration tmux.
// `ccx tmux`            -> session "dashboard" : une fenêtre par compte, chaque
//                          shell pré-branché sur le bon CLAUDE_CONFIG_DIR.
// `ccx tmux <compte>`   -> ouvre une fenêtre sur ce compte (dans la session courante
//                          si on est déjà sous tmux, sinon dans le dashboard).
//
// Chaque pane exporte CLAUDE_CONFIG_DIR + CCX_ACCOUNT et source <dir>/.ccx-env
// (secret jamais passé en argv -> invisible dans `ps`). La bordure de pane affiche
// le compte, coloré, pour qu'on sache toujours où l'on tape.
import { type Registry, type Profile, listProfiles, getProfile } from "./config";
import { c } from "./ui";

const SESSION = "ccx";
const COLORS = ["green", "blue", "yellow", "magenta", "cyan", "red", "brightgreen", "brightmagenta"];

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

// Options de bordure d'un pane : "● compte   /chemin/courant", coloré.
function styleWindow(target: string, name: string, color: string): void {
  const tgt = target ? ["-t", target] : []; // "" -> fenêtre courante
  tmux(["set-option", "-w", ...tgt, "pane-border-status", "top"]);
  tmux([
    "set-option", "-w", ...tgt, "pane-border-format",
    ` #[fg=${color},bold]● ${name}#[default,dim]  #{pane_current_path} `,
  ]);
}

function newWindowCmd(session: string, p: Profile): string[] {
  return ["new-window", "-t", session, "-n", p.name, "sh", "-c", paneCommand(p)];
}

function createDashboard(profiles: Profile[]): void {
  const [first, ...rest] = profiles;
  tmux(["new-session", "-d", "-s", SESSION, "-n", first.name, "sh", "-c", paneCommand(first)]);
  styleWindow(`${SESSION}:${first.name}`, first.name, COLORS[0]);
  rest.forEach((p, i) => {
    tmux(newWindowCmd(SESSION, p));
    styleWindow(`${SESSION}:${p.name}`, p.name, COLORS[(i + 1) % COLORS.length]);
  });
  tmux(["select-window", "-t", `${SESSION}:${first.name}`]);
}

function attach(): never {
  const inside = !!process.env.TMUX;
  const code = tmuxInherit(inside ? ["switch-client", "-t", SESSION] : ["attach-session", "-t", SESSION]);
  process.exit(code);
}

export function cmdTmux(reg: Registry, args: string[]): void {
  if (!Bun.which("tmux")) die("tmux introuvable. Installe-le (brew install tmux).");
  const profiles = listProfiles(reg);
  if (!profiles.length) die(`Aucun profil. Lance ${c.cyan("ccx init")}.`);

  const target = args[0];

  // ── ccx tmux <compte> ──────────────────────────────────────────────────────
  if (target) {
    const p = getProfile(reg, target);
    const color = COLORS[Math.max(0, profiles.findIndex((x) => x.name === p.name)) % COLORS.length];
    if (process.env.TMUX) {
      // Déjà sous tmux : nouvelle fenêtre dans la session courante, qui devient active.
      tmux(["new-window", "-n", p.name, "sh", "-c", paneCommand(p)]);
      styleWindow("", p.name, color); // "" = fenêtre courante (la nouvelle)
      console.log(c.green("✓ ") + `Fenêtre "${p.name}" ouverte (compte ${c.cyan(p.name)}).`);
      return;
    }
    // Hors tmux : construit le dashboard au besoin, focus ce compte, attache.
    if (!hasSession(SESSION)) createDashboard(profiles);
    tmux(["select-window", "-t", `${SESSION}:${p.name}`]);
    attach();
  }

  // ── ccx tmux (dashboard) ────────────────────────────────────────────────────
  if (!hasSession(SESSION)) {
    console.error(c.dim(`→ création du dashboard tmux "${SESSION}" (${profiles.length} comptes)`));
    createDashboard(profiles);
  } else {
    console.error(c.dim(`→ dashboard "${SESSION}" déjà présent — attache`));
  }
  attach();
}

function die(msg: string): never {
  console.error(c.red("✗ ") + msg);
  process.exit(1);
}
