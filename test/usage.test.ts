import { test, expect } from "bun:test";
import type { Registry } from "../src/config";
import { type State, dayKey } from "../src/state";
import { usageRows, sparkline } from "../src/usage";

test("sparkline: empty/zero max -> dots", () => {
  expect(sparkline([0, 0, 0], 0)).toBe("···");
  expect(sparkline([], 0)).toBe("");
});

test("sparkline: scales to blocks", () => {
  const s = sparkline([0, 1, 10], 10);
  expect(s[0]).toBe("·"); // zero
  expect(s[2]).toBe("█"); // max
  expect("▁▂▃▄▅▆▇█".includes(s[1])).toBe(true);
});

test("usageRows: aggregates today / 7d / spark", () => {
  const now = Date.now();
  const today = dayKey(now);
  const yesterday = dayKey(now - 86_400_000);
  const reg: Registry = {
    profiles: { a: { name: "a", dir: "/a", auth: "oauth" }, b: { name: "b", dir: "/b", auth: "oauth" } },
  };
  const state: State = {
    profiles: { a: { uses: 5, rlHits: 1, lastUsed: now, daily: { [today]: 2, [yesterday]: 1 } } },
  };
  const rows = usageRows(reg, state, 14);
  const a = rows.find((r) => r.name === "a")!;
  const b = rows.find((r) => r.name === "b")!;
  expect(a.uses).toBe(5);
  expect(a.today).toBe(2);
  expect(a.last7).toBe(3);
  expect(a.spark).toHaveLength(14);
  expect(a.spark[13]).toBe(2); // today is the newest cell
  expect(b.uses).toBe(0); // no state -> zeros
  expect(b.spark.every((v) => v === 0)).toBe(true);
});
