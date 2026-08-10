import { test, expect } from "bun:test";
import { writeFileSync, mkdirSync, existsSync, rmSync } from "fs";
import { dirname, resolve } from "path";
import type { Registry } from "../src/config";
import { appliesTo, scopeLabel } from "../src/scope";
import { pluginArgs } from "../src/plugins";
import { mergeDeep, settingsArgs, effectiveSettings, SHARED_SETTINGS, profileSettingsPath } from "../src/settings";

// ── scope ────────────────────────────────────────────────────────────────────
test("appliesTo: shared markers and explicit lists", () => {
  expect(appliesTo(undefined, "x")).toBe(true);
  expect(appliesTo([], "x")).toBe(true);
  expect(appliesTo(["*"], "x")).toBe(true);
  expect(appliesTo(["a"], "a")).toBe(true);
  expect(appliesTo(["a"], "b")).toBe(false);
});

test("scopeLabel", () => {
  expect(scopeLabel(undefined)).toBe("shared");
  expect(scopeLabel(["a", "b"])).toBe("a, b");
});

// ── plugins ──────────────────────────────────────────────────────────────────
test("pluginArgs: shared + scoped injection", () => {
  const reg: Registry = {
    profiles: {},
    plugins: [{ path: "/a" }, { path: "/b", profiles: ["work"] }],
  };
  expect(pluginArgs(reg, "work")).toEqual(["--plugin-dir", resolve("/a"), "--plugin-dir", resolve("/b")]);
  expect(pluginArgs(reg, "personal")).toEqual(["--plugin-dir", resolve("/a")]);
});

// ── settings ─────────────────────────────────────────────────────────────────
test("mergeDeep merges nested objects, b wins on scalars/arrays", () => {
  expect(mergeDeep({ a: 1, b: { x: 1, y: 2 } }, { b: { y: 3, z: 4 }, c: 5 })).toEqual({
    a: 1,
    b: { x: 1, y: 3, z: 4 },
    c: 5,
  });
});

test("settings paths isolated to temp dir", () => {
  expect(SHARED_SETTINGS).toContain("ccx-test-");
});

test("settingsArgs: merged shared + profile as --settings JSON", () => {
  const reg: Registry = { profiles: {} };
  for (const p of [SHARED_SETTINGS, profileSettingsPath("work")]) if (existsSync(p)) rmSync(p);
  mkdirSync(dirname(SHARED_SETTINGS), { recursive: true });
  writeFileSync(SHARED_SETTINGS, JSON.stringify({ theme: "dark", model: "shared" }));
  writeFileSync(profileSettingsPath("work"), JSON.stringify({ model: "work" }));

  expect(effectiveSettings("work")).toEqual({ theme: "dark", model: "work" });
  const args = settingsArgs(reg, "work");
  expect(args[0]).toBe("--settings");
  expect(JSON.parse(args[1])).toEqual({ theme: "dark", model: "work" });
});

test("settingsArgs: no layers -> no flag", () => {
  const reg: Registry = { profiles: {} };
  for (const p of [SHARED_SETTINGS, profileSettingsPath("nobody")]) if (existsSync(p)) rmSync(p);
  expect(settingsArgs(reg, "nobody")).toEqual([]);
});
