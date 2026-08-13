import { test, expect } from "bun:test";
import { readFileSync } from "fs";
import { join } from "path";
import {
  accountEntry,
  sessionEntry,
  ccxBin,
  SWIFT_SRC,
  INFO_PLIST,
} from "../src/menubar";
import type { Identity } from "../src/identity";
import type { SessionInfo } from "../src/sessions";

const repo = join(import.meta.dir, "..");

test("accountEntry: logged in shows plan + session count and uses `use`", () => {
  const id: Identity = { loggedIn: true, subscriptionType: "pro", email: "me@x.io" };
  const e = accountEntry("personal", id, 2, 0);
  expect(e.label).toBe("● personal — pro · 2 sess");
  expect(e.args).toEqual(["use", "personal"]);
});

test("accountEntry: cooldown is surfaced in the label", () => {
  const id: Identity = { loggedIn: true, subscriptionType: "max" };
  const e = accountEntry("work", id, 0, 5 * 60 * 1000);
  expect(e.label).toBe("● work — max · cooldown 5m · 0 sess");
});

test("accountEntry: logged out routes the click to `login`", () => {
  const e = accountEntry("automation", { loggedIn: false }, 0, 0);
  expect(e.label).toBe("○ automation — logged out");
  expect(e.args).toEqual(["login", "automation"]);
});

test("accountEntry: falls back to authMethod when no subscription", () => {
  const id: Identity = { loggedIn: true, authMethod: "apiKey" };
  expect(accountEntry("bot", id, 1, 0).label).toBe("● bot — apiKey · 1 sess");
});

test("sessionEntry: project + branch + age + owner, click resumes by id", () => {
  const s: SessionInfo = {
    profile: "work",
    sessionId: "abc-123",
    file: "/x/abc-123.jsonl",
    cwd: "/home/me/myrepo",
    gitBranch: "main",
    mtime: new Date(Date.now() - 60_000),
  };
  const e = sessionEntry(s);
  expect(e.label).toContain("myrepo · main");
  expect(e.label).toContain("(work)");
  expect(e.args).toEqual(["resume", "abc-123"]);
});

test("sessionEntry: omits a HEAD/detached branch", () => {
  const s: SessionInfo = {
    profile: "p",
    sessionId: "id",
    file: "/x/id.jsonl",
    cwd: "/tmp/proj",
    gitBranch: "HEAD",
    mtime: new Date(),
  };
  expect(sessionEntry(s).label).not.toContain("HEAD");
});

test("ccxBin falls back to the PATH name outside a compiled binary", () => {
  expect(ccxBin()).toBe("ccx");
});

test("embedded SWIFT_SRC matches the committed source (run embed-menubar.ts on drift)", () => {
  const onDisk = readFileSync(join(repo, "menubar", "CCXBar.swift"), "utf8");
  expect(SWIFT_SRC).toBe(onDisk);
});

test("embedded INFO_PLIST matches the committed plist", () => {
  const onDisk = readFileSync(join(repo, "menubar", "Info.plist"), "utf8");
  expect(INFO_PLIST).toBe(onDisk);
});

test("embedded Swift is a native menu bar app that calls ccx and has the bake slot", () => {
  expect(SWIFT_SRC).toContain("NSStatusBar.system.statusItem");
  expect(SWIFT_SRC).toContain('runCapture(ccxBin(), ["menubar"])');
  expect(SWIFT_SRC).toContain("@@CCX_BIN@@"); // build.sh / install replaces this
});
