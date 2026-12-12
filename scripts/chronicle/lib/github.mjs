/**
 * github.mjs — the few GitHub API calls `chronicle deploy` needs.
 *
 *   dispatch()        POST /repos/{repo}/dispatches        (Contents: write)
 *   runs() / run()    the deploy workflow's runs           (Actions: read)
 *   step()            which step a run is on, or failed at (Actions: read)
 *
 * The token is a fine-grained personal access token for this one repo, kept
 * in .env.chronicle as CHRONICLE_GITHUB_TOKEN. It is only ever sent to the
 * GitHub API, and never printed.
 */
import { CliError } from "./ui.mjs";

const TIMEOUT_MS = 20_000;
const ATTEMPTS = 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The workflow's run-name for a CLI deploy: "Chronicle deploy release-00004 · 3f9a1c2e". */
export const DEPLOY_TITLE_RE = /^Chronicle deploy (release-\d{5}) · ([0-9a-f]{8,32})$/;
/** Run states that haven't finished yet. */
export const ACTIVE_STATES = new Set(["queued", "in_progress", "waiting", "pending", "requested"]);

export class GitHubError extends CliError {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

const simplify = (r) => ({
  id: r.id,
  title: r.display_title ?? r.name ?? "",
  event: r.event,
  status: r.status,
  conclusion: r.conclusion,
  url: r.html_url,
  sha: r.head_sha,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export function githubClient({ token, repo, api, workflow }) {
  if (!token) {
    throw new CliError(
      `Deploying needs a GitHub token. Add CHRONICLE_GITHUB_TOKEN to .env.chronicle — a fine-grained token for ${repo} ` +
        "with Contents: Read and write and Actions: Read-only (see docs/chronicle.md)."
    );
  }

  async function request(method, path, body) {
    const what = `${method} ${path.split("?")[0]}`;
    let last;
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      let res;
      try {
        res = await fetch(`${api}${path}`, {
          method,
          headers: {
            authorization: `Bearer ${token}`,
            accept: "application/vnd.github+json",
            "x-github-api-version": "2022-11-28",
            "user-agent": "chronicle-cli",
            ...(body ? { "content-type": "application/json" } : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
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

  const runsPath = `/repos/${repo}/actions/workflows/${encodeURIComponent(workflow)}/runs`;

  return {
    repo,

    /** Start the deploy workflow (repository_dispatch → event type chronicle-deploy). */
    async dispatch(payload) {
      await request("POST", `/repos/${repo}/dispatches`, { event_type: "chronicle-deploy", client_payload: payload });
    },

    /** The deploy workflow's most recent runs, newest first. */
    async runs({ perPage = 20 } = {}) {
      const data = await request("GET", `${runsPath}?per_page=${perPage}`);
      return (data?.workflow_runs ?? []).map(simplify);
    },

    async run(id) {
      return simplify(await request("GET", `/repos/${repo}/actions/runs/${id}`));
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
