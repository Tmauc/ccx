import { test, expect } from "bun:test";
import { splitKeys, fit } from "../src/tui";

test("splitKeys: plain characters", () => {
  expect(splitKeys("abc")).toEqual(["a", "b", "c"]);
});

test("splitKeys: arrow escape sequences stay whole", () => {
  expect(splitKeys("\x1b[A")).toEqual(["\x1b[A"]);
  expect(splitKeys("\x1b[B\x1b[D")).toEqual(["\x1b[B", "\x1b[D"]);
});

test("splitKeys: mixed keys and sequences", () => {
  expect(splitKeys("\x1b[Aj\x1b[Bk")).toEqual(["\x1b[A", "j", "\x1b[B", "k"]);
});

test("splitKeys: lone ESC and control chars", () => {
  expect(splitKeys("\x1b")).toEqual(["\x1b"]);
  expect(splitKeys("\x03")).toEqual(["\x03"]);
  expect(splitKeys("\r")).toEqual(["\r"]);
});

test("fit: pads short, truncates long with ellipsis", () => {
  expect(fit("hi", 5)).toBe("hi   ");
  expect(fit("hello", 5)).toBe("hello");
  expect(fit("hello world", 5)).toBe("hell…");
});
