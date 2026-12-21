import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { dateToUTC, utcToDate, formatDay } from "../../lib/chronicle/parse";

const DAY = 86400000;
const WEEKDAYS = ["Mon", "", "Wed", "", "Fri", "", ""];
const LEVELS = ["bg-border-soft/60", "bg-accent/40", "bg-accent/70", "bg-accent"];
const levelFor = (count) => LEVELS[Math.min(count, 3)];

/** The visitor's local calendar date, as `YYYY-MM-DD`. */
const localToday = () => {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

/**
 * GitHub-style activity grid: one column per week (Mon–Sun). It first renders
 * up to `endDate` (the build date, so prerender and hydration agree), then
 * extends to the visitor's today, so days since the last build show as empty.
 * Days with entries link to the first entry of that day.
 */
const Heatmap = ({ activity, endDate, weeks = 53 }) => {
  const scrollRef = useRef(null);
  const [endDay, setEndDay] = useState(endDate);

  useEffect(() => {
    const today = localToday();
    if (today > endDate) setEndDay(today);
  }, [endDate]);

  // On narrow screens the grid scrolls; start at the most recent weeks.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [endDay]);

  const end = dateToUTC(endDay);
  const endDow = (new Date(end).getUTCDay() + 6) % 7; // Monday = 0
  const start = end - (endDow + (weeks - 1) * 7) * DAY;

  const columns = Array.from({ length: weeks }, (_, c) =>
    Array.from({ length: 7 }, (_, r) => {
      const t = start + (c * 7 + r) * DAY;
      return t > end ? null : utcToDate(t);
    })
  );

  const monthLabels = columns.map((col) => {
    const first = col.find((d) => d && d.endsWith("-01"));
    return first ? formatDay(first, { month: "short" }) : "";
  });

  let total = 0;
  for (const col of columns) for (const d of col) if (d && activity[d]) total += activity[d].count;

  const cellBase = "block w-[11px] h-[11px]";

  return (
    <div className="border border-border-soft p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-3 mb-4">
        <p className="font-mono text-xs uppercase tracking-wider text-muted">
          {total} {total === 1 ? "entry" : "entries"} in the last year
        </p>
        <div className="flex items-center gap-1.5 font-mono text-[0.65rem] uppercase tracking-wider text-subtle" aria-hidden="true">
          Less
          {LEVELS.map((cls) => (
            <span key={cls} className={`${cellBase} ${cls}`} />
          ))}
          More
        </div>
      </div>

      <div ref={scrollRef} className="overflow-x-auto pb-1">
        <div
          role="group"
          aria-label={`Learning activity: ${total} entries in the last year`}
          className="inline-grid gap-[3px]"
          style={{
            gridTemplateColumns: `1.9rem repeat(${weeks}, 11px)`,
            gridTemplateRows: `0.85rem repeat(7, 11px)`,
          }}
        >
          <span aria-hidden="true" />
          {monthLabels.map((label, c) => (
            <span
              key={`m${c}`}
              aria-hidden="true"
              className="font-mono text-[0.6rem] leading-none text-subtle whitespace-nowrap"
            >
              {label}
            </span>
          ))}

          {WEEKDAYS.map((wd, r) => [
            <span
              key={`w${r}`}
              aria-hidden="true"
              className="font-mono text-[0.6rem] leading-[11px] text-subtle"
            >
              {wd}
            </span>,
            ...columns.map((col, c) => {
              const date = col[r];
              if (!date) return <span key={`${c}-${r}`} aria-hidden="true" />;
              const day = activity[date];
              const when = formatDay(date);
              if (!day) {
                return (
                  <span
                    key={date}
                    title={`${when} — no entries`}
                    className={`${cellBase} ${LEVELS[0]}`}
                  />
                );
              }
              const label = `${when} — ${day.count} ${day.count === 1 ? "entry" : "entries"}: ${day.titles.join(", ")}`;
              return (
                <Link
                  key={date}
                  to={day.url}
                  title={label}
                  aria-label={label}
                  className={`${cellBase} ${levelFor(day.count)} hover:outline hover:outline-1 hover:outline-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-fg`}
                />
              );
            }),
          ])}
        </div>
      </div>
    </div>
  );
};

export default Heatmap;
