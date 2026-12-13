/**
 * deploy.mjs — put a release live (or on a preview channel) and prove it.
 *
 * deploy:   build with the release on GitHub Actions → live
 *   1. already live → stop; a run for it already queued/running → follow that one
 *   2. log "started", send repository_dispatch, find the run by its run-name
 *   3. watch the run until it finishes (Ctrl-C stops watching, not the run)
 *   4. the site's /chronicle/release.json must name the release
 *   5. post-deploy checks (pages, RSS, entry count, content hash)
 *   6. checks failed → redeploy the release that was live before (unless told not to)
 *   7. log "finished"
 *
 * preview:  the same build → a Firebase preview channel (7 days); the same checks
 *           run against the preview URL, which is read from the run's log.
 * promote:  copy a checked preview's build to live (no rebuild) → the same live
 *           checks as deploy, plus "it's the preview's build".
 *
 * Shared by `deploy`, `promote`, `rollback` and `status` (which resumes an
 * interrupted watch). Nothing is uploaded: the workflows pull from the store.
 */
import crypto from "node:crypto";
import { resolveRelease, readRelease, parseReleaseId } from "./releases.mjs";
import { readLiveRelease } from "./live.mjs";
import { parseRunTitle, ACTIVE_STATES } from "./github.mjs";
import { appendDeployment, readDeployments, deployHistory } from "./deployments.mjs";
import { CliError, c, log, fmtTime, plural } from "./ui.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FIND_RUN_MS = 120_000;
const WATCH_LIMIT_MS = 40 * 60_000;
const GO_LIVE_MS = 90_000;
const PREVIEW_MIN_LEFT_MS = 10 * 60_000;

