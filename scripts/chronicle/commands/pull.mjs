/**
 * chronicle pull [latest | live | <release-id>] [--out <dir>]
 *
 * Download a release into a build folder (default src/content/chronicle, the
 * site's default content folder). Every object's SHA-256 is verified.
 *
 * `live` is what CI uses on a code push: the release named by the live site's
 * /chronicle/release.json, so code changes never change the Chronicle. If
 * nothing has been deployed yet, the output is left empty and the site builds
 * without Chronicle content. If the live release can't be determined, it fails.
 *
 * In GitHub Actions it sets the step output `release` (an ID, or "none") and
 * writes a line to the run summary.
 *
 * It only ever writes to the output folder, never into the vault:
 *   • the output must be a folder inside the repo, and may not overlap
 *     CHRONICLE_DIR or the store;
 *   • an existing output folder must be empty or a previous pull (it carries
 *     a .chronicle-release.json marker) — anything else is left alone;
 *   • files land in a temp folder first and replace the output in one rename.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createStore } from "../lib/store.mjs";
import { REPO_ROOT, DEFAULT_PULL_DIR } from "../lib/config.mjs";
import { isInside } from "../lib/vault.mjs";
import { resolveRelease, objectKey, objectHash, sha256 } from "../lib/releases.mjs";
import { readLiveRelease } from "../lib/live.mjs";
import { CliError, c, log, fmtBytes, plural, fmtTime, ghOutput, ghSummary } from "../lib/ui.mjs";

export const MARKER = ".chronicle-release.json";
const PARALLEL = 8;

export const options = {
  out: { type: "string", short: "o" },
};

function checkOutput(out, config) {
  const overlaps = (dir) => dir && (isInside(dir, out) || isInside(out, dir));
  // A build folder inside the repo — never the repo itself, never anywhere else
  // (so a typo can't write into the vault or any other folder on disk).
  if (!isInside(REPO_ROOT, out) || isInside(out, REPO_ROOT)) {
    throw new CliError(`Refusing to pull into ${out} — the output must be a folder inside the repo (${REPO_ROOT}).`, 2);
  }
  if (overlaps(config.chronicleDir)) {
    throw new CliError(`Refusing to pull into ${out} — it overlaps the Chronicle folder (${config.chronicleDir}). Pull never writes to the vault.`, 2);
  }
  if (config.store.dir && overlaps(config.store.dir)) {
    throw new CliError(`Refusing to pull into ${out} — it overlaps the store (${config.store.dir}).`, 2);
  }
  if (!fs.existsSync(out)) return;
  if (!fs.lstatSync(out).isDirectory()) throw new CliError(`${out} exists and is not a folder.`, 2);
  const items = fs.readdirSync(out);
  if (items.length && !items.includes(MARKER)) {
    throw new CliError(`${out} is not empty and wasn't created by chronicle pull — leaving it alone.`, 2);
  }
}

export async function run({ config, positionals, values }) {
  const out = path.resolve(values.out ?? DEFAULT_PULL_DIR);
  checkOutput(out, config);
  const shown = path.relative(process.cwd(), out) || out;
  let ref = (positionals[0] ?? "latest").trim();

  if (ref === "live") {
    const live = await readLiveRelease(config.siteUrl);
    if (live.state === "none") {
      // Nothing deployed yet: build without Chronicle content.
      fs.rmSync(out, { recursive: true, force: true }); // only ever a previous pull (checked above)
      log(`${c.yellow("!")} No Chronicle release is live yet (${live.reason}).`);
      log(c.dim(`  ${shown} is left empty — the site builds without Chronicle content. Deploy a release to publish it.`));
      ghOutput("release", "none");
      ghSummary("**Chronicle:** no release live yet — built without Chronicle content.");
      return 0;
    }
    log(c.dim(`Live release on ${config.siteUrl}: ${live.release}`));
    ref = live.release;
  }

  const store = createStore(config.store);
  const release = await resolveRelease(store, ref);

  const tmp = `${out}.pull-${crypto.randomBytes(4).toString("hex")}`;
  fs.mkdirSync(tmp, { recursive: true });
  let bytes = 0;
  try {
    const queue = Object.entries(release.files);
    let failed = false;
    const worker = async () => {
      for (let item = queue.shift(); item && !failed; item = queue.shift()) {
        const [p, f] = item;
        const dest = path.join(tmp, ...p.split("/"));
        if (!isInside(tmp, dest)) throw new CliError(`Unsafe path in ${release.id}: ${p}`);
        const buf = await store.get(objectKey(f.object));
        if (!buf) throw new CliError(`Object for ${p} (${f.object}) is missing from the ${store.label}.`);
        if (buf.length !== f.size || sha256(buf) !== objectHash(f.object)) {
          throw new CliError(`Checksum mismatch for ${p} (${f.object}) — the store copy is corrupt. Nothing was replaced.`);
        }
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, buf);
        bytes += buf.length;
      }
    };
    // A few downloads at a time: quick from R2, gentle on the API.
    // Wait for every worker before cleaning up, so none writes into a removed folder.
    const results = await Promise.allSettled(
      Array.from({ length: Math.min(PARALLEL, queue.length) }, () =>
        worker().catch((err) => {
          failed = true;
          throw err;
        })
      )
    );
    const rejected = results.find((r) => r.status === "rejected");
    if (rejected) throw rejected.reason;
    const marker = {
      schema: 1,
      release: release.id,
      content_hash: release.content_hash,
      created_at: release.created_at,
      pulled_at: new Date().toISOString(),
      files: Object.keys(release.files).length,
    };
    fs.writeFileSync(path.join(tmp, MARKER), `${JSON.stringify(marker, null, 2)}\n`);

    fs.rmSync(out, { recursive: true, force: true });
    fs.renameSync(tmp, out);
  } catch (err) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw err;
  }

  const count = Object.keys(release.files).length;
  log(
    `${c.green("✓")} Pulled ${c.bold(release.id)} ${c.dim(`(${fmtTime(release.created_at)})`)} into ${shown} — ` +
      `${plural(count, "file")}, ${fmtBytes(bytes)}, all checksums verified.`
  );
  ghOutput("release", release.id);
  ghSummary(
    `**Chronicle:** \`${release.id}\`${release.message ? ` — ${release.message}` : ""} · ${plural(count, "file")}, ${fmtBytes(bytes)} · checksums verified.`
  );
  return 0;
}
