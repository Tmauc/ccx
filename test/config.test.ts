import { test, expect } from "bun:test";
import { REGISTRY_PATH, loadRegistry, saveRegistry, getProfile, type Registry } from "../src/config";

// Safety guard: the preload MUST have isolated HOME/XDG_CONFIG_HOME into a temp
// dir. If this fails we refuse to write, so we never clobber a real registry.
test("registry path is isolated to the test temp dir", () => {
  expect(REGISTRY_PATH).toContain("ccx-test-");
});

test("saveRegistry / loadRegistry roundtrip (profiles, rules, pools)", () => {
  if (!REGISTRY_PATH.includes("ccx-test-")) throw new Error("not isolated — refusing to write");
  const reg: Registry = {
    profiles: { work: { name: "work", dir: "/w", auth: "oauth" } },
    defaultProfile: "work",
    rules: [{ pattern: "~/work", profile: "work" }],
    pools: [{ name: "bots", members: ["work"] }],
  };
  saveRegistry(reg);
  const loaded = loadRegistry();
  expect(loaded.profiles.work.dir).toBe("/w");
  expect(loaded.defaultProfile).toBe("work");
  expect(loaded.rules).toEqual([{ pattern: "~/work", profile: "work" }]);
  expect(loaded.pools).toEqual([{ name: "bots", members: ["work"] }]);
});

test("getProfile throws on unknown", () => {
  expect(() => getProfile({ profiles: {} }, "ghost")).toThrow(/Unknown profile/);
});

test("loadRegistry defaults to empty arrays for rules/pools when absent", () => {
  if (!REGISTRY_PATH.includes("ccx-test-")) throw new Error("not isolated — refusing to write");
  saveRegistry({ profiles: {} });
  const loaded = loadRegistry();
  expect(loaded.rules).toEqual([]);
  expect(loaded.pools).toEqual([]);
});
