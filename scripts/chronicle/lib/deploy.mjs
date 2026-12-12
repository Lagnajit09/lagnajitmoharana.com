/**
 * deploy.mjs — put a release live and prove it.
 *
 *   1. already live → stop; a run for it already queued/running → follow that one
 *   2. log "started", send repository_dispatch, find the run by its run-name
 *   3. watch the run until it finishes (Ctrl-C stops watching, not the run)
 *   4. the site's /chronicle/release.json must name the release
 *   5. post-deploy checks (pages, RSS, entry count, content hash)
 *   6. checks failed → redeploy the release that was live before (unless told not to)
 *   7. log "finished"
 *
 * Shared by `deploy`, `rollback` and `status` (which resumes an interrupted watch).
 * Nothing is uploaded: the workflow pulls the release from the store.
 */
import crypto from "node:crypto";
import { resolveRelease, parseReleaseId } from "./releases.mjs";
import { readLiveRelease } from "./live.mjs";
import { DEPLOY_TITLE_RE, ACTIVE_STATES } from "./github.mjs";
import { appendDeployment, readDeployments } from "./deployments.mjs";
import { CliError, c, log, fmtTime, plural } from "./ui.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FIND_RUN_MS = 120_000;
const WATCH_LIMIT_MS = 40 * 60_000;
const GO_LIVE_MS = 90_000;

