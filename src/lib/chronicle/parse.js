/**
 * chronicle/parse.js — pure parsing for Chronicle content.
 *
 * No Vite, browser, or Node APIs: the site loader uses this at build time and
 * in the browser, and the Chronicle CLI (`check`, `publish`) will reuse it so
 * the site and the validator always agree on what a file means.
 *
 * Month file format (`YYYY/MM/YYYY-MM.md`):
 *
 *   ---
 *   month: 2026-12
 *   summary: One line about the month.
 *   ---
 *   Optional intro text.
 *
 *   ## 2026-12-04 · Entry title
 *   #tag-one #tag-two          ← optional tag line, directly under the heading
 *   Body markdown…
 *
 * Every `## YYYY-MM-DD` heading outside a code fence starts a new entry.
 */
import { parseFrontmatter } from "../frontmatter.js";

export const MONTH_FILE_RE = /^(\d{4})\/(\d{2})\/(\d{4})-(\d{2})\.md$/;
export const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|svg|avif)$/i;

/*
 * What gets published: markdown plus these asset types, only under a `YYYY/MM/`
 * folder. One rule for the site build, `chronicle check`, `publish` and `pull`.
 */
export const MONTH_DIR_RE = /^\d{4}\/\d{2}\//;
export const PUBLISHED_EXT_RE = /\.(md|png|jpe?g|webp|gif|svg|avif|pdf)$/i;
export const isPublishedPath = (rel) => MONTH_DIR_RE.test(rel) && PUBLISHED_EXT_RE.test(rel);

// `## 2026-12-04 · Title` — separator optional (·, •, |, :, —, –, -).
// A trailing ` ###` closing sequence is dropped; `C#` inside a title is kept.
export const ENTRY_HEADING_RE =
  /^##[ \t]+(\d{4}-\d{2}-\d{2})(?=[ \t·•|:—–-]|$)[ \t]*(?:[·•|:—–-][ \t]*)?(.*?)(?:[ \t]+#+)?[ \t]*$/;

// A line made only of Obsidian-style #tags (letters, digits, _, -, /).
const TAG_TOKEN = "#[\\p{L}\\p{N}_/-]+";
const TAG_LINE_RE = new RegExp(`^[ \\t]*${TAG_TOKEN}(?:[ \\t]+${TAG_TOKEN})*[ \\t]*$`, "u");
const TAG_RE = new RegExp(TAG_TOKEN, "gu");

const FENCE_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

/* ── small utilities ──────────────────────────────────────────────────── */

/** Split text into lines, keeping each line's newline. */
export function splitLines(text) {
  return text.match(/[^\n]*\n|[^\n]+$/g) || [];
}

