/**
 * chronicle batch [--deploy] [--dry-run]
 *
 * The job the optional scheduler runs (`chronicle schedule install`): publish
 * whatever changed in the vault since the last release, and with --deploy put
 * it live. Safe to run any number of times — nothing changed means nothing
 * happens. Never interactive, so it never removes files (a publish that would
 * delete something stops and waits for you) and never runs gc.
 *
 * Output goes to .chronicle-batch.log when started by scripts/chronicle/batch.cmd.
 */
import fs from "node:fs";
import path from "node:path";
import { REPO_ROOT } from "../lib/config.mjs";
import { createStore } from "../lib/store.mjs";
import { githubClient } from "../lib/github.mjs";
import { deployRelease } from "../lib/deploy.mjs";
import { readLatest } from "../lib/releases.mjs";
import { CliError, c, log, fmtTime, localToday } from "../lib/ui.mjs";
import { run as publish } from "./publish.mjs";

export const options = {
  deploy: { type: "boolean" },
  "dry-run": { type: "boolean", short: "n" },
};

export const LOCK_FILE = path.join(REPO_ROOT, ".chronicle-batch.lock");
const STALE_MS = 3 * 3_600_000;

/** One batch at a time: a create-only lock file, taken over only when it's hours old. */
function takeLock() {
  const body = JSON.stringify({ pid: process.pid, at: new Date().toISOString() });
  try {
    fs.writeFileSync(LOCK_FILE, body, { flag: "wx" });
    return true;
  } catch (err) {
    if (err.code !== "EEXIST") throw err;
  }
  const age = Date.now() - fs.statSync(LOCK_FILE).mtimeMs;
  if (age < STALE_MS) return false;
  fs.rmSync(LOCK_FILE, { force: true });
  fs.writeFileSync(LOCK_FILE, body, { flag: "wx" });
  return true;
}

export async function run({ config, values }) {
  process.env.CHRONICLE_BATCH = "1"; // gc refuses to run inside a batch
  const dryRun = Boolean(values["dry-run"]);
  log(`── ${c.bold("Chronicle batch")} ${fmtTime(new Date().toISOString())}${dryRun ? " (dry run)" : ""}${values.deploy ? " · publish + deploy" : " · publish only"}`);

  if (!takeLock()) {
    log(`${c.yellow("!")} Another batch is still running (${path.basename(LOCK_FILE)}) — skipping this one.`);
    return 0;
  }
  try {
    const store = createStore(config.store);
    const before = (await readLatest(store))?.release ?? null;

    try {
      await publish({ config, values: { "dry-run": dryRun, message: `batch ${localToday()}` } });
    } catch (err) {
      if (!(err instanceof CliError)) throw err;
      const removal = /Removing files or entries needs confirmation/.test(err.message);
      throw new CliError(
        removal
          ? "Files or entries are missing from the vault since the last release (deleted, or lost in a sync conflict).\n" +
              "  The batch job never removes anything published. Check the list above, restore what's missing,\n" +
              "  or confirm it yourself in a terminal: npm.cmd run chronicle -- publish"
          : err.message
      );
    }
    if (dryRun || !values.deploy) return 0;

    const after = (await readLatest(store))?.release ?? null;
    if (!after) return 0;
    if (after === before) log(c.dim(`\nNo new release — making sure ${after} is live.`));
    log("");
    return await deployRelease({ config, store, gh: githubClient(config.github) }, "latest", { kind: "deploy" });
  } finally {
    fs.rmSync(LOCK_FILE, { force: true });
  }
}
