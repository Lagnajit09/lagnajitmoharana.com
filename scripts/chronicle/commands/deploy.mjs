/**
 * chronicle deploy [latest | <release-id>] [--no-rollback]
 *
 * Put a published release live: trigger the deploy workflow, watch it, check
 * the live site, and redeploy the previous release if the checks fail.
 * See lib/deploy.mjs for the steps.
 */
import { createStore } from "../lib/store.mjs";
import { githubClient } from "../lib/github.mjs";
import { deployRelease } from "../lib/deploy.mjs";

export const options = {
  "no-rollback": { type: "boolean" },
};

export async function run({ config, values, positionals }) {
  const ctx = { config, store: createStore(config.store), gh: githubClient(config.github) };
  return deployRelease(ctx, (positionals[0] ?? "latest").trim(), { noRollback: Boolean(values["no-rollback"]), kind: "deploy" });
}
