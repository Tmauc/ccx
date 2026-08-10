// Session indexer: scans <dir>/projects/*/*.jsonl for each profile and extracts
// the useful metadata. Core insight: the account that owns a session IS the
// profile whose directory contains its transcript — the link is intrinsic, no
// external database needed.
import { join, basename } from "path";
import { statSync } from "fs";
import type { Profile } from "./config";

export interface SessionInfo {
  profile: string;
  sessionId: string;
  file: string;
  cwd?: string;
  gitBranch?: string;
  slug?: string; // human-readable session name (e.g. "shimmering-churning-comet")
  firstPrompt?: string;
  mtime: Date;
}

// We only read the head of the file: the first user line (which carries cwd /
// gitBranch / slug) almost always appears within the first few KB.
const HEAD_BYTES = 64 * 1024;

async function parseSession(profile: Profile, file: string): Promise<SessionInfo> {
  const sessionId = basename(file, ".jsonl");
  const info: SessionInfo = {
    profile: profile.name,
    sessionId,
    file,
    mtime: statSync(file).mtime,
  };
  try {
    const head = await Bun.file(file).slice(0, HEAD_BYTES).text();
    let seen = 0;
    for (const line of head.split("\n")) {
      if (!line.trim()) continue;
      if (seen++ > 400) break;
      let obj: any;
      try {
        obj = JSON.parse(line);
      } catch {
        continue; // line truncated at the end of the chunk
      }
      if (obj.cwd && !info.cwd) info.cwd = obj.cwd;
      if (obj.gitBranch && !info.gitBranch) info.gitBranch = obj.gitBranch;
      if (obj.slug && !info.slug) info.slug = obj.slug;
      if (
        !info.firstPrompt &&
        obj.type === "user" &&
        typeof obj?.message?.content === "string"
      ) {
        info.firstPrompt = obj.message.content;
      }
      if (info.cwd && info.slug && info.firstPrompt) break;
    }
  } catch {
    // unreadable file -> keep just id + mtime
  }
  return info;
}

async function scanProfile(profile: Profile): Promise<SessionInfo[]> {
  const glob = new Bun.Glob("projects/*/*.jsonl");
  const files: string[] = [];
  try {
    for await (const rel of glob.scan({ cwd: profile.dir, onlyFiles: true })) {
      files.push(join(profile.dir, rel));
    }
  } catch {
    return []; // directory absent
  }
  return Promise.all(files.map((f) => parseSession(profile, f)));
}

export async function listSessions(profiles: Profile[]): Promise<SessionInfo[]> {
  const all = (await Promise.all(profiles.map(scanProfile))).flat();
  all.sort((a, b) => b.mtime.getTime() - a.mtime.getTime());
  return all;
}

// Find the profile that owns a given sessionId (intrinsic link).
export async function findOwner(
  profiles: Profile[],
  sessionId: string
): Promise<Profile | undefined> {
  for (const p of profiles) {
    const glob = new Bun.Glob(`projects/*/${sessionId}.jsonl`);
    try {
      for await (const _ of glob.scan({ cwd: p.dir, onlyFiles: true })) {
        return p;
      }
    } catch {
      // directory absent
    }
  }
  return undefined;
}
