import { test, expect } from "bun:test";
import { stripAnsi, truncate, relTime, table } from "../src/ui";

test("stripAnsi removes escape codes", () => {
  expect(stripAnsi("\x1b[31mred\x1b[0m")).toBe("red");
  expect(stripAnsi("plain")).toBe("plain");
});

test("truncate collapses whitespace and adds ellipsis", () => {
  expect(truncate("short", 20)).toBe("short");
  expect(truncate("a  b\n c", 20)).toBe("a b c");
  expect(truncate("abcdefghij", 5)).toBe("abcd…");
});

test("relTime buckets", () => {
  expect(relTime(new Date(Date.now() - 5_000))).toBe("5s");
  expect(relTime(new Date(Date.now() - 5 * 60_000))).toBe("5m");
  expect(relTime(new Date(Date.now() - 3 * 3_600_000))).toBe("3h");
  expect(relTime(new Date(Date.now() - 4 * 86_400_000))).toBe("4d");
});

test("table aligns columns and includes headers", () => {
  const out = stripAnsi(table(["A", "B"], [["1", "22"], ["333", "4"]]));
  const lines = out.split("\n");
  expect(lines[0]).toContain("A");
  expect(lines[0]).toContain("B");
  // column A is width 3 ("333"), so the header "A" is padded to 3 before the gap
  expect(lines[1].startsWith("1  ")).toBe(true);
  expect(lines).toHaveLength(3);
});
