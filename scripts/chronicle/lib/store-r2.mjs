/**
 * store-r2.mjs — the Cloudflare R2 backend (S3-compatible API).
 *
 * Same interface and key allow-list as the local store. Requests are signed
 * with aws4fetch (SigV4); the bucket stays private — no public URL is needed.
 *
 * putIfAbsent sends `If-None-Match: *`: R2 creates the object only if the key
 * doesn't exist and answers 412 otherwise. That is what makes release IDs safe
 * under concurrent publishes. `chronicle store verify` proves the bucket
 * enforces it before you rely on it.
 */
import { AwsClient } from "aws4fetch";
import { CliError } from "./ui.mjs";
import { checkKey, checkPrefix, checkRemovable, isStoreKey, PROBE_RE } from "./store.mjs";

const TIMEOUT_MS = 30_000;
const ATTEMPTS = 3;

const CONTENT_TYPES = {
  md: "text/markdown; charset=utf-8",
  json: "application/json",
  jsonl: "application/x-ndjson",
  txt: "text/plain; charset=utf-8",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
  avif: "image/avif",
  pdf: "application/pdf",
};
const contentType = (key) => CONTENT_TYPES[key.slice(key.lastIndexOf(".") + 1)] || "application/octet-stream";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const xmlText = (s) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** An R2 error response, with a hint for the usual causes. */
export class StoreHttpError extends CliError {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function httpError(res, what, bucket) {
  const body = await res.text().catch(() => "");
  const code = /<Code>([^<]*)<\/Code>/.exec(body)?.[1] || "";
  const detail = /<Message>([^<]*)<\/Message>/.exec(body)?.[1] || res.statusText;
  let hint = "";
  if (code === "NoSuchBucket") hint = ` — bucket "${bucket}" doesn't exist in this account (check CHRONICLE_R2_BUCKET / CHRONICLE_R2_ACCOUNT_ID).`;
  else if (code === "InvalidAccessKeyId" || code === "SignatureDoesNotMatch" || res.status === 401)
    hint = " — the access key ID or secret is wrong (check .env.chronicle).";
  else if (res.status === 403) hint = ` — this token isn't allowed to do that on "${bucket}".`;
  return new StoreHttpError(`R2 ${what} failed: ${res.status} ${code || ""} ${detail}${hint}`.replace(/\s+/g, " ").trim(), res.status, code);
}

export function r2Store({ accountId, bucket, accessKeyId, secretAccessKey, endpoint }) {
  const client = new AwsClient({ accessKeyId, secretAccessKey, service: "s3", region: "auto", retries: 0 });
  const base = `${(endpoint || `https://${accountId}.r2.cloudflarestorage.com`).replace(/\/+$/, "")}/${bucket}`;

  /**
   * Send a signed request, retrying network errors, 429 and 5xx.
   * `onRetry` lets a caller know a previous attempt may have landed.
   */
  async function send(method, url, { headers = {}, body } = {}, what = `${method} ${url.slice(base.length + 1)}`) {
    let last;
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      try {
        const req = await client.sign(url, { method, headers, body });
        const res = await fetch(req, { signal: AbortSignal.timeout(TIMEOUT_MS) });
        if ((res.status >= 500 || res.status === 429) && attempt < ATTEMPTS) {
          last = await httpError(res, what, bucket);
          await sleep(400 * 2 ** attempt);
          continue;
        }
        return { res, attempt };
      } catch (err) {
        last = err;
        if (attempt < ATTEMPTS) await sleep(400 * 2 ** attempt);
      }
    }
    if (last instanceof CliError) throw last;
    throw new CliError(`R2 ${what} failed: ${last?.cause?.code || last?.message || last}`);
  }

  const url = (key) => `${base}/${checkKey(key)}`;

