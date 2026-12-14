import { Link, useNavigate, useParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { FiArrowLeft, FiCalendar } from "react-icons/fi";
import { getChronicleNote } from "../lib/chronicle";
import { formatDay } from "../lib/chronicle/parse";
import ChronicleMarkdown from "../components/chronicle/ChronicleMarkdown";
import ChronicleNotFound from "../components/chronicle/ChronicleNotFound";
import { Signature, ThemeToggle } from "../components/ArticleChrome";

const BASE = "https://lagnajitmoharana.web.app";

/** A long-form write-up linked from a Chronicle entry. Article layout, no navbar. */
const ChronicleNote = () => {
  const { year, month, slug } = useParams();
  const navigate = useNavigate();
  const note = getChronicleNote(year, month, slug);

  if (!note) {
    return (
      <>
        <div className="max-w-6xl mx-auto px-5 sm:px-8 pt-4 sm:pt-5 flex items-center justify-between">
          <Signature navigate={navigate} />
          <ThemeToggle />
        </div>
        <ChronicleNotFound what="write-up" />
      </>
    );
  }

  const url = `${BASE}${note.url}`;
  const title = `${note.title} — Chronicle — Lagnajit Moharana`;
  const backTo = note.monthUrl || "/chronicle";

  const schema = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    "@id": `${url}#post`,
    headline: note.title,
    description: note.description,
    datePublished: note.date || undefined,
    url,
    image: `${BASE}/og/chronicle.png`,
    keywords: note.tags.join(", "),
    isPartOf: { "@id": `${BASE}/chronicle#blog` },
    author: { "@type": "Person", name: "Lagnajit Moharana", url: BASE },
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
  });

  return (
    <>
      <Helmet>
        <title>{title}</title>
        <meta name="description" content={note.description} />
        <meta name="robots" content="index, follow" />
        <link rel="canonical" href={url} />

        <meta property="og:type" content="article" />
        <meta property="og:url" content={url} />
        <meta property="og:title" content={note.title} />
        <meta property="og:description" content={note.description} />
        <meta property="og:image" content={`${BASE}/og/chronicle.png`} />
        <meta property="og:image:alt" content={note.title} />
        <meta property="og:site_name" content="Lagnajit Moharana" />
        {note.date ? <meta property="article:published_time" content={note.date} /> : null}
        <meta property="article:author" content={BASE} />
        {note.tags.map((t) => (
          <meta key={t} property="article:tag" content={t} />
        ))}

        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:site" content="@m_lagnajit09" />
        <meta name="twitter:creator" content="@m_lagnajit09" />
        <meta name="twitter:title" content={note.title} />
        <meta name="twitter:description" content={note.description} />
        <meta name="twitter:image" content={`${BASE}/og/chronicle.png`} />
        <meta name="twitter:image:alt" content={note.title} />

        <script type="application/ld+json">{schema}</script>
      </Helmet>

      <article className="min-h-screen pb-24">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 pt-4 sm:pt-5 flex items-center justify-between">
          <Signature navigate={navigate} />
          <ThemeToggle />
        </div>

        <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-8 md:pt-10">
          <Link
            to={backTo}
            className="group inline-flex items-center gap-2 font-mono text-xs uppercase tracking-wide text-muted hover:text-fg transition-colors mb-8"
          >
            <FiArrowLeft size={14} className="group-hover:-translate-x-1 transition-transform" />
            Chronicle · {note.monthLabel}
          </Link>

          <header className="mb-10">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="eyebrow">Write-up</span>
              {note.tags.slice(0, 4).map((t) => (
                <Link
                  key={t}
                  to={`/chronicle?tag=${encodeURIComponent(t)}`}
                  className="font-mono text-[0.7rem] uppercase tracking-wider text-subtle hover:text-accent-deep transition-colors"
                >
                  #{t}
                </Link>
              ))}
            </div>
            <h1 className="font-display font-black text-3xl sm:text-4xl md:text-5xl leading-[1.1] tracking-tight text-fg mt-5">
              {note.title}
            </h1>
            {note.description ? (
              <p className="text-muted mt-5 text-lg leading-relaxed">{note.description}</p>
            ) : null}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mt-6 pt-6 border-t border-border-soft font-mono text-xs uppercase tracking-wider text-subtle">
              <span className="inline-flex items-center gap-1.5">
                <FiCalendar size={13} /> {note.date ? formatDay(note.date, { dateStyle: "long" }) : note.monthLabel}
              </span>
            </div>
          </header>

          <ChronicleMarkdown source={note.body} dir={note.dir} slugs className="chronicle-note" />
        </div>
      </article>
    </>
  );
};

export default ChronicleNote;
