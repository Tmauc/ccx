// Petits helpers d'affichage : couleurs ANSI (respecte NO_COLOR / non-TTY),
// temps relatif, tableau aligné.
const noColor = !!process.env.NO_COLOR || !process.stdout.isTTY;

function wrap(code: string) {
  return (s: string) => (noColor ? s : `\x1b[${code}m${s}\x1b[0m`);
}

export const c = {
  bold: wrap("1"),
  dim: wrap("2"),
  red: wrap("31"),
  green: wrap("32"),
  yellow: wrap("33"),
  blue: wrap("34"),
  magenta: wrap("35"),
  cyan: wrap("36"),
  gray: wrap("90"),
};

export function stripAnsi(s: string): string {
  return s.replace(/\x1b\[[0-9;]*m/g, "");
}

export function relTime(d: Date): string {
  const diff = Date.now() - d.getTime();
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h`;
  const days = Math.floor(h / 24);
  if (days < 30) return `${days}j`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mois`;
  return `${Math.floor(months / 12)}an`;
}

export function truncate(s: string, n: number): string {
  const clean = s.replace(/\s+/g, " ").trim();
  return clean.length <= n ? clean : clean.slice(0, n - 1) + "…";
}

// Tableau aligné à gauche. `headers` colorés en gras.
export function table(headers: string[], rows: string[][]): string {
  const widths = headers.map((h, i) =>
    Math.max(stripAnsi(h).length, ...rows.map((r) => stripAnsi(r[i] ?? "").length))
  );
  const pad = (cell: string, i: number) =>
    cell + " ".repeat(Math.max(0, widths[i] - stripAnsi(cell).length));
  const head = headers.map((h, i) => c.bold(pad(h, i))).join("  ");
  const body = rows.map((r) => r.map((cell, i) => pad(cell ?? "", i)).join("  ")).join("\n");
  return rows.length ? `${head}\n${body}` : head;
}
