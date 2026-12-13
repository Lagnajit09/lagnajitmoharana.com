/**
 * chronicle status [--no-watch]
 *
 * Latest release, what's live, open previews, the last deploys and any run in
 * progress. If a deploy, preview or promote was interrupted (Ctrl-C), it picks
 * the watch back up and finishes the job: checks, rollback if needed, log entry.
 */
import { createStore } from "../lib/store.mjs";
import { githubClient, ACTIVE_STATES } from "../lib/github.mjs";
import { readLatest, readRelease } from "../lib/releases.mjs";
import { readDeployments, deployHistory } from "../lib/deployments.mjs";
import { liveState, findRun, followRun, workflowFor, describeRelease } from "../lib/deploy.mjs";
import { c, log, fmtTime } from "../lib/ui.mjs";

export const options = {
  "no-watch": { type: "boolean" },
};

const RESUME_WITHIN_MS = 6 * 3600_000;
const SHOWN = 5;

function outcomeText(d) {
  const f = d.finished;
  if (!f) return c.yellow("… not finished (watch interrupted?)");
  switch (f.outcome) {
    case "live":
      return c.green("✓ live");
    case "preview-ready":
      return c.green("✓ preview ready");
    case "preview-checks-failed":
      return c.red("✗ preview failed checks");
    case "preview-unknown":
      return c.red("✗ preview URL not found in the log");
    case "checks-failed":
      return c.red(`✗ failed checks${f.rolled_back_to ? ` → rolled back to ${f.rolled_back_to}` : ""}`);
    case "replaced":
      return c.yellow(`replaced by ${f.live ?? "a later deploy"}`);
    case "run-cancelled":
      return c.yellow("cancelled");
    default:
      return c.red(`✗ ${f.outcome.replace(/^run-/, "run ")}${f.step ? ` at "${f.step}"` : ""}`);
  }
}

export async function run({ config, values }) {
  const store = createStore(config.store);
  const gh = config.github.token ? githubClient(config.github) : null;
  const [latest, live, records] = await Promise.all([readLatest(store), liveState(config.siteUrl), readDeployments(store)]);

  log(c.bold("Chronicle status"));
  if (latest) {
    const r = await readRelease(store, latest.release).catch(() => null);
    log(`  latest   ${c.bold(latest.release)}${r ? c.dim(`  ${describeRelease(r)}`) : ""}`);
  } else {
    log(`  latest   ${c.dim(`nothing published in the ${store.label}`)}`);
  }
  if (live.state === "live") {
    const i = live.info;
    const bits = [i.built_at && `built ${fmtTime(i.built_at)}`, i.commit && `commit ${i.commit.slice(0, 7)}`].filter(Boolean);
    log(`  live     ${c.bold(live.release)}${bits.length ? c.dim(`  ${bits.join(" · ")}`) : ""}`);
  } else if (live.state === "none") {
    log(`  live     ${c.dim(`no release (${live.reason})`)}`);
  } else {
    log(`  live     ${c.red("unknown")} ${c.dim(live.error.message.split("\n")[0])}`);
  }
  if (latest && live.state === "live" && latest.release !== live.release) {
    log(c.dim(`           latest isn't live — deploy it with: npm run chronicle -- deploy`));
  }

  const history = deployHistory(records);

  // Open previews: the newest ready one per release, not expired.
  const seen = new Set();
  const previews = history.filter((d) => {
    const f = d.finished;
    if (d.kind !== "preview" || f?.outcome !== "preview-ready" || seen.has(d.release)) return false;
    seen.add(d.release);
    return !f.expires_at || Date.parse(f.expires_at) > Date.now();
  });
  if (previews.length) {
    log(`\n${c.bold("Previews")}`);
    for (const d of previews) {
      log(`  ${c.bold(d.release)}  ${c.cyan(`${d.finished.url}/chronicle`)}${d.finished.expires_at ? c.dim(`  until ${fmtTime(d.finished.expires_at)}`) : ""}`);
    }
    log(c.dim("  promote one with: npm run chronicle -- promote [<release-id>]"));
  }

  log(`\n${c.bold("Last deploys")}`);
  if (!history.length) log(c.dim("  none yet (the deploy log starts with your first `chronicle deploy`)"));
  for (const d of history.slice(0, SHOWN)) {
    const kind = d.kind === "deploy" ? "" : c.dim(` (${d.kind})`);
    log(`  ${fmtTime(d.started_at)}  ${c.bold(d.release)}${kind}  ${outcomeText(d)}`);
  }

  if (!gh) {
    log(c.dim("\nAdd CHRONICLE_GITHUB_TOKEN to .env.chronicle to see runs in progress and deploy."));
    return 0;
  }

  const active = (await gh.allRuns({ perPage: 30 })).filter((r) => ACTIVE_STATES.has(r.status));
  log(`\n${c.bold("Runs in progress")}`);
  if (!active.length) log(c.dim("  none"));
  for (const r of active) log(`  ${r.status.replace("_", " ").padEnd(11)} ${r.title}  ${c.dim(r.url)}`);

  // Pick an interrupted deploy / preview / promote back up.
  const pending = history.find((d) => !d.finished && Date.now() - Date.parse(d.started_at) < RESUME_WITHIN_MS);
  if (!pending) return 0;
  const found = await findRun(gh, pending.request_id, { workflow: workflowFor(pending.kind), timeoutMs: 0 });
  const what = `${pending.kind === "deploy" ? "deploy" : pending.kind} of ${pending.release} from ${fmtTime(pending.started_at)}`;
  if (!found) {
    log(`\n${c.yellow("!")} The ${what} has no run on GitHub (request ${pending.request_id}).`);
    return 0;
  }
  if (values["no-watch"]) {
    log(`\n${c.yellow("!")} The ${what} wasn't watched to the end — run status without --no-watch to finish it.`);
    return 0;
  }
  log(`\n${c.cyan("→")} Picking up the watch on the ${what}`);
  const startedRecord = records.find((r) => r.request_id === pending.request_id && r.type === "started");
  return followRun(
    { config, store, gh },
    {
      requestId: pending.request_id,
      release: await readRelease(store, pending.release),
      previous: pending.previous,
      noRollback: pending.no_rollback,
      kind: pending.kind,
      run: found,
      expectCommit: startedRecord?.expect_commit ?? null,
    }
  );
}
