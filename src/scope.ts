// Shared helpers for "which profiles does this apply to" and path expansion,
// used by layered skills / plugins.
import { homedir } from "os";
import { resolve } from "path";

export function expandPath(p: string): string {
  if (p === "~") return homedir();
  if (p.startsWith("~/")) return resolve(homedir(), p.slice(2));
  return resolve(p);
}

// undefined / [] / ["*"] means "all profiles" (shared).
export function appliesTo(profiles: string[] | undefined, name: string): boolean {
  return !profiles || profiles.length === 0 || profiles.includes("*") || profiles.includes(name);
}

export function scopeLabel(profiles: string[] | undefined): string {
  return !profiles || profiles.length === 0 || profiles.includes("*") ? "shared" : profiles.join(", ");
}
