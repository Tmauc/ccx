# ccx — Claude Context eXchange

Plan de contrôle **multi-comptes Claude Code**, indépendant du terminal.
Lance une session `claude` sur le compte de ton choix dans **n'importe quel** terminal
(tmux nu, iTerm, Ghostty, cmux, SSH, cron), liste tes comptes, et navigue dans tes
sessions de tous les comptes d'un coup.

## Le pari : « env + exec »

`ccx` ne possède jamais le terminal. Chaque action se réduit à :
_poser `CLAUDE_CONFIG_DIR` (+ éventuel token), puis `exec claude`._
C'est ce qui le rend universel — là où cmux est verrouillé à son app GUI.

Deux propriétés en découlent :

- **Isolation totale par compte.** `CLAUDE_CONFIG_DIR` cloisonne réglages, `.claude.json`,
  historique de sessions **et** le login OAuth du Keychain (CLI ≥ 2.1.144). Un dossier = un compte.
- **Lien compte↔session intrinsèque.** Le transcript d'une session vit dans le dossier de
  son compte → `resume` retrouve le bon compte **sans base de données**.

> ⚠️ Le login Keychain est scopé sur la **valeur** de `CLAUDE_CONFIG_DIR`. Un compte se
> connecte donc _une fois_ sous le dossier de son profil (`ccx login <profil>`). On ne peut
> pas « adopter » un login `~/.claude` par défaut juste en pointant dessus.

## Installation

```sh
bun install         # (aucune dépendance externe pour l'instant)
bun link            # rend `ccx` disponible globalement
# ou binaire autonome :
bun run build       # -> dist/ccx
```

## Démarrage

```sh
ccx init                 # crée les profils perso / pro / auto
ccx login perso          # login OAuth (navigateur) pour le compte perso
ccx login pro            # idem pour le pro
# auto : dépose un secret dans ~/.claude-profiles/auto/.ccx-env
#   ANTHROPIC_API_KEY=sk-ant-...        (ou)
#   CLAUDE_CODE_OAUTH_TOKEN=...         (via `claude setup-token`)

ccx accounts             # qui est connecté, quel plan, combien de sessions
```

## Usage quotidien

```sh
# Terminal 1
ccx use pro

# Terminal 2 (en parallèle, isolé)
ccx use perso

ccx use pro -- --model opus     # args passés à claude après `--`
ccx sessions                    # sessions de tous les comptes, triées par récence
ccx sessions --account perso
ccx resume                      # picker, rebind auto du bon compte
ccx resume <sessionId>
```

## Commandes

| Commande | Rôle |
|---|---|
| `ccx init` | Crée les profils par défaut (perso, pro, auto) |
| `ccx add <nom> [--dir p] [--auth oauth\|token\|apikey]` | Ajoute un profil |
| `ccx remove <nom>` | Retire un profil du registre (dossier conservé) |
| `ccx login <profil>` | Login OAuth interactif sur un compte |
| `ccx accounts` (`ls`) | Identité live + plan + nb de sessions par compte |
| `ccx use <profil> [-- ...]` | Lance claude sur ce compte, dans ce terminal |
| `ccx sessions [--account X] [--all]` | Sessions cross-comptes |
| `ccx resume [<sessionId>]` | Reprend une session (rebind auto) |
| `ccx tmux [<profil>]` | Dashboard tmux : une fenêtre par compte, shell pré-branché |

## Fichiers

- Registre : `~/.config/ccx/profiles.json`
- Profils : `~/.claude-profiles/<nom>/` (= `CLAUDE_CONFIG_DIR`)
- Secrets par profil : `~/.claude-profiles/<nom>/.ccx-env` (KEY=VALUE, chmod 600)

## tmux

```sh
ccx tmux            # dashboard avec le compte PAR DÉFAUT uniquement
ccx tmux perso pro  # dashboard avec exactement ces comptes (une fenêtre chacun)
ccx tmux nalo-bot   # si le dashboard existe déjà, ajoute la fenêtre manquante
```

Chaque fenêtre = un **shell prêt** pré-branché (`CLAUDE_CONFIG_DIR` + `CCX_ACCOUNT`
exportés, `.ccx-env` chargé) — **rien ne tourne**, aucun `claude` lancé tant que tu ne
le tapes pas. Bordure de pane colorée par compte, avec **email + plan**. Les secrets
viennent de `.ccx-env` (jamais en argv).

Pour **quitter** le dashboard sans rien fermer : détache avec `Ctrl-b d` (`ccx tmux`
te ré-attache tout intact). `exit` ferme la fenêtre-compte courante.

## Roadmap

- ✅ **Phase 0–1** — profils, `use`, `accounts`, `sessions`, `resume`.
- ✅ **Phase 2** — orchestration tmux : une fenêtre/pane par compte + bordure colorée.
- **Phase 3** — routage par politique (compte par défaut par repo, rotation rate-limit, dashboards de quota).
- **Phase 4** — TUI (Ink).
- Mode **compat-cmux** : profils rangés là où le wrapper cmux les trouve aussi.
