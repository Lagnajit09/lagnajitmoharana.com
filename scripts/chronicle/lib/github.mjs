/**
 * github.mjs — the few GitHub API calls the Chronicle CLI needs.
 *
 *   dispatch()        POST /repos/{repo}/dispatches          (Contents: write)
 *   compare()         how two commits relate                 (Contents: read)
 *   runs() / run()    a workflow's runs                      (Actions: read)
 *   step()            which step a run is on, or failed at   (Actions: read)
 *   jobLog()          a finished run's log text              (Actions: read)
 *
 * The token is a fine-grained personal access token for this one repo, kept
 * in .env.chronicle as CHRONICLE_GITHUB_TOKEN. It is only ever sent to the
 * GitHub API, and never printed.
 */
import { CliError } from "./ui.mjs";

const TIMEOUT_MS = 20_000;
const ATTEMPTS = 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * The run-names the workflows give CLI-started runs:
 *   "Chronicle deploy release-00004 · 3f9a1c2e"   (firebase-hosting-merge.yml)
 *   "Chronicle preview release-00004 · 3f9a1c2e"  (chronicle-preview.yml)
 *   "Chronicle promote release-00004 · 3f9a1c2e"  (chronicle-preview.yml)
 */
const RUN_TITLE_RE = /^Chronicle (deploy|preview|promote) (release-\d{5}) · ([0-9a-f]{8,32})$/;
export function parseRunTitle(title) {
  const m = RUN_TITLE_RE.exec(title ?? "");
  return m ? { action: m[1], release: m[2], requestId: m[3] } : null;
}
/** Run states that haven't finished yet. */
export const ACTIVE_STATES = new Set(["queued", "in_progress", "waiting", "pending", "requested"]);

export class GitHubError extends CliError {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

const simplify = (r, workflow) => ({
  id: r.id,
  workflow,
  title: r.display_title ?? r.name ?? "",
  event: r.event,
  status: r.status,
  conclusion: r.conclusion,
  url: r.html_url,
  sha: r.head_sha,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export function githubClient({ token, repo, api, workflows }) {
  if (!token) {
    throw new CliError(
      `This needs a GitHub token. Add CHRONICLE_GITHUB_TOKEN to .env.chronicle — a fine-grained token for ${repo} ` +
        "with Contents: Read and write and Actions: Read-only (see docs/chronicle.md)."
    );
  }
  const headers = (extra = {}) => ({
    authorization: `Bearer ${token}`,
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
    "user-agent": "chronicle-cli",
    ...extra,
  });

  /** One API call with retries. `raw` returns the Response (for redirects) instead of JSON. */
  async function request(method, path, body, { raw = false } = {}) {
    const what = `${method} ${path.split("?")[0]}`;
    let last;
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      let res;
      try {
        res = await fetch(`${api}${path}`, {
          method,
          headers: headers(body ? { "content-type": "application/json" } : {}),
          body: body ? JSON.stringify(body) : undefined,
          redirect: "manual",
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (err) {
        last = new GitHubError(`GitHub ${what} failed: ${err.cause?.code || err.message}`, 0);
        if (attempt < ATTEMPTS) await sleep(1000 * attempt);
        continue;
      }
      if (res.status >= 500 && attempt < ATTEMPTS) {
        await res.body?.cancel();
        last = new GitHubError(`GitHub ${what} failed: ${res.status}`, res.status);
        await sleep(1000 * attempt);
        continue;
      }
      if (raw && res.status >= 300 && res.status < 400) return res;
      if (res.status === 204) return null;
      const text = await res.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        /* not JSON */
      }
      if (res.ok) return data;
      throw new GitHubError(`GitHub ${what} failed: ${res.status} ${data?.message ?? ""}${hint(res, repo)}`.trim(), res.status);
    }
    throw last;
  }

  const workflowFile = (key) => {
    const file = workflows[key];
    if (!file) throw new CliError(`Unknown workflow "${key}".`);
    return file;
  };

  return {
    repo,

    /** Start a workflow: event type chronicle-deploy | chronicle-preview | chronicle-promote. */
    async dispatch(eventType, payload) {
      await request("POST", `/repos/${repo}/dispatches`, { event_type: eventType, client_payload: payload });
    },

    /** A workflow's most recent runs, newest first. `workflow`: "deploy" | "preview". */
    async runs(workflow = "deploy", { perPage = 20 } = {}) {
      const file = workflowFile(workflow);
      let data;
      try {
        data = await request("GET", `/repos/${repo}/actions/workflows/${encodeURIComponent(file)}/runs?per_page=${perPage}`);
      } catch (err) {
        if (err.status !== 404) throw err;
        throw new GitHubError(`GitHub doesn't know the workflow ${file} — it must be on ${repo}'s default branch (merge it), and the token must have Actions: Read-only.`, 404);
      }
      return (data?.workflow_runs ?? []).map((r) => simplify(r, workflow));
    },

    /** Recent runs of every workflow the CLI drives, newest first. */
    async allRuns({ perPage = 20 } = {}) {
      // A workflow not merged yet has no runs; only the main deploy workflow must exist.
      const lists = await Promise.all(
        Object.keys(workflows).map((w) => this.runs(w, { perPage }).catch((err) => (w !== "deploy" && err.status === 404 ? [] : Promise.reject(err))))
      );
      return lists.flat().sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    },

    async run(id, workflow) {
      return simplify(await request("GET", `/repos/${repo}/actions/runs/${id}`), workflow);
    },

    /** The step a run is on (or, once finished, the step that failed). */
    async step(id) {
      const data = await request("GET", `/repos/${repo}/actions/runs/${id}/jobs?per_page=10`);
      for (const job of data?.jobs ?? []) {
        const steps = job.steps ?? [];
        const s =
          steps.find((x) => x.status === "in_progress") ??
          steps.find((x) => x.conclusion === "failure" || x.conclusion === "cancelled" || x.conclusion === "timed_out");
        if (s) return s.name;
      }
      return null;
    },

    /**
     * The plain-text logs of a run's jobs. GitHub answers with a redirect to
     * short-lived blob storage; that second request goes without the token.
     */
    async jobLog(id) {
      const data = await request("GET", `/repos/${repo}/actions/runs/${id}/jobs?per_page=10`);
      let text = "";
      for (const job of data?.jobs ?? []) {
        if (job.conclusion === "skipped") continue;
        const res = await request("GET", `/repos/${repo}/actions/jobs/${job.id}/logs`, null, { raw: true });
        const location = res?.headers?.get("location");
        if (!location) continue;
        const log = await fetch(location, { signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (log.ok) text += `${await log.text()}\n`;
      }
      return text;
    },

    /** How `head` relates to `base`: "identical" | "ahead" | "behind" | "diverged". */
    async compare(base, head) {
      const data = await request("GET", `/repos/${repo}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}`);
      return { status: data?.status, ahead: data?.ahead_by ?? 0, behind: data?.behind_by ?? 0 };
    },
  };
}

function hint(res, repo) {
  if (res.status === 401) return " — the token is invalid or expired (CHRONICLE_GITHUB_TOKEN in .env.chronicle).";
  if (res.status === 403 && res.headers.get("x-ratelimit-remaining") === "0") return " — GitHub API rate limit reached; try again later.";
  if (res.status === 403 || res.status === 404) {
    // Fine-grained tokens answer 404 (not 403) for a repo or permission they don't have.
    return ` — the token can't do this on ${repo}. It needs access to that repo with Contents: Read and write and Actions: Read-only (check CHRONICLE_GITHUB_REPO too).`;
  }
  return "";
}
