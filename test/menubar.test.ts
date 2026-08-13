import { test, expect } from "bun:test";
import { readFileSync } from "fs";
import { join } from "path";
import { item, renderMenubar, ccxBin, WRAPPER, type MenubarData } from "../src/menubar";
import type { Profile } from "../src/config";

const prof = (name: string): Profile => ({ name, dir: `/tmp/${name}`, auth: "oauth" });

function baseData(over: Partial<MenubarData> = {}): MenubarData {
  return {
    ccx: "/opt/homebrew/bin/ccx",
    accounts: [
      { profile: prof("personal"), id: { loggedIn: true, email: "me@example.com", subscriptionType: "pro" }, sessions: 2, cooldownMs: 0 },
      { profile: prof("work"), id: { loggedIn: false }, sessions: 0, cooldownMs: 0 },
    ],
    sessions: [
      { profile: "personal", sessionId: "abc-123", file: "/x/abc-123.jsonl", cwd: "/home/me/myrepo", gitBranch: "main", mtime: new Date(Date.now() - 60_000) },
    ],
    usage: [
      { name: "personal", uses: 5, today: 3, last7: 12, rlHits: 0, cooldownMs: 0, spark: [] },
      { name: "work", uses: 0, today: 0, last7: 0, rlHits: 1, cooldownMs: 0, spark: [] },
    ],
    ...over,
  };
}

test("item builds a plain title with no params", () => {
  expect(item("Refresh")).toBe("Refresh");
});

test("item quotes values containing spaces and escapes pipes in the title", () => {
  const line = item("a | b", { bash: "/path with space", refresh: true });
  expect(line).toBe(`a ¦ b | bash="/path with space" refresh=true`);
});

test("item nests submenu entries with -- per depth", () => {
  expect(item("child", {}, 1)).toBe("--child");
  expect(item("grand", {}, 2)).toBe("----grand");
});

test("renderMenubar title shows the logged-in count", () => {
  const out = renderMenubar(baseData());
  const title = out.split("\n")[0];
  expect(title).toContain("1"); // one of two accounts logged in
  expect(title).toContain("sfimage=person.2.fill");
});

test("renderMenubar title turns red when nobody is logged in", () => {
  const d = baseData();
  d.accounts.forEach((a) => (a.id = { loggedIn: false }));
  const title = renderMenubar(d).split("\n")[0];
  expect(title).toContain("color=#d05050");
});

test("logged-in account launches `ccx open use <name>`", () => {
  const out = renderMenubar(baseData());
  expect(out).toContain("● personal · pro · 2 sess");
  expect(out).toContain("param0=open param1=use param2=personal");
  expect(out).toContain("terminal=false refresh=true");
});

test("logged-out account offers a Sign in action", () => {
  const out = renderMenubar(baseData());
  expect(out).toContain("○ work · logged out");
  expect(out).toContain("param0=open param1=login param2=work");
});

test("cooldown is surfaced and colored orange", () => {
  const d = baseData();
  d.accounts[0].cooldownMs = 5 * 60 * 1000;
  const out = renderMenubar(d);
  expect(out).toContain("cooldown 5m");
  expect(out).toMatch(/● personal[^\n]*color=orange/);
});

test("recent sessions link to `ccx open resume <id>`", () => {
  const out = renderMenubar(baseData());
  expect(out).toContain("myrepo · main");
  expect(out).toContain("param0=open param1=resume param2=abc-123");
});

test("empty session list shows a disabled placeholder", () => {
  const out = renderMenubar(baseData({ sessions: [] }));
  expect(out).toContain("no sessions yet");
  expect(out).toContain("disabled=true");
});

test("usage header sums today and 7d across accounts", () => {
  const out = renderMenubar(baseData());
  expect(out).toContain("Usage · today 3 · 7d 12");
});

test("global actions include ui and refresh", () => {
  const out = renderMenubar(baseData());
  expect(out).toContain("Open ccx ui");
  expect(out).toContain("param0=open param1=ui");
  expect(out.trimEnd().endsWith("Refresh | refresh=true")).toBe(true);
});

test("ccxBin falls back to the PATH name outside a compiled binary", () => {
  // In tests process.execPath is bun, not ccx.
  expect(ccxBin()).toBe("ccx");
});

test("embedded WRAPPER matches the committed plugin file (no drift)", () => {
  const onDisk = readFileSync(join(import.meta.dir, "..", "menubar", "ccx.30s.sh"), "utf8");
  expect(WRAPPER).toBe(onDisk);
});

test("WRAPPER is a runnable SwiftBar plugin that calls `ccx menubar`", () => {
  expect(WRAPPER.startsWith("#!/usr/bin/env bash")).toBe(true);
  expect(WRAPPER).toContain("exec ccx menubar");
});
