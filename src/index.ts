#!/usr/bin/env bun
// ccx — Claude Context eXchange
// Terminal-agnostic multi-account control plane for Claude Code.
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
  cmdWhich,
  cmdRule,
} from "./commands";
import { cmdTmux } from "./tmux";
import { cmdRun, cmdPool } from "./pool";
import { cmdUi } from "./tui";
import { cmdMcp } from "./mcp";
import { cmdSkill } from "./skills";
import { cmdPlugin } from "./plugins";
import { cmdSetting } from "./settings";
import { cmdDoctor } from "./doctor";
import { cmdUsage } from "./usage";
import { cmdMenubar, cmdOpen } from "./menubar";

const HELP = `${c.bold("ccx")} — Claude Context eXchange ${c.dim("(multi-account Claude Code, any terminal)")}

${c.bold("USAGE")}
  ccx <command> [options]

${c.bold("COMMANDS")}
  ${c.cyan("ui")}                       Interactive full-screen picker (accounts + sessions)
  ${c.cyan("init")}                     Create the default profiles (personal, work, automation)
  ${c.cyan("add")} <name> [--dir p]     Add a profile [--auth oauth|token|apikey]
  ${c.cyan("remove")} <name>            Remove a profile from the registry (directory kept)
  ${c.cyan("login")} <profile>          Sign in to an account (interactive OAuth)
  ${c.cyan("accounts")}                 List accounts: identity, plan, #sessions
  ${c.cyan("use")} [<profile>] [-- ...] Launch claude; without a profile, resolve via the current dir
  ${c.cyan("which")}                    Which account applies to the current dir (and why)
  ${c.cyan("rule")} list|add|rm         Routing rules "path → account"
  ${c.cyan("mcp")} list|edit|import     Layered MCP: shared + per-profile servers
  ${c.cyan("skill")} list|add|rm|sync   Layered skills: shared vs per-profile (symlinks)
  ${c.cyan("plugin")} list|add|rm       Layered plugins: shared vs per-profile (--plugin-dir)
  ${c.cyan("setting")} list|edit        Layered settings: shared base + per-profile overrides
  ${c.cyan("doctor")}                   Diagnose setup: identity, MCP, skills, plugins, settings
  ${c.cyan("usage")}                    Usage dashboard: launches, rate-limits, 14d sparkline
  ${c.cyan("menubar install")}          Build & install the native macOS menu bar app
  ${c.cyan("menubar icon")} [<symbol>]  Show or change the menu bar icon (SF Symbol)
  ${c.cyan("sessions")} [--account X]   List sessions across all accounts [--all]
  ${c.cyan("resume")} [<sessionId>]     Resume a session (auto-binds the right account)
  ${c.cyan("tmux")} [<profile>...]      tmux dashboard: default account, or the ones passed as args
  ${c.cyan("pool")} list|add|rm         Manage account pools (rotation for automation)
  ${c.cyan("run")} <pool> [-- ...]      Headless run with rate-limit-aware rotation

${c.bold("EXAMPLES")}
  ${c.dim("# Terminal 1")}   ccx use work
  ${c.dim("# Terminal 2")}   ccx use personal     ${c.dim("(both in parallel, isolated)")}
  ccx use work -- --model opus
  ccx rule add ~/work/acme work
  ccx pool add bots bot-a bot-b bot-c
  ccx run bots -- "summarize this repo"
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
    case "which":
      return cmdWhich(reg);
    case "rule":
    case "rules":
      return cmdRule(reg, args);
    case "pool":
    case "pools":
      return cmdPool(reg, args);
    case "run":
      return cmdRun(reg, args);
    case "ui":
    case "tui":
      return cmdUi(reg);
    case "mcp":
      return cmdMcp(reg, args);
    case "skill":
    case "skills":
      return cmdSkill(reg, args);
    case "plugin":
    case "plugins":
      return cmdPlugin(reg, args);
    case "setting":
    case "settings":
      return cmdSetting(reg, args);
    case "doctor":
      return cmdDoctor(reg);
    case "usage":
    case "stats":
      return cmdUsage(reg);
    case "menubar":
      return cmdMenubar(reg, args);
    case "open":
      return cmdOpen(reg, args);
    case undefined:
    case "help":
    case "-h":
    case "--help":
      return void console.log(HELP);
    default:
      console.error(c.red(`Unknown command: ${cmd}\n`));
      console.log(HELP);
      process.exit(1);
  }
}

main().catch((e) => {
  console.error(c.red("✗ ") + (e as Error).message);
  process.exit(1);
});
