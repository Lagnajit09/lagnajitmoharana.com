/**
 * chronicle gc [--dry-run] [--keep-days N] [--no-month-final]
 *
 * Clean up old releases in the store, by hand, from your laptop. Never touches
 * the vault, never runs in CI or from the batch job, and always asks first.
 *
 *   1. find what's live (refuse if the site can't say), latest, the deploy log
 *   2. plan: keep the last year in full, the last release of every older month,
 *      and anything a deploy, preview or rollback needs (rules in lib/gc.mjs)
 *   3. show the plan; --dry-run stops here
 *   4. type "gc" to confirm (interactive terminal only — there is no --yes)
 *   5. re-read the store and the site; if anything changed, stop
 *   6. delete the releases, re-check, then delete objects no kept release uses
 *      (objects less than a day old are left alone)
 *   7. append what was removed to gc.jsonl
 */
import { createStore } from "../lib/store.mjs";
import { liveState } from "../lib/deploy.mjs";
import { readDeployments, deployHistory } from "../lib/deployments.mjs";
import { listReleaseIds, readLatest, readRelease, releaseKey } from "../lib/releases.mjs";
import { planReleases, planObjects, appendGcLog, OBJECT_GRACE_MS } from "../lib/gc.mjs";
import { CliError, c, log, fmtBytes, fmtTime, plural, confirmWord } from "../lib/ui.mjs";

export const options = {
  "dry-run": { type: "boolean", short: "n" },
  "keep-days": { type: "string" },
  "no-month-final": { type: "boolean" },
};

/** gc is a decision you make at the keyboard, never something a machine does on its own. */
function refuseAutomation() {
  const who = process.env.GITHUB_ACTIONS ? "GitHub Actions" : process.env.CI ? "CI" : process.env.CHRONICLE_BATCH ? "the batch job" : null;
  if (who) throw new CliError(`gc only runs by hand on your laptop, not from ${who}. Nothing was deleted.`);
}

async function readAll(store, ids) {
  const out = [];
  for (const id of ids) {
    try {
      out.push(await readRelease(store, id));
    } catch (err) {
      out.push({ id, error: err.message });
    }
  }
  return out;
}

function printPlan(plan, liveId, latestId) {
  const row = (mark, r, note) =>
    log(`  ${mark} ${c.bold(r.id)}  ${r.created_at ? fmtTime(r.created_at) : "?".padEnd(16)}  ${note}`);
  log(`\n${c.bold("Keep")} ${c.dim(`(${plan.keep.length})`)}`);
  for (const k of plan.keep) row(c.green("="), k.release, c.dim(k.reasons.join(", ")));
  log(`\n${c.bold("Remove")} ${c.dim(`(${plan.remove.length})`)}`);
  if (!plan.remove.length) log(c.dim("  none"));
  for (const r of plan.remove) row(c.red("-"), r, c.dim(plural(Object.keys(r.files).length, "file")));
  if (!liveId) log(c.dim("\n  Nothing is live on the site yet."));
  if (!latestId) log(c.dim("  latest.json is empty."));
}

