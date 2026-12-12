/**
 * chronicle rollback [<release-id>]
 *
 * Redeploy an earlier release — by default the one that was live before the
 * current one (from the deploy log). Same path as `deploy`: the workflow pulls
 * the release from the store, so nothing is uploaded. A rollback is never
 * rolled back automatically.
 */
import { createStore } from "../lib/store.mjs";
import { githubClient } from "../lib/github.mjs";
import { deployRelease, liveState } from "../lib/deploy.mjs";
import { readDeployments, deployHistory } from "../lib/deployments.mjs";
import { CliError, c, log } from "../lib/ui.mjs";

export const options = {};

/**
 * The release that was live before `current`, according to the deploy log
 * (newest first). Starting from the deploy that last put `current` live, walk
 * back through what each deploy replaced (`previous`) and what went live,
 * skipping `current` itself and any release whose latest deploy failed the
 * checks — so repeated rollbacks step further back instead of flip-flopping
 * onto a broken release.
 */
export function releaseBefore(history, current) {
  // Only deploys that reached the site count (a failed run changed nothing).
  const lastOutcome = new Map();
  for (const d of history) {
    const o = d.finished?.outcome;
    if ((o === "live" || o === "checks-failed") && !lastOutcome.has(d.release)) lastOutcome.set(d.release, o);
  }
  const usable = (id) => id && id !== current && lastOutcome.get(id) !== "checks-failed";
  const start = Math.max(0, history.findIndex((d) => d.release === current && d.finished?.outcome === "live"));
  for (const d of history.slice(start)) {
    if (d.finished?.outcome === "live" && usable(d.release)) return d.release;
    if (usable(d.previous)) return d.previous;
  }
  return null;
}

export async function run({ config, positionals }) {
  const store = createStore(config.store);
  const ctx = { config, store, gh: githubClient(config.github) };
  if (positionals[0]) return deployRelease(ctx, positionals[0].trim(), { noRollback: true, kind: "rollback" });

  const live = await liveState(config.siteUrl);
  if (live.state === "unknown") throw live.error;
  if (live.state === "none") throw new CliError("No release is live, so there's nothing to roll back from. Deploy one with: npm run chronicle -- deploy");

  const target = releaseBefore(deployHistory(await readDeployments(store)), live.release);
  if (!target) {
    throw new CliError(
      `The deploy log doesn't say which release was live before ${live.release}.\n` +
        "Name one: npm run chronicle -- rollback <release-id>   (list them with: npm run chronicle -- releases)"
    );
  }
  log(c.dim(`Live: ${live.release} · before it: ${target}\n`));
  return deployRelease(ctx, target, { noRollback: true, kind: "rollback" });
}