const elapsed = (since) => {
  const s = Math.max(0, Math.round((Date.now() - since) / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

/** What's live, without throwing: { state: "live" | "none" | "unknown", release?, error? }. */
export async function liveState(siteUrl) {
  try {
    return await readLiveRelease(siteUrl);
  } catch (err) {
    return { state: "unknown", error: err };
  }
}

/**
 * Deploy `ref` ("latest" or an ID). Returns an exit code.
 * opts: { noRollback, kind: "deploy" | "rollback" | "auto-rollback" }
 */
export async function deployRelease(ctx, ref, { noRollback = false, kind = "deploy" } = {}) {
  const { config, store, gh } = ctx;
  const release = await resolveRelease(store, ref === "latest" ? "latest" : parseReleaseId(ref));
  const live = await liveState(config.siteUrl);
  const liveLabel = live.state === "live" ? live.release : live.state === "none" ? "nothing yet" : "unknown";

  const verb = kind === "deploy" ? "Deploy" : kind === "rollback" ? "Roll back to" : "Automatic rollback to";
  log(`${c.bold(`${verb} ${release.id}`)} ${c.dim(`(${describeRelease(release)})`)}`);
  log(c.dim(`  live now: ${liveLabel} · ${config.siteUrl}`));

  if (live.state === "live" && live.release === release.id) {
    log(`\n${c.green("✓")} ${release.id} is already live — nothing to do.`);
    return 0;
  }
  if (live.state === "unknown" && !noRollback) {
    throw new CliError(
      `${live.error.message}\nWithout knowing what's live there's nothing to roll back to if the deploy goes wrong. ` +
        "Re-run with --no-rollback to deploy anyway."
    );
  }
  const previous = live.state === "live" ? live.release : null;

  // A run for this release already queued or running → follow it instead of starting another.
  const runs = await gh.runs({ perPage: 30 });
  const active = runs.filter((r) => ACTIVE_STATES.has(r.status));
  const same = active.find((r) => DEPLOY_TITLE_RE.exec(r.title)?.[1] === release.id);
  if (same) {
    const requestId = DEPLOY_TITLE_RE.exec(same.title)[2];
    log(`\n${c.cyan("→")} A deploy of ${release.id} is already ${same.status.replace("_", " ")} — following it.`);
    // Started elsewhere (another terminal or machine)? Log it so the history is complete.
    if (!(await readDeployments(store)).some((r) => r.request_id === requestId && r.type === "started")) {
      await appendDeployment(store, { type: "started", request_id: requestId, release: release.id, previous, kind, no_rollback: noRollback });
    }
    return followDeploy(ctx, { requestId, release, previous, noRollback, kind, run: same });
  }
  if (active.length) {
    const waiting = active.filter((r) => r.status !== "in_progress");
    log(c.dim(`  ${plural(active.length, "other run")} in progress — this deploy waits its turn.`));
    if (waiting.length) {
      log(c.dim(`  GitHub keeps one waiting run per group: "${waiting[0].title}" will be replaced by this one (it builds the same master).`));
    }
  }

  const requestId = crypto.randomBytes(4).toString("hex");
  await appendDeployment(store, { type: "started", request_id: requestId, release: release.id, previous, kind, no_rollback: noRollback });
  await gh.dispatch({ release_id: release.id, request_id: requestId });
  log(`\n${c.green("✓")} Deploy requested ${c.dim(`(request ${requestId})`)} — looking for the run…`);

  const run = await findRun(gh, requestId);
  if (!run) {
    throw new CliError(
      `GitHub accepted the request, but no run showed up within ${FIND_RUN_MS / 1000}s.\n` +
        `Check https://github.com/${gh.repo}/actions — "npm run chronicle -- status" keeps looking for it.`
    );
  }
  return followDeploy(ctx, { requestId, release, previous, noRollback, kind, run });
}

/** The run whose name carries this request ID. */
export async function findRun(gh, requestId, { timeoutMs = FIND_RUN_MS } = {}) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const runs = await gh.runs({ perPage: 30 });
    const run = runs.find((r) => DEPLOY_TITLE_RE.exec(r.title)?.[2] === requestId);
    if (run || Date.now() >= until) return run ?? null;
    await sleep(3000);
  }
}

/** Watch → verify → (roll back) → log. Returns an exit code. */
export async function followDeploy(ctx, { requestId, release, previous, noRollback, kind, run }) {
  const { config, store, gh } = ctx;
  log(`  ${c.dim("run")} ${run.url}`);
  const done = await watchRun(gh, run);
  const base = { type: "finished", request_id: requestId, release: release.id, run_id: run.id, run_url: run.url };

  if (done.conclusion !== "success") {
    const step = await gh.step(run.id).catch(() => null);
    await appendDeployment(store, { ...base, outcome: `run-${done.conclusion ?? "unknown"}`, step });
    const still = previous ? `${previous} is still live` : "the site wasn't changed";
    if (done.conclusion === "cancelled") {
      log(`\n${c.yellow("!")} The run was cancelled${step ? ` during "${step}"` : ""} — ${still}.`);
      log(c.dim("  (A newer deploy replaces one that is still waiting in the queue.)"));
    } else {
      log(`\n${c.red("✗")} The run ended with "${done.conclusion}"${step ? ` at "${step}"` : ""} — ${still}.`);
      log(c.dim(`  Logs: ${run.url}`));
    }
    return 1;
  }

  log(`  ${c.green("✓")} run finished ${c.dim(`(master @ ${String(done.sha).slice(0, 7)})`)} — checking the live site…`);
  const result = await verifyLive(config.siteUrl, release);
  for (const ch of result.checks) log(`    ${ch.ok ? c.green("✓") : c.red("✗")} ${ch.name}${ch.detail ? c.dim(` — ${ch.detail}`) : ""}`);

  if (result.ok) {
    await appendDeployment(store, { ...base, outcome: "live" });
    log(`\n${c.green("✓")} ${c.bold(release.id)} is live on ${config.siteUrl}/chronicle`);
    return 0;
  }

  if (result.replaced) {
    await appendDeployment(store, { ...base, outcome: "replaced", live: result.replaced });
    log(`\n${c.yellow("!")} The site now shows ${result.replaced}, not ${release.id} — another deploy finished after this one. Not rolling back.`);
    return 1;
  }

  const canRollBack = !noRollback && previous && kind === "deploy";
  await appendDeployment(store, { ...base, outcome: "checks-failed", rolled_back_to: canRollBack ? previous : null });
  if (!canRollBack) {
    log(`\n${c.red("✗")} ${release.id} is live but failed the checks above.`);
    if (kind !== "deploy") log(c.dim("  (A rollback is never rolled back automatically.)"));
    else if (!previous) log(c.dim("  Nothing was live before it, so there is nothing to roll back to."));
    log(`  Roll back with: ${c.bold("npm.cmd run chronicle -- rollback")}${previous ? ` ${c.dim(`(→ ${previous})`)}` : " <release-id>"}`);
    return 1;
  }

  log(`\n${c.red("✗")} ${release.id} failed the checks — redeploying ${c.bold(previous)}.\n`);
  const code = await deployRelease(ctx, previous, { noRollback: true, kind: "auto-rollback" });
  log(
    code === 0
      ? `\n${c.yellow("!")} Rolled back: ${previous} is live again. ${release.id} needs fixing before it's deployed.`
      : `\n${c.red("✗")} The rollback to ${previous} did not complete cleanly — check the site and "npm run chronicle -- status".`
  );
  return 1;
}

/** Poll a run until it completes. Ctrl-C stops watching; the run carries on. */
export async function watchRun(gh, run) {
  const since = Date.now();
  let last = "";
  let errors = 0;
  const onSigint = () => {
    log(`\n\n${c.yellow("!")} Stopped watching — the run carries on at GitHub:\n  ${run.url}`);
    log(`  Run ${c.bold("npm run chronicle -- status")} to pick the watch back up.`);
    process.exit(130);
  };
  process.once("SIGINT", onSigint);
  try {
    for (;;) {
      let r;
      try {
        r = await gh.run(run.id);
        errors = 0;
      } catch (err) {
        if (++errors >= 5) throw err;
        await sleep(5000);
        continue;
      }
      if (r.status === "completed") return r;
      const step = r.status === "in_progress" ? await gh.step(run.id).catch(() => null) : null;
      const line =
        r.status === "waiting"
          ? "waiting for approval (production environment)"
          : r.status === "in_progress"
            ? `running${step ? `: ${step}` : ""}`
            : "queued — waiting for the deploy before it";
      if (line !== last) log(`  ${c.dim(elapsed(since))} ${line}`);
      last = line;
      if (Date.now() - since > WATCH_LIMIT_MS) {
        throw new CliError(`Still running after ${WATCH_LIMIT_MS / 60_000} minutes — stopped watching. "npm run chronicle -- status" picks it back up.`);
      }
      await sleep(r.status === "in_progress" ? 5000 : 10_000);
    }
  } finally {
    process.off("SIGINT", onSigint);
  }
}

/* ── the live site ───────────────────────────────────────────────────── */

async function fetchText(url) {
  let last;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(`${url}${url.includes("?") ? "&" : "?"}t=${Date.now()}`, {
        headers: { "cache-control": "no-cache" },
        signal: AbortSignal.timeout(20_000),
      });
      const text = await res.text();
      if (res.status < 500 || attempt === 3) return { status: res.status, type: res.headers.get("content-type") || "", text };
      last = new Error(`HTTP ${res.status}`);
    } catch (err) {
      last = err;
    }
    await sleep(1000 * attempt);
  }
  return { status: 0, type: "", text: "", error: last?.cause?.code || last?.message || String(last) };
}

