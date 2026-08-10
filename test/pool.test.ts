import { test, expect } from "bun:test";
import type { Registry } from "../src/config";
import type { State } from "../src/state";
import { getPool, memberOrder } from "../src/pool";

test("getPool finds by name", () => {
  const reg: Registry = { profiles: {}, pools: [{ name: "bots", members: ["a", "b"] }] };
  expect(getPool(reg, "bots")?.members).toEqual(["a", "b"]);
  expect(getPool(reg, "nope")).toBeUndefined();
});

test("memberOrder: all unused keeps input order", () => {
  const s: State = { profiles: {} };
  expect(memberOrder(["a", "b", "c"], s)).toEqual(["a", "b", "c"]);
});

test("memberOrder: least-recently-used first", () => {
  const s: State = { profiles: { a: { lastUsed: Date.now() }, c: { lastUsed: Date.now() - 1000 } } };
  // b never used -> 0, c used 1s ago, a used now
  expect(memberOrder(["a", "b", "c"], s)).toEqual(["b", "c", "a"]);
});

test("memberOrder: cooled-down members go last", () => {
  const s: State = { profiles: { a: { lastRateLimited: Date.now() } } };
  const order = memberOrder(["a", "b", "c"], s);
  expect(order[order.length - 1]).toBe("a");
  expect(order.slice(0, 2).sort()).toEqual(["b", "c"]);
});

test("memberOrder: all cooled -> least-recently rate-limited first", () => {
  const now = Date.now();
  const s: State = {
    profiles: {
      a: { lastRateLimited: now },
      b: { lastRateLimited: now - 5000 },
    },
  };
  expect(memberOrder(["a", "b"], s)).toEqual(["b", "a"]);
});