const short = (sha) => String(sha ?? "?").slice(0, 7);
const elapsed = (since) => {
  const s = Math.max(0, Math.round((Date.now() - since) / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

/** Which workflow runs a given kind of deploy. */
export const workflowFor = (kind) => (kind === "preview" || kind === "promote" ? "preview" : "deploy");

/** What's live, without throwing: { state: "live" | "none" | "unknown", release?, info?, error? }. */
export async function liveState(siteUrl) {
  try {
    return await readLiveRelease(siteUrl);
  } catch (err) {
    return { state: "unknown", error: err };
  }
}

/** Unfinished runs that change the live site (they share the production-deploy group). */
async function productionRuns(gh) {
  const runs = await gh.allRuns({ perPage: 30 });
  return runs.filter((r) => ACTIVE_STATES.has(r.status) && (r.workflow === "deploy" || parseRunTitle(r.title)?.action === "promote"));
}

function noteQueue(active) {
  if (!active.length) return;
  log(c.dim(`  ${plural(active.length, "other live deploy")} in progress — this one waits its turn.`));
  const waiting = active.filter((r) => r.status !== "in_progress");
  if (waiting.length) log(c.dim(`  GitHub keeps one waiting run per group: "${waiting[0].title}" will be replaced by this one.`));
}

function header(verb, release, live, siteUrl) {
  const liveLabel = live.state === "live" ? live.release : live.state === "none" ? "nothing yet" : "unknown";
  log(`${c.bold(`${verb} ${release.id}`)} ${c.dim(`(${describeRelease(release)})`)}`);
  log(c.dim(`  live now: ${liveLabel} · ${siteUrl}`));
}

function refuseUnknownLive(live, noRollback) {
  if (live.state === "unknown" && !noRollback) {
    throw new CliError(
      `${live.error.message}\nWithout knowing what's live there's nothing to roll back to if this goes wrong. ` +
        "Re-run with --no-rollback to go ahead anyway."
    );
  }
}

/** Log "started", send the dispatch, and find the run it created. */
async function startRun(ctx, { eventType, kind, payload, record, label }) {
  const { store, gh } = ctx;
  const requestId = crypto.randomBytes(4).toString("hex");
  await appendDeployment(store, { type: "started", request_id: requestId, kind, ...record });
  await gh.dispatch(eventType, { ...payload, request_id: requestId });
  log(`\n${c.green("✓")} ${label} requested ${c.dim(`(request ${requestId})`)} — looking for the run…`);
  const run = await findRun(gh, requestId, { workflow: workflowFor(kind) });
  if (!run) {
    throw new CliError(
      `GitHub accepted the request, but no run showed up within ${FIND_RUN_MS / 1000}s.\n` +
        `Check https://github.com/${gh.repo}/actions — "npm run chronicle -- status" keeps looking for it.`
    );
  }
  return { requestId, run };
}

/* ── deploy ──────────────────────────────────────────────────────────── */

/**
 * Build and deploy `ref` ("latest" or an ID) to live. Returns an exit code.
 * opts: { noRollback, kind: "deploy" | "rollback" | "auto-rollback" }
 */
export async function deployRelease(ctx, ref, { noRollback = false, kind = "deploy" } = {}) {
  const { config, store, gh } = ctx;
  const release = await resolveRelease(store, ref === "latest" ? "latest" : parseReleaseId(ref));
  const live = await liveState(config.siteUrl);
  header(kind === "deploy" ? "Deploy" : kind === "rollback" ? "Roll back to" : "Automatic rollback to", release, live, config.siteUrl);

  if (live.state === "live" && live.release === release.id) {
    log(`\n${c.green("✓")} ${release.id} is already live — nothing to do.`);
    return 0;
  }
  refuseUnknownLive(live, noRollback);
  const previous = live.state === "live" ? live.release : null;

  // A deploy (or promote) of this release already queued or running → follow it.
  const active = await productionRuns(gh);
  const same = active.find((r) => parseRunTitle(r.title)?.release === release.id);
  if (same) {
    const t = parseRunTitle(same.title);
    const followKind = t.action === "promote" ? "promote" : kind;
    log(`\n${c.cyan("→")} A ${t.action} of ${release.id} is already ${same.status.replace("_", " ")} — following it.`);
    // Started elsewhere (another terminal or machine)? Log it so the history is complete.
    const known = (await readDeployments(store)).find((r) => r.request_id === t.requestId && r.type === "started");
    if (!known) await appendDeployment(store, { type: "started", request_id: t.requestId, release: release.id, previous, kind: followKind, no_rollback: noRollback });
    return followRun(ctx, { requestId: t.requestId, release, previous, noRollback, kind: followKind, run: same, expectCommit: known?.expect_commit ?? null });
  }
  noteQueue(active);

  const { requestId, run } = await startRun(ctx, {
    eventType: "chronicle-deploy",
    kind,
    payload: { release_id: release.id },
    record: { release: release.id, previous, no_rollback: noRollback },
    label: "Deploy",
  });
  return followRun(ctx, { requestId, release, previous, noRollback, kind, run });
}

/* ── preview ─────────────────────────────────────────────────────────── */

/** Build `ref` onto its own preview channel (chronicle-NNNNN). Returns an exit code. */
export async function previewRelease(ctx, ref) {
  const { config, store, gh } = ctx;
  const release = await resolveRelease(store, ref === "latest" ? "latest" : parseReleaseId(ref));
  const live = await liveState(config.siteUrl);
  header("Preview", release, live, config.siteUrl);
  log(c.dim("  builds on a Firebase preview channel — the live site isn't touched"));

  const runs = await gh.runs("preview", { perPage: 30 });
  const same = runs.find((r) => ACTIVE_STATES.has(r.status) && parseRunTitle(r.title)?.action === "preview" && parseRunTitle(r.title)?.release === release.id);
  if (same) {
    const t = parseRunTitle(same.title);
    log(`\n${c.cyan("→")} A preview of ${release.id} is already ${same.status.replace("_", " ")} — following it.`);
    const known = (await readDeployments(store)).some((r) => r.request_id === t.requestId && r.type === "started");
    if (!known) await appendDeployment(store, { type: "started", request_id: t.requestId, release: release.id, previous: null, kind: "preview" });
    return followRun(ctx, { requestId: t.requestId, release, kind: "preview", run: same });
  }

  const { requestId, run } = await startRun(ctx, {
    eventType: "chronicle-preview",
    kind: "preview",
    payload: { release_id: release.id },
    record: { release: release.id, previous: null },
    label: "Preview",
  });
  return followRun(ctx, { requestId, release, kind: "preview", run });
}

/** Pull the preview URL, channel and expiry out of the run's log. */
export function parsePreviewLog(text) {
  const last = (re) => [...text.matchAll(re)].map((m) => m[1]).pop() ?? null;
  const url = last(/chronicle-preview-url: (https?:\/\/[^\s"']+)/g)?.replace(/\/+$/, "") ?? null;
  const channel = last(/chronicle-preview-channel: (chronicle-\d{5})\b/g);
  const expires = last(/chronicle-preview-expires: (\d{4}-\d{2}-\d{2}T[^\s"']+)/g);
  const okUrl =
    url && (/^https:\/\/[a-z0-9-]+--[a-z0-9-]+\.(web\.app|firebaseapp\.com)$/.test(url) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/[\w/-]*)?$/.test(url));
  return { url: okUrl ? url : null, channel, expires: expires && !Number.isNaN(Date.parse(expires)) ? expires : null };
}

async function followPreview(ctx, { requestId, release, run }) {
  const { store, gh } = ctx;
  log(`  ${c.dim("run")} ${run.url}`);
  const done = await watchRun(gh, run);
  const base = { type: "finished", request_id: requestId, release: release.id, run_id: run.id, run_url: run.url };

  if (done.conclusion !== "success") {
    const step = await gh.step(run.id).catch(() => null);
    await appendDeployment(store, { ...base, outcome: `run-${done.conclusion ?? "unknown"}`, step });
    log(`\n${c.red("✗")} The preview run ended with "${done.conclusion}"${step ? ` at "${step}"` : ""}. The live site is untouched.`);
    log(c.dim(`  Logs: ${run.url}`));
    return 1;
  }

  const info = parsePreviewLog(await gh.jobLog(run.id));
  if (!info.url || !info.channel) {
    await appendDeployment(store, { ...base, outcome: "preview-unknown" });
    log(`\n${c.red("✗")} The run finished, but its log doesn't name the preview URL — see ${run.url}`);
    return 1;
  }
  log(`  ${c.green("✓")} run finished — checking the preview…`);
  const result = await verifyLive(info.url, release);
  printChecks(result);

  await appendDeployment(store, {
    ...base,
    outcome: result.ok ? "preview-ready" : "preview-checks-failed",
    url: info.url,
    channel: info.channel,
    expires_at: info.expires,
    commit: result.info?.commit ?? null,
  });
  if (!result.ok) {
    log(`\n${c.red("✗")} The preview of ${release.id} failed the checks above — don't promote it.`);
    log(c.dim(`  ${info.url}`));
    return 1;
  }
  log(`\n${c.green("✓")} Preview of ${c.bold(release.id)} is ready:`);
  log(`  ${c.cyan(`${info.url}/chronicle`)}`);
  if (info.expires) log(c.dim(`  expires ${fmtTime(info.expires)} · built from master @ ${short(result.info?.commit)}`));
  log(`  Looks right? ${c.bold("npm run chronicle -- promote")}`);
  return 0;
}

/* ── promote ─────────────────────────────────────────────────────────── */

/**
 * Copy a checked preview to live. `ref`: a release ID, or null for the newest
 * ready preview. Returns an exit code.
 */
export async function promotePreview(ctx, ref, { noRollback = false } = {}) {
  const { config, store, gh } = ctx;
  // A channel holds its newest build, so only a release whose *newest* preview
  // passed the checks can be promoted.
  const previews = deployHistory(await readDeployments(store)).filter((d) => d.kind === "preview");
  const newestOf = (rel) => previews.find((d) => d.release === rel);
  const ready = (d) => d?.finished?.outcome === "preview-ready";
  const id = ref ? parseReleaseId(ref) : null;
  const pick = id ? newestOf(id) : previews.find((d) => ready(d) && newestOf(d.release) === d);
  const make = `npm run chronicle -- deploy --preview${id ? ` ${id}` : ""}`;
  if (!pick) throw new CliError(`${id ? `No preview of ${id}` : "No checked preview"} in the deploy log. Make one: ${make}`);
  if (!ready(pick)) {
    const why = pick.finished ? `ended with "${pick.finished.outcome}"` : "hasn't finished (see: npm run chronicle -- status)";
    throw new CliError(`The newest preview of ${pick.release} ${why}. Make a new one: ${make}`);
  }

  const f = pick.finished;
  const release = await readRelease(store, pick.release);
  const live = await liveState(config.siteUrl);
  header("Promote the preview of", release, live, config.siteUrl);
  log(c.dim(`  preview: ${f.url} · channel ${f.channel}`));

  if (f.expires_at && Date.parse(f.expires_at) - Date.now() < PREVIEW_MIN_LEFT_MS) {
    throw new CliError(`That preview ${Date.parse(f.expires_at) < Date.now() ? "has expired" : "is about to expire"} (${fmtTime(f.expires_at)}). Make a new one: ${make}`);
  }
  // The channel must still serve exactly that release (a newer preview of it replaces the build).
  const pv = await liveState(f.url);
  if (pv.state !== "live" || pv.release !== release.id) {
    const shows = pv.state === "live" ? pv.release : pv.state === "none" ? "nothing" : "an unreadable release.json";
    throw new CliError(`The preview channel now shows ${shows}, not ${release.id}. Make a new preview: ${make}`);
  }
  if (f.commit && pv.info.commit && pv.info.commit !== f.commit) {
    throw new CliError(`The preview channel was rebuilt (master @ ${short(pv.info.commit)}) after it was checked. Make a new preview: ${make}`);
  }
  const previewCommit = pv.info.commit ?? null;

  if (live.state === "live" && live.release === release.id && live.info.commit === previewCommit) {
    log(`\n${c.green("✓")} That build is already live — nothing to do.`);
    return 0;
  }
  refuseUnknownLive(live, noRollback);

  // Promote copies the preview's whole build, code included: never put older code live.
  if (live.state === "live" && live.info.commit && previewCommit && live.info.commit !== previewCommit) {
    const cmp = await gh.compare(live.info.commit, previewCommit);
    if (cmp.status === "behind" || cmp.status === "diverged") {
      throw new CliError(
        `The preview was built from older code (master @ ${short(previewCommit)}) than the live site (${short(live.info.commit)}) — ` +
          `promoting it would undo ${plural(cmp.behind, "commit")}. Make a fresh preview: ${make}`
      );
    }
    if (cmp.status === "ahead") log(c.dim(`  The preview also carries ${plural(cmp.ahead, "newer commit")} than the live site.`));
  }

  noteQueue(await productionRuns(gh));
  const previous = live.state === "live" ? live.release : null;
  const { requestId, run } = await startRun(ctx, {
    eventType: "chronicle-promote",
    kind: "promote",
    payload: { release_id: release.id, channel: f.channel },
    record: { release: release.id, previous, no_rollback: noRollback, channel: f.channel, expect_commit: previewCommit },
    label: "Promote",
  });
  return followRun(ctx, { requestId, release, previous, noRollback, kind: "promote", run, expectCommit: previewCommit });
}

/* ── following a run ─────────────────────────────────────────────────── */

/** The run whose name carries this request ID. */
export async function findRun(gh, requestId, { workflow = "deploy", timeoutMs = FIND_RUN_MS } = {}) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const runs = await gh.runs(workflow, { perPage: 30 });
    const run = runs.find((r) => parseRunTitle(r.title)?.requestId === requestId);
    if (run || Date.now() >= until) return run ?? null;
    await sleep(3000);
  }
}

/** Follow a started run to the end: watch → check → (roll back) → log. Returns an exit code. */
export async function followRun(ctx, pending) {
  return pending.kind === "preview" ? followPreview(ctx, pending) : followDeploy(ctx, pending);
}

async function followDeploy(ctx, { requestId, release, previous, noRollback, kind, run, expectCommit = null }) {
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

  const what = kind === "promote" ? "preview build copied to live" : `run finished (master @ ${short(done.sha)})`;
  log(`  ${c.green("✓")} ${what} — checking the live site…`);
  const result = await verifyLive(config.siteUrl, release, { expectCommit });
  printChecks(result);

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

  const canRollBack = !noRollback && previous && (kind === "deploy" || kind === "promote");
  await appendDeployment(store, { ...base, outcome: "checks-failed", rolled_back_to: canRollBack ? previous : null });
  if (!canRollBack) {
    log(`\n${c.red("✗")} ${release.id} is live but failed the checks above.`);
    if (kind !== "deploy" && kind !== "promote") log(c.dim("  (A rollback is never rolled back automatically.)"));
    else if (!previous) log(c.dim("  Nothing was live before it, so there is nothing to roll back to."));
    log(`  Roll back with: ${c.bold("npm.cmd run chronicle -- rollback")}${previous ? ` ${c.dim(`(→ ${previous})`)}` : " <release-id>"}`);
    return 1;
  }

  log(`\n${c.red("✗")} ${release.id} failed the checks — redeploying ${c.bold(previous)}.\n`);
  const code = await deployRelease(ctx, previous, { noRollback: true, kind: "auto-rollback" });
  log(
    code === 0
      ? `\n${c.yellow("!")} Rolled back: ${previous} is live again. ${release.id} needs fixing before it goes live.`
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
        r = await gh.run(run.id, run.workflow);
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
            : "queued — waiting for the run before it";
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

/* ── checking a site ─────────────────────────────────────────────────── */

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
const describeFail = (page) => (page.status ? `HTTP ${page.status}` : page.error);

function printChecks(result) {
  for (const ch of result.checks) log(`    ${ch.ok ? c.green("✓") : c.red("✗")} ${ch.name}${ch.detail ? c.dim(` — ${ch.detail}`) : ""}`);
}

/**
 * Wait for `siteUrl`'s release.json to name the release, then check what
 * visitors get. Unknown paths fall back to the home page with a 200
 * (firebase.json rewrite), so pages are checked for content from this release,
 * not just the status. Works for the live site and for preview channels.
 */
export async function verifyLive(siteUrl, release, { expectCommit = null } = {}) {
  const until = Date.now() + GO_LIVE_MS;
  let live;
  for (;;) {
    live = await liveState(siteUrl);
    const commitOk = !expectCommit || live.info?.commit === expectCommit;
    if (live.state === "live" && live.release === release.id && commitOk) break;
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
  if (expectCommit) {
    check("the preview's build", info.commit === expectCommit, info.commit === expectCommit ? `master @ ${short(info.commit)}` : `site has ${short(info.commit)}, preview had ${short(expectCommit)}`);
  }
  check("content matches the release", info.content_hash === release.content_hash, info.content_hash === release.content_hash ? "" : "content_hash differs");
  if (Number.isInteger(release.stats?.entries)) {
    check(
      "entry count",
      info.entries === release.stats.entries,
      info.entries === release.stats.entries ? plural(info.entries, "entry", "entries") : `site has ${info.entries}, release has ${release.stats.entries}`
    );
  }

  const index = await fetchText(`${siteUrl}/chronicle`);
  const month = /^(\d{4})-(\d{2})-\d{2}$/.exec(info.last_entry ?? "");
  if (info.entries > 0 && month) {
    const monthPath = `/chronicle/${month[1]}/${month[2]}`;
    check("/chronicle", index.status === 200 && index.text.includes(`href="${monthPath}`), index.status === 200 ? `links to ${monthPath}` : describeFail(index));
    const page = await fetchText(`${siteUrl}${monthPath}`);
    const hasEntry = page.text.includes(`id="${info.last_entry}"`);
    const inRelease = Object.keys(release.files).some((p) => p.startsWith(`${month[1]}/${month[2]}/`));
    check(
      monthPath,
      page.status === 200 && hasEntry && inRelease,
      page.status !== 200 ? describeFail(page) : !inRelease ? "month not in the release" : hasEntry ? `newest entry #${info.last_entry}` : `#${info.last_entry} missing`
    );
  } else {
    check("/chronicle", index.status === 200 && isHtml(index), index.status === 200 ? "" : describeFail(index));
  }

  const rss = await fetchText(`${siteUrl}/chronicle/rss.xml`);
  const items = (rss.text.match(/<item>/g) || []).length;
  const rssOk = rss.status === 200 && /<rss[\s>]/.test(rss.text) && !isHtml(rss) && (info.entries === 0 || items > 0);
  check("rss.xml", rssOk, rss.status !== 200 ? describeFail(rss) : rssOk ? plural(items, "item") : "not a feed with items");

  return { ok: checks.every((ch) => ch.ok), checks, info };
}

export function describeRelease(r) {
  const parts = [];
  if (Number.isInteger(r.stats?.entries)) parts.push(plural(r.stats.entries, "entry", "entries"));
  parts.push(`published ${fmtTime(r.created_at)}`);
  if (r.message) parts.push(r.message);
  return parts.join(" · ");
}
