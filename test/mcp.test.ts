import { test, expect } from "bun:test";
import { writeFileSync, mkdirSync, existsSync, rmSync } from "fs";
import { dirname } from "path";
import { mcpArgs, SHARED_MCP, profileMcpPath } from "../src/mcp";
import type { Registry } from "../src/config";

const reg: Registry = { profiles: { work: { name: "work", dir: "/w", auth: "oauth" } } };

function reset() {
  for (const p of [SHARED_MCP, profileMcpPath("work")]) if (existsSync(p)) rmSync(p);
  mkdirSync(dirname(SHARED_MCP), { recursive: true });
}
function writeServers(path: string, names: string[]) {
  const mcpServers: Record<string, unknown> = {};
  for (const n of names) mcpServers[n] = { command: "x" };
  writeFileSync(path, JSON.stringify({ mcpServers }));
}

test("mcp paths are isolated to the test temp dir", () => {
  expect(SHARED_MCP).toContain("ccx-test-");
});

test("mcpArgs: no layers -> no flags", () => {
  reset();
  expect(mcpArgs(reg, "work")).toEqual([]);
});

test("mcpArgs: shared only", () => {
  reset();
  writeServers(SHARED_MCP, ["linear"]);
  expect(mcpArgs(reg, "work")).toEqual(["--mcp-config", SHARED_MCP]);
});

test("mcpArgs: shared + profile (shared first, profile overrides)", () => {
  reset();
  writeServers(SHARED_MCP, ["linear"]);
  writeServers(profileMcpPath("work"), ["notion"]);
  expect(mcpArgs(reg, "work")).toEqual(["--mcp-config", SHARED_MCP, profileMcpPath("work")]);
});

test("mcpArgs: strict appends --strict-mcp-config", () => {
  reset();
  writeServers(SHARED_MCP, ["linear"]);
  const strict: Registry = { ...reg, mcp: { strict: true } };
  expect(mcpArgs(strict, "work")).toContain("--strict-mcp-config");
});
