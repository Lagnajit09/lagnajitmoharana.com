/**
 * vault.mjs — the only code that touches the Chronicle folder on disk.
 *
 * Confinement rules (enforced here, so no command can bypass them):
 *   • Every path is Chronicle-relative ("2026/12/2026-12.md"). Absolute paths,
 *     drive letters, backslashes, "..", "." and empty segments are rejected.
 *   • Dot-files and dot-folders (.obsidian, .trash, …) are never listed or opened.
 *   • Symbolic links and Windows junctions are never followed — not while
 *     scanning, not when reading, not when writing.
 *   • Every real path is re-checked to sit inside the Chronicle folder.
 *   • The Chronicle folder itself must not be a vault root (contain .obsidian),
 *     so a mis-set CHRONICLE_DIR can't expose the rest of the vault.
 *
 * Nothing above the Chronicle folder is ever listed, read, written or stat'ed —
 * unless you opt in to `publish: true` notes by setting CHRONICLE_VAULT_DIR. Then
 * notes.mjs lists the vault, reads each note's front matter, and reads in full only
 * the notes marked `publish: true` and the files they embed (same link and
 * dot-folder rules). Those appear here under the Chronicle path they publish at.
 * Nothing outside the Chronicle folder is ever written.
 */
import fs from "node:fs";
import path from "node:path";
import { isPublishedPath, MONTH_DIR_RE, MONTH_FILE_RE } from "../../../src/lib/chronicle/parse.js";
import { scanPublishedNotes, readNoteFile } from "./notes.mjs";

export class VaultError extends Error {}

