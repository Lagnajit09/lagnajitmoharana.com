import { Link } from "react-router-dom";
import { FiArrowRight, FiChevronRight } from "react-icons/fi";
import { formatDay } from "../../lib/chronicle/parse";

/**
 * The Chronicle archive as folders: years → months → days.
 *
 * Native <details> elements, so folders open and close without JavaScript,
 * work with the keyboard, and the prerendered HTML is exactly what hydrates.
 * Only the newest year starts open; months start closed.
 */
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Consecutive runs of `key` in an already-sorted list. */
function groupBy(list, key) {
  const groups = [];
  for (const item of list) {
    const last = groups[groups.length - 1];
    if (last && last.key === item[key]) last.items.push(item);
    else groups.push({ key: item[key], items: [item] });
  }
  return groups;
}

const MonthFolder = ({ month }) => {
  // Entries are newest first; within a day, show them in the order written.
  const days = groupBy(month.entries, "date").map((d) => ({ date: d.key, entries: [...d.items].reverse() }));
  const name = formatDay(`${month.key}-01`, { month: "long" });

  return (
    <details className="group/month border border-border-soft bg-bg">
      <summary className="archive-summary flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-surface transition-colors">
        <FiChevronRight
          size={15}
          aria-hidden="true"
          className="shrink-0 text-subtle transition-transform group-open/month:rotate-90"
        />
        <span className="font-display font-bold text-lg text-fg">{name}</span>
        <span className="ml-auto font-mono text-[0.7rem] uppercase tracking-wider text-subtle tabular-nums whitespace-nowrap">
          {plural(days.length, "day")} · {plural(month.entries.length, "entry", "entries")}
        </span>
      </summary>

      <div className="border-t border-border-soft px-4 py-3">
        {month.summary ? <p className="text-sm text-muted leading-relaxed mb-2">{month.summary}</p> : null}
        <ol>
          {days.map(({ date, entries }) => (
            <li
              key={date}
              className="grid grid-cols-[4.25rem_1fr] gap-3 py-2.5 border-b border-border-soft last:border-b-0"
            >
              <span className="font-mono text-[0.7rem] uppercase tracking-wider text-subtle pt-0.5 tabular-nums">
                {formatDay(date, { month: "short", day: "numeric" })}
              </span>
              <ul className="flex flex-col gap-1">
                {entries.map((e) => (
                  <li key={e.id}>
                    <Link to={e.url} className="text-fg hover:text-accent-deep transition-colors">
                      {e.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
        <Link
          to={month.url}
          className="group mt-3 inline-flex items-center gap-2 font-mono text-[0.7rem] font-semibold uppercase tracking-wider text-muted hover:text-fg transition-colors"
        >
          Read all of {month.label}
          <FiArrowRight size={13} className="group-hover:translate-x-0.5 transition-transform" />
        </Link>
      </div>
    </details>
  );
};

const ArchiveTree = ({ months }) => {
  const years = groupBy(months, "year");

  return (
    <div className="flex flex-col gap-3">
      {years.map(({ key: year, items: list }, i) => {
        const count = list.reduce((n, m) => n + m.entries.length, 0);
        return (
          <details key={year} open={i === 0} className="group/year border border-border-soft">
            <summary className="archive-summary flex items-center gap-3 px-4 sm:px-5 py-4 cursor-pointer hover:bg-surface transition-colors">
              <FiChevronRight
                size={18}
                aria-hidden="true"
                className="shrink-0 text-subtle transition-transform group-open/year:rotate-90"
              />
              <span className="font-display font-black text-2xl sm:text-3xl text-fg tabular-nums">{year}</span>
              <span className="h-px flex-1 bg-border-soft" />
              <span className="font-mono text-[0.7rem] uppercase tracking-wider text-subtle tabular-nums whitespace-nowrap">
                {plural(list.length, "month")} · {plural(count, "entry", "entries")}
              </span>
            </summary>
            <div className="border-t border-border-soft bg-surface/40 p-3 sm:p-4 flex flex-col gap-2">
              {list.map((m) => (
                <MonthFolder key={m.key} month={m} />
              ))}
            </div>
          </details>
        );
      })}
    </div>
  );
};

export default ArchiveTree;
