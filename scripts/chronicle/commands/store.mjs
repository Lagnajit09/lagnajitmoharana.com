/**
 * chronicle store                 which store is configured, and what's in it
 * chronicle store verify          prove the token and bucket behave as publish needs
 * chronicle store verify --read-only   …and that this token can NOT write (the CI token)
 *
 * verify writes one tiny probe object (probe/<random>.txt), checks that a
 * second create-only write is refused (412), reads it back unchanged, and
 * deletes it. Nothing else in the bucket is touched.
 */
import crypto from "node:crypto";
import { createStore } from "../lib/store.mjs";
import { listReleaseIds, readLatest } from "../lib/releases.mjs";
import { CliError, c, log, fmtTime } from "../lib/ui.mjs";

export const options = {
  "read-only": { type: "boolean" },
};

const mask = (s) => (s.length > 8 ? `${s.slice(0, 4)}…${s.slice(-4)}` : "…");

function describe(config, store) {
  log(`${c.bold("Store")}  ${store.label}`);
  if (config.store.kind === "r2") {
    const r2 = config.store.r2;
    log(c.dim(`  account ${mask(r2.accountId)} · access key ${mask(r2.accessKeyId)}${r2.endpoint ? ` · ${r2.endpoint}` : ""}`));
  }
}

export async function run({ config, values, positionals }) {
  const sub = positionals[0];
  if (sub && sub !== "verify") throw new CliError(`Unknown "store ${sub}" — use "store" or "store verify".`, 2);
  const store = createStore(config.store);
  describe(config, store);

  if (!sub) {
    const ids = await listReleaseIds(store);
    const latest = await readLatest(store);
    log(`  ${ids.length} release${ids.length === 1 ? "" : "s"}${latest ? ` · latest ${c.bold(latest.release)} (${fmtTime(latest.updated_at)})` : ""}`);
    return 0;
  }

  const expectReadOnly = Boolean(values["read-only"]);
  const ok = (label, detail = "") => log(`  ${c.green("✓")} ${label.padEnd(16)} ${c.dim(detail)}`);
  const fail = (label, detail) => {
    log(`  ${c.red("✗")} ${label.padEnd(16)} ${detail}`);
    return 1;
  };
  log("");

  // 1. read + list
  let ids;
  try {
    ids = await listReleaseIds(store);
    await readLatest(store);
  } catch (err) {
    return fail("Read", err.message);
  }
  ok("Read & list", `${ids.length} release${ids.length === 1 ? "" : "s"} in the bucket`);

  // 2. create-only write
  const key = `probe/${crypto.randomBytes(8).toString("hex")}.txt`;
  const first = `chronicle store verify ${new Date().toISOString()}\n`;
  let res;
  try {
    res = await store.probePut(key, first, true);
  } catch (err) {
    return fail("Write", err.message);
  }
  if (res.status === 403 || res.status === 401) {
    if (expectReadOnly) {
      ok("Write refused", `${res.status} ${res.code} — as expected for a read-only token`);
      log(`\n${c.green("✓")} Read-only token works. This is the one for GitHub Actions (Phase 5).`);
      return 0;
    }
    return fail("Write", `${res.status} ${res.code} — this token can't write. Publishing needs the "Object Read & Write" token.`);
  }
  if (res.status !== 200) return fail("Write", `unexpected ${res.status} ${res.code}`);
  if (expectReadOnly) {
    await store.deleteProbe(key).catch(() => {});
    return fail("Write refused", "this token CAN write — create a separate \"Object Read only\" token for CI.");
  }
  ok("Write", key);

  let code = 0;
  try {
    // 3. a second create-only write to the same key must be refused
    const second = await store.probePut(key, "overwritten\n", true);
    if (second.status === 412) ok("Create-only", "412 Precondition Failed — existing keys can't be overwritten");
    else if (second.status === 200)
      code = fail("Create-only", "R2 accepted the overwrite — If-None-Match is NOT enforced. Don't publish until this passes.");
    else code = fail("Create-only", `unexpected ${second.status} ${second.code}`);

    // 4. the probe still holds the first write
    const back = (await store.get(key))?.toString("utf8");
    if (back === first) ok("Read back", "content unchanged");
    else code = fail("Read back", "content differs from what was written");
  } finally {
    // 5. clean up
    try {
      await store.deleteProbe(key);
      if (await store.has(key)) code = fail("Clean up", `${key} is still there`);
      else ok("Clean up", "probe deleted");
    } catch (err) {
      code = fail("Clean up", `${err.message} — delete ${key} in the dashboard`);
    }
  }

  log(code ? `\n${c.red("✗")} The store isn't safe to publish to yet.` : `\n${c.green("✓")} Read-write token works and create-only writes are enforced. Ready to publish.`);
  return code;
}
