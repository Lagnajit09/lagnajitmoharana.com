/**
 * store.mjs — where published Chronicle content lives.
 *
 * Layout (identical for every backend):
 *   objects/sha256-<hex>.<ext>     file contents, stored once, never modified
 *   releases/release-00001.json    immutable snapshot: path → object
 *   latest.json                    the newest release
 *   deployments.jsonl              deploy log (Phase 6)
 *   gc.jsonl                       what each `chronicle gc` removed (Phase 8)
 *
 * Backend interface (all async):
 *   get(key)            → Buffer | null
 *   has(key)            → boolean
 *   put(key, body)      → overwrite
 *   putIfAbsent(key, body) → true if created, false if the key already existed
 *   list(prefix)        → keys under "objects/" or "releases/"
 *   listEntries(prefix) → [{ key, modified: Date | null, size }] for the same keys
 *   remove(key)         → delete one release or object — used only by `chronicle gc`.
 *                         latest.json and the logs can never be deleted.
 *   deleteProbe(key)    → remove a `chronicle store verify` test key
 *
 * Keys are checked against a strict allow-list, so a backend can only ever
 * address files inside its own store.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { CliError } from "./ui.mjs";
import { r2Store } from "./store-r2.mjs";

export const PROBE_RE = /^probe\/[0-9a-f]{16}\.txt$/;
const KEY_RE =
  /^(?:objects\/sha256-[0-9a-f]{64}\.[a-z0-9]{1,8}|releases\/release-\d{5}\.json|latest\.json|deployments\.jsonl|gc\.jsonl|probe\/[0-9a-f]{16}\.txt)$/;
const PREFIXES = new Set(["objects/", "releases/"]);
/** The only keys `remove` accepts: releases and content objects. */
const REMOVABLE_RE = /^(?:objects\/sha256-[0-9a-f]{64}\.[a-z0-9]{1,8}|releases\/release-\d{5}\.json)$/;

export function checkKey(key) {
  if (!KEY_RE.test(key)) throw new CliError(`Invalid store key: ${JSON.stringify(key)}`);
  return key;
}

export function checkRemovable(key) {
  if (!REMOVABLE_RE.test(key)) throw new CliError(`Refusing to delete ${JSON.stringify(key)} — only releases and objects can be removed.`);
  return key;
}

export function checkPrefix(prefix) {
  if (!PREFIXES.has(prefix)) throw new CliError(`Invalid store prefix: ${prefix}`);
  return prefix;
}

export const isStoreKey = (key) => KEY_RE.test(key);

export function createStore(storeConfig) {
  if (storeConfig.kind === "local") return localStore(storeConfig.dir);
  if (storeConfig.kind === "r2") return r2Store(storeConfig.r2);
  throw new CliError(`Unknown store "${storeConfig.kind}".`);
}

/** A folder on disk that behaves like the R2 bucket. Writes are atomic. */
function localStore(dir) {
  const abs = (key) => path.join(dir, ...checkKey(key).split("/"));
  const tmpFor = (file) => `${file}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  const ensureDir = (file) => fs.mkdirSync(path.dirname(file), { recursive: true });

  return {
    kind: "local",
    label: `local store (${path.relative(process.cwd(), dir).startsWith("..") ? dir : path.relative(process.cwd(), dir)})`,

    async get(key) {
      try {
        return fs.readFileSync(abs(key));
      } catch (err) {
        if (err.code === "ENOENT") return null;
        throw err;
      }
    },

    async has(key) {
      return fs.existsSync(abs(key));
    },

    async put(key, body) {
      const file = abs(key);
      ensureDir(file);
      const tmp = tmpFor(file);
      fs.writeFileSync(tmp, body);
      fs.renameSync(tmp, file);
    },

    // Write to a temp file, then hard-link it into place: the link fails if the
    // key exists, so creation is atomic *and* exclusive (like R2's If-None-Match: *).
    async putIfAbsent(key, body) {
      const file = abs(key);
      ensureDir(file);
      const tmp = tmpFor(file);
      fs.writeFileSync(tmp, body);
      try {
        fs.linkSync(tmp, file);
        return true;
      } catch (err) {
        if (err.code === "EEXIST") return false;
        throw err;
      } finally {
        fs.rmSync(tmp, { force: true });
      }
    },

    async list(prefix) {
      let names;
      try {
        names = fs.readdirSync(path.join(dir, checkPrefix(prefix)));
      } catch (err) {
        if (err.code === "ENOENT") return [];
        throw err;
      }
      return names.map((n) => `${prefix}${n}`).filter((k) => KEY_RE.test(k));
    },

    async listEntries(prefix) {
      const keys = await this.list(prefix);
      return keys.map((key) => {
        const st = fs.statSync(abs(key));
        return { key, modified: st.mtime, size: st.size };
      });
    },

    async remove(key) {
      fs.rmSync(abs(checkRemovable(key)), { force: true });
    },

    async deleteProbe(key) {
      if (!PROBE_RE.test(key)) throw new CliError(`Only verify probes can be deleted, not ${key}.`);
      fs.rmSync(abs(key), { force: true });
    },

    async probePut(key, body, ifNoneMatch) {
      if (!PROBE_RE.test(key)) throw new CliError(`Not a probe key: ${key}`);
      if (!ifNoneMatch) {
        await this.put(key, body);
        return { status: 200, code: "" };
      }
      return (await this.putIfAbsent(key, body)) ? { status: 200, code: "" } : { status: 412, code: "PreconditionFailed" };
    },
  };
}
