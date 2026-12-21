import fs from "node:fs";
import path from "node:path";
import { defineConfig, loadEnv, searchForWorkspaceRoot } from "vite";
import react from "@vitejs/plugin-react";
import chronicle from "./vite-plugin-chronicle.js";

// Forward-slash path with the on-disk casing. On Windows a shell can report
// the cwd as `d:\…` while Vite resolves modules as `D:/…`.
function canonical(p) {
  let real = p;
  try {
    real = fs.realpathSync.native(p);
  } catch {
    // Folder doesn't exist yet (e.g. empty Chronicle) — globs simply match nothing.
  }
  return real.split(path.sep).join("/").replace(/^[a-z]:/, (d) => d.toUpperCase());
}

// `vite preview` only serves dist/<path>/index.html for URLs ending in "/";
// without the slash it falls back to dist/index.html (the prerendered home
// page), so every other page fails hydration locally. Firebase Hosting serves
// the folder's index.html, so mirror that to make local previews trustworthy.
function previewDirectoryIndex() {
  return {
    name: "preview-directory-index",
    configurePreviewServer(server) {
      const dist = path.resolve(server.config.root, server.config.build.outDir);
      server.middlewares.use((req, _res, next) => {
        const [pathname, query] = (req.url || "").split("?");
        if (pathname && !pathname.endsWith("/") && !path.extname(pathname)) {
          let decoded = pathname;
          try {
            decoded = decodeURIComponent(pathname);
          } catch {
            /* keep as-is */
          }
          if (fs.existsSync(path.join(dist, decoded, "index.html"))) {
            req.url = `${pathname}/index.html${query ? `?${query}` : ""}`;
          }
        }
        next();
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");

  // Chronicle content folder. Defaults to the gitignored src/content/chronicle;
  // point CHRONICLE_DIR at your vault's Chronicle/ folder (in .env.local) to
  // preview while writing, or use `npm run dev:sample` for the sample content.
  const chronicleDir = canonical(
    path.resolve(process.cwd(), process.env.CHRONICLE_DIR || env.CHRONICLE_DIR || "src/content/chronicle")
  );

  // Optional: the vault root, so `publish: true` notes elsewhere in it preview too.
  // Only used when the content comes straight from the vault (not a pulled release).
  const vaultSetting = process.env.CHRONICLE_VAULT_DIR || env.CHRONICLE_VAULT_DIR;
  const vaultDir = vaultSetting ? canonical(path.resolve(process.cwd(), vaultSetting)) : null;
  const useVault = vaultDir && chronicleDir.toLowerCase().startsWith(`${vaultDir.toLowerCase()}/`) ? vaultDir : null;

  return {
    plugins: [react(), chronicle({ dir: chronicleDir, vaultDir: useVault }), previewDirectoryIndex()],
    define: {
      // One date for the whole build so the heatmap prerenders and hydrates identically.
      __BUILD_DATE__: JSON.stringify(process.env.BUILD_DATE || new Date().toISOString().slice(0, 10)),
    },
    server: {
      // Allow the dev server to read a Chronicle folder outside the project.
      fs: { allow: [searchForWorkspaceRoot(process.cwd()), useVault ?? chronicleDir] },
    },
    build: {
      // Always emit real files (never data: URIs) for:
      //  - PDFs, which browsers refuse to open from a data: URI in a new tab;
      //  - Chronicle assets, whose URLs are written into markdown before
      //    rendering (react-markdown strips data: URLs) and into rss.xml.
      assetsInlineLimit: (file) => {
        const f = file.split(path.sep).join("/").toLowerCase();
        const contentRoot = (useVault ?? chronicleDir).toLowerCase();
        if (f.endsWith(".pdf") || f.startsWith(`${contentRoot}/`)) return false;
        return undefined;
      },
    },
  };
});
