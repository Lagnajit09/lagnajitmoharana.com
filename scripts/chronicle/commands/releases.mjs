/**
 * chronicle releases [--limit N | --all]   list releases, newest first
 * chronicle releases <id> [--files]        one release, with its changes since the parent
 */
import { createStore } from "../lib/store.mjs";
import { listReleaseIds, readLatest, readRelease, parseReleaseId, diffFiles } from "../lib/releases.mjs";
import { CliError, c, log, fmtBytes, plural, fmtTime } from "../lib/ui.mjs";
import { printDiff } from "./publish.mjs";
import { readGcLog } from "../lib/gc.mjs";

export const options = {
  limit: { type: "string", short: "l" },
  all: { type: "boolean", short: "a" },
  files: { type: "boolean" },
};

async function show(store, id, latestId, listFiles) {
  const r = await readRelease(store, id);
  log(`${c.bold(r.id)}${r.id === latestId ? c.cyan("  ← latest") : ""}`);
  log(`  created   ${fmtTime(r.created_at)}`);
  log(`  parent    ${r.parent ?? c.dim("none (first release)")}`);
  if (r.message) log(`  message   ${r.message}`);
  log(`  content   ${r.content_hash.slice(0, 19)}…`);
  log(
    `  contents  ${plural(r.stats?.entries ?? 0, "entry", "entries")} in ${plural(r.stats?.months ?? 0, "month")}, ` +
      `${plural(Object.keys(r.files).length, "file")}, ${fmtBytes(r.stats?.bytes ?? 0)}`
  );

  const parent = r.parent ? await readRelease(store, r.parent).catch(() => null) : null;
  const gone = !parent && r.parent ? (await readGcLog(store))[r.parent] : null;
  log(
    parent
      ? `\nChanges since ${parent.id}:`
      : gone
        ? `\n${c.dim(`Parent ${r.parent} was removed by gc on ${fmtTime(gone)} — listing every file as added:`)}`
        : r.parent
          ? `\n${c.yellow("!")} Parent ${r.parent} is missing.`
          : "\nFirst release:"
  );
  printDiff(diffFiles(parent?.files, r.files), r.files, parent?.files);

  if (listFiles) {
    log("\nFiles:");
    for (const [p, f] of Object.entries(r.files)) log(`  ${p}  ${c.dim(`${fmtBytes(f.size)} · ${f.object.slice(0, 19)}…`)}`);
  }
}

export async function run({ config, values, positionals }) {
  const store = createStore(config.store);
  const latest = await readLatest(store);

  if (positionals[0]) {
    await show(store, parseReleaseId(positionals[0]), latest?.release, values.files);
    return 0;
  }

  const ids = (await listReleaseIds(store)).reverse();
  if (!ids.length) {
    log(`No releases yet in the ${store.label}. Run: npm run chronicle -- publish`);
    return 0;
  }
  const limit = values.all ? ids.length : Number(values.limit ?? 15);
  if (!Number.isInteger(limit) || limit < 1) throw new CliError("--limit must be a positive number.", 2);

  log(`${c.bold("Releases")} ${c.dim(`in the ${store.label}`)}\n`);
  for (const id of ids.slice(0, limit)) {
    let r;
    try {
      r = await readRelease(store, id);
    } catch (err) {
      log(`  ${id}  ${c.red(err.message)}`);
      continue;
    }
    const cols = [
      c.bold(r.id),
      fmtTime(r.created_at),
      plural(r.stats?.entries ?? 0, "entry", "entries").padStart(11),
      plural(Object.keys(r.files).length, "file").padStart(9),
      fmtBytes(r.stats?.bytes ?? 0).padStart(9),
    ];
    log(`  ${cols.join("  ")}  ${r.message ? r.message : ""}${r.id === latest?.release ? c.cyan("  ← latest") : ""}`);
  }
  if (ids.length > limit) log(c.dim(`\n  … ${ids.length - limit} older — use --all`));
  return 0;
}
