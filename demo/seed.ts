#!/usr/bin/env bun
// Seeds an isolated, fully anonymized demo config for the README GIF.
// Usage: bun demo/seed.ts <demo-home>
import { mkdirSync, writeFileSync, utimesSync } from "fs";
import { join } from "path";

const home = process.argv[2];
if (!home) {
  console.error("usage: bun demo/seed.ts <demo-home>");
  process.exit(1);
}
const CFG = join(home, ".config", "ccx");
mkdirSync(join(CFG, "mcp"), { recursive: true });

const names = ["personal", "work", "automation"] as const;
const dir = (n: string) => join(home, n);

// Registry
const profiles: Record<string, unknown> = {};
for (const n of names) profiles[n] = { name: n, dir: dir(n), auth: n === "automation" ? "token" : "oauth" };
writeFileSync(join(CFG, "profiles.json"), JSON.stringify({ profiles, defaultProfile: "personal" }, null, 2) + "\n");

// Layered MCP (shows in `ccx doctor`)
writeFileSync(join(CFG, "mcp", "shared.json"), JSON.stringify({ mcpServers: { linear: {}, github: {} } }, null, 2));
writeFileSync(join(CFG, "mcp", "personal.json"), JSON.stringify({ mcpServers: { notion: {} } }, null, 2));
writeFileSync(join(CFG, "mcp", "work.json"), JSON.stringify({ mcpServers: { notion: {}, sentry: {} } }, null, 2));

// Usage state — a plausible 14-day history per profile.
const dayKey = (ts: number) => new Date(ts).toISOString().slice(0, 10);
const now = Date.now();
const pattern: Record<string, number[]> = {
  work: [2, 5, 3, 6, 4, 7, 2, 0, 3, 8, 5, 4, 6, 9],
  personal: [0, 1, 0, 2, 0, 0, 1, 3, 0, 1, 0, 2, 0, 1],
  automation: [4, 4, 5, 4, 6, 4, 4, 5, 4, 4, 6, 4, 5, 4],
};
const stateProfiles: Record<string, unknown> = {};
for (const n of names) {
  const counts = pattern[n];
  const daily: Record<string, number> = {};
  counts.forEach((v, i) => {
    if (v > 0) daily[dayKey(now - (13 - i) * 86_400_000)] = v;
  });
  const uses = counts.reduce((a, b) => a + b, 0);
  stateProfiles[n] = {
    uses,
    lastUsed: now - (n === "personal" ? 26 : 1) * 3_600_000,
    rlHits: n === "automation" ? 2 : 0,
    lastRateLimited: n === "automation" ? now - 40 * 60_000 : undefined,
    daily,
  };
}
writeFileSync(join(CFG, "state.json"), JSON.stringify({ profiles: stateProfiles }, null, 2) + "\n");

// Sessions — anonymized transcripts with varied ages.
interface S {
  profile: string;
  cwd: string;
  branch: string;
  slug: string;
  prompt: string;
  agoH: number;
}
const sessions: S[] = [
  { profile: "work", cwd: "/home/dev/work/acme-api", branch: "main", slug: "amber-quiet-lynx", prompt: "Refactor the auth middleware", agoH: 0.2 },
  { profile: "work", cwd: "/home/dev/work/acme-web", branch: "feat/checkout", slug: "brisk-golden-otter", prompt: "Fix the failing checkout tests", agoH: 3 },
  { profile: "automation", cwd: "/srv/bots/nightly", branch: "main", slug: "eager-mellow-crane", prompt: "Summarize today's merged PRs", agoH: 1 },
  { profile: "personal", cwd: "/home/dev/side/blog", branch: "main", slug: "calm-purple-finch", prompt: "Draft a post about terminal tooling", agoH: 26 },
  { profile: "personal", cwd: "/home/dev/side/dotfiles", branch: "main", slug: "deep-silver-moth", prompt: "Tidy up my zsh configuration", agoH: 52 },
  { profile: "work", cwd: "/home/dev/work/acme-api", branch: "fix/rate-limit", slug: "fleet-cobalt-vole", prompt: "Investigate 429s from upstream", agoH: 120 },
];
sessions.forEach((s, i) => {
  const pdir = join(dir(s.profile), "projects", `proj-${i}`);
  mkdirSync(pdir, { recursive: true });
  const id = crypto.randomUUID();
  const ts = new Date(now - s.agoH * 3_600_000).toISOString();
  const lines = [
    JSON.stringify({ type: "mode", mode: "normal" }),
    JSON.stringify({
      type: "user",
      message: { role: "user", content: s.prompt },
      cwd: s.cwd,
      gitBranch: s.branch,
      slug: s.slug,
      timestamp: ts,
    }),
  ];
  const file = join(pdir, `${id}.jsonl`);
  writeFileSync(file, lines.join("\n") + "\n");
  const when = new Date(now - s.agoH * 3_600_000);
  utimesSync(file, when, when);
});

console.log(`Seeded demo home at ${home}`);
