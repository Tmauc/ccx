import { test, expect } from "bun:test";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import type { Profile } from "../src/config";
import { loadProfileEnv, buildChildEnv, claudeBin } from "../src/env";

function tmpProfile(): Profile {
  const dir = mkdtempSync(join(tmpdir(), "ccx-prof-"));
  return { name: "p", dir, auth: "token" };
}

test("loadProfileEnv parses KEY=VALUE, comments, quotes", () => {
  const p = tmpProfile();
  writeFileSync(
    join(p.dir, ".ccx-env"),
    ["# comment", "", "ANTHROPIC_API_KEY=sk-123", `FOO="bar baz"`, "EMPTYLINE_IGNORED"].join("\n")
  );
  const env = loadProfileEnv(p);
  expect(env.ANTHROPIC_API_KEY).toBe("sk-123");
  expect(env.FOO).toBe("bar baz");
  expect("EMPTYLINE_IGNORED" in env).toBe(false); // no '=' -> ignored
});

test("loadProfileEnv: missing file -> empty", () => {
  expect(loadProfileEnv(tmpProfile())).toEqual({});
});

test("buildChildEnv strips ambient auth and sets CLAUDE_CONFIG_DIR", () => {
  process.env.ANTHROPIC_API_KEY = "ambient-secret";
  const p = tmpProfile();
  const env = buildChildEnv(p);
  expect(env.CLAUDE_CONFIG_DIR).toBe(p.dir);
  expect(env.ANTHROPIC_API_KEY).toBeUndefined();
  delete process.env.ANTHROPIC_API_KEY;
});

test("buildChildEnv: profile .ccx-env overrides (provides its own key)", () => {
  const p = tmpProfile();
  writeFileSync(join(p.dir, ".ccx-env"), "ANTHROPIC_API_KEY=from-file\n");
  const env = buildChildEnv(p);
  expect(env.ANTHROPIC_API_KEY).toBe("from-file");
});

test("claudeBin: default and override", () => {
  delete process.env.CCX_CLAUDE_BIN;
  expect(claudeBin()).toBe("claude");
  process.env.CCX_CLAUDE_BIN = "/tmp/fake";
  expect(claudeBin()).toBe("/tmp/fake");
  delete process.env.CCX_CLAUDE_BIN;
});
