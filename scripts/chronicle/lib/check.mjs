/**
 * check.mjs — validate the Chronicle folder before publishing.
 *
 * Uses the site's own parser (parse.js) and link resolver (resolve.js), so a
 * clean check means the site renders exactly what you wrote. Links are only
 * ever resolved against the list of published Chronicle files — a link to a
 * private note is reported as "not in the Chronicle folder" without anything
 * outside the folder being looked at.
 *
 * Levels: error (blocks publish) · warn (publishes, but probably not what you
 * meant) · info (worth knowing).
 */
import {
  parseMonthFile,
  splitByFences,
  parseWikiTarget,
  slugify,
  MONTH_FILE_RE,
  ENTRY_HEADING_RE,
  IMAGE_EXT_RE,
} from "../../../src/lib/chronicle/parse.js";
import { makeFinder, posix, isExternal, escapesRoot, safeDecode } from "../../../src/lib/chronicle/resolve.js";
import { parseFrontmatter } from "../../../src/lib/frontmatter.js";

const MB = 1024 * 1024;
const MAX_FILE = 25 * MB;
const BIG_IMAGE = 2 * MB;

const PARSE_LEVEL = { "unclosed-fence": "error", "invalid-date": "error", "wrong-month": "error", "no-title": "warn" };

const IGNORED_MESSAGE = {
  conflict: [
    "error",
    "A sync conflict copy (two devices changed the same file). Merge anything you need into the original, then delete this copy — nothing is published until it's gone.",
  ],
  link: ["warn", "Link or junction — never followed, not published."],
  name: ["warn", "File name not allowed (leading/trailing dot or special characters) — not published."],
  special: ["warn", "Could not be read — not published."],
  type: ["info", "File type not published (only md, png, jpg, webp, gif, svg, avif, pdf)."],
  location: ["info", "Outside a YYYY/MM/ folder — not published."],
};

const blank = (s) => s.replace(/[^\n]/g, " ");

/**
 * The file with front matter, code blocks, inline code and %% comments %%
 * blanked out (newlines kept, so offsets and line numbers still line up).
 * Mirrors what transformObsidian rewrites, so we only check live links.
 */
