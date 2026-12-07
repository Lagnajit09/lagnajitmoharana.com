/**
 * chronicle/index.js — the Chronicle content loader.
 *
 * Content lives in the folder `CHRONICLE_DIR` points to (default
 * `src/content/chronicle/`, which is gitignored), exposed by
 * vite-plugin-chronicle.js as `virtual:chronicle-content`:
 *
 *   2026/12/2026-12.md          the month file — one `## YYYY-MM-DD` entry per day
 *   2026/12/assets/*.png|svg…   images and files linked from entries
 *   2026/12/assets/*.md         long write-ups, each served as its own page
 *
 * URLs:
 *   /chronicle/2026/12                 month page (entries anchored #2026-12-04)
 *   /chronicle/2026/12/<note-slug>     write-up page
 *
 * Everything is resolved at build time, so the browser bundle, the SSR bundle
 * and the prerender all see the same data.
 */
import { markdown as RAW, files as FILE_URLS } from "virtual:chronicle-content";
import {
  MONTH_FILE_RE,
  IMAGE_EXT_RE,
  parseMonthFile,
  transformObsidian,
  slugify,
  headingSlug,
  isRealDate,
  dateToUTC,
  utcToDate,
  monthLabel,
  excerpt,
} from "./parse.js";
import { parseFrontmatter } from "../frontmatter.js";

/* eslint-disable no-undef */
export const CHRONICLE_BUILD_DATE =
  typeof __BUILD_DATE__ !== "undefined" ? __BUILD_DATE__ : new Date().toISOString().slice(0, 10);
/* eslint-enable no-undef */

// Drafts (#draft) are visible while writing locally, never in a production build.
const SHOW_DRAFTS = Boolean(import.meta.env?.DEV);

const BASE_PATH = "/chronicle";

const posix = {
  dirname: (p) => p.slice(0, p.lastIndexOf("/")) || "",
  basename: (p) => p.slice(p.lastIndexOf("/") + 1),
  join(dir, rel) {
    const parts = [];
    for (const seg of `${dir}/${rel}`.split("/")) {
      if (!seg || seg === ".") continue;
      if (seg === "..") parts.pop();
      else parts.push(seg);
    }
    return parts.join("/");
  },
};

const monthPrefixOf = (rel) => rel.split("/").slice(0, 2).join("/");

/* ── build the content model ─────────────────────────────────────────── */

const warnings = [];

// Keys are Chronicle-relative paths such as `2026/12/assets/attention.svg`.
const fileUrlByRel = new Map(Object.entries(FILE_URLS));
const rawByRel = new Map(Object.entries(RAW));

// Months
const monthByRel = new Map();
const monthByKey = new Map();
for (const [rel, raw] of rawByRel) {
  const m = MONTH_FILE_RE.exec(rel);
  if (!m) continue;
  const [, year, month, fileYear, fileMonth] = m;
  if (year !== fileYear || month !== fileMonth) {
    warnings.push({ file: rel, message: `Month file name doesn't match its folder ${year}/${month}; skipped.` });
    continue;
  }
  const parsed = parseMonthFile(raw, { year, month });
  for (const w of parsed.warnings) warnings.push({ file: rel, ...w });
  const key = `${year}-${month}`;
  const record = {
    key,
    year,
    month,
    rel,
    dir: `${year}/${month}`,
    label: monthLabel(year, month),
    url: `${BASE_PATH}/${year}/${month}`,
    summary: typeof parsed.meta.summary === "string" ? parsed.meta.summary : "",
    parsed,
  };
  monthByRel.set(rel, record);
  monthByKey.set(key, record);
}

