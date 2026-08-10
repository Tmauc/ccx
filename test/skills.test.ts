import { test, expect } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, lstatSync, readlinkSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import type { Registry, SkillEntry } from "../src/config";
import { syncSkills } from "../src/skills";

function tmp(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}
function makeSource(name: string): string {
  const d = tmp("ccx-skill-src-");
  writeFileSync(join(d, "SKILL.md"), `# ${name}`);
  return d;
}
function reg(profiles: string[], skills: SkillEntry[]): Registry {
  const p: Registry["profiles"] = {};
  for (const name of profiles) p[name] = { name, dir: tmp("ccx-prof-"), auth: "oauth" };
  return { profiles: p, skills };
}

test("shared skill is symlinked into all profiles", () => {
  const src = makeSource("foo");
  const r = reg(["personal", "work"], [{ name: "foo", source: src }]);
  syncSkills(r);
  for (const pn of ["personal", "work"]) {
    const link = join(r.profiles[pn].dir, "skills", "foo");
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    expect(readlinkSync(link)).toBe(src);
  }
});

test("scoped skill only lands in its profile", () => {
  const src = makeSource("bar");
  const r = reg(["personal", "work"], [{ name: "bar", source: src, profiles: ["personal"] }]);
  syncSkills(r);
  expect(existsSync(join(r.profiles.personal.dir, "skills", "bar"))).toBe(true);
  expect(existsSync(join(r.profiles.work.dir, "skills", "bar"))).toBe(false);
});

test("removing scope cleans up the managed symlink", () => {
  const src = makeSource("baz");
  const r = reg(["personal"], [{ name: "baz", source: src }]);
  syncSkills(r);
  const link = join(r.profiles.personal.dir, "skills", "baz");
  expect(existsSync(link)).toBe(true);
  r.skills = [];
  syncSkills(r);
  expect(existsSync(link)).toBe(false);
});

test("does not clobber a real skill directory", () => {
  const src = makeSource("keep");
  const r = reg(["personal"], [{ name: "keep", source: src }]);
  const skillsDir = join(r.profiles.personal.dir, "skills");
  mkdirSync(join(skillsDir, "keep"), { recursive: true });
  writeFileSync(join(skillsDir, "keep", "SKILL.md"), "real");
  const rep = syncSkills(r);
  expect(lstatSync(join(skillsDir, "keep")).isSymbolicLink()).toBe(false);
  expect(rep[0].skipped.some((s) => s.includes("keep"))).toBe(true);
});

test("missing source is skipped, no symlink", () => {
  const r = reg(["personal"], [{ name: "ghost", source: "/no/such/path" }]);
  const rep = syncSkills(r);
  expect(rep[0].skipped.some((s) => s.includes("ghost"))).toBe(true);
  expect(existsSync(join(r.profiles.personal.dir, "skills", "ghost"))).toBe(false);
});
