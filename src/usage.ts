// `ccx usage` — a usage dashboard from state.json: per-profile launch counts,
// recent activity, rate-limit hits, cooldown, and a daily sparkline.
import { type Registry, listProfiles } from "./config";
import { loadState, cooldownRemaining, dayKey, type State } from "./state";
import { c, table, relTime } from "./ui";

export interface UsageRow {
  name: string;
  uses: number;
  today: number;
  last7: number;
  lastUsed?: number;
  rlHits: number;
  cooldownMs: number;
  spark: number[]; // per-day counts, oldest → newest
}

export function usageRows(reg: Registry, state: State, days = 14): UsageRow[] {
  const now = Date.now();
  const keys: string[] = [];
  for (let i = days - 1; i >= 0; i--) keys.push(dayKey(now - i * 86_400_000));
  const today = dayKey(now);
  return listProfiles(reg).map((p) => {
    const e = state.profiles[p.name] ?? {};
    const daily = e.daily ?? {};
    const spark = keys.map((k) => daily[k] ?? 0);
    const last7 = keys.slice(-7).reduce((s, k) => s + (daily[k] ?? 0), 0);
    return {
      name: p.name,
      uses: e.uses ?? 0,
      today: daily[today] ?? 0,
      last7,
      lastUsed: e.lastUsed,
      rlHits: e.rlHits ?? 0,
      cooldownMs: cooldownRemaining(state, p.name),
      spark,
    };
  });
}

const BLOCKS = "▁▂▃▄▅▆▇█";

export function sparkline(counts: number[], max: number): string {
  if (max <= 0) return "·".repeat(counts.length);
  return counts
    .map((v) => (v <= 0 ? "·" : BLOCKS[Math.min(7, Math.max(0, Math.round((v / max) * 7)))]))
    .join("");
}

export function cmdUsage(reg: Registry): void {
  const rows = usageRows(reg, loadState(), 14);
  if (!rows.length) return void console.log(`No profiles. Run ${c.cyan("ccx init")}.`);
  const max = Math.max(1, ...rows.flatMap((r) => r.spark));

  const tableRows = rows.map((r) => [
    c.cyan(r.name),
    String(r.uses),
    String(r.today),
    String(r.last7),
    r.lastUsed ? relTime(new Date(r.lastUsed)) : c.dim("never"),
    r.rlHits ? c.yellow(String(r.rlHits)) : "0",
    r.cooldownMs > 0 ? c.yellow(`${Math.ceil(r.cooldownMs / 60000)}m`) : c.dim("—"),
    c.orange(sparkline(r.spark, max)),
  ]);
  console.log(table(["Account", "Uses", "Today", "7d", "Last", "RL", "Cooldown", "14d"], tableRows));
  console.log(c.dim("\nCounts are ccx launches (use/resume/run). RL = rate-limit hits."));
}
