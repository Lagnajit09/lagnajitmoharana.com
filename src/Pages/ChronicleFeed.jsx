import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { FiArrowLeft, FiArrowUpRight, FiCheck, FiCopy, FiRss } from "react-icons/fi";
import { getChronicleEntries } from "../lib/chronicle";
import { formatDay } from "../lib/chronicle/parse";

const BASE = "https://lagnajitmoharana.web.app";
const FEED_URL = `${BASE}/chronicle/rss.xml`;
const FEED_LIMIT = 50; // matches getChronicleFeed() in entry-server.jsx

const TITLE = "Subscribe — Chronicle — Lagnajit Moharana";
const DESCRIPTION =
  "Follow Lagnajit Moharana's Chronicle with RSS: new learning notes arrive in your feed reader with their full text — no account, no email, no algorithm.";

const READERS = [
  // Feedly expects the feed URL as a plain path segment: …/subscription/feed/https://…
  { name: "Feedly", href: `https://feedly.com/i/subscription/feed/${FEED_URL}` },
  { name: "Inoreader", href: `https://www.inoreader.com/search/feeds/${FEED_URL}` },
];

const STEPS = [
  ["Copy the address", "Or use one of the reader buttons above — they add the feed for you."],
  ["Add it to a reader", "Feedly, Inoreader, NetNewsWire, Thunderbird — any RSS reader works."],
  ["Read as it's posted", "Each new entry arrives with its full text, code and diagrams included."],
];

const entries = getChronicleEntries();

/** Copy-to-clipboard button; falls back to selecting the address. */
const CopyButton = ({ text, targetRef }) => {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return undefined;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      const el = targetRef.current;
      if (el) window.getSelection()?.selectAllChildren(el);
    }
  };

  return (
    <button
      type="button"
      onClick={copy}
      className="press shrink-0 inline-flex items-center justify-center gap-2 bg-fg text-bg border border-border px-4 py-2.5 font-mono text-xs font-semibold uppercase tracking-wider shadow-hard-sm"
    >
      {copied ? <FiCheck size={14} /> : <FiCopy size={14} />}
      <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
    </button>
  );
};

