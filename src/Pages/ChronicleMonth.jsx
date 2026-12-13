import { Link, useParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { FiArrowLeft, FiArrowRight } from "react-icons/fi";
import { getChronicleMonth, getChronicleMonths } from "../lib/chronicle";
import ChronicleEntry from "../components/chronicle/ChronicleEntry";
import ChronicleMarkdown from "../components/chronicle/ChronicleMarkdown";
import ChronicleNotFound from "../components/chronicle/ChronicleNotFound";

const BASE = "https://lagnajitmoharana.web.app";

const ChronicleMonth = () => {
  const { year, month } = useParams();
  const data = getChronicleMonth(year, month);
  if (!data) return <ChronicleNotFound what="month" />;

  const all = getChronicleMonths();
  const index = all.findIndex((m) => m.key === data.key);
  const newer = index > 0 ? all[index - 1] : null;
  const older = index < all.length - 1 ? all[index + 1] : null;

  const url = `${BASE}${data.url}`;
  const title = `${data.label} — Chronicle — Lagnajit Moharana`;
  const description =
    data.summary ||
    `${data.entries.length} learning ${data.entries.length === 1 ? "entry" : "entries"} from ${data.label}: ${data.entries
      .slice(0, 4)
      .map((e) => e.title)
      .join(", ")}.`;

  const schema = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    "@id": `${url}#page`,
    name: `${data.label} — Chronicle`,
    description,
    url,
    isPartOf: { "@id": `${BASE}/chronicle#blog` },
    hasPart: data.entries.map((e) => ({
      "@type": "BlogPosting",
      headline: e.title,
      description: e.excerpt,
      datePublished: e.date,
      url: `${BASE}${e.url}`,
      keywords: e.tags.join(", "),
      author: { "@id": `${BASE}/#person` },
    })),
  });

  return (
    <>
      <Helmet>
        <title>{title}</title>
        <meta name="description" content={description} />
        <meta name="robots" content="index, follow" />
        <link rel="canonical" href={url} />
        <link rel="alternate" type="application/rss+xml" title="Chronicle — Lagnajit Moharana" href={`${BASE}/chronicle/rss.xml`} />

        <meta property="og:type" content="website" />
        <meta property="og:url" content={url} />
        <meta property="og:title" content={title} />
        <meta property="og:description" content={description} />
        <meta property="og:image" content={`${BASE}/og/chronicle.png`} />
        <meta property="og:image:alt" content={title} />
        <meta property="og:site_name" content="Lagnajit Moharana" />

        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:site" content="@m_lagnajit09" />
        <meta name="twitter:creator" content="@m_lagnajit09" />
        <meta name="twitter:title" content={title} />
        <meta name="twitter:description" content={description} />
        <meta name="twitter:image" content={`${BASE}/og/chronicle.png`} />
        <meta name="twitter:image:alt" content={title} />

        <script type="application/ld+json">{schema}</script>
      </Helmet>

      <div className="max-w-4xl mx-auto px-5 sm:px-8 pt-28 md:pt-36 pb-24 min-h-screen">
        <Link
          to="/chronicle"
          className="group inline-flex items-center gap-2 font-mono text-sm uppercase tracking-wide text-muted hover:text-fg transition-colors mb-10"
        >
          <FiArrowLeft size={16} className="group-hover:-translate-x-1 transition-transform" />
          Chronicle
        </Link>

        <header className="mb-14 pb-8 border-b border-border-soft">
          <span className="eyebrow">Chronicle · {data.year}</span>
          <h1 className="font-display font-black text-4xl sm:text-5xl md:text-6xl tracking-tight text-fg mt-4">
            {data.label}
          </h1>
          {data.summary ? (
            <p className="text-muted mt-4 max-w-2xl text-lg leading-relaxed">{data.summary}</p>
          ) : null}
          <div className="flex flex-wrap gap-x-5 gap-y-2 mt-6 font-mono text-xs uppercase tracking-wider text-subtle">
            <span className="tabular-nums">
              {data.entries.length} {data.entries.length === 1 ? "entry" : "entries"}
            </span>
            {data.tags.length ? (
              <span className="flex flex-wrap gap-x-3 gap-y-1">
                {data.tags.slice(0, 8).map((t) => (
                  <Link key={t} to={`/chronicle?tag=${encodeURIComponent(t)}`} className="hover:text-accent-deep transition-colors">
                    #{t}
                  </Link>
                ))}
              </span>
            ) : null}
          </div>
          {data.intro ? <ChronicleMarkdown source={data.intro} dir={data.dir} className="mt-8" /> : null}
        </header>

        <div className="flex flex-col gap-14">
          {data.entries.map((e) => (
            <ChronicleEntry key={e.id} entry={e} standalone />
          ))}
        </div>

        {newer || older ? (
          <nav aria-label="More months" className="mt-20 pt-8 border-t border-border-soft grid grid-cols-2 gap-4">
            <div>
              {older ? (
                <Link to={older.url} className="group inline-flex flex-col gap-1">
                  <span className="font-mono text-[0.7rem] uppercase tracking-wider text-subtle inline-flex items-center gap-1.5">
                    <FiArrowLeft size={12} className="group-hover:-translate-x-0.5 transition-transform" /> Older
                  </span>
                  <span className="font-display font-bold text-lg text-fg group-hover:text-accent-deep transition-colors">
                    {older.label}
                  </span>
                </Link>
              ) : null}
            </div>
            <div className="text-right">
              {newer ? (
                <Link to={newer.url} className="group inline-flex flex-col items-end gap-1">
                  <span className="font-mono text-[0.7rem] uppercase tracking-wider text-subtle inline-flex items-center gap-1.5">
                    Newer <FiArrowRight size={12} className="group-hover:translate-x-0.5 transition-transform" />
                  </span>
                  <span className="font-display font-bold text-lg text-fg group-hover:text-accent-deep transition-colors">
                    {newer.label}
                  </span>
                </Link>
              ) : null}
            </div>
          </nav>
        ) : null}
      </div>
    </>
  );
};

export default ChronicleMonth;
