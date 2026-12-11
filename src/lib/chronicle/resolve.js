/**
 * chronicle/resolve.js — how a link target inside the Chronicle maps to a file.
 *
 * Pure (no Node or browser APIs) and works only on the list of published
 * Chronicle-relative paths it is given, so it can never reach a file outside
 * the Chronicle folder. Shared by the site loader (index.js) and the CLI
 * (`chronicle check`), so both resolve `[[links]]` identically.
 *
 * Obsidian links by file name (`[[attention.svg]]`) or by path. We try the
 * path relative to the current file, then from the Chronicle root, then by
 * file name — preferring a match in the same month, as Obsidian does.
 */

export const posix = {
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

/** True when `rel`, read from `dir`, climbs above the Chronicle root. */
export function escapesRoot(dir, rel) {
  let depth = 0;
  for (const seg of `${dir}/${rel}`.split("/")) {
    if (!seg || seg === ".") continue;
    depth += seg === ".." ? -1 : 1;
    if (depth < 0) return true;
  }
  return false;
}

export const monthPrefixOf = (rel) => rel.split("/").slice(0, 2).join("/");

export function safeDecode(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** URLs, root-relative paths and bare anchors are left alone by the resolver. */
export const isExternal = (s) => !s || /^([a-z][a-z0-9+.-]*:|\/\/|\/|#)/i.test(s);

/**
 * Build `findRel(target, fromDir)` over a list of Chronicle-relative paths.
 * Returns the matching path, or null when the target isn't in the list.
 */
export function makeFinder(rels) {
  const allRels = [...new Set(rels)].sort();
  const relSet = new Set(allRels);
  const relsByName = new Map();
  for (const rel of allRels) {
    const names = [posix.basename(rel).toLowerCase()];
    if (rel.toLowerCase().endsWith(".md")) names.push(names[0].slice(0, -3));
    for (const name of names) {
      if (!relsByName.has(name)) relsByName.set(name, []);
      relsByName.get(name).push(rel);
    }
  }

  const pickPreferred = (list, fromDir) => {
    if (!list?.length) return null;
    const prefix = `${monthPrefixOf(fromDir)}/`;
    return list.find((r) => r.startsWith(prefix)) || list[0];
  };

  return function findRel(target, fromDir) {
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
  };
}
