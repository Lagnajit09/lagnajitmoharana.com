/**
 * notes.mjs — publish any vault note with `publish: true` (Phase 8).
 *
 * Off unless CHRONICLE_VAULT_DIR names the vault root. Then:
 *   • the vault is listed (names only), skipping dot-folders (.obsidian, .trash…),
 *     links/junctions, and the Chronicle folder itself (already published);
 *   • each .md note's front matter is read (the first 64 KB) — nothing else;
 *   • a note whose front matter says `publish: true` is read in full and becomes a
 *     write-up of the month in its `date:` — `YYYY/MM/assets/<file name>.md`,
 *     page /chronicle/YYYY/MM/<slug>;
 *   • images and files it embeds or links (png, jpg, svg, pdf…) go with it, into the
 *     same `assets/` folder. Links to other notes publish nothing: they render as
 *     plain text unless that note is published too.
 *
 * The note is never written to. Remove `publish: true` and the next publish
 * offers to take the page down (like deleting a file).
 */
import fs from "node:fs";
import path from "node:path";
import { isPublishedPath, isRealDate, parseWikiTarget } from "../../../src/lib/chronicle/parse.js";
import { makeFinder, posix, isExternal, safeDecode } from "../../../src/lib/chronicle/resolve.js";
import { parseFrontmatter } from "../../../src/lib/frontmatter.js";
import { proseOnly } from "./check.mjs";
import { isSafeRel, isSyncConflict } from "./vault.mjs"; // (vault.mjs imports this file too — only functions cross, so the cycle is safe)

const WIN = process.platform === "win32";
const norm = (p) => (WIN ? p.toLowerCase() : p);
const toPosix = (p) => p.split(path.sep).join("/");
const HEAD_BYTES = 64 * 1024;
const MAX_NOTE = 5 * 1024 * 1024;

const isInsideAbs = (parent, child) => {
  const rel = path.relative(norm(parent), norm(child));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
};

function realDir(dir) {
  try {
    const real = fs.realpathSync.native(path.resolve(dir));
    return fs.statSync(real).isDirectory() ? real : null;
  } catch {
    return null;
  }
}

/** Every file in the vault (vault-relative, forward slashes), never following links. */
function listVault(root, skip) {
  const files = [];
  const walk = (abs, rel) => {
    let items;
    try {
      items = fs.readdirSync(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const item of items) {
      if (item.name.startsWith(".") || item.isSymbolicLink()) continue;
      const childAbs = path.join(abs, item.name);
      const childRel = rel ? `${rel}/${item.name}` : item.name;
      let real;
      try {
        real = fs.realpathSync.native(childAbs);
      } catch {
        continue;
      }
      if (norm(toPosix(path.relative(root, real))) !== norm(childRel)) continue; // a junction or other indirection
      if (item.isDirectory()) {
        if (!skip.some((s) => norm(real) === norm(s))) walk(childAbs, childRel);
      } else if (item.isFile()) files.push({ rel: childRel, abs: childAbs });
    }
  };
  walk(root, "");
  return files.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
}

function readHead(abs) {
  const fd = fs.openSync(abs, "r");
  try {
    const buf = Buffer.alloc(HEAD_BYTES);
    const n = fs.readSync(fd, buf, 0, HEAD_BYTES, 0);
    return buf.subarray(0, n).toString("utf8");
  } finally {
    fs.closeSync(fd);
  }
}

/** Link targets in a note's prose: `![[x]]`, `[[x]]`, `![](x)`, `[](x)`. */
function linkTargets(text) {
  const prose = proseOnly(text);
  const out = [];
  for (const m of prose.matchAll(/!?\[\[([^[\]\n]+?)\]\]/g)) {
    const { target } = parseWikiTarget(m[1]);
    if (target) out.push(target);
  }
  for (const m of prose.matchAll(/!?\[[^\]\n]*\]\(\s*(?:<([^>\n]+)>|([^)\s]+))/g)) {
    const url = (m[1] ?? m[2]).trim();
    if (!isExternal(url)) out.push(safeDecode(url.split("#")[0]));
  }
  return out.filter(Boolean);
}

/**
 * Find the vault's `publish: true` notes and what they embed.
 * Returns { files: [{ rel, abs, size, from }], issues: [{ level, file, line, message }] }.
 * `rel` is the Chronicle path the file is published at; `from` is its vault path.
 */