  const store = {
    kind: "r2",
    label: `R2 bucket "${bucket}"`,

    async get(key) {
      const { res } = await send("GET", url(key));
      if (res.status === 404) return null;
      if (res.status !== 200) throw await httpError(res, `GET ${key}`, bucket);
      return Buffer.from(await res.arrayBuffer());
    },

    async has(key) {
      const { res } = await send("HEAD", url(key));
      if (res.status === 404) return false;
      if (res.status !== 200) throw await httpError(res, `HEAD ${key}`, bucket);
      return true;
    },

    async put(key, body) {
      const { res } = await send("PUT", url(key), { headers: { "content-type": contentType(key) }, body });
      if (res.status !== 200) throw await httpError(res, `PUT ${key}`, bucket);
    },

    async putIfAbsent(key, body) {
      const { res, attempt } = await send("PUT", url(key), {
        headers: { "content-type": contentType(key), "if-none-match": "*" },
        body,
      });
      if (res.status === 200) return true;
      if (res.status === 412 || res.status === 409) {
        await res.body?.cancel();
        // After a retry, the 412 may be our own earlier attempt that landed but
        // whose response was lost: same bytes → it's ours.
        if (attempt > 1) {
          const existing = await store.get(key);
          if (existing && Buffer.compare(existing, Buffer.from(body)) === 0) return true;
        }
        return false;
      }
      throw await httpError(res, `PUT ${key}`, bucket);
    },

    async list(prefix) {
      return (await store.listEntries(prefix)).map((e) => e.key);
    },

    async listEntries(prefix) {
      checkPrefix(prefix);
      const entries = [];
      let token = null;
      do {
        const q = new URLSearchParams({ "list-type": "2", prefix, "max-keys": "1000" });
        if (token) q.set("continuation-token", token);
        const { res } = await send("GET", `${base}?${q}`, {}, `LIST ${prefix}`);
        if (res.status !== 200) throw await httpError(res, `LIST ${prefix}`, bucket);
        const xml = await res.text();
        for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
          const key = xmlText(/<Key>([^<]*)<\/Key>/.exec(m[1])?.[1] ?? "");
          if (!isStoreKey(key)) continue;
          const when = Date.parse(/<LastModified>([^<]*)<\/LastModified>/.exec(m[1])?.[1] ?? "");
          const size = Number(/<Size>(\d+)<\/Size>/.exec(m[1])?.[1] ?? NaN);
          entries.push({ key, modified: Number.isNaN(when) ? null : new Date(when), size: Number.isFinite(size) ? size : 0 });
        }
        token = /<IsTruncated>true<\/IsTruncated>/.test(xml)
          ? xmlText(/<NextContinuationToken>([^<]*)<\/NextContinuationToken>/.exec(xml)?.[1] || "") || null
          : null;
      } while (token);
      return entries;
    },

    async remove(key) {
      const { res } = await send("DELETE", url(checkRemovable(key)));
      if (res.status !== 204 && res.status !== 200 && res.status !== 404) throw await httpError(res, `DELETE ${key}`, bucket);
      await res.body?.cancel();
    },

    async deleteProbe(key) {
      if (!PROBE_RE.test(key)) throw new CliError(`Only verify probes can be deleted, not ${key}.`);
      const { res } = await send("DELETE", url(key));
      if (res.status !== 204 && res.status !== 200 && res.status !== 404) throw await httpError(res, `DELETE ${key}`, bucket);
    },

    /** Raw single-shot PUT for `store verify` (no retry, so the status is exactly R2's answer). */
    async probePut(key, body, ifNoneMatch) {
      if (!PROBE_RE.test(key)) throw new CliError(`Not a probe key: ${key}`);
      const headers = { "content-type": "text/plain; charset=utf-8" };
      if (ifNoneMatch) headers["if-none-match"] = "*";
      const req = await client.sign(url(key), { method: "PUT", headers, body });
      const res = await fetch(req, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      const text = await res.text().catch(() => "");
      return { status: res.status, code: /<Code>([^<]*)<\/Code>/.exec(text)?.[1] || "" };
    },
  };
  return store;
}
