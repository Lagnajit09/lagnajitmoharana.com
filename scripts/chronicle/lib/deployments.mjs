/**
 * deployments.mjs — the deploy log, `deployments.jsonl` in the store.
 *
 * One JSON object per line, two kinds per deploy, joined by request_id:
 *
 *   { "type": "started",  "request_id": "3f9a1c2e", "release": "release-00004",
 *     "previous": "release-00003", "kind": "deploy", "no_rollback": false, "at": "…" }
 *   { "type": "finished", "request_id": "3f9a1c2e", "release": "release-00004",
 *     "outcome": "live", "run_id": 123, "run_url": "…", "at": "…" }
 *
 * kind:    deploy | rollback | auto-rollback
 * outcome: live | checks-failed | replaced | run-failure | run-cancelled | run-<conclusion>
 *
 * A "started" line without a "finished" one is a deploy whose watch was
 * interrupted (Ctrl-C) — `chronicle status` picks it back up.
 *
 * The log lives next to the releases so any machine with the store sees the
 * same history. Writes are read-append-write: fine for one person deploying.
 */
const KEY = "deployments.jsonl";

export async function readDeployments(store) {
  const buf = await store.get(KEY);
  if (!buf) return [];
  const records = [];
  for (const line of buf.toString("utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line);
      if (r && typeof r === "object" && typeof r.request_id === "string") records.push(r);
    } catch {
      /* skip a damaged line rather than lose the rest */
    }
  }
  return records;
}

export async function appendDeployment(store, record) {
  const buf = await store.get(KEY);
  let text = buf ? buf.toString("utf8") : "";
  if (text && !text.endsWith("\n")) text += "\n";
  await store.put(KEY, Buffer.from(`${text}${JSON.stringify({ ...record, at: record.at ?? new Date().toISOString() })}\n`, "utf8"));
}

/** Deploys, newest first: { request_id, release, previous, kind, started_at, finished? }. */
export function deployHistory(records) {
  const byId = new Map();
  for (const r of records) {
    const d = byId.get(r.request_id) ?? { request_id: r.request_id };
    if (r.type === "started") Object.assign(d, { release: r.release, previous: r.previous ?? null, kind: r.kind, no_rollback: Boolean(r.no_rollback), started_at: r.at });
    else if (r.type === "finished") d.finished = r;
    byId.set(r.request_id, d);
  }
  return [...byId.values()]
    .filter((d) => d.started_at)
    .sort((a, b) => (a.started_at < b.started_at ? 1 : -1));
}
