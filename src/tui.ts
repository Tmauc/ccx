// Phase 4 — native interactive TUI (zero dependencies).
// A full-screen picker with two views (Accounts / Sessions), keyboard navigation,
// live search, and Enter to launch/resume. Deliberately NOT Ink: keeps the
// single-file compiled binary working across every release target.
import { type Registry, type Profile, getProfile, listProfiles } from "./config";
import { buildChildEnv, claudeBin } from "./env";
import { getIdentity, type Identity } from "./identity";
import { listSessions, type SessionInfo } from "./sessions";
import { launchArgs } from "./launch";
import { relTime, truncate } from "./ui";
import { basename } from "path";

// Raw ANSI helpers (stdout is a TTY here, so colors are always on).
const ESC = "\x1b[";
const orange = (s: string) => `${ESC}38;5;208m${s}${ESC}0m`;
const gray = (s: string) => `${ESC}38;5;244m${s}${ESC}0m`;
const dim = (s: string) => `${ESC}2m${s}${ESC}0m`;
const bold = (s: string) => `${ESC}1m${s}${ESC}0m`;
const green = (s: string) => `${ESC}32m${s}${ESC}0m`;
const yellow = (s: string) => `${ESC}33m${s}${ESC}0m`;

interface AccountRow {
  profile: Profile;
  id: Identity;
  sessions: number;
}

type View = "accounts" | "sessions";

function die(msg: string): never {
  process.stderr.write(`\x1b[31m✗ \x1b[0m${msg}\n`);
  process.exit(1);
}

// Fit a plain (uncolored) string to a visible width.
export function fit(s: string, w: number): string {
  if (s.length === w) return s;
  return s.length < w ? s + " ".repeat(w - s.length) : s.slice(0, Math.max(0, w - 1)) + "…";
}

