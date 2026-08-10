import { test, expect } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import type { Profile } from "../src/config";
import { listSessions, findOwner } from "../src/sessions";

function profileWithSession(sessionId: string): Profile {
  const dir = mkdtempSync(join(tmpdir(), "ccx-sess-"));
  const projDir = join(dir, "projects", "some-project");
  mkdirSync(projDir, { recursive: true });
  const lines = [
    JSON.stringify({ type: "mode", mode: "normal" }),
    JSON.stringify({
      type: "user",
      message: { role: "user", content: "Do the thing please" },
      cwd: "/tmp/proj",
      gitBranch: "main",
      slug: "nice-slug",
      timestamp: "2026-01-01T00:00:00.000Z",
    }),
  ];
  writeFileSync(join(projDir, `${sessionId}.jsonl`), lines.join("\n") + "\n");
  return { name: "p", dir, auth: "oauth" };
}

test("listSessions parses metadata from transcript head", async () => {
  const p = profileWithSession("abc123");
  const sessions = await listSessions([p]);
  expect(sessions).toHaveLength(1);
  const s = sessions[0];
  expect(s.sessionId).toBe("abc123");
  expect(s.cwd).toBe("/tmp/proj");
  expect(s.gitBranch).toBe("main");
  expect(s.slug).toBe("nice-slug");
  expect(s.firstPrompt).toBe("Do the thing please");
  expect(s.profile).toBe("p");
});

test("findOwner locates the profile that holds a sessionId", async () => {
  const p = profileWithSession("owned-999");
  const owner = await findOwner([p], "owned-999");
  expect(owner?.dir).toBe(p.dir);
  expect(await findOwner([p], "missing")).toBeUndefined();
});

test("listSessions on an empty/absent profile dir -> no sessions", async () => {
  const empty: Profile = { name: "e", dir: join(tmpdir(), "ccx-nope-does-not-exist"), auth: "oauth" };
  expect(await listSessions([empty])).toEqual([]);
});