const isHtml = (page) => /text\/html/i.test(page.type) || (/^\s*</.test(page.text) && /<html/i.test(page.text.slice(0, 2000)));

/**
 * Wait for release.json to name the release, then check what visitors get.
 * Unknown paths fall back to the home page with a 200 (firebase.json rewrite),
 * so pages are checked for content from this release, not just the status.
 */
export async function verifyLive(siteUrl, release) {
  const until = Date.now() + GO_LIVE_MS;
  let live;
  for (;;) {
    live = await liveState(siteUrl);
    if (live.state === "live" && live.release === release.id) break;
    if (Date.now() >= until) break;
    await sleep(5000);
  }
  const checks = [];
  const check = (name, ok, detail = "") => checks.push({ name, ok: Boolean(ok), detail });

  if (live.state !== "live" || live.release !== release.id) {
    const shows = live.state === "live" ? live.release : live.state === "none" ? "no release" : `unreadable (${live.error?.message.split("\n")[0]})`;
    check(`release.json names ${release.id}`, false, `it shows ${shows}`);
    return { ok: false, checks, replaced: live.state === "live" ? live.release : null };
  }
  const info = live.info;
  check(`release.json names ${release.id}`, true);
  check("content matches the release", info.content_hash === release.content_hash, info.content_hash === release.content_hash ? "" : "content_hash differs");
  if (Number.isInteger(release.stats?.entries)) {
    check(
      "entry count",
      info.entries === release.stats.entries,
      info.entries === release.stats.entries ? plural(info.entries, "entry", "entries") : `site has ${info.entries}, release has ${release.stats.entries}`
    );
  }

  const index = await fetchText(`${siteUrl}/chronicle/`);
  const month = /^(\d{4})-(\d{2})-\d{2}$/.exec(info.last_entry ?? "");
  if (info.entries > 0 && month) {
    const monthPath = `/chronicle/${month[1]}/${month[2]}`;
    check("/chronicle", index.status === 200 && index.text.includes(`href="${monthPath}`), index.status === 200 ? `links to ${monthPath}` : describeFail(index));
    const page = await fetchText(`${siteUrl}${monthPath}/`);
    const hasEntry = page.text.includes(`id="${info.last_entry}"`);
    const inRelease = Object.keys(release.files).some((p) => p.startsWith(`${month[1]}/${month[2]}/`));
    check(monthPath, page.status === 200 && hasEntry && inRelease, page.status !== 200 ? describeFail(page) : !inRelease ? "month not in the release" : hasEntry ? `newest entry #${info.last_entry}` : `#${info.last_entry} missing`);
  } else {
    check("/chronicle", index.status === 200 && isHtml(index), index.status === 200 ? "" : describeFail(index));
  }

  const rss = await fetchText(`${siteUrl}/chronicle/rss.xml`);
  const items = (rss.text.match(/<item>/g) || []).length;
  const rssOk = rss.status === 200 && /<rss[\s>]/.test(rss.text) && !isHtml(rss) && (info.entries === 0 || items > 0);
  check("rss.xml", rssOk, rss.status !== 200 ? describeFail(rss) : rssOk ? plural(items, "item") : "not a feed with items");

  return { ok: checks.every((ch) => ch.ok), checks };
}

const describeFail = (page) => (page.status ? `HTTP ${page.status}` : page.error);

export function describeRelease(r) {
  const parts = [];
  if (Number.isInteger(r.stats?.entries)) parts.push(plural(r.stats.entries, "entry", "entries"));
  parts.push(`published ${fmtTime(r.created_at)}`);
  if (r.message) parts.push(r.message);
  return parts.join(" · ");
}
