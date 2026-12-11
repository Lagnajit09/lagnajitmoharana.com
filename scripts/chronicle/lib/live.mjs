/**
 * live.mjs — which Chronicle release is live on the site.
 *
 * Every build writes /chronicle/release.json ({ release: "release-00004" | null, … }).
 * readLiveRelease() answers one of:
 *   { state: "live", release, info }  a release is live
 *   { state: "none", reason }         nothing deployed yet — safe to build without Chronicle content
 * and throws when it can't tell (network error, 5xx, garbage), so a build
 * never replaces the live Chronicle on a guess.
 */
import { RELEASE_ID_RE } from "./releases.mjs";
import { CliError } from "./ui.mjs";

const ATTEMPTS = 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const releaseJsonUrl = (siteUrl) => `${siteUrl.replace(/\/+$/, "")}/chronicle/release.json`;

async function fetchWithRetry(url) {
  let last;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      const res = await fetch(`${url}?t=${Date.now()}`, {
        headers: { accept: "application/json", "cache-control": "no-cache" },
        signal: AbortSignal.timeout(20_000),
      });
      if (res.status < 500 || attempt === ATTEMPTS) return res;
      last = new Error(`HTTP ${res.status}`);
    } catch (err) {
      last = err;
    }
    await sleep(1000 * attempt);
  }
  throw last;
}

export async function readLiveRelease(siteUrl) {
  const url = releaseJsonUrl(siteUrl);
  const refuse = (why) =>
    new CliError(`Can't tell which Chronicle release is live: ${why}.\nFailing, so the live Chronicle isn't replaced by mistake. (${url})`);

  let res;
  try {
    res = await fetchWithRetry(url);
  } catch (err) {
    throw refuse(err.cause?.code || err.message || String(err));
  }
  if (res.status === 404) return { state: "none", reason: "the live site has no release.json (404)" };
  if (!res.ok) throw refuse(`the site answered ${res.status}`);

  const text = await res.text();
  // firebase.json rewrites unknown paths to the app shell, so a site built
  // before release.json existed answers with HTML — nothing has been deployed.
  if (/text\/html/i.test(res.headers.get("content-type") || "") || /^\s*</.test(text)) {
    return { state: "none", reason: "the live site predates release.json (it answered with the HTML app shell)" };
  }

  let info;
  try {
    info = JSON.parse(text);
  } catch {
    throw refuse("release.json is not valid JSON");
  }
  if (info?.release === null) {
    if (info.source === "local" || info.entries > 0) {
      throw refuse(`the live site shows ${info.entries ?? "some"} Chronicle entries but no release ID (a local build?) — deploy a release explicitly`);
    }
    return { state: "none", reason: "the live site has no Chronicle release" };
  }
  if (!RELEASE_ID_RE.test(info?.release ?? "")) throw refuse(`release.json names ${JSON.stringify(info?.release)}`);
  return { state: "live", release: info.release, info };
}
