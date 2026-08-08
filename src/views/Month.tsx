import { motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { Card, CardLabel, gridStagger } from "../components/Card";
import { CountUp } from "../components/CountUp";
import { DateNav } from "../components/DateNav";
import { TrendChart } from "../components/TrendChart";
import { api } from "../lib/api";
import { fmtDur, localISO, themedColor, WEEKDAYS_MO } from "../lib/format";
import { useOrbit } from "../lib/store";
import type { DaySummary } from "../lib/types";

/** First of the month containing d. */
function monthStart(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

export function Month({ onOpenDay }: { onOpenDay: (date: string) => void }) {
  const { catById, theme } = useOrbit();
  const [days, setDays] = useState<DaySummary[]>([]);
  const [first, setFirst] = useState(() => monthStart(new Date()));

  const thisMonth = monthStart(new Date());
  const isCurrentMonth = first.getTime() === thisMonth.getTime();
  const daysInMonth = useMemo(
    () => new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate(),
    [first],
  );

  useEffect(() => {
    const load = () => api.getDays(localISO(first), daysInMonth).then(setDays);
    load();
    // Past months are settled; only the live one needs re-polling.
    if (!isCurrentMonth) return;
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [first, daysInMonth, isCurrentMonth]);

  const total = days.reduce((a, d) => a + d.total_secs, 0);
  const tracked = days.filter((d) => d.total_secs > 0).length;
  const avg = tracked > 0 ? total / tracked : 0;
  const max = Math.max(1, ...days.map((d) => d.total_secs));

  const todayISO = localISO(new Date());

  // Calendar cells: leading blanks so day 1 lands on its weekday column (Mo first).
  const leading = (first.getDay() + 6) % 7;
  const cells: (DaySummary | null)[] = [
    ...Array.from({ length: leading }, () => null),
    ...days,
  ];

  const chartData = days
    .filter((d) => d.date <= todayISO)
    .map((d) => ({
      label: String(Number(d.date.slice(8))),
      secs: d.total_secs,
      full: new Date(`${d.date}T00:00:00`).toLocaleDateString([], {
        weekday: "short",
        month: "short",
        day: "numeric",
      }),
    }));

  const catMonth = useMemo(() => {
    const m = new Map<number, number>();
    for (const d of days) {
      for (const [catId, secs] of d.cat_totals) m.set(catId, (m.get(catId) ?? 0) + secs);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [days]);

  const shiftMonth = (n: number) =>
    setFirst((f) => new Date(f.getFullYear(), f.getMonth() + n, 1));

  return (
    <div>
      <DateNav
        title={first.toLocaleDateString([], { month: "long", year: "numeric" })}
        subtitle={isCurrentMonth ? "this month" : undefined}
        onPrev={() => shiftMonth(-1)}
        onNext={() => shiftMonth(1)}
        nextDisabled={isCurrentMonth}
        pickerType="month"
        pickerValue={localISO(first).slice(0, 7)}
        pickerMax={localISO(thisMonth).slice(0, 7)}
        onPick={(v) => {
          const [y, m] = v.split("-").map(Number);
          if (y && m) setFirst(new Date(y, m - 1, 1));
        }}
        resetLabel="This month"
        onReset={() => setFirst(thisMonth)}
        resetDisabled={isCurrentMonth}
      />

      <motion.div
        key={localISO(first).slice(0, 7)}
        variants={gridStagger}
        initial="hidden"
        animate="show"
        className="grid grid-cols-12 gap-4 pb-8"
      >
      <Card className="col-span-4 p-5">
        <CardLabel>{first.toLocaleDateString([], { month: "long", year: "numeric" })}</CardLabel>
        <div className="mt-2 font-mono-num text-[32px] font-bold text-[var(--amber)]">
          <CountUp value={total} render={(v) => fmtDur(v)} />
        </div>
        <div className="mt-1 text-xs text-[var(--mist)]">
          avg <span className="font-mono-num font-semibold">{fmtDur(avg)}</span> across {tracked} tracked day{tracked === 1 ? "" : "s"}
        </div>
      </Card>

      <Card className="col-span-8 row-span-2 p-5">
        <CardLabel>Calendar</CardLabel>
        <div className="mt-3 grid grid-cols-7 gap-1.5">
          {WEEKDAYS_MO.map((d) => (
            <div
              key={d}
              className="pb-1 text-center text-[10px] font-bold uppercase tracking-wider text-[var(--mist)]"
            >
              {d}
            </div>
          ))}
          {cells.map((d, i) => {
            if (!d)
              return <div key={`b-${i}`} className="aspect-square rounded-lg opacity-0" />;
            const isToday = d.date === todayISO;
            const isFuture = d.date > todayISO;
            const intensity = d.total_secs / max;
            const dayNum = Number(d.date.slice(8));
            if (isFuture) {
              return (
                <div
                  key={d.date}
                  className="grid aspect-square place-items-center rounded-lg border border-dashed border-[var(--line)] opacity-45"
                >
                  <span className="text-[11px] font-medium text-[var(--mist)]">{dayNum}</span>
                </div>
              );
            }
            if (d.total_secs === 0) {
              return (
                <button
                  key={d.date}
                  onClick={() => onOpenDay(d.date)}
                  title={`${d.date} — no activity`}
                  className="hatch row-hover grid aspect-square place-items-center rounded-lg border border-[var(--line-soft)]"
                >
                  <span className="text-[11px] font-medium text-[var(--mist)] opacity-70">
                    {dayNum}
                  </span>
                </button>
              );
            }
            return (
              <motion.button
                key={d.date}
                onClick={() => onOpenDay(d.date)}
                title={`${d.date} — ${fmtDur(d.total_secs)} · open the day`}
                initial={{ opacity: 0, scale: 0.85 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: Math.min(i * 0.012, 0.4) }}
                className="row-hover relative grid aspect-square cursor-pointer place-items-center overflow-hidden rounded-lg border"
                style={{
                  background: `color-mix(in oklab, var(--teal) ${Math.round(8 + intensity * 58)}%, var(--panel))`,
                  borderColor: isToday
                    ? "var(--teal)"
                    : `color-mix(in oklab, var(--teal) ${Math.round(intensity * 40)}%, var(--line))`,
                  boxShadow:
                    isToday && theme === "dark" ? "0 0 12px var(--glow-teal)" : undefined,
                }}
              >
                <span
                  className="text-[11px] font-bold"
                  style={{
                    color:
                      intensity > 0.55 && theme === "dark"
                        ? "#06251f"
                        : intensity > 0.55
                          ? "#06342c"
                          : "var(--text)",
                  }}
                >
                  {dayNum}
                </span>
              </motion.button>
            );
          })}
        </div>
        <div className="mt-3 flex items-center justify-end gap-2 text-[10px] text-[var(--mist)]">
          less
          {[0.12, 0.3, 0.5, 0.72].map((v) => (
            <span
              key={v}
              className="h-2.5 w-2.5 rounded-[4px]"
              style={{ background: `color-mix(in oklab, var(--teal) ${Math.round(v * 100)}%, var(--panel))` }}
            />
          ))}
          more
        </div>
      </Card>

      <Card className="col-span-4 p-5">
        <CardLabel>Focus this month</CardLabel>
        <div className="mt-2 font-mono-num text-[28px] font-bold text-[var(--violet)]">
          <CountUp value={days.reduce((a, d) => a + d.focus_secs, 0)} render={(v) => fmtDur(v)} />
        </div>
        <div className="mt-1 text-xs text-[var(--mist)]">
          {days.filter((d) => d.focus_secs > 0).length} day
          {days.filter((d) => d.focus_secs > 0).length === 1 ? "" : "s"} with focus sessions
        </div>
      </Card>

      <Card className="col-span-12 p-5">
        <CardLabel>Trend</CardLabel>
        <div className="mt-2">
          <TrendChart data={chartData} accent="var(--amber)" height={210} id="month" />
        </div>
      </Card>

      <Card className="col-span-12 p-5">
        <CardLabel>Categories this month</CardLabel>
        <div className="mt-3 grid grid-cols-2 gap-x-8 gap-y-2.5">
          {catMonth.length === 0 && (
            <div className="col-span-2 rounded-xl border border-dashed border-[var(--line)] px-4 py-5 text-center text-xs text-[var(--mist)]">
              {isCurrentMonth ? "Nothing tracked this month yet." : "Nothing tracked this month."}
            </div>
          )}
          {catMonth.map(([catId, secs]) => {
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
    </div>
  );
}
