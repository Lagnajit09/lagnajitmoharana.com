/**
 * chronicle promote [<release-id>] [--no-rollback]
 *
 * Copy a checked preview (from `chronicle deploy --preview`) to live with
 * `firebase hosting:clone` — the exact build you looked at, not a rebuild.
 * Defaults to the newest ready preview. Refuses if the preview has expired,
 * was rebuilt since it was checked, or was built from older code than what's
 * live. Then the same live checks as deploy, rolling back if they fail.
 */
import { createStore } from "../lib/store.mjs";
import { githubClient } from "../lib/github.mjs";
import { promotePreview } from "../lib/deploy.mjs";

export const options = {
  "no-rollback": { type: "boolean" },
};

export async function run({ config, values, positionals }) {
  const ctx = { config, store: createStore(config.store), gh: githubClient(config.github) };
  return promotePreview(ctx, positionals[0]?.trim() || null, { noRollback: Boolean(values["no-rollback"]) });
}
