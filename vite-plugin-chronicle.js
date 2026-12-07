/**
 * vite-plugin-chronicle — exposes the Chronicle folder as `virtual:chronicle-content`.
 *
 *   import { markdown, files } from "virtual:chronicle-content";
 *   markdown["2026/12/2026-12.md"]          → raw markdown
 *   files["2026/12/assets/attention.svg"]   → built asset URL
 *
 * Why not import.meta.glob: glob emits *relative* imports, and on Windows there
 * is no relative path between drives (project on D:, Obsidian vault on C:).
 * This plugin scans the folder itself and emits absolute imports instead, keyed
 * by clean Chronicle-relative paths.
 *
 * Only files under `YYYY/MM/` are included; dot-files and dot-folders
 * (.obsidian, .trash, …) are skipped.
 */
import fs from "node:fs";
import path from "node:path";

const VIRTUAL_ID = "virtual:chronicle-content";
const RESOLVED_ID = `\0${VIRTUAL_ID}`;
const MD_RE = /\.md$/i;
const FILE_RE = /\.(png|jpe?g|webp|gif|svg|avif|pdf)$/i;
const MONTH_DIR_RE = /^\d{4}\/\d{2}\//;

function scan(root) {
  const out = [];
  const walk = (dir, rel) => {
    let items;
    try {
      items = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return; // missing folder → no content
    }
    for (const item of items) {
      if (item.name.startsWith(".")) continue;
      const childRel = rel ? `${rel}/${item.name}` : item.name;
      const abs = `${dir}/${item.name}`;
      if (item.isDirectory()) walk(abs, childRel);
      else if (item.isFile() && MONTH_DIR_RE.test(childRel) && (MD_RE.test(item.name) || FILE_RE.test(item.name))) {
        out.push({ rel: childRel, abs });
      }
    }
  };
  walk(root, "");
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}

export default function chronicle({ dir }) {
  const root = dir.split(path.sep).join("/");
  const inRoot = (file) => {
    const f = file.split(path.sep).join("/").toLowerCase();
    return f.startsWith(`${root.toLowerCase()}/`);
  };

  return {
    name: "chronicle-content",

    resolveId(id) {
      return id === VIRTUAL_ID ? RESOLVED_ID : null;
    },

    load(id) {
      if (id !== RESOLVED_ID) return null;
      const entries = scan(root);
      const imports = [];
      const md = [];
      const files = [];
      entries.forEach(({ rel, abs }, i) => {
        const isMd = MD_RE.test(rel);
        const name = `${isMd ? "m" : "f"}${i}`;
        imports.push(`import ${name} from ${JSON.stringify(`${abs}?${isMd ? "raw" : "url"}`)};`);
        (isMd ? md : files).push(`  ${JSON.stringify(rel)}: ${name},`);
      });
      return [
        ...imports,
        `export const markdown = {\n${md.join("\n")}\n};`,
        `export const files = {\n${files.join("\n")}\n};`,
        "",
      ].join("\n");
    },

    // Dev: watch the folder (it may be outside the project). Edits to existing
    // files flow through Vite's module graph; adding or removing a file changes
    // the import list, so rebuild the virtual module and reload the page.
    configureServer(server) {
      server.watcher.add(root);
      const onAddOrRemove = (file) => {
        if (!inRoot(file)) return;
        const mod = server.moduleGraph.getModuleById(RESOLVED_ID);
        if (mod) server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: "full-reload" });
      };
      server.watcher.on("add", onAddOrRemove);
      server.watcher.on("unlink", onAddOrRemove);
    },
  };
}
