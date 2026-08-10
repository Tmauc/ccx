import { test, expect } from "bun:test";
import {
  type State,
  recordUse,
  recordRateLimit,
  inCooldown,
  cooldownRemaining,
} from "../src/state";

function fresh(): State {
  return { profiles: {} };
}

test("recordUse increments uses and sets lastUsed", () => {
  const s = fresh();
  recordUse(s, "a");
  recordUse(s, "a");
  expect(s.profiles.a.uses).toBe(2);
  expect(typeof s.profiles.a.lastUsed).toBe("number");
});

test("recordRateLimit increments rlHits and sets lastRateLimited", () => {
  const s = fresh();
  recordRateLimit(s, "a");
  expect(s.profiles.a.rlHits).toBe(1);
  expect(typeof s.profiles.a.lastRateLimited).toBe("number");
});

test("inCooldown: never rate-limited -> false", () => {
  expect(inCooldown(fresh(), "a")).toBe(false);
});

test("inCooldown: within window -> true, past window -> false", () => {
  const s: State = { profiles: { a: { lastRateLimited: Date.now() - 100 } } };
  expect(inCooldown(s, "a", 1000)).toBe(true);
  expect(inCooldown(s, "a", 50)).toBe(false);
});

test("cooldownRemaining", () => {
  expect(cooldownRemaining(fresh(), "a")).toBe(0);
  const s: State = { profiles: { a: { lastRateLimited: Date.now() } } };
  expect(cooldownRemaining(s, "a", 1000)).toBeGreaterThan(0);
});
