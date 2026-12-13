/**
 * chronicle deploy [latest | <release-id>] [--no-rollback]
 * chronicle deploy [latest | <release-id>] --preview
 *
 * Put a published release live: trigger the deploy workflow, watch it, check
 * the live site, and redeploy the previous release if the checks fail.
 * With --preview it builds onto a Firebase preview channel instead (7 days),
 * checks that, and prints its URL — `chronicle promote` then copies it live.
 * See lib/deploy.mjs for the steps.
 */
import { createStore } from "../lib/store.mjs";
import { githubClient } from "../lib/github.mjs";
import { deployRelease, previewRelease } from "../lib/deploy.mjs";
import { CliError } from "../lib/ui.mjs";

export const options = {
  // No short form: npm reads a swallowed -p as its own --parseable, so the
  // PowerShell guard couldn't catch it and a preview would become a live deploy.
  preview: { type: "boolean" },
  "no-rollback": { type: "boolean" },
};

export async function run({ config, values, positionals }) {
  const ctx = { config, store: createStore(config.store), gh: githubClient(config.github) };
  const ref = (positionals[0] ?? "latest").trim();
  if (values.preview) {
    if (values["no-rollback"]) throw new CliError("--no-rollback doesn't apply to a preview (it never touches the live site).", 2);
    return previewRelease(ctx, ref);
  }
  return deployRelease(ctx, ref, { noRollback: Boolean(values["no-rollback"]), kind: "deploy" });
}
