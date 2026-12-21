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
 * The folder is listed by the same scanner the Chronicle CLI uses
 * (scripts/chronicle/lib/vault.mjs): only files under `YYYY/MM/`, no dot-files
 * or dot-folders (.obsidian, .trash, …), and links/junctions are never followed,
 * so the build can't pick up anything outside the Chronicle folder.
 */
import fs from "node:fs";
import path from "node:path";
import { scanChronicle } from "./scripts/chronicle/lib/vault.mjs";

const VIRTUAL_ID = "virtual:chronicle-content";
const RESOLVED_ID = `\0${VIRTUAL_ID}`;
const MD_RE = /\.md$/i;

// With CHRONICLE_VAULT_DIR set, `publish: true` notes from the rest of the vault
// are included too, at the Chronicle path they publish at (see lib/notes.mjs).
const scan = (root, vaultDir) => scanChronicle(root, { vaultDir }).files;

/**
 * `chronicle pull` leaves .chronicle-release.json in the folder it fills. Its
 * release ID is built into the site (dist/chronicle/release.json), so CI and
 * `chronicle deploy` can tell which release is live. A vault has no marker → null.
 */
function readReleaseMarker(root) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(root, ".chronicle-release.json"), "utf8"));
    if (!/^release-\d{5}$/.test(data.release)) return null;
    return {
      release: data.release,
      content_hash: typeof data.content_hash === "string" ? data.content_hash : null,
      created_at: typeof data.created_at === "string" ? data.created_at : null,
    };
  } catch {
    return null;
  }
}

export default function chronicle({ dir, vaultDir = null }) {
  const root = dir.split(path.sep).join("/");
  const vault = vaultDir ? vaultDir.split(path.sep).join("/") : null;
  const under = (base, file) => file.split(path.sep).join("/").toLowerCase().startsWith(`${base.toLowerCase()}/`);
  const inRoot = (file) => under(root, file);
  // A note elsewhere in the vault may gain or lose `publish: true` on any save.
  const isVaultNote = (file) =>
    vault && under(vault, file) && !inRoot(file) && /\.md$/i.test(file) && !/[\\/]\./.test(file.slice(vault.length));

  return {
    name: "chronicle-content",

    resolveId(id) {
      return id === VIRTUAL_ID ? RESOLVED_ID : null;
    },

    load(id) {
      if (id !== RESOLVED_ID) return null;
      const entries = scan(root, vaultDir);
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
        `export const release = ${JSON.stringify(readReleaseMarker(root))};`,
        "",
      ].join("\n");
    },

    // Dev: watch the folder (it may be outside the project). Edits to existing
    // files flow through Vite's module graph; adding or removing a file changes
    // the import list, so rebuild the virtual module and reload the page.
    configureServer(server) {
      server.watcher.add(vault ?? root);
      const rescan = () => {
        const mod = server.moduleGraph.getModuleById(RESOLVED_ID);
        if (mod) server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: "full-reload" });
      };
      const onAddOrRemove = (file) => {
        if (inRoot(file) || isVaultNote(file)) rescan();
      };
      server.watcher.on("add", onAddOrRemove);
      server.watcher.on("unlink", onAddOrRemove);
      server.watcher.on("change", (file) => {
        if (isVaultNote(file)) rescan();
      });
    },
  };
}
