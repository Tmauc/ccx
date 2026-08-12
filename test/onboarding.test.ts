import { test, expect } from "bun:test";
import { mkdtempSync, writeFileSync, readFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import type { Profile } from "../src/config";
import { ensureOnboarded } from "../src/onboarding";

function prof(): Profile {
  return { name: "p", dir: mkdtempSync(join(tmpdir(), "ccx-onb-")), auth: "oauth" };
}
const cj = (p: Profile) => join(p.dir, ".claude.json");

test("creates .claude.json marked as onboarded", () => {
  const p = prof();
  ensureOnboarded(p);
  const d = JSON.parse(readFileSync(cj(p), "utf8"));
  expect(d.hasCompletedOnboarding).toBe(true);
  expect(typeof d.lastOnboardingVersion).toBe("string");
});

test("preserves existing keys", () => {
  const p = prof();
  writeFileSync(cj(p), JSON.stringify({ oauthAccount: { x: 1 }, userID: "abc" }));
  ensureOnboarded(p);
  const d = JSON.parse(readFileSync(cj(p), "utf8"));
  expect(d.hasCompletedOnboarding).toBe(true);
  expect(d.userID).toBe("abc");
  expect(d.oauthAccount).toEqual({ x: 1 });
});

test("idempotent when already onboarded (leaves version untouched)", () => {
  const p = prof();
  writeFileSync(cj(p), JSON.stringify({ hasCompletedOnboarding: true, lastOnboardingVersion: "9.9.9", keep: 1 }));
  ensureOnboarded(p);
  const d = JSON.parse(readFileSync(cj(p), "utf8"));
  expect(d.lastOnboardingVersion).toBe("9.9.9");
  expect(d.keep).toBe(1);
});

test("does not clobber an unparseable file", () => {
  const p = prof();
  writeFileSync(cj(p), "{ not json");
  ensureOnboarded(p);
  expect(readFileSync(cj(p), "utf8")).toBe("{ not json");
});
