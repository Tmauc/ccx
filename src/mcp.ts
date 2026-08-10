// Phase 5 — layered MCP: shared servers + per-profile overrides/uniques,
// composed at LAUNCH via claude's `--mcp-config` (never edits claude's own files).
//
// Layers, low -> high precedence:
//   ~/.config/ccx/mcp/shared.json     shared across all profiles
//   ~/.config/ccx/mcp/<profile>.json  unique to / overrides for that profile
//
// A server only in a profile file = unique to that profile. A server in both =
// the profile's version wins (same-name override). `strict` ignores every MCP
// source except these files.
import { join } from "path";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "fs";
import { homedir } from "os";
import { CCX_DIR, type Registry, listProfiles, saveRegistry } from "./config";
import { c, table } from "./ui";

const MCP_DIR = join(CCX_DIR, "mcp");
export const SHARED_MCP = join(MCP_DIR, "shared.json");
export const profileMcpPath = (name: string) => join(MCP_DIR, `${name}.json`);

interface McpFile {
  mcpServers?: Record<string, unknown>;
}

function readMcp(path: string): McpFile {
  if (!existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return {};
  }
}

function writeMcp(path: string, data: McpFile): void {
  mkdirSync(MCP_DIR, { recursive: true });
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
}

function serverNames(path: string): string[] {
  return Object.keys(readMcp(path).mcpServers ?? {});
}

// Flags injected at launch: shared first, then profile (profile overrides).
export function mcpArgs(reg: Registry, name: string): string[] {
  const files = [SHARED_MCP, profileMcpPath(name)].filter((f) => existsSync(f));
  if (!files.length) return [];
  const flags = ["--mcp-config", ...files];
  if (reg.mcp?.strict) flags.push("--strict-mcp-config");
  return flags;
}

// Effective MCP server names for a profile (shared ∪ own; own overrides by name).
export function mcpServerNames(name: string): string[] {
  return Array.from(new Set([...serverNames(SHARED_MCP), ...serverNames(profileMcpPath(name))]));
}

function die(msg: string): never {
  console.error(c.red("✗ ") + msg);
  process.exit(1);
}

// ── ccx mcp list | edit [--shared|<profile>] | import <path> [...] | strict [on|off]
export function cmdMcp(reg: Registry, args: string[]): void {
  const sub = args[0] ?? "list";

  if (sub === "list") {
    const shared = serverNames(SHARED_MCP);
    const rows: string[][] = [["shared", shared.length ? shared.join(", ") : c.dim("—")]];
    for (const p of listProfiles(reg)) {
      const own = serverNames(profileMcpPath(p.name));
      rows.push([p.name, own.length ? own.join(", ") : c.dim("—")]);
    }
    console.log(table(["Layer", "MCP servers"], rows));
    console.log(c.dim(`\nEffective per profile = shared + own (own overrides by name). strict = ${reg.mcp?.strict ? "on" : "off"}`));
    return;
  }

  if (sub === "edit") {
    const which = args[1];
    const path = !which || which === "--shared" ? SHARED_MCP : profileMcpPath(which);
    if (!existsSync(path)) writeMcp(path, { mcpServers: {} });
    const editor = process.env.EDITOR || process.env.VISUAL;
    if (editor) {
      Bun.spawnSync([editor, path], { stdio: ["inherit", "inherit", "inherit"] });
    } else {
      console.log(`Edit ${c.cyan(path)} (set $EDITOR to open automatically).`);
    }
    return;
  }

  if (sub === "import") {
    // ccx mcp import <path-to-.claude.json> [--shared | --profile <name>]
    const src = args[1] || join(homedir(), ".claude.json");
    const toProfileIdx = args.indexOf("--profile");
    const target =
      toProfileIdx !== -1 ? profileMcpPath(args[toProfileIdx + 1] ?? "") : SHARED_MCP;
    if (toProfileIdx !== -1 && !args[toProfileIdx + 1]) die("usage: ccx mcp import <path> --profile <name>");
    if (!existsSync(src)) die(`Source not found: ${src}`);
    let servers: Record<string, unknown> = {};
    try {
      servers = JSON.parse(readFileSync(src, "utf8")).mcpServers ?? {};
    } catch (e) {
      die(`Cannot parse ${src}: ${(e as Error).message}`);
    }
    const names = Object.keys(servers);
    if (!names.length) return void console.log(c.dim(`No mcpServers found in ${src}.`));
    const existing = readMcp(target);
    writeMcp(target, { ...existing, mcpServers: { ...existing.mcpServers, ...servers } });
    console.log(c.green("✓ ") + `Imported ${names.length} server(s) into ${c.cyan(target)}: ${names.join(", ")}`);
    return;
  }

  if (sub === "strict") {
    const val = args[1];
    reg.mcp = reg.mcp ?? {};
    reg.mcp.strict = val === "on" ? true : val === "off" ? false : !reg.mcp.strict;
    saveRegistry(reg);
    console.log(c.green("✓ ") + `strict MCP = ${reg.mcp.strict ? "on" : "off"}`);
    return;
  }

  die("usage: ccx mcp list | edit [--shared|<profile>] | import <path> [--profile <name>] | strict [on|off]");
}
