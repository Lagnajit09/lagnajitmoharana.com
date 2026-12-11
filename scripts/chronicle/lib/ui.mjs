/** ui.mjs — terminal output helpers for the Chronicle CLI. */
import fs from "node:fs";
import readline from "node:readline";

/** An expected failure: printed without a stack trace. `exitCode` 2 = usage error. */
export class CliError extends Error {
  constructor(message, exitCode = 1) {
    super(message);
    this.exitCode = exitCode;
  }
}

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code) => (s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : String(s));
export const c = {
  bold: paint("1"),
  dim: paint("2"),
  red: paint("31"),
  green: paint("32"),
  yellow: paint("33"),
  cyan: paint("36"),
};

export const log = (...args) => console.log(...args);

/** In GitHub Actions: set a step output (`steps.<id>.outputs.<key>`). */
export function ghOutput(key, value) {
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${String(value).replace(/[\r\n]/g, " ")}\n`);
}

/** In GitHub Actions: add markdown to the run's summary page. */
export function ghSummary(markdown) {
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
}

export function fmtBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Today's date in the local time zone, `YYYY-MM-DD` — the day you're writing on. */
export function localToday(now = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** ISO timestamp → `2026-12-07 15:42` in local time. */
export function fmtTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return `${localToday(d)} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** Ask for an exact word on an interactive terminal; false when not interactive. */
export async function confirmWord(question, word) {
  if (!process.stdin.isTTY) return false;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise((resolve) => rl.question(`${question} Type "${word}" to continue: `, resolve));
  rl.close();
  return answer.trim() === word;
}

export async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

const MARK = { error: c.red("✗"), warn: c.yellow("!"), info: c.dim("·") };

/** Print issues grouped by file. */
export function printIssues(issues, { levels = ["error", "warn", "info"] } = {}) {
  const shown = issues.filter((i) => levels.includes(i.level));
  const byFile = new Map();
  for (const i of shown) {
    const key = i.file || "(chronicle folder)";
    if (!byFile.has(key)) byFile.set(key, []);
    byFile.get(key).push(i);
  }
  for (const [file, list] of byFile) {
    log(`\n${c.bold(file)}`);
    list.sort((a, b) => (a.line || 0) - (b.line || 0));
    for (const i of list) {
      const where = i.line ? c.dim(String(i.line).padStart(4)) : "    ";
      log(`  ${MARK[i.level]} ${where}  ${i.message}`);
    }
  }
}

export function issueCounts(issues) {
  const n = (level) => issues.filter((i) => i.level === level).length;
  return { errors: n("error"), warnings: n("warn"), notes: n("info") };
}
