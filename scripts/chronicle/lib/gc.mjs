/**
 * gc.mjs — the retention policy behind `chronicle gc`.
 *
 * A release is KEPT when any of these is true:
 *   • it is live on the site, or the one latest.json names
 *   • it has the highest release number (so IDs are never reused)
 *   • a deploy or preview of it hasn't finished, or a checked preview of it hasn't expired
 *   • it is what `rollback` would go back to
 *   • it was created in the last `keepDays` days (default 365: the last year, in full)
 *   • it is the last release of its calendar month — one snapshot per older month,
 *     as that month's record (turn off with monthFinal: false)
 *   • it can't be read (never delete what we don't understand)
 * Every other release is removed, then every object no remaining release uses.
 *
 * Pure functions: the command (commands/gc.mjs) does the reading, asking and deleting.
 */
import { releaseBefore } from "../commands/rollback.mjs";

export const DAY_MS = 86_400_000;
/** Objects younger than this are never deleted: they may belong to a publish in progress. */
export const OBJECT_GRACE_MS = DAY_MS;
export const GC_LOG_KEY = "gc.jsonl";

/** `YYYY-MM` of a timestamp, in the laptop's time zone (the month you wrote in). */
export function localMonth(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

const monthName = (ym) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleString("en-US", { month: "long", year: "numeric" });
};

/**
 * releases: [{ id, created_at, files } | { id, error }]  (any order)
 * history:  deployHistory(...) — newest first
 * Returns { keep: [{ id, reasons: string[] }], remove: [release], window: { since } }, oldest first.
 */
export function planReleases({ releases, latestId = null, liveId = null, history = [], now = new Date(), keepDays = 365, monthFinal = true }) {
  const reasons = new Map(releases.map((r) => [r.id, []]));
  const why = (id, text) => {
    if (id && reasons.has(id) && !reasons.get(id).includes(text)) reasons.get(id).push(text);
  };

  why(liveId, "live");
  why(latestId, "latest");
  const ids = releases.map((r) => r.id).sort();
  if (ids.length) why(ids[ids.length - 1], "newest ID");

  for (const d of history) {
    if (!d.finished) {
      why(d.release, `${d.kind ?? "deploy"} in progress`);
      why(d.previous, "a deploy in progress may roll back to it");
    }
  }
  // A channel serves its newest build, so only each release's newest preview counts.
  const seenPreview = new Set();
  for (const d of history) {
    if (d.kind !== "preview" || seenPreview.has(d.release)) continue;
    seenPreview.add(d.release);
    const exp = Date.parse(d.finished?.expires_at ?? "");
    if (d.finished?.outcome === "preview-ready" && (Number.isNaN(exp) || exp > now.getTime())) why(d.release, "preview not expired");
  }
  if (liveId) why(releaseBefore(history, liveId), "rollback target");

  const since = new Date(now.getTime() - keepDays * DAY_MS);
  const thisMonth = localMonth(now.toISOString());
  const finalOfMonth = new Map(); // YYYY-MM → newest release created in it
  for (const r of releases) {
    if (r.error) {
      why(r.id, "unreadable — left alone");
      continue;
    }
    const t = Date.parse(r.created_at);
    if (Number.isNaN(t)) {
      why(r.id, "no valid date — left alone");
      continue;
    }
    if (t >= since.getTime()) why(r.id, `last ${keepDays} days`);
    const ym = localMonth(r.created_at);
    const best = finalOfMonth.get(ym);
    if (!best || r.created_at > best.created_at || (r.created_at === best.created_at && r.id > best.id)) finalOfMonth.set(ym, r);
  }
  if (monthFinal) {
    for (const [ym, r] of finalOfMonth) if (ym < thisMonth) why(r.id, `last of ${monthName(ym)}`);
  }

  const byId = new Map(releases.map((r) => [r.id, r]));
  const keep = [];
  const remove = [];
  for (const id of ids) {
    const list = reasons.get(id);
    if (list.length) keep.push({ id, reasons: list, release: byId.get(id) });
    else remove.push(byId.get(id));
  }
  return { keep, remove, since };
}

/**
 * Objects to delete: in the store, used by no kept release, and older than the grace period.
 * kept: release manifests that stay · entries: store.listEntries("objects/")
 */
export function planObjects({ kept, entries, now = new Date(), graceMs = OBJECT_GRACE_MS }) {
  const used = new Set();
  for (const r of kept) for (const f of Object.values(r.files ?? {})) used.add(`objects/${f.object}`);
  const remove = [];
  let recent = 0;
  let keptCount = 0;
  for (const e of entries) {
    if (used.has(e.key)) keptCount++;
    else if (!e.modified || now.getTime() - e.modified.getTime() < graceMs) recent++;
    else remove.push(e);
  }
  return { remove, recent, kept: keptCount, bytes: remove.reduce((n, e) => n + (e.size || 0), 0) };
}

/** What earlier gc runs removed: { "release-00003": "2026-12-21T…", … }. */
export async function readGcLog(store) {
  const buf = await store.get(GC_LOG_KEY);
  const removedAt = {};
  if (!buf) return removedAt;
  for (const line of buf.toString("utf8").split("\n")) {
    try {
      const r = JSON.parse(line);
      for (const id of r?.removed_releases ?? []) removedAt[id] = r.at;
    } catch {
      /* skip a damaged line */
    }
  }
  return removedAt;
}

export async function appendGcLog(store, record) {
  const buf = await store.get(GC_LOG_KEY);
  let text = buf ? buf.toString("utf8") : "";
  if (text && !text.endsWith("\n")) text += "\n";
  await store.put(GC_LOG_KEY, Buffer.from(`${text}${JSON.stringify(record)}\n`, "utf8"));
}
