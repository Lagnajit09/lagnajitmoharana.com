import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { FiArrowLeft, FiRss, FiX } from "react-icons/fi";
import {
  getChronicleMonths,
  getChronicleEntries,
  getChronicleTags,
  getChronicleStats,
  getChronicleActivity,
  CHRONICLE_BUILD_DATE,
} from "../lib/chronicle";
import Heatmap from "../components/chronicle/Heatmap";
import ChronicleEntry from "../components/chronicle/ChronicleEntry";
import ArchiveTree from "../components/chronicle/ArchiveTree";

const BASE = "https://lagnajitmoharana.web.app";
// The page opens with the entries from the latest RECENT_DAYS days that have
// entries (not calendar days, so a quiet week never leaves it empty).
// Everything older is in the year → month → day archive below.
const RECENT_DAYS = 7;
const TOP_TAGS = 14;

const TITLE = "Chronicle — Lagnajit Moharana";
const DESCRIPTION =
  "A running log of what Lagnajit Moharana is learning — short daily notes on ML, LLMs, systems and infrastructure, with the diagrams and write-ups behind them.";

const months = getChronicleMonths();
const entries = getChronicleEntries();
const tags = getChronicleTags();
const stats = getChronicleStats();
const activity = getChronicleActivity();

const schema = JSON.stringify({
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Blog",
      "@id": `${BASE}/chronicle#blog`,
      name: "Chronicle by Lagnajit Moharana",
      description: DESCRIPTION,
      url: `${BASE}/chronicle`,
      author: { "@id": `${BASE}/#person` },
      isPartOf: { "@id": `${BASE}/#website` },
      blogPost: entries.slice(0, 20).map((e) => ({
        "@type": "BlogPosting",
        headline: e.title,
        description: e.excerpt,
        datePublished: e.date,
        url: `${BASE}${e.url}`,
        keywords: e.tags.join(", "),
        author: { "@id": `${BASE}/#person` },
      })),
    },
  ],
});

/** Entries from the newest `days` distinct dates (entries are newest first). */
function latestDays(list, days) {
  const dates = new Set();
  const out = [];
  for (const e of list) {
    if (!dates.has(e.date)) {
      if (dates.size === days) break;
      dates.add(e.date);
    }
    out.push(e);
  }
  return out;
}
const recentEntries = latestDays(entries, RECENT_DAYS);

function groupByMonth(list) {
  const groups = [];
  for (const e of list) {
    const last = groups[groups.length - 1];
    if (last && last.key === e.monthKey) last.entries.push(e);
    else groups.push({ key: e.monthKey, entries: [e] });
  }
  return groups.map((g) => ({
    ...g,
    month: months.find((m) => m.key === g.key),
  }));
}