export async function run({ config, values }) {
  refuseAutomation();
  const dryRun = Boolean(values["dry-run"]);
  const keepDays = values["keep-days"] === undefined ? 365 : Number(values["keep-days"]);
  if (!Number.isInteger(keepDays) || keepDays < 1) throw new CliError("--keep-days must be a whole number of days (1 or more).", 2);
  const monthFinal = !values["no-month-final"];

  const store = createStore(config.store);
  log(`${c.bold(dryRun ? "Garbage collect (dry run)" : "Garbage collect")} ${c.dim(store.label)}`);
  log(
    c.dim(
      `  keeps: the last ${plural(keepDays, "day")} in full` +
        (monthFinal ? ", the last release of every older month" : " (no month records — --no-month-final)") +
        ", and whatever live, latest, deploys, previews or rollback need"
    )
  );

  // 1. what must stay
  const live = await liveState(config.siteUrl);
  if (live.state === "unknown") throw new CliError(`${live.error.message}\ngc needs to know what's live before it deletes anything. Nothing was deleted.`);
  const liveId = live.state === "live" ? live.release : null;
  const latest = await readLatest(store);
  const latestId = latest?.release ?? null;
  const ids = await listReleaseIds(store);
  if (!ids.length) {
    log(`\nNo releases in the ${store.label} — nothing to collect.`);
    return 0;
  }
  if (liveId && !ids.includes(liveId)) throw new CliError(`The site says ${liveId} is live, but it isn't in the ${store.label}. Nothing was deleted.`);
  const releases = await readAll(store, ids);
  const history = deployHistory(await readDeployments(store));
  const now = new Date();

  // 2–3. plan and show it
  const plan = planReleases({ releases, latestId, liveId, history, now, keepDays, monthFinal });
  printPlan(plan, liveId, latestId);

  const keptManifests = plan.keep.map((k) => k.release).filter((r) => r && !r.error);
  const objects = planObjects({ kept: keptManifests, entries: await store.listEntries("objects/"), now });
  log(
    `\n${c.bold("Objects")}  ${plural(objects.remove.length, "unused object")} to delete (${fmtBytes(objects.bytes)})` +
      c.dim(` · ${objects.kept} in use` + (objects.recent ? ` · ${objects.recent} unused but under ${Math.round(OBJECT_GRACE_MS / 3_600_000)} h old, left alone` : ""))
  );

  if (!plan.remove.length && !objects.remove.length) {
    log(`\n${c.green("✓")} Nothing to collect.`);
    return 0;
  }
  if (dryRun) {
    log(`\n${c.dim("Dry run — nothing was deleted.")}`);
    return 0;
  }

  // 4. you, at the keyboard
  if (!process.stdin.isTTY) throw new CliError('gc asks you to type "gc" to confirm, so it only runs in an interactive terminal. Nothing was deleted.');
  const what = [plan.remove.length && plural(plan.remove.length, "release"), objects.remove.length && plural(objects.remove.length, "object")].filter(Boolean).join(" and ");
  if (!(await confirmWord(`\nThis permanently deletes ${what} from the ${store.label}. Your vault is not touched.`, "gc"))) {
    throw new CliError("Cancelled — nothing was deleted.");
  }

  // 5. nothing may have moved while you were reading
  const changed = (why) => new CliError(`${why} since the plan was made. Nothing was deleted — run gc again.`);
  if ((await readLatest(store))?.release !== latestId) throw changed("latest.json changed");
  if ((await listReleaseIds(store)).join() !== ids.join()) throw changed("The releases in the store changed");
  const live2 = await liveState(config.siteUrl);
  if (live2.state === "unknown" || (live2.state === "live" ? live2.release : null) !== liveId) throw changed("What's live changed");

  // 6. releases, then objects
  const removedReleases = [];
  for (const r of plan.remove) {
    await store.remove(releaseKey(r.id));
    removedReleases.push(r.id);
  }
  log(`\n${c.green("✓")} Removed ${plural(removedReleases.length, "release")}.`);

  const expected = ids.filter((id) => !removedReleases.includes(id)).join();
  const removedObjects = [];
  let freed = 0;
  if ((await listReleaseIds(store)).join() !== expected || (await readLatest(store))?.release !== latestId) {
    log(`${c.yellow("!")} The store changed during gc (a publish?) — objects were left alone. Run gc again later to remove them.`);
  } else {
    // Recompute against the releases that are really there now.
    const still = await readAll(store, await listReleaseIds(store));
    const fresh = planObjects({ kept: still.filter((r) => !r.error), entries: await store.listEntries("objects/"), now: new Date() });
    if (still.some((r) => r.error)) {
      log(`${c.yellow("!")} A release can't be read, so it's unclear which objects it uses — objects were left alone.`);
    } else {
      for (const e of fresh.remove) {
        await store.remove(e.key);
        removedObjects.push(e.key);
        freed += e.size || 0;
      }
      log(`${c.green("✓")} Removed ${plural(removedObjects.length, "object")} (${fmtBytes(freed)}).`);
    }
  }

  // 7. the record
  await appendGcLog(store, {
    at: new Date().toISOString(),
    keep_days: keepDays,
    month_final: monthFinal,
    live: liveId,
    latest: latestId,
    removed_releases: removedReleases,
    removed_objects: removedObjects.length,
    freed_bytes: freed,
  });
  log(c.dim(`  Recorded in gc.jsonl. Kept ${plural(plan.keep.length, "release")}.`));
  return 0;
}
