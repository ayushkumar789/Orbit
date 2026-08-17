import { motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { AppIcon } from "../components/AppIcon";
import { Card, CardLabel, gridStagger } from "../components/Card";
import { CountUp } from "../components/CountUp";
import { TrendChart } from "../components/TrendChart";
import { api } from "../lib/api";
import {
  addDays,
  fmtDur,
  localISO,
  mondayOf,
  themedColor,
  WEEKDAYS_MO,
} from "../lib/format";
import { useOrbit } from "../lib/store";
import type { DaySummary } from "../lib/types";

export function Week({
  onOpenApp,
  onOpenDay,
}: {
  onOpenApp: (appId: number) => void;
  onOpenDay: (date: string) => void;
}) {
  const { catById, theme, apps, hideSystemApps, dataVersion } = useOrbit();
  const [days, setDays] = useState<DaySummary[]>([]);
  const [lastWeek, setLastWeek] = useState<DaySummary[]>([]);
  const [appTotals, setAppTotals] = useState<[number, number][]>([]);

  useEffect(() => {
    const load = () => {
      const monday = mondayOf(new Date());
      api.getDays(localISO(monday), 7).then(setDays);
      api.getDays(localISO(addDays(monday, -7)), 7).then(setLastWeek);
      api.getRangeAppTotals(localISO(monday), 7).then(setAppTotals);
    };
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [dataVersion]);

  // Listing-only filter, same rule as Today: totals above still count everything.
  const topApps = useMemo(
    () =>
      appTotals.filter(([id]) => !hideSystemApps || !apps.get(id)?.is_background),
    [appTotals, apps, hideSystemApps],
  );
  const maxAppSecs = topApps[0]?.[1] ?? 1;

  const busiest = useMemo(
    () =>
      days
        .filter((d) => d.total_secs > 0)
        .reduce<DaySummary | null>(
          (best, d) => (!best || d.total_secs > best.total_secs ? d : best),
          null,
        ),
    [days],
  );

  const total = days.reduce((a, d) => a + d.total_secs, 0);
  const lastTotal = lastWeek.reduce((a, d) => a + d.total_secs, 0);
  const daysTracked = days.filter((d) => d.total_secs > 0).length;
  const avg = daysTracked > 0 ? total / daysTracked : 0;
  const focusTotal = days.reduce((a, d) => a + d.focus_secs, 0);

  const todayIso = localISO(new Date());
  const chartData = days.map((d, i) => ({
    label: WEEKDAYS_MO[i],
    secs: d.date <= todayIso ? d.total_secs : undefined,
    prev: lastWeek[i]?.total_secs,
    full: new Date(`${d.date}T00:00:00`).toLocaleDateString([], {
      weekday: "long",
      month: "short",
      day: "numeric",
    }),
  }));

  const catWeek = useMemo(() => {
    const m = new Map<number, number>();
    for (const d of days) {
      for (const [catId, secs] of d.cat_totals) {
        m.set(catId, (m.get(catId) ?? 0) + secs);
      }
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [days]);

  const delta = lastTotal > 0 ? ((total - lastTotal) / lastTotal) * 100 : null;

  return (
    <motion.div
      variants={gridStagger}
      initial="hidden"
      animate="show"
      className="grid grid-cols-12 gap-4 pb-8"
    >
      <Card className="col-span-4 p-5">
        <CardLabel>This week</CardLabel>
        <div className="mt-2 font-mono-num text-[32px] font-bold text-[var(--teal)]">
          <CountUp value={total} render={(v) => fmtDur(v)} />
        </div>
        <div className="mt-1 text-xs text-[var(--mist)]">
          avg <span className="font-mono-num font-semibold">{fmtDur(avg)}</span> per tracked day
        </div>
      </Card>

      <Card className="col-span-4 p-5">
        <CardLabel>vs last week</CardLabel>
        {delta == null ? (
          <div className="mt-3 flex items-center gap-3 rounded-xl border border-dashed border-[var(--line)] px-4 py-3">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[color-mix(in_oklab,var(--violet)_16%,transparent)]">
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path d="M7 1.5l1.4 3.4 3.6.3-2.7 2.4.8 3.6L7 9.3l-3.1 1.9.8-3.6L2 5.2l3.6-.3L7 1.5z" fill="var(--violet)" />
              </svg>
            </span>
            <div>
              <div className="text-[13px] font-bold">First week on record</div>
              <div className="text-[11px] text-[var(--mist)]">
                comparisons unlock next week
              </div>
            </div>
          </div>
        ) : (
          <>
            <div
              className="mt-2 flex items-center gap-2 font-mono-num text-[32px] font-bold"
              style={{ color: delta <= 0 ? "var(--teal)" : "var(--amber)" }}
            >
              <span>{delta > 0 ? "▲" : "▼"}</span>
              <CountUp value={Math.abs(delta)} render={(v) => `${v.toFixed(0)}%`} />
            </div>
            <div className="mt-1 text-xs text-[var(--mist)]">
              last week: <span className="font-mono-num font-semibold">{fmtDur(lastTotal)}</span>
            </div>
          </>
        )}
      </Card>

      <Card className="col-span-4 p-5">
        <CardLabel>Focus this week</CardLabel>
        <div className="mt-2 font-mono-num text-[32px] font-bold text-[var(--violet)]">
          <CountUp value={focusTotal} render={(v) => fmtDur(v)} />
        </div>
        <div className="mt-1 text-xs text-[var(--mist)]">
          across {days.filter((d) => d.focus_secs > 0).length} day
          {days.filter((d) => d.focus_secs > 0).length === 1 ? "" : "s"}
        </div>
      </Card>

      <Card className="col-span-8 p-5">
        <CardLabel>Day by day</CardLabel>
        <div className="mt-2">
          <TrendChart
            data={chartData}
            accent="var(--teal)"
            height={240}
            id="week"
            compareLabel="last week"
          />
        </div>
      </Card>

      <Card className="col-span-4 p-5">
        <CardLabel>Busiest day</CardLabel>
        {busiest ? (
          <>
            <div className="mt-2 font-mono-num text-[30px] font-bold text-[var(--amber)]">
              {fmtDur(busiest.total_secs)}
            </div>
            <button
              onClick={() => onOpenDay(busiest.date)}
              className="btn mt-1 block text-left text-[13px] font-semibold hover:text-[var(--text)]"
            >
              {new Date(`${busiest.date}T00:00:00`).toLocaleDateString([], {
                weekday: "long",
                month: "short",
                day: "numeric",
              })}{" "}
              <span className="text-[var(--mist)]">→</span>
            </button>
            <div className="mt-3 flex flex-col gap-1.5">
              {days.map((d, i) => {
                const pct = busiest.total_secs > 0 ? (100 * d.total_secs) / busiest.total_secs : 0;
                const isTop = d.date === busiest.date;
                return (
                  <div key={d.date} className="flex items-center gap-2">
                    <span className="w-6 shrink-0 text-[10px] font-bold uppercase text-[var(--mist)]">
                      {WEEKDAYS_MO[i]}
                    </span>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--track)]">
                      <motion.div
                        className="h-full rounded-full"
                        style={{
                          background: isTop
                            ? "var(--amber)"
                            : "color-mix(in oklab, var(--amber) 35%, var(--track))",
                        }}
                        initial={{ width: 0 }}
                        animate={{ width: `${Math.max(1.5, pct)}%` }}
                        transition={{ type: "spring", stiffness: 80, damping: 20 }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <div className="mt-3 rounded-xl border border-dashed border-[var(--line)] px-4 py-6 text-center text-xs text-[var(--mist)]">
            Nothing tracked this week yet.
          </div>
        )}
      </Card>

      <Card className="col-span-5 p-5">
        <div className="flex items-center justify-between">
          <CardLabel>Top apps this week</CardLabel>
          <span className="text-[11px] text-[var(--mist)]">click for details</span>
        </div>
        <div className="mt-3 flex flex-col gap-1">
          {topApps.length === 0 && (
            <div className="rounded-xl border border-dashed border-[var(--line)] px-4 py-5 text-center text-xs text-[var(--mist)]">
              No apps tracked this week yet.
            </div>
          )}
          {topApps.slice(0, 7).map(([appId, secs]) => {
            const app = apps.get(appId);
            const cat = catById.get(app?.category_id ?? -1);
            const color = themedColor(cat?.color ?? "#94A3B8", theme);
            return (
              <button
                key={appId}
                onClick={() => onOpenApp(appId)}
                className="row-hover flex items-center gap-3 px-2 py-1.5 text-left"
              >
                <AppIcon icon={app?.icon} name={app?.name ?? "?"} size={24} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[13px] font-semibold">
                      {app?.name ?? "Unknown app"}
                    </span>
                    <span className="font-mono-num shrink-0 text-xs text-[var(--mist)]">
                      {fmtDur(secs)}
                    </span>
                  </div>
                  <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-[var(--track)]">
                    <motion.div
                      className="h-full rounded-full"
                      style={{ background: color }}
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.max(2, (100 * secs) / maxAppSecs)}%` }}
                      transition={{ type: "spring", stiffness: 80, damping: 20 }}
                    />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </Card>

      <Card className="col-span-7 p-5">
        <CardLabel>Categories this week</CardLabel>
        <div className="mt-3 grid grid-cols-1 gap-x-8 gap-y-2.5">
          {catWeek.length === 0 && (
            <div className="rounded-xl border border-dashed border-[var(--line)] px-4 py-5 text-center text-xs text-[var(--mist)]">
              Nothing tracked this week yet.
            </div>
          )}
          {catWeek.map(([catId, secs]) => {
            const cat = catById.get(catId);
            if (!cat) return null;
            const color = themedColor(cat.color, theme);
            const pct = total > 0 ? (100 * secs) / total : 0;
            return (
              <div key={catId} className="row-hover px-2 py-1.5">
                <div className="flex items-center justify-between text-[13px]">
                  <div className="flex items-center gap-2 font-semibold">
                    <span className="h-2.5 w-2.5 rounded-[4px]" style={{ background: color }} />
                    {cat.name}
                  </div>
                  <span className="font-mono-num text-xs text-[var(--mist)]">
                    {fmtDur(secs)} · {pct.toFixed(0)}%
                  </span>
                </div>
                <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-[var(--track)]">
                  <motion.div
                    className="h-full rounded-full"
                    style={{ background: color }}
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.max(1.5, pct)}%` }}
                    transition={{ type: "spring", stiffness: 80, damping: 20 }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </motion.div>
  );
}