const ChronicleFeed = () => {
  const urlRef = useRef(null);
  const latest = entries.slice(0, 5);
  const inFeed = Math.min(entries.length, FEED_LIMIT);

  return (
    <>
      <Helmet>
        <title>{TITLE}</title>
        <meta name="description" content={DESCRIPTION} />
        <meta name="robots" content="index, follow" />
        <link rel="canonical" href={`${BASE}/chronicle/feed`} />
        <link rel="alternate" type="application/rss+xml" title="Chronicle — Lagnajit Moharana" href={FEED_URL} />

        <meta property="og:type" content="website" />
        <meta property="og:url" content={`${BASE}/chronicle/feed`} />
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
      </Helmet>

      <div className="max-w-4xl mx-auto px-5 sm:px-8 pt-28 md:pt-36 pb-24 min-h-screen">
        <Link
          to="/chronicle"
          className="group inline-flex items-center gap-2 font-mono text-sm uppercase tracking-wide text-muted hover:text-fg transition-colors mb-10"
        >
          <FiArrowLeft size={16} className="group-hover:-translate-x-1 transition-transform" />
          Chronicle
        </Link>

        <header>
          <span className="eyebrow">Subscribe</span>
          <h1 className="font-display font-black text-4xl sm:text-5xl md:text-6xl tracking-tight text-fg mt-4 leading-[1.02]">
            Follow the <span className="italic text-accent-deep">Chronicle</span>.
          </h1>
          <p className="text-muted mt-4 max-w-2xl text-lg leading-relaxed">
            New entries land every day or two. Subscribe with RSS and they&apos;ll show up in
            your reader as they&apos;re posted — no account, no email, no algorithm.
          </p>
        </header>

        {/* Feed address */}
        <section
          aria-labelledby="feed-address"
          className="mt-10 border border-border bg-surface p-5 sm:p-6 shadow-hard-lg"
        >
          <h2 id="feed-address" className="font-mono text-xs font-semibold uppercase tracking-[0.15em] text-fg inline-flex items-center gap-2">
            <FiRss size={14} className="text-accent" /> Feed address
          </h2>
          <div className="mt-4 flex flex-col sm:flex-row gap-3">
            <code
              ref={urlRef}
              className="flex-1 min-w-0 border border-border-soft bg-bg px-3.5 py-2.5 font-mono text-sm text-accent-deep break-all select-all"
            >
              {FEED_URL}
            </code>
            <CopyButton text={FEED_URL} targetRef={urlRef} />
          </div>

          <div className="mt-5 pt-5 border-t border-border-soft flex flex-wrap items-center gap-x-3 gap-y-3">
            <span className="font-mono text-[0.7rem] uppercase tracking-wider text-subtle mr-1">Add to</span>
            {READERS.map((r) => (
              <a
                key={r.name}
                href={r.href}
                target="_blank"
                rel="noreferrer"
                className="press inline-flex items-center gap-1.5 border border-border bg-bg px-3.5 py-2 font-mono text-xs font-semibold uppercase tracking-wide text-fg shadow-hard-sm"
              >
                {r.name} <FiArrowUpRight size={13} />
              </a>
            ))}
            <a
              href="/chronicle/rss.xml"
              className="font-mono text-xs uppercase tracking-wider text-muted hover:text-fg underline underline-offset-4 decoration-border-soft hover:decoration-fg transition-colors"
            >
              View the raw feed
            </a>
          </div>
        </section>

        {/* How it works */}
        <section aria-labelledby="how-it-works" className="mt-16">
          <h2 id="how-it-works" className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-fg mb-6">
            How it works
          </h2>
          <ol className="grid sm:grid-cols-3 border border-border-soft">
            {STEPS.map(([title, body], i) => (
              <li
                key={title}
                className={`p-5 border-border-soft ${i > 0 ? "border-t sm:border-t-0 sm:border-l" : ""}`}
              >
                <span className="font-mono text-xs font-semibold text-accent-deep tabular-nums">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <h3 className="font-display font-bold text-lg text-fg mt-2">{title}</h3>
                <p className="text-sm text-muted mt-1.5 leading-relaxed">{body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* What is RSS */}
        <section aria-labelledby="what-is-rss" className="mt-16 grid gap-3 sm:grid-cols-[12rem_1fr] sm:gap-8">
          <h2 id="what-is-rss" className="font-display font-bold text-2xl text-fg">
            What&apos;s RSS?
          </h2>
          <div className="text-muted leading-relaxed space-y-3">
            <p>
              RSS is an open format websites use to publish their updates. A feed reader checks the
              feeds you follow and collects new posts in one place — an inbox for the sites you
              read, with no sign-ups and no tracking.
            </p>
            <p>
              This feed carries the latest {FEED_LIMIT} Chronicle entries with their full text.
              Unsubscribe any time by removing it from your reader.
            </p>
          </div>
        </section>

        {/* Latest */}
        <section aria-labelledby="latest" className="mt-16">
          <div className="flex items-center gap-4 mb-2">
            <h2 id="latest" className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-fg whitespace-nowrap">
              Latest in the feed
            </h2>
            <span className="h-px flex-1 bg-border-soft" />
            <span className="font-mono text-[0.7rem] uppercase tracking-wider text-subtle whitespace-nowrap tabular-nums">
              {inFeed} {inFeed === 1 ? "entry" : "entries"}
            </span>
          </div>

          {latest.length ? (
            <ol>
              {latest.map((e) => (
                <li
                  key={e.id}
                  className="grid gap-1.5 sm:grid-cols-[7rem_1fr] sm:gap-6 py-5 border-b border-border-soft"
                >
                  <time
                    dateTime={e.date}
                    className="font-mono text-[0.72rem] uppercase tracking-wider text-subtle sm:pt-1"
                  >
                    {formatDay(e.date)}
                  </time>
                  <div className="min-w-0">
                    <h3 className="font-display font-bold text-xl text-fg leading-snug">
                      <Link to={e.url} className="hover:text-accent-deep transition-colors">
                        {e.title}
                      </Link>
                    </h3>
                    {e.excerpt ? (
                      <p className="text-sm text-muted mt-1.5 leading-relaxed line-clamp-2">{e.excerpt}</p>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-muted py-5 border-b border-border-soft">
              No entries yet — the first one is on its way.
            </p>
          )}
        </section>
      </div>
    </>
  );
};

export default ChronicleFeed;