// Write-ups: every other .md file under a month folder.
const noteByRel = new Map();
const noteByKey = new Map(); // `${year}/${month}/${slug}`
for (const [rel, raw] of rawByRel) {
  if (monthByRel.has(rel) || MONTH_FILE_RE.test(rel)) continue;
  const [year, month] = rel.split("/");
  let slug = slugify(posix.basename(rel)) || "note";
  if (noteByKey.has(`${year}/${month}/${slug}`)) {
    let n = 2;
    while (noteByKey.has(`${year}/${month}/${slug}-${n}`)) n++;
    warnings.push({ file: rel, message: `Write-up URL "${slug}" is already used in ${year}/${month}; using "${slug}-${n}".` });
    slug = `${slug}-${n}`;
  }
  const { data, content } = parseFrontmatter(raw);
  // Title: front-matter, else a leading `# Heading` (removed from the body), else the file name.
  let body = content;
  let title = typeof data.title === "string" ? data.title : "";
  const h1 = /^\s*#[ \t]+(.+?)[ \t]*\r?\n/.exec(body);
  if (!title && h1) {
    title = h1[1];
    body = body.slice(h1[0].length);
  }
  const record = {
    rel,
    year,
    month,
    slug,
    dir: posix.dirname(rel),
    url: `${BASE_PATH}/${year}/${month}/${slug}`,
    title: title || posix.basename(rel).replace(/\.md$/i, ""),
    description: typeof data.description === "string" ? data.description : "",
    date: typeof data.date === "string" && isRealDate(data.date) ? data.date : "",
    tags: (Array.isArray(data.tags) ? data.tags : data.tags ? [data.tags] : []).map((t) =>
      String(t).replace(/^#/, "").toLowerCase()
    ),
    rawBody: body,
  };
  noteByRel.set(rel, record);
  noteByKey.set(`${year}/${month}/${slug}`, record);
}

/* ── link resolution ─────────────────────────────────────────────────────
 * Obsidian links by file name (`[[attention.svg]]`) or by path. We try the
 * path relative to the current file, then from the Chronicle root, then by
 * file name — preferring a match in the same month, as Obsidian does.
 */
const allRels = [...new Set([...fileUrlByRel.keys(), ...rawByRel.keys()])].sort();
const relsByName = new Map();
for (const rel of allRels) {
  const names = [posix.basename(rel).toLowerCase()];
  if (rel.toLowerCase().endsWith(".md")) names.push(names[0].slice(0, -3));
  for (const name of names) {
    if (!relsByName.has(name)) relsByName.set(name, []);
    relsByName.get(name).push(rel);
  }
}
const relSet = new Set(allRels);

function safeDecode(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function pickPreferred(list, fromDir) {
  if (!list?.length) return null;
  const prefix = `${monthPrefixOf(fromDir)}/`;
  return list.find((r) => r.startsWith(prefix)) || list[0];
}

function findRel(target, fromDir) {
  const t = safeDecode(target.trim()).replace(/\\/g, "/").replace(/^\.\//, "");
  if (!t) return null;
  const tryPath = (p) => (relSet.has(p) ? p : relSet.has(`${p}.md`) ? `${p}.md` : null);

  if (t.includes("/")) {
    const direct = tryPath(posix.join(fromDir, t)) || tryPath(posix.join("", t));
    if (direct) return direct;
    const lower = t.toLowerCase();
    return pickPreferred(
      allRels.filter((r) => {
        const rl = r.toLowerCase();
        return rl.endsWith(`/${lower}`) || rl.endsWith(`/${lower}.md`);
      }),
      fromDir
    );
  }
  return tryPath(posix.join(fromDir, t)) || pickPreferred(relsByName.get(t.toLowerCase()), fromDir);
}

/** Resolve a link target to `{ kind, url, label }`, or null if not published. */
function resolveTarget(target, anchor, fromDir) {
  if (!target && anchor) return { kind: "anchor", url: `#${headingSlug(anchor)}`, label: anchor };
  const rel = findRel(target, fromDir);
  if (!rel) return null;

  const month = monthByRel.get(rel);
  if (month) {
    const date = /^(\d{4}-\d{2}-\d{2})/.exec(anchor || "")?.[1];
    return { kind: "month", url: date ? `${month.url}#${date}` : month.url, label: anchor || month.label };
  }
  const note = noteByRel.get(rel);
  if (note) {
    return {
      kind: "note",
      url: anchor ? `${note.url}#${headingSlug(anchor)}` : note.url,
      label: note.title,
    };
  }
  const url = fileUrlByRel.get(rel);
  if (url) {
    return { kind: IMAGE_EXT_RE.test(rel) ? "image" : "file", url, label: posix.basename(rel) };
  }
  return null;
}

const isExternal = (s) => !s || /^([a-z][a-z0-9+.-]*:|\/\/|\/|#)/i.test(s);

/**
 * Resolvers for standard markdown `![](…)` / `[](…)` inside a document in
 * `dir`, used by the markdown renderer. Unresolvable relative links are left
 * as written.
 */
export function makeChronicleResolvers(dir) {
  return {
    resolveSrc(src) {
      if (isExternal(src)) return src;
      return resolveTarget(src.split("#")[0], "", dir)?.url ?? src;
    },
    resolveHref(href) {
      if (isExternal(href)) return href;
      const [path, hash = ""] = href.split("#");
      return resolveTarget(path, safeDecode(hash), dir)?.url ?? href;
    },
  };
}

const transformFor = (dir) => (md) => transformObsidian(md, (target, anchor) => resolveTarget(target, anchor, dir));

/* ── entries, months, notes ──────────────────────────────────────────── */

const months = [];
for (const record of monthByKey.values()) {
  const transform = transformFor(record.dir);
  const seen = new Map();
  const entries = [];
  record.parsed.entries.forEach((e, order) => {
    const n = (seen.get(e.date) || 0) + 1;
    seen.set(e.date, n);
    if (e.draft && !SHOW_DRAFTS) return;
    const id = n === 1 ? e.date : `${e.date}-${n}`;
    const body = transform(e.body);
    entries.push({
      id,
      date: e.date,
      title: e.title,
      tags: e.tags,
      draft: e.draft,
      order,
      monthKey: record.key,
      dir: record.dir,
      url: `${record.url}#${id}`,
      body,
      excerpt: excerpt(body),
    });
  });
  // Newest first; same-day entries keep their written order reversed.
  entries.sort((a, b) => (a.date === b.date ? b.order - a.order : a.date < b.date ? 1 : -1));

  if (!entries.length) continue;
  months.push({
    key: record.key,
    year: record.year,
    month: record.month,
    label: record.label,
    url: record.url,
    dir: record.dir,
    summary: record.summary,
    intro: record.parsed.intro ? transform(record.parsed.intro) : "",
    entries,
    tags: [...new Set(entries.flatMap((e) => e.tags))],
    lastDate: entries[0].date,
  });
}
months.sort((a, b) => (a.key < b.key ? 1 : -1));

const notes = [...noteByKey.values()].map((n) => {
  const body = transformFor(n.dir)(n.rawBody);
  return {
    year: n.year,
    month: n.month,
    slug: n.slug,
    url: n.url,
    dir: n.dir,
    title: n.title,
    description: n.description || excerpt(body, 180),
    date: n.date,
    tags: n.tags,
    monthLabel: monthLabel(n.year, n.month),
    monthUrl: monthByKey.has(`${n.year}-${n.month}`) ? `${BASE_PATH}/${n.year}/${n.month}` : null,
    body,
  };
});

const entries = months.flatMap((m) => m.entries);

/* ── derived data ────────────────────────────────────────────────────── */

const tagCounts = new Map();
for (const e of entries) for (const t of e.tags) tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
const tags = [...tagCounts]
  .map(([tag, count]) => ({ tag, count }))
  .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));

const activity = {};
for (const e of [...entries].reverse()) {
  const day = (activity[e.date] ||= { count: 0, titles: [], url: e.url });
  day.count += 1;
  day.titles.push(e.title);
}

function longestStreak(dates) {
  let best = 0;
  let run = 0;
  let prev = null;
  for (const d of dates) {
    const t = dateToUTC(d);
    run = prev !== null && t - prev === 86400000 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = t;
  }
  return best;
}
const activeDates = Object.keys(activity).sort();
const stats = {
  entries: entries.length,
  activeDays: activeDates.length,
  longestStreak: longestStreak(activeDates),
  topics: tags.length,
  first: activeDates[0] || null,
  last: activeDates[activeDates.length - 1] || null,
};

/* ── public API ──────────────────────────────────────────────────────── */

/** All months that have at least one visible entry, newest first. */
export const getChronicleMonths = () => months;

export const getChronicleMonth = (year, month) => monthByKeyVisible(`${year}-${month}`);
function monthByKeyVisible(key) {
  return months.find((m) => m.key === key) || null;
}

/** All visible entries, newest first. */
export const getChronicleEntries = () => entries;

export const getChronicleNote = (year, month, slug) =>
  notes.find((n) => n.year === year && n.month === month && n.slug === slug) || null;

export const getChronicleNotes = () => notes;
export const getChronicleTags = () => tags;
export const getChronicleStats = () => stats;
/** `{ 'YYYY-MM-DD': { count, titles, url } }` */
export const getChronicleActivity = () => activity;
export const hasChronicle = () => entries.length > 0;
export const getChronicleWarnings = () => warnings;

/** Every Chronicle page, with a last-modified date, for prerender + sitemap. */
export function getChronicleRoutes() {
  return [
    { url: BASE_PATH, lastmod: stats.last || CHRONICLE_BUILD_DATE, kind: "index" },
    { url: `${BASE_PATH}/feed`, lastmod: stats.last || CHRONICLE_BUILD_DATE, kind: "feed" },
    ...months.map((m) => ({ url: m.url, lastmod: m.lastDate, kind: "month" })),
    ...notes.map((n) => ({
      url: n.url,
      lastmod:
        n.date ||
        monthByKeyVisible(`${n.year}-${n.month}`)?.lastDate ||
        utcToDate(Date.UTC(Number(n.year), Number(n.month), 0)),
      kind: "note",
    })),
  ];
}
