// Phase 3 — path-based routing: "this repo -> this default account".
// Resolves, for a given directory, which account applies: first matching rule
// wins, otherwise the registry's default account.
import { homedir } from "os";
import { join } from "path";
import type { Registry, Profile, Rule } from "./config";

function expand(p: string): string {
  if (p === "~") return homedir();
  if (p.startsWith("~/")) return join(homedir(), p.slice(2));
  return p;
}

// A pattern matches the directory if it equals it, glob-matches it, or covers
// its subdirectories.
export function ruleMatches(pattern: string, cwd: string): boolean {
  const pat = expand(pattern);
  if (cwd === pat) return true;
  if (new Bun.Glob(pat).match(cwd)) return true;
  const sub = pat.endsWith("/") ? pat + "**" : pat + "/**";
  return new Bun.Glob(sub).match(cwd);
}

export interface Resolution {
  profile?: Profile;
  rule?: Rule;
  index?: number; // 1-based position of the matched rule
  reason: string;
}

export function resolveAccount(reg: Registry, cwd: string): Resolution {
  const rules = reg.rules ?? [];
  for (let i = 0; i < rules.length; i++) {
    const r = rules[i];
    if (reg.profiles[r.profile] && ruleMatches(r.pattern, cwd)) {
      return { profile: reg.profiles[r.profile], rule: r, index: i + 1, reason: `rule "${r.pattern}"` };
    }
  }
  const def = reg.defaultProfile ?? Object.keys(reg.profiles)[0];
  const profile = def ? reg.profiles[def] : undefined;
  return { profile, reason: profile ? "default account" : "no account" };
}
