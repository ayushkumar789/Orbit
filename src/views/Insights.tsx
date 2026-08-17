import { motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { AppIcon } from "../components/AppIcon";
import { Card, CardLabel, gridStagger } from "../components/Card";
import { CountUp } from "../components/CountUp";
import { api } from "../lib/api";
import { fmtDur, WEEKDAYS_MO } from "../lib/format";
import { useOrbit } from "../lib/store";
import type { Insights as InsightsData } from "../lib/types";

const WINDOWS = [30, 90, 365];

/** Patterns rather than totals — how the days rhyme, and what the records are. */
export function Insights({ onOpenDay }: { onOpenDay: (date: string) => void }) {
  const { apps, dataVersion } = useOrbit();
  const [data, setData] = useState<InsightsData | null>(null);
  const [days, setDays] = useState(30);

  useEffect(() => {
    let stale = false;
    const load = () =>
      api.getInsights(days).then((d) => {
        if (!stale) setData(d);
      });
    load();
    const t = setInterval(load, 60_000);
    return () => {
      stale = true;
      clearInterval(t);
    };
  }, [days, dataVersion]);

  const peakHour = useMemo(() => {
    if (!data) return -1;
    let best = -1;
    let bestSecs = 0;
    data.hour_secs.forEach((s, h) => {
      if (s > bestSecs) {
        bestSecs = s;
        best = h;
      }
    });
    return best;
  }, [data]);

  if (!data) {
    return <div className="py-10 text-center text-sm text-[var(--mist)]">Reading your history…</div>;
  }

  const monthDelta =
    data.last_month_to_date_secs > 0
      ? ((data.this_month_secs - data.last_month_to_date_secs) / data.last_month_to_date_secs) * 100
      : null;
  const windowDelta =
    data.prev_window_secs > 0
      ? ((data.window_secs - data.prev_window_secs) / data.prev_window_secs) * 100
      : null;

  const hourMax = Math.max(1, ...data.hour_secs);
  const weekdayAvg = data.weekday_secs.map((s, i) =>
    data.weekday_days[i] > 0 ? s / data.weekday_days[i] : 0,
  );
  const weekdayMax = Math.max(1, ...weekdayAvg);
  const busiestWeekday = weekdayAvg.indexOf(Math.max(...weekdayAvg));
  const quietestWeekday = weekdayAvg.reduce(
    (best, v, i) => (data.weekday_days[i] > 0 && v < weekdayAvg[best] ? i : best),
    weekdayAvg.findIndex((_, i) => data.weekday_days[i] > 0),
  );
  const monthName = (ym: string) =>
    new Date(`${ym}-01T00:00:00`).toLocaleDateString([], { month: "long" });
  const dayName = (iso: string) =>
    new Date(`${iso}T00:00:00`).toLocaleDateString([], {
      weekday: "short",
      month: "short",
      day: "numeric",
    });

  return (
    <motion.div
      variants={gridStagger}
      initial="hidden"
      animate="show"
      className="grid grid-cols-12 gap-4 pb-8"
    >
      {/* ── month over month ── */}
      <Card className="col-span-5 p-5">
        <div className="flex items-start justify-between">
          <CardLabel>{monthName(data.this_month)} vs {monthName(data.last_month)}</CardLabel>
          <span className="text-[10px] text-[var(--mist)]">same stretch of the month</span>
        </div>
        {monthDelta == null ? (
          <div className="mt-3 rounded-xl border border-dashed border-[var(--line)] px-4 py-4 text-[12px] text-[var(--mist)]">
            No activity recorded in {monthName(data.last_month)} to compare against yet.
          </div>
        ) : (
          <div
            className="mt-2 flex items-center gap-2 font-mono-num text-[32px] font-bold"
            style={{ color: monthDelta <= 0 ? "var(--teal)" : "var(--amber)" }}
          >
            <span>{monthDelta > 0 ? "▲" : "▼"}</span>
            <CountUp value={Math.abs(monthDelta)} render={(v) => `${v.toFixed(0)}%`} />
          </div>
        )}
        <div className="mt-3 flex flex-col gap-2">
          <Bar
            label={monthName(data.this_month)}
            secs={data.this_month_secs}
            max={Math.max(data.this_month_secs, data.last_month_secs, 1)}
            color="var(--amber)"
          />
          <Bar
            label={`${monthName(data.last_month)} (to date)`}
            secs={data.last_month_to_date_secs}
            max={Math.max(data.this_month_secs, data.last_month_secs, 1)}
            color="color-mix(in oklab, var(--amber) 45%, var(--mist))"
          />
          <Bar
            label={`${monthName(data.last_month)} (full)`}
            secs={data.last_month_secs}
            max={Math.max(data.this_month_secs, data.last_month_secs, 1)}
            color="color-mix(in oklab, var(--amber) 22%, var(--mist))"
          />
        </div>
      </Card>

      {/* ── focus record ── */}
      <Card className="col-span-3 p-5">
        <CardLabel>Longest focus stretch</CardLabel>
        <div className="mt-2 font-mono-num text-[32px] font-bold text-[var(--violet)]">
          {fmtDur(data.longest_focus_secs)}
        </div>
        {data.longest_focus_date ? (
          <button
            onClick={() => onOpenDay(data.longest_focus_date!)}
            className="btn mt-1 text-left text-xs text-[var(--mist)] hover:text-[var(--text)]"
          >
            {dayName(data.longest_focus_date)} →
          </button>
        ) : (
          <div className="mt-1 text-xs text-[var(--mist)]">no focus session on record</div>
        )}
      </Card>

      {/* ── rolling window ── */}
      <Card className="col-span-4 p-5">
        <div className="flex items-start justify-between">
          <CardLabel>Last {data.window_days} days</CardLabel>
          <div className="flex gap-1">
            {WINDOWS.map((w) => (
              <button
                key={w}
                onClick={() => setDays(w)}
                className="btn rounded-full px-2 py-0.5 text-[10px] font-bold"
                style={{
                  background:
                    days === w ? "color-mix(in oklab, var(--teal) 20%, transparent)" : "transparent",
                  color: days === w ? "var(--teal)" : "var(--mist)",
                }}
              >
                {w}d
              </button>
            ))}
          </div>
        </div>
        <div className="mt-2 font-mono-num text-[28px] font-bold text-[var(--teal)]">
          {fmtDur(data.window_secs)}
        </div>
        <div className="mt-1 text-xs text-[var(--mist)]">
          {windowDelta == null ? (
            "no earlier window to compare"
          ) : (
            <>
              <span
                className="font-mono-num font-semibold"
                style={{ color: windowDelta <= 0 ? "var(--teal)" : "var(--amber)" }}
              >
                {windowDelta > 0 ? "▲" : "▼"} {Math.abs(windowDelta).toFixed(0)}%
              </span>{" "}
              vs the {data.window_days} days before
            </>
          )}
        </div>
      </Card>

      {/* ── hour-of-day rhythm ── */}
      <Card className="col-span-7 p-5">
        <div className="flex items-start justify-between">
          <CardLabel>Busiest hour of the day</CardLabel>
          <span className="text-[10px] text-[var(--mist)]">across the last {data.window_days} days</span>
        </div>
        {data.window_secs === 0 ? (
          <EmptyBlock>Not enough history yet to find a daily rhythm.</EmptyBlock>
        ) : (
          <>
            <div className="mt-2 font-mono-num text-[28px] font-bold text-[var(--amber)]">
              {String(peakHour).padStart(2, "0")}
              <span className="text-[var(--mist)]">–</span>
              {String((peakHour + 1) % 24).padStart(2, "0")}
            </div>
            {/* bars are direct flex children so their % heights resolve
                against the row's fixed height */}
            <div className="mt-3 flex h-[110px] items-end gap-[3px]">
              {data.hour_secs.map((s, h) => (
                <motion.div
                  key={h}
                  className="flex-1 rounded-t-[3px]"
                  style={{
                    background:
                      h === peakHour
                        ? "var(--amber)"
                        : "color-mix(in oklab, var(--amber) 32%, var(--track))",
                  }}
                  initial={{ height: 0 }}
                  animate={{ height: `${Math.max(2, (100 * s) / hourMax)}%` }}
                  transition={{ type: "spring", stiffness: 80, damping: 20, delay: h * 0.012 }}
                  title={`${String(h).padStart(2, "0")}:00 — ${fmtDur(s)}`}
                />
              ))}
            </div>
            <div className="mt-1.5 flex justify-between font-mono-num text-[10px] text-[var(--mist)]">
              {[0, 6, 12, 18, 23].map((h) => (
                <span key={h}>{String(h).padStart(2, "0")}</span>
              ))}
            </div>
            {data.late_night_secs > 0 && (
              <div className="mt-2 text-[11px] text-[var(--mist)]">
                <span className="font-mono-num font-semibold text-[var(--text)]">
                  {fmtDur(data.late_night_secs)}
                </span>{" "}
                of that fell between midnight and 5am.
              </div>
            )}
          </>
        )}
      </Card>

      {/* ── weekday rhythm ── */}
      <Card className="col-span-5 p-5">
        <CardLabel>Weekly rhythm</CardLabel>
        {data.window_secs === 0 ? (
          <EmptyBlock>Weekday patterns appear once a few days are on record.</EmptyBlock>
        ) : (
          <>
            <div className="mt-2 text-[13px]">
              <span className="font-bold">{WEEKDAY_FULL[busiestWeekday] ?? "—"}</span>
              <span className="text-[var(--mist)]"> is your heaviest day</span>
              {quietestWeekday >= 0 && quietestWeekday !== busiestWeekday && (
                <>
                  <span className="text-[var(--mist)]">, </span>
                  <span className="font-bold">{WEEKDAY_FULL[quietestWeekday]}</span>
                  <span className="text-[var(--mist)]"> your lightest</span>
                </>
              )}
            </div>
            <div className="mt-3 flex h-[110px] items-end gap-2">
              {weekdayAvg.map((v, i) => (
                <motion.div
                  key={i}
                  className="flex-1 rounded-t-[4px]"
                  style={{
                    background:
                      i === busiestWeekday
                        ? "var(--violet)"
                        : "color-mix(in oklab, var(--violet) 30%, var(--track))",
                  }}
                  initial={{ height: 0 }}
                  animate={{ height: `${Math.max(2, (100 * v) / weekdayMax)}%` }}
                  transition={{ type: "spring", stiffness: 80, damping: 20, delay: i * 0.03 }}
                  title={`${WEEKDAY_FULL[i]} — ${fmtDur(v)} average`}
                />
              ))}
            </div>
            <div className="mt-1.5 flex gap-2">
              {WEEKDAYS_MO.map((w, i) => (
                <span
                  key={w}
                  className="flex-1 text-center text-[10px] font-semibold"
                  style={{ color: i === busiestWeekday ? "var(--text)" : "var(--mist)" }}
                >
                  {w}
                </span>
              ))}
            </div>
            <div className="mt-1.5 text-[11px] text-[var(--mist)]">average per tracked day</div>
          </>
        )}
      </Card>

      {/* ── the apps you actually keep coming back to ── */}
      <Card className="col-span-5 p-5">
        <div className="flex items-start justify-between">
          <CardLabel>Habits</CardLabel>
          <span className="text-[10px] text-[var(--mist)]">by days used, not hours</span>
        </div>
        {data.top_apps.length === 0 ? (
          <EmptyBlock>No apps tracked in this window yet.</EmptyBlock>
        ) : (
          <div className="mt-3 flex flex-col gap-1">
            {data.top_apps.map(([appId, daysUsed, secs]) => {
              const app = apps.get(appId);
              return (
                <div key={appId} className="row-hover flex items-center gap-2.5 px-2 py-1.5">
                  <AppIcon icon={app?.icon ?? null} name={app?.name ?? "?"} size={22} />
                  <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">
                    {app?.name ?? "Unknown app"}
                  </span>
                  <span className="font-mono-num text-[11px] text-[var(--mist)]">
                    {fmtDur(secs)}
                  </span>
                  <span className="font-mono-num w-[74px] shrink-0 text-right text-[11px] font-semibold text-[var(--teal)]">
                    {daysUsed}/{data.window_days}d
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* ── all-time records ── */}
      <Card className="col-span-7 p-5">
        <CardLabel>On record</CardLabel>
        <div className="mt-3 grid grid-cols-2 gap-x-8 gap-y-3">
          <Record
            label="Busiest day"
            value={data.busiest_day ? fmtDur(data.busiest_day[1]) : "—"}
            sub={data.busiest_day ? dayName(data.busiest_day[0]) : "nothing tracked yet"}
            onClick={data.busiest_day ? () => onOpenDay(data.busiest_day![0]) : undefined}
          />
          <Record
            label="Days tracked"
            value={String(data.days_tracked)}
            sub={data.first_day ? `since ${dayName(data.first_day)}` : "no history yet"}
          />
          <Record label="Total time tracked" value={fmtDur(data.lifetime_secs)} sub="all time" />
          <Record
            label="Daily average"
            value={data.days_tracked > 0 ? fmtDur(data.lifetime_secs / data.days_tracked) : "—"}
            sub="across tracked days"
          />
        </div>
      </Card>
    </motion.div>
  );
}

const WEEKDAY_FULL = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

function Bar({
  label,
  secs,
  max,
  color,
}: {
  label: string;
  secs: number;
  max: number;
  color: string;
}) {
  return (
    <div>
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-semibold text-[var(--mist)]">{label}</span>
        <span className="font-mono-num text-[var(--mist)]">{fmtDur(secs)}</span>
      </div>
      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--track)]">
        <motion.div
          className="h-full rounded-full"
          style={{ background: color }}
          initial={{ width: 0 }}
          animate={{ width: `${Math.max(1.5, (100 * secs) / max)}%` }}
          transition={{ type: "spring", stiffness: 80, damping: 20 }}
        />
      </div>
    </div>
  );
}

function Record({
  label,
  value,
  sub,
  onClick,
}: {
  label: string;
  value: string;
  sub: string;
  onClick?: () => void;
}) {
  const body = (
    <>
      <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--mist)]">
        {label}
      </div>
      <div className="font-mono-num mt-0.5 text-[20px] font-bold">{value}</div>
      <div className="text-[11px] text-[var(--mist)]">
        {sub}
        {onClick && " →"}
      </div>
    </>
  );
  return onClick ? (
    <button onClick={onClick} className="row-hover px-2 py-1 text-left">
      {body}
    </button>
  ) : (
    <div className="px-2 py-1">{body}</div>
  );
}

function EmptyBlock({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-3 rounded-xl border border-dashed border-[var(--line)] px-4 py-6 text-center text-xs text-[var(--mist)]">
      {children}
    </div>
  );
}
