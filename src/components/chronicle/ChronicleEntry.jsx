import { Link } from "react-router-dom";
import { FiLink } from "react-icons/fi";
import { formatDay } from "../../lib/chronicle/parse";
import ChronicleMarkdown from "./ChronicleMarkdown";

/**
 * One Chronicle entry: a date rail on the left, title, tags and body on the right.
 *
 * `standalone` — rendered on its own month page, so the permalink is the
 * in-page anchor; otherwise it links through to the month page.
 * `onTag` — when given, tags filter in place instead of linking to /chronicle?tag=.
 */
const ChronicleEntry = ({ entry, standalone = false, onTag }) => {
  const day = entry.date.slice(8);
  const meta = `${formatDay(entry.date, { month: "short" })} · ${formatDay(entry.date, { weekday: "short" })}`;
  const permalink = standalone ? `#${entry.id}` : entry.url;

  return (
    <article
      id={entry.id}
      className="group/entry scroll-mt-28 grid gap-3 sm:grid-cols-[5.5rem_1fr] sm:gap-8"
    >
      <Link
        to={permalink}
        className="flex sm:flex-col items-baseline sm:items-start gap-2.5 sm:gap-1.5 sm:pt-1 self-start text-fg hover:text-accent-deep transition-colors"
        aria-label={`${formatDay(entry.date, { dateStyle: "long" })}: ${entry.title}`}
      >
        <span className="font-display font-black text-3xl sm:text-[2.6rem] leading-none tabular-nums">
          {day}
        </span>
        <span className="font-mono text-[0.68rem] uppercase tracking-[0.15em] text-subtle">
          {meta}
        </span>
      </Link>

      <div className="min-w-0 sm:border-l sm:border-border-soft sm:pl-8">
        <div className="flex items-start gap-3">
          <h3 className="font-display font-bold text-xl sm:text-2xl text-fg leading-snug">
            <Link to={permalink} className="hover:text-accent-deep transition-colors">
              {entry.title}
            </Link>
          </h3>
          <Link
            to={permalink}
            aria-label="Permalink"
            className="mt-1.5 shrink-0 text-subtle opacity-0 group-hover/entry:opacity-100 focus:opacity-100 hover:text-accent transition-opacity"
          >
            <FiLink size={15} />
          </Link>
          {entry.draft ? <span className="badge mt-1 shrink-0">Draft</span> : null}
        </div>

        {entry.tags.length ? (
          <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2">
            {entry.tags.map((t) =>
              onTag ? (
                <button
                  key={t}
                  type="button"
                  onClick={() => onTag(t)}
                  className="font-mono text-[0.7rem] uppercase tracking-wider text-subtle hover:text-accent-deep transition-colors"
                >
                  #{t}
                </button>
              ) : (
                <Link
                  key={t}
                  to={`/chronicle?tag=${encodeURIComponent(t)}`}
                  className="font-mono text-[0.7rem] uppercase tracking-wider text-subtle hover:text-accent-deep transition-colors"
                >
                  #{t}
                </Link>
              )
            )}
          </div>
        ) : null}

        {entry.body ? (
          <ChronicleMarkdown source={entry.body} dir={entry.dir} className="mt-4" />
        ) : null}
      </div>
    </article>
  );
};

export default ChronicleEntry;
