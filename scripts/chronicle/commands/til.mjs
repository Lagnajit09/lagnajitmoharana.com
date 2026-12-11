/**
 * chronicle til "Title" [-t tag,tag] [-m "text" | -m -] [--date YYYY-MM-DD] [--draft] [--open]
 *
 * Appends a new entry to the month file for the date (today by default),
 * creating `YYYY/MM/YYYY-MM.md` if needed. Writes only that one file.
 */
import { spawn } from "node:child_process";
import { openVault } from "../lib/vault.mjs";
import { parseMonthFile, isRealDate } from "../../../src/lib/chronicle/parse.js";
import { CliError, c, log, localToday, readStdin, plural } from "../lib/ui.mjs";

export const options = {
  tag: { type: "string", short: "t", multiple: true },
  message: { type: "string", short: "m" },
  date: { type: "string", short: "d" },
  draft: { type: "boolean" },
  open: { type: "boolean" },
};

const TAG_RE = /^[\p{L}\p{N}_/-]+$/u;

function parseTags(values = [], draft) {
  const tags = values
    .flatMap((v) => v.split(/[\s,]+/))
    .map((t) => t.replace(/^#/, "").trim().toLowerCase())
    .filter(Boolean);
  for (const t of tags) {
    if (!TAG_RE.test(t)) throw new CliError(`Tag "${t}" can only use letters, digits, -, _ and /.`, 2);
  }
  if (draft) tags.push("draft");
  return [...new Set(tags)];
}

function openInObsidian(absPath) {
  const uri = `obsidian://open?path=${encodeURIComponent(absPath)}`;
  const [cmd, args] =
    process.platform === "win32" ? ["explorer.exe", [uri]] : process.platform === "darwin" ? ["open", [uri]] : ["xdg-open", [uri]];
  spawn(cmd, args, { detached: true, stdio: "ignore" }).on("error", () => {}).unref();
}

export async function run({ config, values, positionals }) {
  const title = positionals.join(" ").trim();
  if (!title) throw new CliError('Give the entry a title: chronicle til "KV caching" -t ml', 2);
  if (/[\r\n]/.test(title)) throw new CliError("The title must be a single line.", 2);

  const date = values.date ?? localToday();
  if (!isRealDate(date)) throw new CliError(`--date must be a real date in YYYY-MM-DD form, got "${date}".`, 2);
  const [year, month] = date.split("-");
  const rel = `${year}/${month}/${year}-${month}.md`;

  const tags = parseTags(values.tag, values.draft);
  const body = values.message === "-" ? await readStdin() : values.message ?? "";

  const vault = openVault(config.chronicleDir);

  let eol = "\n";
  let prefix = "";
  let startLine = 1;
  let sameDay = 0;
  const exists = vault.exists(rel);
  if (exists) {
    const raw = vault.read(rel).toString("utf8");
    const parsed = parseMonthFile(raw, { year, month });
    const open = parsed.warnings.find((w) => w.code === "unclosed-fence");
    if (open) {
      throw new CliError(`${rel}:${open.line} has a code block that is never closed — close it first, or the new entry would be swallowed.`);
    }
    sameDay = parsed.entries.filter((e) => e.date === date).length;
    if (raw.includes("\r\n")) eol = "\r\n";
    // Exactly one blank line between the existing text and the new heading.
    if (raw.trim()) prefix = raw.endsWith(eol + eol) ? "" : raw.endsWith(eol) ? eol : eol + eol;
    startLine = ((raw + prefix).match(/\n/g) || []).length + 1;
  } else {
    prefix = ["---", `month: ${year}-${month}`, "summary:", "---", "", ""].join(eol);
    startLine = 6;
  }

  const lines = [`## ${date} · ${title}`];
  if (tags.length) lines.push(tags.map((t) => `#${t}`).join(" "));
  lines.push("");
  if (body.trim()) lines.push(body.replace(/\r?\n/g, eol).trimEnd(), "");
  const text = prefix + lines.join(eol) + eol;

  if (exists) vault.append(rel, text);
  else vault.create(rel, text);

  log(`${c.green("✓")} Added ${c.bold(`"${title}"`)} to ${rel}:${startLine}${exists ? "" : c.dim(" (new month file)")}`);
  if (tags.includes("draft")) log(c.dim("  #draft — visible in npm run dev, kept off the published site."));
  if (sameDay) log(c.dim(`  ${plural(sameDay, "other entry", "other entries")} on ${date} — this one is linked as #${date}-${sameDay + 1}.`));
  if (!body.trim()) log(c.dim("  Write the body in Obsidian, then run: npm run chronicle -- check"));

  if (values.open) openInObsidian(vault.absPath(rel));
}
