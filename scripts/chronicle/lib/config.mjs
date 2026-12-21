/**
 * config.mjs — CLI settings.
 *
 * Read in this order (first wins): process.env → .env.chronicle → Vite's env
 * files (.env.local / .env / .env.[mode]). `.env.chronicle` holds the R2
 * credentials; it is gitignored and, unlike .env.local, never loaded by Vite,
 * so secrets stay out of every dev server and build.
 *
 *   CHRONICLE_DIR                    the Chronicle folder inside the vault (til/check/publish)
 *   CHRONICLE_VAULT_DIR              optional: the vault root, to publish `publish: true` notes
 *   CHRONICLE_STORE                  "local" (default) or "r2"
 *   CHRONICLE_STORE_DIR              local store folder, default .chronicle-store (inside the repo)
 *   CHRONICLE_R2_ACCOUNT_ID          Cloudflare account ID (32 hex characters)
 *   CHRONICLE_R2_BUCKET              bucket name
 *   CHRONICLE_R2_ACCESS_KEY_ID       R2 API token → Access Key ID
 *   CHRONICLE_R2_SECRET_ACCESS_KEY   R2 API token → Secret Access Key
 *   CHRONICLE_R2_ENDPOINT            optional, e.g. an EU-jurisdiction endpoint
 *   CHRONICLE_SITE_URL               the live site (default https://lagnajitmoharana.web.app)
 *   CHRONICLE_GITHUB_TOKEN           fine-grained token for deploy/rollback (Contents: write, Actions: read)
 *   CHRONICLE_GITHUB_REPO            owner/name (default Lagnajit09/lagnajitmoharana.com)
 *
 * The CLI writes to exactly three kinds of place: month files inside
 * CHRONICLE_DIR (`til`), folders inside the repo (the local store, `pull`),
 * and the configured store.
 */
import fs from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import { fileURLToPath } from "node:url";
import { loadEnv } from "vite";
import { isInside } from "./vault.mjs";
import { CliError } from "./ui.mjs";

export const REPO_ROOT = path.resolve(fileURLToPath(new URL("../../..", import.meta.url)));
export const DEFAULT_PULL_DIR = path.join(REPO_ROOT, "src", "content", "chronicle");
export const SECRETS_FILE = path.join(REPO_ROOT, ".env.chronicle");
export const DEFAULT_SITE_URL = "https://lagnajitmoharana.web.app";
export const DEFAULT_GITHUB_REPO = "Lagnajit09/lagnajitmoharana.com";
/** The workflows the CLI drives (see .github/workflows). */
export const WORKFLOWS = {
  deploy: "firebase-hosting-merge.yml", // build + deploy live (also code pushes)
  preview: "chronicle-preview.yml", // preview channels, and promote → live
};

const R2_VARS = {
  accountId: "CHRONICLE_R2_ACCOUNT_ID",
  bucket: "CHRONICLE_R2_BUCKET",
  accessKeyId: "CHRONICLE_R2_ACCESS_KEY_ID",
  secretAccessKey: "CHRONICLE_R2_SECRET_ACCESS_KEY",
};

function readSecretsFile() {
  let text;
  try {
    text = fs.readFileSync(SECRETS_FILE, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return {};
    throw err;
  }
  try {
    return parseEnv(text);
  } catch (err) {
    throw new CliError(`.env.chronicle could not be parsed: ${err.message}`);
  }
}

export function loadConfig({ mode = "production" } = {}) {
  const env = { ...loadEnv(mode, REPO_ROOT, "") };
  for (const [key, value] of Object.entries(readSecretsFile())) {
    if (process.env[key] === undefined) env[key] = value;
  }

  const chronicleDir = env.CHRONICLE_DIR ? path.resolve(REPO_ROOT, env.CHRONICLE_DIR) : null;
  // Opt-in: the vault root, to publish `publish: true` notes from anywhere in it.
  const vaultDir = env.CHRONICLE_VAULT_DIR ? path.resolve(REPO_ROOT, env.CHRONICLE_VAULT_DIR) : null;
  if (vaultDir && chronicleDir && (!isInside(vaultDir, chronicleDir) || isInside(chronicleDir, vaultDir))) {
    throw new CliError(`CHRONICLE_VAULT_DIR (${vaultDir}) must be the vault that contains CHRONICLE_DIR (${chronicleDir}).`);
  }
  const kind = (env.CHRONICLE_STORE || "local").toLowerCase();
  const store = { kind };

  if (kind === "local") {
    store.dir = path.resolve(REPO_ROOT, env.CHRONICLE_STORE_DIR || ".chronicle-store");
    if (!isInside(REPO_ROOT, store.dir) || isInside(store.dir, REPO_ROOT)) {
      throw new CliError(`CHRONICLE_STORE_DIR must be a folder inside the repo (${REPO_ROOT}), got ${store.dir}.`);
    }
    if (chronicleDir && (isInside(chronicleDir, store.dir) || isInside(store.dir, chronicleDir))) {
      throw new CliError(`CHRONICLE_STORE_DIR (${store.dir}) overlaps the Chronicle folder (${chronicleDir}). Keep them apart.`);
    }
  } else if (kind === "r2") {
    const r2 = {};
    const missing = [];
    for (const [field, name] of Object.entries(R2_VARS)) {
      r2[field] = (env[name] || "").trim();
      if (!r2[field]) missing.push(name);
    }
    if (missing.length) {
      throw new CliError(`CHRONICLE_STORE=r2 needs ${missing.join(", ")} — add them to .env.chronicle (see .env.chronicle.example).`);
    }
    if (!/^[0-9a-f]{32}$/.test(r2.accountId)) throw new CliError("CHRONICLE_R2_ACCOUNT_ID should be 32 hex characters.");
    if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(r2.bucket)) throw new CliError(`CHRONICLE_R2_BUCKET "${r2.bucket}" isn't a valid bucket name.`);
    if (env.CHRONICLE_R2_ENDPOINT) {
      const ep = env.CHRONICLE_R2_ENDPOINT.trim();
      if (!/^https:\/\/[a-z0-9.-]+\.r2\.cloudflarestorage\.com\/?$/.test(ep)) {
        throw new CliError("CHRONICLE_R2_ENDPOINT must be an https://….r2.cloudflarestorage.com URL.");
      }
      r2.endpoint = ep;
    }
    store.r2 = r2;
  } else {
    throw new CliError(`Unknown CHRONICLE_STORE "${kind}" — use "local" or "r2".`);
  }

  const siteUrl = (env.CHRONICLE_SITE_URL || DEFAULT_SITE_URL).trim().replace(/\/+$/, "");
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(siteUrl) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(siteUrl)) {
    throw new CliError(`CHRONICLE_SITE_URL must be an https:// origin, got "${siteUrl}".`);
  }

  const repo = (env.CHRONICLE_GITHUB_REPO || DEFAULT_GITHUB_REPO).trim();
  if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(repo)) throw new CliError(`CHRONICLE_GITHUB_REPO must look like owner/name, got "${repo}".`);
  // CHRONICLE_GITHUB_API only exists so tests can point at a local mock.
  const api = (env.CHRONICLE_GITHUB_API || "https://api.github.com").trim().replace(/\/+$/, "");
  if (api !== "https://api.github.com" && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(api)) {
    throw new CliError("CHRONICLE_GITHUB_API may only be https://api.github.com (or a localhost test server).");
  }
  const github = { token: (env.CHRONICLE_GITHUB_TOKEN || "").trim() || null, repo, api, workflows: WORKFLOWS };

  return { mode, chronicleDir, vaultDir, store, siteUrl, github };
}
