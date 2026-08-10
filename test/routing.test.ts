import { test, expect } from "bun:test";
import { homedir } from "os";
import { join } from "path";
import type { Registry } from "../src/config";
import { ruleMatches, resolveAccount } from "../src/routing";

const H = homedir();

function reg(): Registry {
  return {
    profiles: {
      work: { name: "work", dir: "/w", auth: "oauth" },
      personal: { name: "personal", dir: "/p", auth: "oauth" },
    },
    defaultProfile: "personal",
    rules: [{ pattern: "~/work/acme", profile: "work" }],
  };
}

test("ruleMatches: exact, subdir, non-match", () => {
  expect(ruleMatches("~/work/acme", join(H, "work/acme"))).toBe(true);
  expect(ruleMatches("~/work/acme", join(H, "work/acme/src/x"))).toBe(true);
  expect(ruleMatches("~/work/acme", join(H, "personal"))).toBe(false);
});

test("ruleMatches: glob patterns", () => {
  expect(ruleMatches("~/work/**", join(H, "work/x/y"))).toBe(true);
  expect(ruleMatches("/abs/*/pkg", "/abs/one/pkg")).toBe(true);
  expect(ruleMatches("/abs/*/pkg", "/abs/one/two/pkg")).toBe(false);
});

test("resolveAccount: rule match wins", () => {
  const r = resolveAccount(reg(), join(H, "work/acme/deep"));
  expect(r.profile?.name).toBe("work");
  expect(r.reason).toContain("rule");
});

test("resolveAccount: falls back to default", () => {
  const r = resolveAccount(reg(), "/somewhere/else");
  expect(r.profile?.name).toBe("personal");
  expect(r.reason).toBe("default account");
});

test("resolveAccount: first matching rule wins", () => {
  const r = reg();
  r.rules = [
    { pattern: "~/work", profile: "work" },
    { pattern: "~/work/acme", profile: "personal" },
  ];
  expect(resolveAccount(r, join(H, "work/acme")).profile?.name).toBe("work");
});

test("resolveAccount: skips rule pointing to unknown profile", () => {
  const r = reg();
  r.rules = [{ pattern: "~/work/acme", profile: "ghost" }];
  expect(resolveAccount(r, join(H, "work/acme")).profile?.name).toBe("personal");
});

test("resolveAccount: no profiles at all", () => {
  const r = resolveAccount({ profiles: {} }, "/x");
  expect(r.profile).toBeUndefined();
  expect(r.reason).toBe("no account");
});