const WIN = process.platform === "win32";
// Control characters and characters that are illegal or special in Windows names.
// eslint-disable-next-line no-control-regex
const BAD_CHARS = /[\u0000-\u001f\u007f\\:*?"<>|]/;

/** A clean Chronicle-relative path: `a/b/c.ext`, no dot segments, no tricks. */
export function isSafeRel(rel) {
  if (typeof rel !== "string" || !rel || rel.length > 512) return false;
  if (rel.startsWith("/") || /^[a-z]:/i.test(rel)) return false;
  return rel.split("/").every(
    (seg) => seg && !seg.startsWith(".") && !BAD_CHARS.test(seg) && seg === seg.trim() && !seg.endsWith(".")
  );
}

const norm = (p) => (WIN ? p.toLowerCase() : p);

/**
 * A copy a sync tool made when two devices changed the same file:
 *   Syncthing          2026-12.sync-conflict-20261221-101500-ABCDEF7.md
 *   Dropbox, Obsidian Sync, Nextcloud   2026-12 (Laptop's conflicted copy 2026-12-21).md
 * Never published: it would become a duplicate page, or a second copy of a month.
 */
export const isSyncConflict = (name) => /\.sync-conflict-\d{8}-\d{6}/i.test(name) || /\bconflicted copy\b/i.test(name);

/** True when `child` is `parent` or inside it (both absolute). */
export function isInside(parent, child) {
  const rel = path.relative(norm(parent), norm(child));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

const toPosix = (p) => p.split(path.sep).join("/");

function realDir(dir) {
  let real;
  try {
    real = fs.realpathSync.native(path.resolve(dir));
  } catch {
    return null;
  }
  return fs.statSync(real).isDirectory() ? real : null;
}

/**
 * List the Chronicle folder. Returns
 *   files:   [{ rel, abs, size }]   — published files (abs uses forward slashes)
 *   ignored: [{ rel, reason }]      — reason: "location" | "type" | "name" | "link" | "special"
 * A missing folder is simply empty (CI builds without content).
 *
 * With `vaultDir`, `publish: true` notes from the rest of the vault are added to
 * `files` (each with `from`, its vault path), and
 *   notes: { root, issues: [{ level, file, line, message }] }
 * reports what couldn't be published.
 */
export function scanChronicle(dir, { vaultDir = null } = {}) {
  const root = realDir(dir);
  const files = [];
  const ignored = [];
  if (!root) return { root: null, files, ignored, notes: null };

  const walk = (abs, rel) => {
    let items;
    try {
      items = fs.readdirSync(abs, { withFileTypes: true });
    } catch {
      ignored.push({ rel: rel || ".", reason: "special" });
      return;
    }
    for (const item of items) {
      if (item.name.startsWith(".")) continue;
      const childRel = rel ? `${rel}/${item.name}` : item.name;
      const childAbs = path.join(abs, item.name);

      if (item.isSymbolicLink()) {
        ignored.push({ rel: childRel, reason: "link" });
        continue;
      }
      if (!item.isDirectory() && !item.isFile()) {
        ignored.push({ rel: childRel, reason: "special" });
        continue;
      }
      // Belt and braces: reparse points that don't report as links (or any
      // other indirection) must still resolve to exactly this path.
      let real;
      try {
        real = fs.realpathSync.native(childAbs);
      } catch {
        ignored.push({ rel: childRel, reason: "special" });
        continue;
      }
      if (norm(toPosix(path.relative(root, real))) !== norm(childRel)) {
        ignored.push({ rel: childRel, reason: "link" });
        continue;
      }

      if (item.isDirectory()) {
        walk(childAbs, childRel);
        continue;
      }
      if (isSyncConflict(item.name)) ignored.push({ rel: childRel, reason: "conflict" });
      else if (!isSafeRel(childRel)) ignored.push({ rel: childRel, reason: "name" });
      else if (!isPublishedPath(childRel))
        ignored.push({ rel: childRel, reason: MONTH_DIR_RE.test(childRel) ? "type" : "location" });
      else files.push({ rel: childRel, abs: toPosix(childAbs), size: fs.statSync(childAbs).size });
    }
  };
  walk(root, "");

  let notes = null;
  if (vaultDir) {
    const found = scanPublishedNotes({ vaultDir, chronicleRoot: root });
    notes = { root: found.root ?? null, issues: found.issues };
    const own = new Set(files.map((f) => norm(f.rel)));
    for (const f of found.files) {
      if (own.has(norm(f.rel))) {
        notes.issues.push({ level: "error", file: f.rel, line: 0, message: `"${f.from}" (publish: true) would replace this Chronicle file — rename one of them.` });
      } else files.push(f);
    }
  }
  files.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return { root, files, ignored, notes };
}

/**
 * Open the Chronicle folder for the CLI. All access goes through the returned
 * object; `rel` arguments are validated before anything touches the disk.
 */
export function openVault(dir, { vaultDir = null } = {}) {
  if (!dir) {
    throw new VaultError(
      "CHRONICLE_DIR is not set. Add CHRONICLE_DIR=D:/notes/vault/chronicle to .env.local."
    );
  }
  const root = realDir(dir);
  if (!root) throw new VaultError(`Chronicle folder not found: ${path.resolve(dir)}`);
  if (path.parse(root).root === root) {
    throw new VaultError(`CHRONICLE_DIR points at a drive root (${root}). Point it at the chronicle folder.`);
  }
  if (fs.existsSync(path.join(root, ".obsidian"))) {
    throw new VaultError(
      `CHRONICLE_DIR points at an Obsidian vault root (${root}).\n` +
        "Point it at the chronicle folder inside the vault, so the rest of the vault stays private."
    );
  }

  /** Validate `rel` and return its absolute path; refuses links on the way down. */
  function resolve(rel) {
    if (!isSafeRel(rel)) throw new VaultError(`Refusing a path outside the Chronicle folder: ${JSON.stringify(rel)}`);
    const abs = path.join(root, ...rel.split("/"));
    if (!isInside(root, abs)) throw new VaultError(`Refusing a path outside the Chronicle folder: ${rel}`);
    let cur = root;
    for (const seg of rel.split("/")) {
      cur = path.join(cur, seg);
      let st;
      try {
        st = fs.lstatSync(cur);
      } catch (err) {
        if (err.code === "ENOENT") break;
        throw err;
      }
      if (st.isSymbolicLink()) throw new VaultError(`Refusing to follow a link: ${rel}`);
    }
    if (fs.existsSync(abs) && !isInside(root, fs.realpathSync.native(abs))) {
      throw new VaultError(`Refusing a path that resolves outside the Chronicle folder: ${rel}`);
    }
    return abs;
  }

  /** The CLI only ever writes month files (`til`). */
  function resolveWritable(rel) {
    if (!MONTH_FILE_RE.test(rel)) throw new VaultError(`Refusing to write ${rel} — only month files (YYYY/MM/YYYY-MM.md) are written.`);
    return resolve(rel);
  }

  // `publish: true` notes from the last scan: Chronicle path → { abs, from }. Read-only.
  let fromVault = new Map();
  let vaultRoot = null;

  return {
    root,
    vaultDir,
    scan() {
      const result = scanChronicle(root, { vaultDir });
      vaultRoot = result.notes?.root ?? null;
      fromVault = new Map(result.files.filter((f) => f.from).map((f) => [f.rel, { abs: f.abs, from: f.from }]));
      return result;
    },
    /** The vault path a published note came from, or null for a Chronicle file. */
    sourceOf: (rel) => fromVault.get(rel)?.from ?? null,
    /** Absolute path of a Chronicle file (for an `obsidian://` link). */
    absPath: (rel) => resolve(rel),
    exists(rel) {
      return fs.existsSync(resolve(rel));
    },
    read(rel) {
      const note = fromVault.get(rel);
      if (note) {
        try {
          return readNoteFile(vaultRoot, note.abs);
        } catch (err) {
          throw new VaultError(`${note.from}: ${err.message}`);
        }
      }
      const abs = resolve(rel);
      if (!fs.lstatSync(abs).isFile()) throw new VaultError(`Not a file: ${rel}`);
      return fs.readFileSync(abs);
    },
    /** Create a new file (fails if it exists); parent folders are created inside the root. */
    create(rel, text) {
      const abs = resolveWritable(rel);
      resolve(rel.split("/").slice(0, -1).join("/"));
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      resolveWritable(rel); // re-check now the folders exist
      fs.writeFileSync(abs, text, { flag: "wx" });
    },
    append(rel, text) {
      const abs = resolveWritable(rel);
      if (!fs.lstatSync(abs).isFile()) throw new VaultError(`Not a file: ${rel}`);
      fs.appendFileSync(abs, text);
    },
  };
}
