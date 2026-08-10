#!/usr/bin/env bun
// ccx — Claude Context eXchange
// Plan de contrôle multi-comptes Claude Code, indépendant du terminal.
import { loadRegistry } from "./config";
import { c } from "./ui";
import {
  cmdInit,
  cmdAdd,
  cmdRemove,
  cmdAccounts,
  cmdUse,
  cmdLogin,
  cmdSessions,
  cmdResume,
} from "./commands";
import { cmdTmux } from "./tmux";

const HELP = `${c.bold("ccx")} — Claude Context eXchange ${c.dim("(multi-comptes Claude Code, tout terminal)")}

${c.bold("USAGE")}
  ccx <commande> [options]

${c.bold("COMMANDES")}
  ${c.cyan("init")}                     Crée les profils par défaut (perso, pro, auto)
  ${c.cyan("add")} <nom> [--dir p]      Ajoute un profil [--auth oauth|token|apikey]
  ${c.cyan("remove")} <nom>             Retire un profil du registre (dossier conservé)
  ${c.cyan("login")} <profil>           Connecte un compte (login OAuth interactif)
  ${c.cyan("accounts")}                 Liste les comptes : identité, plan, #sessions
  ${c.cyan("use")} <profil> [-- ...]    Lance claude sur ce compte, dans CE terminal
  ${c.cyan("sessions")} [--account X]   Liste les sessions de tous les comptes [--all]
  ${c.cyan("resume")} [<sessionId>]     Reprend une session (rebind auto du bon compte)
  ${c.cyan("tmux")} [<profil>...]       Dashboard tmux : compte par défaut, ou ceux passés en args

${c.bold("EXEMPLES")}
  ${c.dim("# Terminal 1")}   ccx use pro
  ${c.dim("# Terminal 2")}   ccx use perso        ${c.dim("(les deux en parallèle, isolés)")}
  ccx use pro -- --model opus
  ccx sessions --account perso
  ccx resume
`;

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  const reg = loadRegistry();

  switch (cmd) {
    case "init":
      return cmdInit(reg);
    case "add":
      return cmdAdd(reg, args);
    case "remove":
    case "rm":
      return cmdRemove(reg, args);
    case "accounts":
    case "ls":
      return cmdAccounts(reg);
    case "use":
      return cmdUse(reg, args);
    case "login":
      return cmdLogin(reg, args);
    case "sessions":
      return cmdSessions(reg, args);
    case "resume":
      return cmdResume(reg, args);
    case "tmux":
      return cmdTmux(reg, args);
    case undefined:
    case "help":
    case "-h":
    case "--help":
      return void console.log(HELP);
    default:
      console.error(c.red(`Commande inconnue: ${cmd}\n`));
      console.log(HELP);
      process.exit(1);
  }
}

main().catch((e) => {
  console.error(c.red("✗ ") + (e as Error).message);
  process.exit(1);
});