export function proseOnly(text) {
  const { content } = parseFrontmatter(text);
  let out = blank(text.slice(0, text.length - content.length));
  for (const seg of splitByFences(content)) {
    if (seg.code) {
      out += blank(seg.text);
      continue;
    }
    out += seg.text.replace(/(`+)(?!`)([\s\S]*?[^`])\1(?!`)/g, blank).replace(/%%[\s\S]*?%%/g, blank);
  }
  return out;
}

function lineFinder(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") starts.push(i + 1);
  return (index) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= index) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

export function runCheck(vault, { today }) {
  const { files, ignored, notes } = vault.scan();
  const issues = [];
  const add = (level, file, line, message) => issues.push({ level, file, line, message });
  for (const i of notes?.issues ?? []) issues.push(i);
  for (const f of files) {
    if (f.from && /\.md$/i.test(f.rel)) add("info", f.rel, 0, `Published from the vault note ${f.from} (publish: true).`);
  }
  const findRel = makeFinder(files.map((f) => f.rel));
  const referenced = new Set();
  const summary = { months: 0, entries: 0, drafts: 0, notes: 0, assets: 0, files: files.length, bytes: 0 };

  for (const { rel, reason } of ignored) {
    const [level, message] = IGNORED_MESSAGE[reason] || IGNORED_MESSAGE.special;
    add(level, rel, 0, message);
  }

  const checkLinks = (rel, text) => {
    const dir = posix.dirname(rel);
    const prose = proseOnly(text);
    const lineAt = lineFinder(prose);

    for (const m of prose.matchAll(/(!?)\[\[([^[\]\n]+?)\]\]/g)) {
      const { target } = parseWikiTarget(m[2]);
      if (!target) continue; // [[#heading]] — same-page anchor
      const hit = findRel(target, dir);
      if (hit) referenced.add(hit);
      else if (m[1]) add("warn", rel, lineAt(m.index), `${m[0]} — not found in the Chronicle folder; renders as plain text.`);
      else add("info", rel, lineAt(m.index), `${m[0]} — not in the Chronicle folder; renders as plain text.`);
    }

    for (const m of prose.matchAll(/!?\[[^\]\n]*\]\(\s*(?:<([^>\n]+)>|([^)\s]+))/g)) {
      const url = (m[1] ?? m[2]).trim();
      if (isExternal(url)) continue;
      const target = safeDecode(url.split("#")[0]);
      if (!target) continue;
      if (escapesRoot(dir, target)) {
        add("warn", rel, lineAt(m.index), `${url} points outside the Chronicle folder — never published, the link will break.`);
        continue;
      }
      const hit = findRel(target, dir);
      if (hit) referenced.add(hit);
      else add("warn", rel, lineAt(m.index), `${url} — not found in the Chronicle folder; the link will break.`);
    }
  };

  const checkMonth = (rel, text, year, month) => {
    summary.months++;
    const parsed = parseMonthFile(text, { year, month });
    for (const w of parsed.warnings) add(PARSE_LEVEL[w.code] || "warn", rel, w.line, w.message);

    if (parsed.meta.month && parsed.meta.month !== `${year}-${month}`) {
      add("warn", rel, 2, `Front matter says month: ${parsed.meta.month}, but the file is ${year}-${month}.`);
    }

    // Lines that look like an entry heading but won't be read as one.
    proseOnly(text)
      .split("\n")
      .forEach((line, i) => {
        const bare = line.replace(/\r$/, "");
        if (/^ {0,3}#{1,2}[ \t]*\d{4}-\d{1,2}-\d{1,2}/.test(bare) && !ENTRY_HEADING_RE.test(bare)) {
          add("warn", rel, i + 1, `Looks like an entry heading but isn't one — write "## YYYY-MM-DD · Title".`);
        }
      });

    const perDay = new Map();
    for (const e of parsed.entries) {
      perDay.set(e.date, (perDay.get(e.date) || 0) + 1);
      if (e.draft) {
        summary.drafts++;
        add("info", rel, e.line, `Draft: "${e.title}" — kept off the site.`);
        continue;
      }
      summary.entries++;
      if (e.date > today) add("warn", rel, e.line, `${e.date} is in the future.`);
      if (!e.body.replace(/%%[\s\S]*?%%/g, "").trim()) add("warn", rel, e.line, `"${e.title}" has no text yet.`);
    }
    for (const [date, n] of perDay) {
      if (n > 1) add("info", rel, 0, `${n} entries on ${date} — later ones are linked as #${date}-2, -3, …`);
    }
  };

  const monthFolders = new Map(); // "2026/12" → has month file
  const noteSlugs = new Map();

  for (const f of files) {
    summary.bytes += f.size;
    const [year, month] = f.rel.split("/");
    const folder = `${year}/${month}`;
    if (!monthFolders.has(folder)) monthFolders.set(folder, false);

    if (f.size > MAX_FILE) add("error", f.rel, 0, `${(f.size / MB).toFixed(1)} MB — files over 25 MB can't be published.`);
    else if (IMAGE_EXT_RE.test(f.rel) && f.size > BIG_IMAGE) {
      add("warn", f.rel, 0, `Large image (${(f.size / MB).toFixed(1)} MB) — consider compressing it.`);
    }

    if (!/\.md$/i.test(f.rel)) {
      summary.assets++;
      continue;
    }

    const text = vault.read(f.rel).toString("utf8").replace(/^﻿/, "");
    const mm = MONTH_FILE_RE.exec(f.rel);
    if (mm) {
      if (mm[1] === mm[3] && mm[2] === mm[4]) {
        monthFolders.set(folder, true);
        checkMonth(f.rel, text, year, month);
      } else {
        add("error", f.rel, 0, `Month file name doesn't match its folder — rename it to ${year}-${month}.md. The site skips it.`);
        continue;
      }
    } else {
      summary.notes++;
      if (/^\d{4}-\d{2}\.md$/i.test(posix.basename(f.rel))) {
        add("warn", f.rel, 0, `Named like a month file but not directly in ${folder}/ — it becomes a write-up page.`);
      }
      const slugKey = `${folder}/${slugify(posix.basename(f.rel)) || "note"}`;
      if (noteSlugs.has(slugKey)) {
        add("warn", f.rel, 0, `Same page URL as ${noteSlugs.get(slugKey)} — the site adds a "-2" suffix. Rename one.`);
      } else noteSlugs.set(slugKey, f.rel);
    }
    checkLinks(f.rel, text);
  }

  for (const [folder, hasMonth] of monthFolders) {
    const month = Number(folder.split("/")[1]);
    if (month < 1 || month > 12) add("error", folder, 0, `${folder} is not a real month.`);
    else if (!hasMonth) add("info", folder, 0, `No month file (${folder.replace("/", "-")}.md) — only its write-ups and assets are published.`);
  }

  for (const f of files) {
    if (!/\.md$/i.test(f.rel) && !referenced.has(f.rel)) {
      add("info", f.rel, 0, "Not linked from any entry or write-up (still published).");
    }
  }

  if (!files.length) add("warn", "", 0, "Nothing to publish — no files under YYYY/MM/ folders.");

  return { issues, summary };
}
