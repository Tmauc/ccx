// `ccx doctor` — diagnose the whole setup: environment, registry sanity, and per
// profile the effective identity / MCP / skills / plugins / settings.
import { existsSync, lstatSync, readlinkSync } from "fs";
import { join } from "path";
import { type Registry, listProfiles } from "./config";
import { getIdentity } from "./identity";
import { mcpServerNames } from "./mcp";
import { effectiveSettings } from "./settings";
import { expandPath, appliesTo } from "./scope";
import { c } from "./ui";

const ok = (s: string) => c.green("✓ ") + s;
const warn = (s: string) => c.yellow("⚠ ") + s;
const bad = (s: string) => c.red("✗ ") + s;

export async function cmdDoctor(reg: Registry): Promise<void> {
  const profiles = listProfiles(reg);
  console.log(c.bold("ccx doctor") + "\n");

  console.log(c.bold("Environment"));
  for (const bin of ["claude", "tmux", "git"]) {
    console.log("  " + (Bun.which(bin) ? ok(bin) : warn(`${bin} not found`)));
  }
  console.log(
    "  " + (reg.defaultProfile ? ok(`default profile: ${reg.defaultProfile}`) : warn("no default profile"))
  );
  console.log("  " + ok(`strict MCP: ${reg.mcp?.strict ? "on" : "off"}`));
  for (const r of reg.rules ?? []) {
    if (!reg.profiles[r.profile]) console.log("  " + bad(`rule "${r.pattern}" → unknown profile "${r.profile}"`));
  }
  for (const p of reg.pools ?? []) {
    for (const m of p.members) {
      if (!reg.profiles[m]) console.log("  " + bad(`pool "${p.name}" → unknown member "${m}"`));
    }
  }
  console.log();

  if (!profiles.length) return void console.log(warn("no profiles — run `ccx init`"));

  const ids = await Promise.all(profiles.map(getIdentity));
  profiles.forEach((p, i) => {
    const id = ids[i];
    console.log(c.bold(p.name) + c.dim(`  ${p.dir}`));
    console.log(
      "  " +
        (id.loggedIn
          ? ok(`logged in: ${id.email ?? "—"} (${id.subscriptionType ?? id.authMethod ?? "—"})`)
          : warn("logged out"))
    );

    const mcp = mcpServerNames(p.name);
    console.log("  " + (mcp.length ? ok(`MCP: ${mcp.join(", ")}`) : c.dim("MCP: none")));

    const skillReports: string[] = [];
    for (const s of reg.skills ?? []) {
      if (!appliesTo(s.profiles, p.name)) continue;
      const link = join(p.dir, "skills", s.name);
      try {
        if (!existsSync(link)) skillReports.push(warn(`${s.name} (not synced)`));
        else if (lstatSync(link).isSymbolicLink() && !existsSync(readlinkSync(link)))
          skillReports.push(bad(`${s.name} (broken link)`));
        else skillReports.push(ok(s.name));
      } catch {
        skillReports.push(bad(`${s.name} (error)`));
      }
    }
    console.log("  " + (skillReports.length ? `skills: ${skillReports.join("  ")}` : c.dim("skills: none")));

    const plugReports: string[] = [];
    for (const pl of reg.plugins ?? []) {
      if (!appliesTo(pl.profiles, p.name)) continue;
      plugReports.push(existsSync(expandPath(pl.path)) ? ok(pl.path) : bad(`${pl.path} (missing)`));
    }
    console.log("  " + (plugReports.length ? `plugins: ${plugReports.join("  ")}` : c.dim("plugins: none")));

    const sk = Object.keys(effectiveSettings(p.name));
    console.log("  " + (sk.length ? ok(`settings: ${sk.join(", ")}`) : c.dim("settings: none")));
    console.log();
  });
}
