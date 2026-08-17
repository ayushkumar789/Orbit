import { motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { AppIcon } from "../components/AppIcon";
import { Card, CardLabel, gridStagger } from "../components/Card";
import { ConfirmAction } from "../components/ConfirmAction";
import { DateNav } from "../components/DateNav";
import { DayRing } from "../components/DayRing";
import { api } from "../lib/api";
import { addDays, fmtClock, fmtDur, localISO, themedColor, todayISO } from "../lib/format";
import { useOrbit } from "../lib/store";
import type { TimelineSession, TodayData } from "../lib/types";

/** Every session of one day, oldest first — the drill-down behind the ring. */
export function DayDetail({
  date,
  onChangeDate,
  onOpenApp,
}: {
  date: string;
  onChangeDate: (d: string) => void;
  onOpenApp: (appId: number) => void;
}) {
  const { apps, catById, categories, theme, dataVersion, invalidate } = useOrbit();
  const [day, setDay] = useState<TodayData | null>(null);
  const [sessions, setSessions] = useState<TimelineSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Set<number>>(new Set());

  const toggle = (id: number) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const isToday = date === todayISO();
  const focusColor = categories.find((c) => c.name === "Focus")?.color ?? "#A78BFA";

  useEffect(() => {
    let stale = false;
    const load = async () => {
      const [d, s] = await Promise.all([
        api.getDay(date),
        api.getTimeline({ day: date, limit: 1000 }),
      ]);
      if (stale) return;
      setDay(d);
      setSessions(s);
      setLoading(false);
    };
    setLoading(true);
    setSelected(new Set());
    load();
    // Only the current day keeps moving; history is settled.
    const t = isToday ? setInterval(load, 15_000) : undefined;
    return () => {
      stale = true;
      if (t) clearInterval(t);
    };
  }, [date, isToday, dataVersion]);

  const ordered = useMemo(
    () => [...sessions].sort((a, b) => a.start - b.start),
    [sessions],
  );

  const d = new Date(`${date}T00:00:00`);
  const colorFor = (s: TimelineSession) =>
    s.is_focus
      ? focusColor
      : (catById.get(apps.get(s.app_id)?.category_id ?? -1)?.color ?? "#94A3B8");

  const longest = Math.max(1, ...ordered.map((s) => s.end - s.start));

  return (
    <div>
      <DateNav
        title={d.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}
        subtitle={isToday ? "today" : d.getFullYear() !== new Date().getFullYear() ? String(d.getFullYear()) : undefined}
        onPrev={() => onChangeDate(localISO(addDays(d, -1)))}
        onNext={() => onChangeDate(localISO(addDays(d, 1)))}
        nextDisabled={isToday}
        pickerType="date"
        pickerValue={date}
        pickerMax={todayISO()}
        onPick={onChangeDate}
        resetLabel="Today"
        onReset={() => onChangeDate(todayISO())}
        resetDisabled={isToday}
      />

      <motion.div
        key={date}
        variants={gridStagger}
        initial="hidden"
        animate="show"
        className="grid grid-cols-12 gap-4 pb-8"
      >
        <Card className="col-span-5 flex items-center justify-center p-5">
          <DayRing
            sessions={day?.sessions ?? []}
            apps={apps}
            catById={catById}
            focusCatColor={focusColor}
            theme={theme}
            size={300}
            showNow={isToday}
          >
            <div className="font-mono-num text-[28px] font-bold leading-none tracking-tight">
              {fmtDur(day?.total_secs ?? 0)}
            </div>
            <div className="mt-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--mist)]">
              {isToday ? "tracked today" : "tracked"}
            </div>
          </DayRing>
        </Card>

        <div className="col-span-7 grid grid-cols-2 gap-4">
          <Mini label="Sessions" value={String(ordered.length)} accent="var(--teal)" sub="recorded stretches" />
          <Mini
            label="Apps used"
            value={String(day?.apps_used ?? 0)}
            accent="#7DD3FC"
            sub="distinct apps"
          />
          <Mini
            label="Focus"
            value={fmtDur(day?.focus_secs ?? 0)}
            accent="var(--violet)"
            sub={
              day && day.longest_focus_stretch > 0
                ? `longest ${fmtDur(day.longest_focus_stretch)}`
                : "no focus session"
            }
          />
          <Mini
            label="Day started"
            value={day?.first_activity ? fmtClock(day.first_activity) : "—"}
            accent="var(--amber)"
            sub={`${day?.context_switches ?? 0} app switches`}
          />
        </div>

        <Card className="col-span-12 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardLabel>Every session</CardLabel>
            {selected.size > 0 ? (
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono-num text-[12px] font-bold">
                  {selected.size} selected ·{" "}
                  {fmtDur(
                    ordered
                      .filter((s) => selected.has(s.id))
                      .reduce((a, s) => a + (s.end - s.start), 0),
                  )}
                </span>
                <button
                  onClick={() => setSelected(new Set())}
                  className="btn rounded-lg border border-[var(--line)] px-2.5 py-1 text-[11px] font-bold text-[var(--mist)] hover:text-[var(--text)]"
                >
                  Clear
                </button>
                <ConfirmAction
                  label="Delete permanently"
                  question={`Permanently delete ${selected.size} session${selected.size === 1 ? "" : "s"}? Totals will drop and this cannot be undone.`}
                  onConfirm={async () => {
                    await api.deleteSessions([...selected]);
                    setSelected(new Set());
                    await invalidate();
                  }}
                />
              </div>
            ) : (
              <span className="text-[11px] text-[var(--mist)]">
                {loading
                  ? "loading…"
                  : `${ordered.length} session${ordered.length === 1 ? "" : "s"}, oldest first`}
              </span>
            )}
          </div>

          {!loading && ordered.length === 0 && (
            <div className="mt-3 rounded-xl border border-dashed border-[var(--line)] px-4 py-8 text-center text-xs text-[var(--mist)]">
              Nothing was tracked on this day.
            </div>
          )}

          <div className="mt-2 flex flex-col">
            {ordered.map((s, i) => {
              const app = apps.get(s.app_id);
              const color = themedColor(colorFor(s), theme);
              const cat = catById.get(app?.category_id ?? -1);
              const dur = s.end - s.start;
              const prev = ordered[i - 1];
              // A gap wide enough to be a break in the day, not a task switch.
              const gap = prev ? s.start - prev.end : 0;
              return (
                <div key={`${s.id}-${s.start}`}>
                  {gap >= 900 && (
                    <div className="flex items-center gap-3 px-2 py-1.5">
                      <span className="h-px flex-1 bg-[var(--line)]" />
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--mist)] opacity-70">
                        {fmtDur(gap)} away
                      </span>
                      <span className="h-px flex-1 bg-[var(--line)]" />
                    </div>
                  )}
                  <div className="row-hover flex w-full items-center gap-3 px-2 py-2 text-left">
                    <input
                      type="checkbox"
                      checked={selected.has(s.id)}
                      disabled={s.id < 0}
                      onChange={() => toggle(s.id)}
                      title={s.id >= 0 ? "Select for deletion" : "In progress — not saved yet"}
                      className="h-3.5 w-3.5 shrink-0 accent-[var(--danger)] disabled:opacity-25"
                    />
                    <span
                      className="h-8 w-1 shrink-0 rounded-full"
                      style={{ background: color }}
                      title={s.is_focus ? "Focus" : (cat?.name ?? "Uncategorized")}
                    />
                    <AppIcon icon={app?.icon ?? null} name={app?.name ?? "?"} size={24} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => onOpenApp(s.app_id)}
                          className="btn truncate text-left text-[13px] font-semibold"
                        >
                          {app?.name ?? "Unknown app"}
                        </button>
                        {s.is_focus && (
                          <span className="shrink-0 rounded-full bg-[color-mix(in_oklab,var(--violet)_20%,transparent)] px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-[var(--violet)]">
                            focus
                          </span>
                        )}
                        {s.live && (
                          <span className="inline-block h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-[var(--teal)]" />
                        )}
                      </div>
                      {s.title && (
                        <div className="truncate text-[11px] text-[var(--mist)]">{s.title}</div>
                      )}
                    </div>
                    <div className="hidden w-[120px] shrink-0 lg:block">
                      <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--track)]">
                        <div
                          className="h-full rounded-full"
                          style={{ background: color, width: `${Math.max(3, (100 * dur) / longest)}%` }}
                        />
                      </div>
                    </div>
                    <span className="font-mono-num w-[178px] shrink-0 whitespace-nowrap text-right text-[11px] text-[var(--mist)]">
                      {fmtClock(s.start)} – {fmtClock(s.end)}
                    </span>
                    <span className="font-mono-num w-[62px] shrink-0 text-right text-[12px] font-semibold">
                      {fmtDur(dur)}
                    </span>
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

function Mini({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: string;
  sub: string;
  accent: string;
}) {
  return (
    <Card className="p-5">
      <CardLabel>{label}</CardLabel>
      <div className="mt-2 font-mono-num text-[26px] font-bold" style={{ color: accent }}>
        {value}
      </div>
      <div className="mt-1 text-xs text-[var(--mist)]">{sub}</div>
    </Card>
  );
}
