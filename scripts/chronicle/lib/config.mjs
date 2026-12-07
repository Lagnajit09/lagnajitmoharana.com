/**
 * config.mjs — CLI settings, read the same way Vite reads them
 * (process.env first, then .env.local / .env / .env.[mode]).
 *
 *   CHRONICLE_DIR        the Chronicle folder inside the vault (required for til/check/publish)
 *   CHRONICLE_STORE      "local" (default) — "r2" arrives in Phase 4
 *   CHRONICLE_STORE_DIR  local store folder, default .chronicle-store (must be inside the repo)
 *
 * The CLI writes to exactly two kinds of place: month files inside
 * CHRONICLE_DIR (`til`), and folders inside the repo (the local store, `pull`).
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnv } from "vite";
import { isInside } from "./vault.mjs";
import { CliError } from "./ui.mjs";

export const REPO_ROOT = path.resolve(fileURLToPath(new URL("../../..", import.meta.url)));
export const DEFAULT_PULL_DIR = path.join(REPO_ROOT, "src", "content", "chronicle");

export function loadConfig({ mode = "production" } = {}) {
  const env = loadEnv(mode, REPO_ROOT, "");
  const chronicleDir = env.CHRONICLE_DIR ? path.resolve(REPO_ROOT, env.CHRONICLE_DIR) : null;
  const kind = (env.CHRONICLE_STORE || "local").toLowerCase();

  const store = { kind };
  if (kind === "local") {
    store.dir = path.resolve(REPO_ROOT, env.CHRONICLE_STORE_DIR || ".chronicle-store");
    if (!isInside(REPO_ROOT, store.dir) || isInside(store.dir, REPO_ROOT)) {
      throw new CliError(`CHRONICLE_STORE_DIR must be a folder inside the repo (${REPO_ROOT}), got ${store.dir}.`);
    }
    if (chronicleDir && (isInside(chronicleDir, store.dir) || isInside(store.dir, chronicleDir))) {
      throw new CliError(
        `CHRONICLE_STORE_DIR (${store.dir}) overlaps the Chronicle folder (${chronicleDir}). Keep them apart.`
      );
    }
  } else if (kind !== "r2") {
    throw new CliError(`Unknown CHRONICLE_STORE "${kind}" — use "local" (or "r2" from Phase 4).`);
  }

  return { mode, chronicleDir, store, env };
}
