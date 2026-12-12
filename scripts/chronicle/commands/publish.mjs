/**
 * chronicle publish [--dry-run] [-m "message"] [--yes]
 *
 *   1. check — errors stop the publish
 *   2. snapshot — SHA-256 of every published file
 *   3. compare with the latest release — nothing changed → nothing to do
 *   4. removed files need confirmation (type "delete", or --yes)
 *   5. upload only objects the store doesn't have yet
 *   6. create releases/release-NNNNN.json (create-only: fails if it exists)
 *   7. point latest.json at it
 *
 * Publishing does not deploy — run `chronicle deploy` for that.
 */
import { openVault, isInside } from "../lib/vault.mjs";
import { runCheck } from "../lib/check.mjs";
import { createStore } from "../lib/store.mjs";
import { DEFAULT_PULL_DIR } from "../lib/config.mjs";
import {
  takeSnapshot,
  diffFiles,
  readLatest,
  readRelease,
  nextReleaseId,
  objectKey,
  objectHash,
  releaseKey,
  sha256,
} from "../lib/releases.mjs";
import { CliError, c, log, fmtBytes, plural, localToday, fmtTime, printIssues, issueCounts, confirmWord } from "../lib/ui.mjs";
import { countsLine } from "./check.mjs";

export const options = {
  "dry-run": { type: "boolean", short: "n" },
  message: { type: "string", short: "m" },
  yes: { type: "boolean", short: "y" },
};

export function printDiff(diff, files, prevFiles = {}) {
  const width = Math.max(0, ...[...diff.added, ...diff.modified, ...diff.removed].map((p) => p.length));
  const row = (mark, p, size) => log(`  ${mark} ${p.padEnd(width)}  ${c.dim(size)}`);
  for (const p of diff.added) row(c.green("+"), p, fmtBytes(files[p].size));
  for (const p of diff.modified) row(c.yellow("~"), p, `${fmtBytes(prevFiles[p].size)} → ${fmtBytes(files[p].size)}`);
  for (const p of diff.removed) row(c.red("-"), p, "removed");
  if (diff.unchanged) log(c.dim(`  ${plural(diff.unchanged, "file")} unchanged`));
}

export async function run({ config, values }) {
  const dryRun = Boolean(values["dry-run"]);
  const vault = openVault(config.chronicleDir);
  if (isInside(DEFAULT_PULL_DIR, vault.root)) {
    throw new CliError(`${vault.root} is a pulled copy, not your vault. Point CHRONICLE_DIR at the vault's chronicle folder.`);
  }
  const store = createStore(config.store);

  log(`${c.bold(dryRun ? "Publish (dry run)" : "Publish")} ${c.dim(`${vault.root} → ${store.label}`)}`);

  // 1. check
  const { issues, summary } = runCheck(vault, { today: localToday() });
  const counts = issueCounts(issues);
  if (counts.errors || counts.warnings) printIssues(issues, { levels: ["error", "warn"] });
  log(`\nCheck: ${countsLine(counts)}`);
  if (counts.errors) throw new CliError("Fix the errors above, then publish again. Nothing was written.");

  // 2–3. snapshot and compare
  const snap = takeSnapshot(vault);
  const latest = await readLatest(store);
  const parent = latest ? await readRelease(store, latest.release) : null;

  if (parent && parent.content_hash === snap.contentHash) {
    log(`\n${c.green("✓")} Nothing to publish — the vault matches ${c.bold(parent.id)} (${fmtTime(parent.created_at)}).`);
    return 0;
  }

  const diff = diffFiles(parent?.files, snap.files);
  log(parent ? `\nChanges since ${c.bold(parent.id)} (${fmtTime(parent.created_at)}):` : "\nFirst release:");
  printDiff(diff, snap.files, parent?.files);

  // 5. which objects are new to the store (objects in the parent are known to exist)
  const known = new Set(Object.values(parent?.files ?? {}).map((f) => f.object));
  const pathByObject = new Map();
  for (const [p, f] of Object.entries(snap.files)) if (!pathByObject.has(f.object)) pathByObject.set(f.object, p);
  const toUpload = [];
  for (const [object, p] of pathByObject) {
    if (!known.has(object) && !(await store.has(objectKey(object)))) toUpload.push({ object, path: p });
  }
  const uploadBytes = toUpload.reduce((n, u) => n + snap.files[u.path].size, 0);
  const id = await nextReleaseId(store);

  log(
    `\nUpload: ${plural(toUpload.length, "new object")} (${fmtBytes(uploadBytes)})` +
      c.dim(` · ${plural(pathByObject.size - toUpload.length, "object")} already stored`)
  );
  log(`Release: ${c.bold(id)}${parent ? c.dim(` (parent ${parent.id})`) : ""}${values.message ? ` — ${values.message}` : ""}`);

  // 4. deletions need an explicit yes
  if (diff.removed.length) {
    const all = !Object.keys(snap.files).length;
    const what = all
      ? c.red(`This removes EVERY file (${diff.removed.length}) from the published Chronicle.`)
      : `This removes ${plural(diff.removed.length, "file")} from the published Chronicle.`;
    if (dryRun) log(`\n${c.yellow("!")} ${what} A real publish will ask you to confirm.`);
    else if (!values.yes && !(await confirmWord(`\n${what}`, "delete"))) {
      throw new CliError(
        process.stdin.isTTY
          ? "Cancelled — nothing was written."
          : "Removing files needs confirmation: re-run in a terminal, or pass --yes. Nothing was written."
      );
    }
  }

  if (dryRun) {
    log(`\n${c.dim("Dry run — nothing was written.")}`);
    return 0;
  }

  // 5. upload, re-hashing each file so what's stored is exactly what was checked
  for (const { object, path: p } of toUpload) {
    const buf = vault.read(p);
    if (sha256(buf) !== objectHash(object)) {
      throw new CliError(`${p} changed while publishing. Nothing was released — run publish again.`);
    }
    await store.putIfAbsent(objectKey(object), buf);
  }

  // 6. the release (create-only — a concurrent publish can't overwrite it)
  const now = new Date().toISOString();
  const release = {
    schema: 1,
    id,
    parent: parent?.id ?? null,
    created_at: now,
    message: values.message ?? null,
    content_hash: snap.contentHash,
    stats: {
      files: Object.keys(snap.files).length,
      bytes: snap.bytes,
      months: summary.months,
      entries: summary.entries,
      drafts: summary.drafts,
    },
    files: snap.files,
  };
  const created = await store.putIfAbsent(releaseKey(id), `${JSON.stringify(release, null, 2)}\n`);
  if (!created) {
    throw new CliError(`${id} was created by another publish while this one ran. Nothing is lost — run publish again.`);
  }

  // 7. latest
  await store.put(
    "latest.json",
    `${JSON.stringify({ schema: 1, release: id, content_hash: snap.contentHash, updated_at: now }, null, 2)}\n`
  );

  log(`\n${c.green("✓")} Published ${c.bold(id)} — ${plural(release.stats.entries, "entry", "entries")}, ${plural(release.stats.files, "file")}, ${fmtBytes(snap.bytes)}.`);
  log(c.dim(`  Stored only — not live yet. Put it live with: npm run chronicle -- deploy`));
  return 0;
}
