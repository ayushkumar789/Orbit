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
  const { catById, theme, dataVersion } = useOrbit();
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
  }, [first, daysInMonth, isCurrentMonth, dataVersion]);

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

  const trackedDays = days.filter((d) => d.total_secs > 0);
  const busiest = trackedDays.reduce<DaySummary | null>(
    (best, d) => (!best || d.total_secs > best.total_secs ? d : best),
    null,
  );
  const quietest = trackedDays.reduce<DaySummary | null>(
    (least, d) => (!least || d.total_secs < least.total_secs ? d : least),
    null,
  );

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
      <div className="col-span-5 flex flex-col gap-4">
      <Card className="p-5">
        <CardLabel>{first.toLocaleDateString([], { month: "long", year: "numeric" })}</CardLabel>
        <div className="mt-2 font-mono-num text-[32px] font-bold text-[var(--amber)]">
          <CountUp value={total} render={(v) => fmtDur(v)} />
        </div>
        <div className="mt-1 text-xs text-[var(--mist)]">
          avg <span className="font-mono-num font-semibold">{fmtDur(avg)}</span> across {tracked} tracked day{tracked === 1 ? "" : "s"}
        </div>
        {/* space reclaimed from the smaller calendar goes here rather than
            being left blank */}
        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-[var(--line)] px-3.5 py-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--mist)]">
              Busiest day
            </div>
            {busiest ? (
              <button
                onClick={() => onOpenDay(busiest.date)}
                className="btn mt-0.5 block text-left"
              >
                <div className="font-mono-num text-[17px] font-bold">
                  {fmtDur(busiest.total_secs)}
                </div>
                <div className="text-[11px] text-[var(--mist)]">
                  {new Date(`${busiest.date}T00:00:00`).toLocaleDateString([], {
                    weekday: "short",
                    day: "numeric",
                  })}{" "}
                  →
                </div>
              </button>
            ) : (
              <div className="mt-0.5 text-[13px] text-[var(--mist)]">—</div>
            )}
          </div>
          <div className="rounded-xl border border-[var(--line)] px-3.5 py-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--mist)]">
              Quietest tracked
            </div>
            {quietest ? (
              <button
                onClick={() => onOpenDay(quietest.date)}
                className="btn mt-0.5 block text-left"
              >
                <div className="font-mono-num text-[17px] font-bold">
                  {fmtDur(quietest.total_secs)}
                </div>
                <div className="text-[11px] text-[var(--mist)]">
                  {new Date(`${quietest.date}T00:00:00`).toLocaleDateString([], {
                    weekday: "short",
                    day: "numeric",
                  })}{" "}
                  →
                </div>
              </button>
            ) : (
              <div className="mt-0.5 text-[13px] text-[var(--mist)]">—</div>
            )}
          </div>
        </div>
      </Card>
      <Card className="p-5">
        <CardLabel>Focus this month</CardLabel>
        <div className="mt-2 font-mono-num text-[28px] font-bold text-[var(--violet)]">
          <CountUp value={days.reduce((a, d) => a + d.focus_secs, 0)} render={(v) => fmtDur(v)} />
        </div>
        <div className="mt-1 text-xs text-[var(--mist)]">
          {days.filter((d) => d.focus_secs > 0).length} day
          {days.filter((d) => d.focus_secs > 0).length === 1 ? "" : "s"} with focus sessions
        </div>
      </Card>
      <Card className="flex-1 p-5">
        <CardLabel>Categories this month</CardLabel>
        <div className="mt-3 grid grid-cols-1 gap-y-2.5">
          {catMonth.length === 0 && (
            <div className="rounded-xl border border-dashed border-[var(--line)] px-4 py-5 text-center text-xs text-[var(--mist)]">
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
      </div>
      <div className="col-span-7 flex flex-col gap-4">
      <Card className="p-5">
        <CardLabel>Calendar</CardLabel>
        {/* Cells stay square but the grid is capped, so a wide monitor gets a
            readable calendar instead of one that pushes the page below the
            fold. It still shrinks normally on a narrow window. */}
        <div className="mt-3 grid grid-cols-7 gap-1.5" style={{ maxWidth: 460 }}>
          {WEEKDAYS_MO.map((d) => (
            <div
              key={d}
              className="pb-1 text-center text-[11px] font-bold uppercase tracking-wider text-[var(--mist)]"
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
                  <span className="text-[12px] font-semibold text-[var(--mist)]">{dayNum}</span>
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
                  <span className="text-[12px] font-semibold text-[var(--mist)] opacity-70">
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
                  className="text-[13px] font-bold"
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
        <div className="mt-3 flex items-center justify-end gap-2 text-[10px] text-[var(--mist)]" style={{ maxWidth: 460 }}>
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
      <Card className="flex-1 p-5">
        <CardLabel>Trend</CardLabel>
        <div className="mt-2">
          <TrendChart data={chartData} accent="var(--amber)" height={210} id="month" />
        </div>
      </Card>
      </div>
      </motion.div>
    </div>
  );
}
