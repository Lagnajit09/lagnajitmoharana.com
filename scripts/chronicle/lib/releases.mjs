/**
 * releases.mjs — snapshots, release manifests and diffs.
 *
 * A release is an immutable, complete snapshot of the published Chronicle:
 *
 *   {
 *     "schema": 1,
 *     "id": "release-00004",
 *     "parent": "release-00003",
 *     "created_at": "2026-12-07T09:30:00.000Z",
 *     "message": "KV caching",
 *     "content_hash": "sha256-…",           ← hash of the path → object list
 *     "stats": { "files": 5, "bytes": 51234, "months": 1, "entries": 4, "drafts": 1 },
 *     "files": { "2026/12/2026-12.md": { "object": "sha256-….md", "size": 6123 }, … }
 *   }
 */
import crypto from "node:crypto";
import { isPublishedPath } from "../../../src/lib/chronicle/parse.js";
import { isSafeRel } from "./vault.mjs";
import { CliError } from "./ui.mjs";

export const RELEASE_ID_RE = /^release-(\d{5})$/;
const OBJECT_RE = /^sha256-([0-9a-f]{64})\.([a-z0-9]{1,8})$/;

export const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
export const releaseKey = (id) => `releases/${id}.json`;
export const objectKey = (object) => `objects/${object}`;
export const objectHash = (object) => OBJECT_RE.exec(object)?.[1] ?? null;

export const formatReleaseId = (n) => `release-${String(n).padStart(5, "0")}`;

/** "4", "00004", "release-00004" → "release-00004". */
export function parseReleaseId(input) {
  const s = String(input).trim();
  const m = /^(?:release-)?(\d{1,5})$/.exec(s);
  if (!m || Number(m[1]) < 1) throw new CliError(`Not a release ID: "${input}" (expected e.g. 4 or release-00004).`);
  return formatReleaseId(Number(m[1]));
}

const extOf = (rel) => rel.slice(rel.lastIndexOf(".") + 1).toLowerCase();

/** Hash of the release's content: sorted `path\0object` lines. */
export function contentHash(files) {
  const lines = Object.keys(files)
    .sort()
    .map((p) => `${p}\0${files[p].object}\n`)
    .join("");
  return `sha256-${sha256(Buffer.from(lines, "utf8"))}`;
}

/** Hash every published file in the vault. Contents aren't kept in memory. */
export function takeSnapshot(vault) {
  const { files: list, ignored } = vault.scan();
  const files = {};
  let bytes = 0;
  for (const { rel } of list) {
    const buf = vault.read(rel);
    files[rel] = { object: `sha256-${sha256(buf)}.${extOf(rel)}`, size: buf.length };
    bytes += buf.length;
  }
  return { files, bytes, contentHash: contentHash(files), ignored };
}

/** Compare two `files` maps. */
export function diffFiles(prev = {}, next = {}) {
  const added = [];
  const modified = [];
  const removed = [];
  let unchanged = 0;
  for (const [p, f] of Object.entries(next)) {
    if (!prev[p]) added.push(p);
    else if (prev[p].object !== f.object) modified.push(p);
    else unchanged++;
  }
  for (const p of Object.keys(prev)) if (!next[p]) removed.push(p);
  return { added: added.sort(), modified: modified.sort(), removed: removed.sort(), unchanged };
}

/** Reject anything in a manifest that could address a file outside the Chronicle. */
export function validateRelease(rel, id) {
  const bad = (why) => new CliError(`${id} is not a valid release manifest: ${why}`);
  if (!rel || typeof rel !== "object") throw bad("not an object");
  if (rel.id !== id) throw bad(`id is "${rel.id}"`);
  if (rel.parent !== null && !RELEASE_ID_RE.test(rel.parent ?? "")) throw bad("bad parent");
  if (!rel.files || typeof rel.files !== "object") throw bad("missing files");
  for (const [p, f] of Object.entries(rel.files)) {
    if (!isSafeRel(p) || !isPublishedPath(p)) throw bad(`unsafe path ${JSON.stringify(p)}`);
    if (!OBJECT_RE.test(f?.object ?? "")) throw bad(`bad object for ${p}`);
    if (!Number.isInteger(f.size) || f.size < 0) throw bad(`bad size for ${p}`);
  }
  if (rel.content_hash !== contentHash(rel.files)) throw bad("content_hash doesn't match its files");
  return rel;
}

/* ── store queries ──────────────────────────────────────────────────── */

async function getJSON(store, key) {
  const buf = await store.get(key);
  if (!buf) return null;
  try {
    return JSON.parse(buf.toString("utf8"));
  } catch {
    throw new CliError(`${key} in the store is not valid JSON.`);
  }
}

/** Release IDs in the store, oldest first. */
export async function listReleaseIds(store) {
  const keys = await store.list("releases/");
  return keys
    .map((k) => /^releases\/(release-\d{5})\.json$/.exec(k)?.[1])
    .filter(Boolean)
    .sort();
}

export async function readLatest(store) {
  const latest = await getJSON(store, "latest.json");
  if (latest && !RELEASE_ID_RE.test(latest.release ?? "")) throw new CliError("latest.json is corrupt.");
  return latest;
}

export async function readRelease(store, id) {
  const rel = await getJSON(store, releaseKey(id));
  if (!rel) throw new CliError(`${id} does not exist in the ${store.label}.`);
  return validateRelease(rel, id);
}

/** "latest" or an ID → a validated release. */
export async function resolveRelease(store, ref = "latest") {
  if (ref === "latest") {
    const latest = await readLatest(store);
    if (!latest) throw new CliError(`Nothing published yet in the ${store.label}.`);
    return readRelease(store, latest.release);
  }
  return readRelease(store, parseReleaseId(ref));
}

export async function nextReleaseId(store) {
  const ids = await listReleaseIds(store);
  const last = ids.length ? Number(RELEASE_ID_RE.exec(ids[ids.length - 1])[1]) : 0;
  if (last >= 99999) throw new CliError("Release IDs are exhausted (99999).");
  return formatReleaseId(last + 1);
}