const Chronicle = () => {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  // The tag filter lives in ?tag=, but prerendered HTML is always unfiltered,
  // so only read it after hydration to keep server and client markup identical.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const activeTag = mounted ? params.get("tag")?.toLowerCase() || null : null;

  const selectTag = (tag) => {
    const next = tag && tag !== activeTag ? tag : null;
    setParams(next ? { tag: next } : {}, { replace: true });
    if (next && typeof window !== "undefined") {
      document
        .getElementById("entries")
        ?.scrollIntoView({ behavior: "smooth" });
    }
  };

  const groups = useMemo(() => {
    if (activeTag)
      return groupByMonth(entries.filter((e) => e.tags.includes(activeTag)));
    return groupByMonth(recentEntries);
  }, [activeTag]);
  const olderCount = entries.length - recentEntries.length;

  const filteredCount = groups.reduce((n, g) => n + g.entries.length, 0);
  const shownTags = tags.slice(0, TOP_TAGS);
  if (activeTag && !shownTags.some((t) => t.tag === activeTag)) {
    const t = tags.find((x) => x.tag === activeTag);
    if (t) shownTags.push(t);
  }

  return (
    <>
      <Helmet>
        <title>{TITLE}</title>
        <meta name="description" content={DESCRIPTION} />
        <meta name="robots" content="index, follow" />
        <link rel="canonical" href={`${BASE}/chronicle`} />
        <link
          rel="alternate"
          type="application/rss+xml"
          title="Chronicle — Lagnajit Moharana"
          href={`${BASE}/chronicle/rss.xml`}
        />

        <meta property="og:type" content="website" />
        <meta property="og:url" content={`${BASE}/chronicle`} />
        <meta property="og:title" content={TITLE} />
        <meta property="og:description" content={DESCRIPTION} />
        <meta property="og:image" content={`${BASE}/og/chronicle.png`} />
        <meta property="og:image:alt" content={TITLE} />
        <meta property="og:site_name" content="Lagnajit Moharana" />

        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:site" content="@m_lagnajit09" />
        <meta name="twitter:creator" content="@m_lagnajit09" />
        <meta name="twitter:title" content={TITLE} />
        <meta name="twitter:description" content={DESCRIPTION} />
        <meta name="twitter:image" content={`${BASE}/og/chronicle.png`} />
        <meta name="twitter:image:alt" content={TITLE} />

        <script type="application/ld+json">{schema}</script>
      </Helmet>

      <div className="max-w-6xl mx-auto px-5 sm:px-8 pt-28 md:pt-36 pb-24 min-h-screen">
        <button
          onClick={() => navigate("/")}
          className="group inline-flex items-center gap-2 font-mono text-sm uppercase tracking-wide text-muted hover:text-fg transition-colors mb-10"
        >
          <FiArrowLeft
            size={16}
            className="group-hover:-translate-x-1 transition-transform"
          />
          Back home
        </button>

        <header className="mb-12 flex flex-col md:flex-row md:items-end md:justify-between gap-6">
          <div>
            <span className="eyebrow">Chronicle</span>
            <h1 className="font-display font-black text-4xl sm:text-5xl md:text-6xl tracking-tight text-fg mt-4 leading-[1.02]">
              Learning, <span className="italic text-accent-deep">logged</span>.
            </h1>
            <p className="text-muted mt-4 max-w-xl text-lg leading-relaxed">
              A running log of what I&apos;m learning — short notes with the
              diagrams, proofs and write-ups behind them.
            </p>
          </div>
          <Link
            to="/chronicle/feed"
            className="press self-start md:self-auto inline-flex items-center gap-2 border border-border bg-bg px-4 py-2.5 font-mono text-xs font-semibold uppercase tracking-wider text-fg shadow-hard-sm"
          >
            <FiRss size={14} className="text-accent" /> Subscribe
          </Link>
        </header>

        {entries.length === 0 ? (
          <div className="border border-border-soft p-10 text-center">
            <p className="font-display text-2xl text-fg">
              The first entry is on its way.
            </p>
            <p className="text-muted mt-2">Check back soon.</p>
          </div>
        ) : (
          <>
            <dl className="grid grid-cols-2 md:grid-cols-4 border border-border-soft mb-6">
              {[
                ["Entries", stats.entries],
                ["Active days", stats.activeDays],
                [
                  "Longest streak",
                  `${stats.longestStreak} ${stats.longestStreak === 1 ? "day" : "days"}`,
                ],
                ["Topics", stats.topics],
              ].map(([label, value], i) => (
                <div
                  key={label}
                  className={`p-4 sm:p-5 border-border-soft ${i % 2 === 1 ? "border-l" : ""} ${i >= 2 ? "border-t md:border-t-0" : ""} ${i === 2 ? "md:border-l" : ""}`}
                >
                  <dt className="font-mono text-[0.68rem] uppercase tracking-[0.15em] text-subtle">
                    {label}
                  </dt>
                  <dd className="font-display font-black text-3xl text-fg mt-1.5 tabular-nums">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>

            <Heatmap activity={activity} endDate={CHRONICLE_BUILD_DATE} />

            {tags.length ? (
              <div
                className="mt-6 flex flex-wrap items-center gap-2"
                aria-label="Filter by topic"
              >
                <button
                  type="button"
                  onClick={() => selectTag(null)}
                  aria-pressed={!activeTag}
                  className={`font-mono text-[0.7rem] font-semibold uppercase tracking-wider px-2.5 py-1.5 border transition-colors ${
                    !activeTag
                      ? "bg-fg text-bg border-border"
                      : "border-border-soft text-muted hover:border-border hover:text-fg"
                  }`}
                >
                  All
                </button>
                {shownTags.map(({ tag, count }) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => selectTag(tag)}
                    aria-pressed={activeTag === tag}
                    className={`font-mono text-[0.7rem] font-semibold uppercase tracking-wider px-2.5 py-1.5 border transition-colors ${
                      activeTag === tag
                        ? "bg-fg text-bg border-border"
                        : "border-border-soft text-muted hover:border-border hover:text-fg"
                    }`}
                  >
                    #{tag}{" "}
                    <span className="opacity-60 tabular-nums">{count}</span>
                  </button>
                ))}
              </div>
            ) : null}

            <div id="entries" className="scroll-mt-28 mt-16">
              {activeTag ? (
                <div className="flex flex-wrap items-center gap-3 mb-10 font-mono text-xs uppercase tracking-wider text-muted">
                  <span>
                    {filteredCount} {filteredCount === 1 ? "entry" : "entries"}{" "}
                    tagged <span className="text-fg">#{activeTag}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => selectTag(null)}
                    className="inline-flex items-center gap-1 text-subtle hover:text-fg transition-colors"
                  >
                    <FiX size={13} /> Clear
                  </button>
                </div>
              ) : null}

              {groups.map(({ key, month, entries: list }) => (
                <section
                  key={key}
                  className="mb-20"
                  aria-labelledby={`month-${key}`}
                >
                  <div className="flex items-center gap-4 mb-10">
                    <h2
                      id={`month-${key}`}
                      className="font-display font-bold text-2xl sm:text-3xl text-fg whitespace-nowrap"
                    >
                      <Link
                        to={month.url}
                        className="hover:text-accent-deep transition-colors"
                      >
                        {month.label}
                      </Link>
                    </h2>
                    <span className="h-px flex-1 bg-border-soft" />
                    <span className="font-mono text-[0.7rem] uppercase tracking-wider text-subtle whitespace-nowrap tabular-nums">
                      {list.length < month.entries.length
                        ? `${list.length} of ${month.entries.length} entries`
                        : `${list.length} ${list.length === 1 ? "entry" : "entries"}`}
                    </span>
                  </div>
                  <div className="flex flex-col gap-14">
                    {list.map((e) => (
                      <ChronicleEntry key={e.id} entry={e} onTag={selectTag} />
                    ))}
                  </div>
                </section>
              ))}
            </div>

            {months.length ? (
              <section
                aria-labelledby="archive"
                className="border-t border-border-soft pt-10"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 mb-6">
                  <h2
                    id="archive"
                    className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-fg"
                  >
                    Archive
                  </h2>
                  {!activeTag && olderCount > 0 ? (
                    <p className="font-mono text-[0.7rem] uppercase tracking-wider text-subtle tabular-nums">
                      {olderCount} older {olderCount === 1 ? "entry" : "entries"} · by year, month and day
                    </p>
                  ) : null}
                </div>
                <ArchiveTree months={months} />
              </section>
            ) : null}
          </>
        )}
      </div>
    </>
  );
};

export default Chronicle;