export async function cmdUi(reg: Registry): Promise<void> {
  const stdin = process.stdin;
  const stdout = process.stdout;
  if (!stdin.isTTY || !stdout.isTTY) die("`ccx ui` needs an interactive terminal.");
  const profiles = listProfiles(reg);
  if (!profiles.length) die("No profiles. Run `ccx init`.");

  let view: View = "accounts";
  let accounts: AccountRow[] = [];
  let sessions: SessionInfo[] = [];
  let loading = true;
  let cursor = 0;
  let offset = 0;
  let query = "";
  let searching = false;

  // ── terminal lifecycle ──────────────────────────────────────────────────────
  let torn = false;
  const teardown = () => {
    if (torn) return;
    torn = true;
    stdout.write(`${ESC}?25h${ESC}?1049l`); // show cursor, leave alt screen
    stdin.setRawMode?.(false);
    stdin.pause();
    stdin.removeListener("data", onData);
    stdout.removeListener("resize", render);
  };
  const setup = () => {
    stdout.write(`${ESC}?1049h${ESC}?25l`); // alt screen, hide cursor
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    stdin.on("data", onData);
    stdout.on("resize", render);
  };

  // ── data ────────────────────────────────────────────────────────────────────
  const searchText = (view: View, i: number): string => {
    if (view === "accounts") {
      const a = accounts[i];
      return `${a.profile.name} ${a.id.email ?? ""} ${a.id.subscriptionType ?? ""}`.toLowerCase();
    }
    const s = sessions[i];
    return `${s.profile} ${s.slug ?? ""} ${s.cwd ?? ""} ${s.gitBranch ?? ""} ${s.firstPrompt ?? ""}`.toLowerCase();
  };

  const visibleIndices = (): number[] => {
    const n = view === "accounts" ? accounts.length : sessions.length;
    const q = query.toLowerCase().trim();
    const all = Array.from({ length: n }, (_, i) => i);
    return q ? all.filter((i) => searchText(view, i).includes(q)) : all;
  };

  // ── rendering ───────────────────────────────────────────────────────────────
  const render = () => {
    if (torn) return;
    const cols = stdout.columns || 80;
    const rows = stdout.rows || 24;
    const bodyHeight = Math.max(1, rows - 4); // header + sep + body + sep + foot = rows
    const idx = visibleIndices();

    if (cursor >= idx.length) cursor = Math.max(0, idx.length - 1);
    if (cursor < 0) cursor = 0;
    if (cursor < offset) offset = cursor;
    if (cursor >= offset + bodyHeight) offset = cursor - bodyHeight + 1;

    const tab = (name: string, v: View) =>
      v === view ? orange(bold(` ${name} `)) : gray(` ${name} `);
    const header = `${bold("ccx")}  ${tab("Accounts", "accounts")}${tab("Sessions", "sessions")}  ${dim(
      `${idx.length} item${idx.length === 1 ? "" : "s"}`
    )}`;

    const body: string[] = [];
    if (loading) {
      body.push("", "  " + dim("loading accounts and sessions…"));
    } else if (!idx.length) {
      body.push("", "  " + dim(query ? `no match for "${query}"` : "nothing here"));
    } else {
      for (let row = 0; row < bodyHeight; row++) {
        const li = offset + row;
        if (li >= idx.length) {
          body.push("");
          continue;
        }
        const i = idx[li];
        const selected = li === cursor;
        const text =
          view === "accounts" ? accountLine(accounts[i], cols - 2) : sessionLine(sessions[i], cols - 2);
        body.push(selected ? orange("▶ ") + bold(text) : "  " + dim(text));
      }
    }
    while (body.length < bodyHeight) body.push("");
    body.length = bodyHeight;

    const foot = searching
      ? orange(`/${query}`) + dim("   ⏎/esc done · ⌫ edit")
      : dim("↑↓/jk move · ⇥ view · / search · ⏎ open · q quit");

    const lines = [header, dim("─".repeat(cols)), ...body, gray("─".repeat(cols)), foot];
    stdout.write(`${ESC}H` + lines.map((l) => l + `${ESC}K`).join("\r\n") + `${ESC}J`);
  };

  const accountLine = (a: AccountRow, w: number): string => {
    const dot = a.id.loggedIn ? green("●") : gray("○");
    const email = a.id.loggedIn ? a.id.email ?? "—" : "logged out";
    const plan = a.id.loggedIn ? a.id.subscriptionType ?? a.id.authMethod ?? "—" : "—";
    const plain = `${fit(a.profile.name, 14)} ${fit(email, 30)} ${fit(plan, 8)} ${a.sessions} sess`;
    return dot + " " + fit(plain, w - 2);
  };

  const sessionLine = (s: SessionInfo, w: number): string => {
    const account = fit(s.profile, 10);
    const age = relTime(s.mtime).padStart(4);
    const project = fit(s.cwd ? basename(s.cwd) : "—", 16);
    const branch = fit(s.gitBranch && s.gitBranch !== "HEAD" ? s.gitBranch : "—", 16);
    const preview = s.firstPrompt ? truncate(s.firstPrompt, 40) : "—";
    return fit(`${account} ${age}  ${project} ${branch} ${preview}`, w);
  };

  // ── actions ─────────────────────────────────────────────────────────────────
  const launch = async (profile: Profile, args: string[]): Promise<never> => {
    teardown();
    const proc = Bun.spawn([claudeBin(), ...launchArgs(reg, profile.name), ...args], {
      env: buildChildEnv(profile),
      stdio: ["inherit", "inherit", "inherit"],
    });
    process.exit(await proc.exited);
  };

  const openSelected = () => {
    const idx = visibleIndices();
    if (!idx.length) return;
    const i = idx[cursor];
    if (view === "accounts") {
      void launch(accounts[i].profile, []);
    } else {
      const s = sessions[i];
      void launch(getProfile(reg, s.profile), ["--resume", s.sessionId]);
    }
  };

  const quit = (): never => {
    teardown();
    process.exit(0);
  };

  // ── input ───────────────────────────────────────────────────────────────────
  function onData(data: string) {
    for (const key of splitKeys(data)) {
      if (key === "\x03") quit(); // Ctrl-C

      if (searching) {
        if (key === "\r" || key === "\n" || key === "\x1b") searching = false;
        else if (key === "\x7f" || key === "\b") query = query.slice(0, -1);
        else if (key.length === 1 && key >= " ") query += key;
        cursor = 0;
        render();
        continue;
      }

      switch (key) {
        case "q":
        case "\x1b":
          quit();
          break;
        case "\t":
          view = view === "accounts" ? "sessions" : "accounts";
          cursor = 0;
          offset = 0;
          break;
        case "/":
          searching = true;
          break;
        case "j":
        case "\x1b[B":
          cursor++;
          break;
        case "k":
        case "\x1b[A":
          cursor = Math.max(0, cursor - 1);
          break;
        case "g":
          cursor = 0;
          break;
        case "G":
          cursor = visibleIndices().length - 1;
          break;
        case "\r":
        case "\n":
          openSelected();
          break;
      }
      render();
    }
  }

  // ── boot ────────────────────────────────────────────────────────────────────
  setup();
  render();
  process.on("exit", teardown);

  Promise.all([Promise.all(profiles.map(getIdentity)), listSessions(profiles)]).then(([ids, sess]) => {
    const counts: Record<string, number> = {};
    for (const s of sess) counts[s.profile] = (counts[s.profile] ?? 0) + 1;
    accounts = profiles.map((p, i) => ({ profile: p, id: ids[i], sessions: counts[p.name] ?? 0 }));
    sessions = sess;
    loading = false;
    render();
  });

  // Keep the process alive until an action or quit exits it.
  return new Promise<void>(() => {});
}

// Split a raw input chunk into individual key tokens (escape sequences stay whole).
export function splitKeys(data: string): string[] {
  const keys: string[] = [];
  let i = 0;
  while (i < data.length) {
    if (data[i] === "\x1b") {
      // CSI sequence like \x1b[A ; otherwise a lone ESC
      const m = /^\x1b\[[0-9;]*[A-Za-z~]/.exec(data.slice(i));
      if (m) {
        keys.push(m[0]);
        i += m[0].length;
      } else {
        keys.push("\x1b");
        i += 1;
      }
    } else {
      keys.push(data[i]);
      i += 1;
    }
  }
  return keys;
}