export function scanPublishedNotes({ vaultDir, chronicleRoot }) {
  const files = [];
  const issues = [];
  const add = (level, file, message) => issues.push({ level, file, line: 0, message });

  const root = realDir(vaultDir);
  if (!root) {
    add("error", "", `CHRONICLE_VAULT_DIR not found: ${path.resolve(vaultDir)}`);
    return { files, issues };
  }
  if (!chronicleRoot || !isInsideAbs(root, chronicleRoot) || norm(root) === norm(chronicleRoot)) {
    add("error", "", `CHRONICLE_VAULT_DIR (${root}) must be the vault that contains the Chronicle folder${chronicleRoot ? ` (${chronicleRoot})` : ""}.`);
    return { files, issues };
  }

  const listed = listVault(root, [chronicleRoot]);
  // Conflict copies are never published or linked to; one of a published note is an error.
  const all = listed.filter((f) => !isSyncConflict(posix.basename(f.rel)));
  for (const f of listed) {
    if (!isSyncConflict(posix.basename(f.rel)) || !/\.md$/i.test(f.rel)) continue;
    const { data } = parseFrontmatter(readHead(f.abs));
    if (String(data.publish ?? "").trim().toLowerCase() === "true") {
      add("error", `(vault) ${f.rel}`, "A sync conflict copy of a published note. Merge what you need into the original, then delete this copy.");
    }
  }
  const absByRel = new Map(all.map((f) => [f.rel, f.abs]));
  const findInVault = makeFinder(all.map((f) => f.rel));
  const placed = new Map(); // chronicle rel → vault rel

  const place = (rel, from, abs) => {
    const prev = placed.get(rel);
    if (prev && prev !== from) {
      add("error", rel, `Both "${prev}" and "${from}" would be published as ${rel} — rename one of them.`);
      return;
    }
    if (prev) return;
    placed.set(rel, from);
    files.push({ rel, abs: toPosix(abs), size: fs.statSync(abs).size, from });
  };

  for (const note of all) {
    if (!/\.md$/i.test(note.rel)) continue;
    let st;
    try {
      st = fs.statSync(note.abs);
    } catch {
      continue;
    }
    const head = readHead(note.abs);
    if (!/^﻿?---\r?\n[\s\S]*?^publish\s*:/m.test(head)) continue;
    const { data } = parseFrontmatter(head);
    if (String(data.publish ?? "").trim().toLowerCase() !== "true") continue;

    const label = `(vault) ${note.rel}`;
    if (st.size > MAX_NOTE) {
      add("error", label, "publish: true, but the note is over 5 MB — not published.");
      continue;
    }
    if (typeof data.date !== "string" || !isRealDate(data.date)) {
      add("warn", label, "publish: true needs a date: YYYY-MM-DD in the front matter (it picks the month the page belongs to) — not published.");
      continue;
    }
    const [y, m] = data.date.split("-");
    const name = posix.basename(note.rel);
    const rel = `${y}/${m}/assets/${name}`;
    if (!isPublishedPath(rel) || !isSafeRel(rel)) {
      add("warn", label, `publish: true, but its file name can't be used in a URL — rename it. Not published.`);
      continue;
    }
    place(rel, note.rel, note.abs);

    const text = fs.readFileSync(note.abs, "utf8");
    const fromDir = posix.dirname(note.rel);
    for (const target of linkTargets(text)) {
      const hit = findInVault(target, fromDir);
      if (!hit || /\.md$/i.test(hit)) continue; // notes publish only with their own publish: true
      const assetRel = `${y}/${m}/assets/${posix.basename(hit)}`;
      if (!isPublishedPath(assetRel) || !isSafeRel(assetRel)) continue; // a type or name the Chronicle doesn't publish
      place(assetRel, hit, absByRel.get(hit));
    }
  }
  return { files, issues, root };
}

/** Re-check, at read time, that a published note's file is still a plain file inside the vault. */
export function readNoteFile(vaultRoot, abs) {
  const p = path.resolve(abs);
  if (!isInsideAbs(vaultRoot, p)) throw new Error(`Refusing a path outside the vault: ${abs}`);
  let cur = vaultRoot;
  for (const seg of path.relative(vaultRoot, p).split(path.sep)) {
    if (seg.startsWith(".")) throw new Error(`Refusing a file in a dot-folder: ${abs}`);
    cur = path.join(cur, seg);
    if (fs.lstatSync(cur).isSymbolicLink()) throw new Error(`Refusing to follow a link: ${abs}`);
  }
  if (!isInsideAbs(vaultRoot, fs.realpathSync.native(p))) throw new Error(`Refusing a path that resolves outside the vault: ${abs}`);
  return fs.readFileSync(p);
}
