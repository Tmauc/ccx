// Composes every launch-time injection for a profile: MCP + plugins + settings.
// Skills are materialized on disk (symlinks), so they are not injected here.
import type { Registry } from "./config";
import { mcpArgs } from "./mcp";
import { pluginArgs } from "./plugins";
import { settingsArgs } from "./settings";

export function launchArgs(reg: Registry, name: string): string[] {
  return [...mcpArgs(reg, name), ...pluginArgs(reg, name), ...settingsArgs(reg, name)];
}
