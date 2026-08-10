// Indexeur de sessions : scanne <dir>/projects/*/*.jsonl pour chaque profil et
// extrait les métadonnées utiles. Insight central : le compte propriétaire d'une
// session EST le profil dont le dossier contient son transcript — le lien est
// intrinsèque, aucune base externe nécessaire.
import { join, basename } from "path";
import { statSync } from "fs";
import type { Profile } from "./config";

export interface SessionInfo {
  profile: string;
  sessionId: string;
  file: string;
  cwd?: string;
  gitBranch?: string;
  slug?: string; // nom lisible de la session (ex. "shimmering-churning-comet")
  firstPrompt?: string;
  mtime: Date;
}

// On ne lit que le début du fichier : la première ligne user (qui porte cwd /
// gitBranch / slug) apparaît quasi toujours dans les premiers Ko.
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
        continue; // ligne tronquée en fin de chunk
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
    // fichier illisible -> on garde juste id + mtime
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
    return []; // dossier absent
  }
  return Promise.all(files.map((f) => parseSession(profile, f)));
}

export async function listSessions(profiles: Profile[]): Promise<SessionInfo[]> {
  const all = (await Promise.all(profiles.map(scanProfile))).flat();
  all.sort((a, b) => b.mtime.getTime() - a.mtime.getTime());
  return all;
}

// Trouve le profil propriétaire d'un sessionId donné (lien intrinsèque).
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
      // dossier absent
    }
  }
  return undefined;
}