/** URL slug from a file name: `HNSW Notes.md` → `hnsw-notes`. */
export function slugify(name) {
  return name
    .replace(/\.md$/i, "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Heading anchor in the same style as rehype-slug (github-slugger). */
export function headingSlug(text) {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

/** True for a real calendar date in `YYYY-MM-DD` form (rejects 2026-02-30). */
export function isRealDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

/** `YYYY-MM-DD` → UTC milliseconds. */
export function dateToUTC(value) {
  const [y, m, d] = value.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/** UTC milliseconds → `YYYY-MM-DD`. */
export function utcToDate(t) {
  return new Date(t).toISOString().slice(0, 10);
}

/**
 * Format a `YYYY-MM-DD` date in UTC so the build and every visitor's browser
 * render the same day regardless of time zone (no hydration mismatch).
 */
export function formatDay(value, options = { year: "numeric", month: "short", day: "numeric" }) {
  if (!isRealDate(value)) return value || "";
  return new Date(dateToUTC(value)).toLocaleDateString("en-US", { ...options, timeZone: "UTC" });
}

/** `2026`, `12` → `December 2026`. */
export function monthLabel(year, month) {
  return new Date(Date.UTC(Number(year), Number(month) - 1, 1)).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Split markdown into code-fence and prose segments so Obsidian syntax is
 * never rewritten inside code. Joining every segment's text returns the input.
 */
export function splitByFences(text) {
  const segments = [];
  let buf = "";
  let fence = null;
  const flush = (code) => {
    if (buf) segments.push({ code, text: buf });
    buf = "";
  };
  for (const line of splitLines(text)) {
    const m = FENCE_RE.exec(line.replace(/\r?\n$/, ""));
    if (fence) {
      buf += line;
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length && !m[2].trim()) {
        flush(true);
        fence = null;
      }
      continue;
    }
    if (m) {
      flush(false);
      fence = m[1];
    }
    buf += line;
  }
  flush(Boolean(fence));
  return segments;
}

/* ── month files ──────────────────────────────────────────────────────── */

/**
 * Parse one month file.
 * Returns `{ meta, intro, entries, warnings }`; each entry is
 * `{ date, title, tags, draft, body, line }` in file order. `line` is the
 * 1-based line of the entry heading in the original file (for the CLI).
 */
export function parseMonthFile(raw, { year, month } = {}) {
  const { data, content } = parseFrontmatter(raw);
  const warnings = [];
  const lineOffset = (raw.slice(0, raw.length - content.length).match(/\n/g) || []).length;

  let intro = "";
  let current = null;
  const blocks = [];
  let fence = null;
  let fenceLine = 0;

  splitLines(content).forEach((line, index) => {
    const bare = line.replace(/\r?\n$/, "");
    const append = () => {
      if (current) current.lines.push(line);
      else intro += line;
    };

    const f = FENCE_RE.exec(bare);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !f[2].trim()) fence = null;
      append();
      return;
    }
    if (f) {
      fence = f[1];
      fenceLine = lineOffset + index + 1;
      append();
      return;
    }

    const h = ENTRY_HEADING_RE.exec(bare);
    if (h) {
      current = { date: h[1], title: h[2].trim(), line: lineOffset + index + 1, lines: [] };
      blocks.push(current);
      return;
    }
    append();
  });

  // Warnings carry a `code` so the CLI can decide which ones block a publish.
  if (fence) {
    warnings.push({
      code: "unclosed-fence",
      line: fenceLine,
      message: "Code block opened here is never closed; every entry below it is swallowed.",
    });
  }

  const expectedPrefix = year && month ? `${year}-${month}-` : null;
  const entries = [];

  for (const block of blocks) {
    if (!isRealDate(block.date)) {
      warnings.push({
        code: "invalid-date",
        line: block.line,
        message: `"${block.date}" is not a real date; entry skipped.`,
      });
      continue;
    }
    if (expectedPrefix && !block.date.startsWith(expectedPrefix)) {
      warnings.push({
        code: "wrong-month",
        line: block.line,
        message: `Entry dated ${block.date} is in the ${year}-${month} file.`,
      });
    }

    // Optional tag line: the first non-blank line under the heading.
    const lines = block.lines;
    let tags = [];
    const firstContent = lines.findIndex((l) => l.trim() !== "");
    if (firstContent !== -1 && TAG_LINE_RE.test(lines[firstContent].replace(/\r?\n$/, ""))) {
      tags = lines[firstContent].match(TAG_RE).map((t) => t.slice(1).toLowerCase());
      lines.splice(firstContent, 1);
    }
    const draft = tags.includes("draft");
    tags = [...new Set(tags.filter((t) => t !== "draft"))];

    if (!block.title) {
      warnings.push({ code: "no-title", line: block.line, message: `Entry ${block.date} has no title.` });
    }

    entries.push({
      date: block.date,
      title: block.title || "Untitled",
      tags,
      draft,
      body: lines.join("").replace(/^\s*\n/, "").trimEnd(),
      line: block.line,
    });
  }

  return { meta: data, intro: intro.trim(), entries, warnings };
}

/* ── Obsidian syntax → standard markdown ─────────────────────────────── */

/**
 * Parse the inside of `[[…]]`: `target#anchor|alias`.
 * Obsidian escapes the pipe as `\|` inside tables.
 */
export function parseWikiTarget(inner) {
  const text = inner.replace(/\\\|/g, "|");
  const pipe = text.indexOf("|");
  const left = pipe === -1 ? text : text.slice(0, pipe);
  const alias = pipe === -1 ? "" : text.slice(pipe + 1).trim();
  const hash = left.indexOf("#");
  return {
    target: (hash === -1 ? left : left.slice(0, hash)).trim(),
    anchor: hash === -1 ? "" : left.slice(hash + 1).trim(),
    alias,
  };
}

const escapeLabel = (s) => s.replace(/([[\]\\])/g, "\\$1");
const escapeAttr = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/**
 * Rewrite Obsidian-only syntax into markdown that react-markdown renders:
 *   ![[image.png]] / ![[image.png|300]] / ![[image.png|caption]]  → image
 *   ![[note]] / [[note]] / [[note#heading|alias]]                   → link (or plain text)
 *   ==highlight==                                                   → <mark>
 *   %% comment %%                                                   → removed
 *
 * `resolve(target, anchor)` returns `{ kind, url, label }` or `null` when the
 * target isn't published (rendered as plain text, so nothing private leaks).
 */
export function transformObsidian(markdown, resolve) {
  return splitByFences(markdown)
    .map((seg) => (seg.code ? seg.text : transformProse(seg.text, resolve)))
    .join("");
}

function transformProse(text, resolve) {
  // Protect inline code spans first.
  const codes = [];
  let out = text.replace(/(`+)(?!`)([\s\S]*?[^`])\1(?!`)/g, (m) => {
    codes.push(m);
    return `\u0000${codes.length - 1}\u0000`;
  });

  out = out.replace(/%%[\s\S]*?%%/g, "");

  out = out.replace(/!\[\[([^[\]\n]+?)\]\]/g, (_, inner) => {
    const { target, anchor, alias } = parseWikiTarget(inner);
    const hit = resolve(target, anchor);
    const size = /^(\d+)(?:x(\d+))?$/.exec(alias);
    if (hit?.kind === "image") {
      if (size) {
        return `<img src="${escapeAttr(hit.url)}" alt="" width="${size[1]}"${size[2] ? ` height="${size[2]}"` : ""} />`;
      }
      return `![${escapeLabel(alias)}](<${hit.url}>)`;
    }
    const label = (size ? "" : alias) || hit?.label || displayName(target, anchor);
    return hit ? `[${escapeLabel(label)}](<${hit.url}>)` : label;
  });

  out = out.replace(/\[\[([^[\]\n]+?)\]\]/g, (_, inner) => {
    const { target, anchor, alias } = parseWikiTarget(inner);
    const hit = resolve(target, anchor);
    const label = alias || hit?.label || displayName(target, anchor);
    return hit ? `[${escapeLabel(label)}](<${hit.url}>)` : label;
  });

  out = out.replace(/==(?=[^\s=])([^\n=]*?[^\s=])==/g, "<mark>$1</mark>");

  return out.replace(/\u0000(\d+)\u0000/g, (_, i) => codes[Number(i)]);
}

function displayName(target, anchor) {
  const base = target.split("/").pop().replace(/\.md$/i, "");
  return anchor ? (base ? `${base} › ${anchor}` : anchor) : base;
}

/** Plain-text excerpt of a markdown body, for meta descriptions and feeds. */
export function excerpt(markdown, max = 220) {
  const text = splitByFences(markdown)
    .filter((s) => !s.code)
    .map((s) => s.text)
    .join(" ")
    .replace(/<[^>]+>/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/\[![a-z]+\][+-]?/gi, "")
    .replace(/[*_`~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max).replace(/\s+\S*$/, "")}…`;
}
