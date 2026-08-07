import { motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { AppIcon } from "../components/AppIcon";
import { BiteCard } from "../components/BiteCard";
import { Card, CardLabel, gridStagger } from "../components/Card";
import { CountUp } from "../components/CountUp";
import { DayRing } from "../components/DayRing";
import { api } from "../lib/api";
import { fmtClock, fmtDur, themedColor } from "../lib/format";
import { useOrbit } from "../lib/store";

const WEIGHTS: Record<string, number> = {
  Productivity: 1,
  Focus: 1,
  Communication: 0.6,
  Browsing: 0.4,
  "System & Other": 0.2,
  Social: 0.15,
  Entertainment: 0.1,
  Gaming: 0,
};

export function Today({ onOpenApp }: { onOpenApp: (appId: number) => void }) {
  const { snapshot, today, apps, catById, categories, streaks, theme, paused } = useOrbit();
  const [now, setNow] = useState(() => Date.now() / 1000);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(t);
  }, []);

  const focusCat = categories.find((c) => c.name === "Focus");
  const focusColor = focusCat?.color ?? "#A78BFA";

  const stats = useMemo(() => {
    if (!today) return null;
    let weighted = 0;
    for (const [catId, secs] of today.cat_totals) {
      const cat = catById.get(catId);
      const w = cat ? (WEIGHTS[cat.name] ?? 0.5) : 0.2;
      weighted += w * secs;
    }
    const score = today.total_secs > 0 ? Math.round((100 * weighted) / today.total_secs) : 0;

    const hourBuckets = new Array<number>(24).fill(0);
    for (const s of today.sessions) {
      for (let h = 0; h < 24; h++) {
        const hs = new Date();
        hs.setHours(h, 0, 0, 0);
        const h0 = hs.getTime() / 1000;
        const overlap = Math.min(s.end, h0 + 3600) - Math.max(s.start, h0);
        if (overlap > 0) hourBuckets[h] += overlap;
      }
    }
    let busiest = -1;
    let busiestSecs = 0;
    hourBuckets.forEach((v, h) => {
      if (v > busiestSecs) {
        busiestSecs = v;
        busiest = h;
      }
    });

    const wall = today.first_activity ? Math.max(1, now - today.first_activity) : 0;
    const activePct = wall > 0 ? Math.min(100, Math.round((100 * today.total_secs) / wall)) : 0;

    return { score, busiest, busiestSecs, activePct };
  }, [today, catById, now]);

  const topCat = useMemo(() => {
    if (!today || today.cat_totals.length === 0) return null;
    const [catId, secs] = today.cat_totals[0];
    return { cat: catById.get(catId), secs };
  }, [today, catById]);

  const sessionElapsed =
    snapshot.state === "active" && snapshot.session_start ? now - snapshot.session_start : 0;

  const focusElapsed = snapshot.focus_started ? now - snapshot.focus_started : 0;
  const focusTotal = (today?.focus_secs ?? 0);

  const maxAppSecs = today?.app_totals[0]?.[1] ?? 1;
  const catTotal = today?.total_secs || 1;

  return (
    <motion.div
      variants={gridStagger}
      initial="hidden"
      animate="show"
      className="grid grid-cols-12 gap-4 pb-8"
    >
      {/* ── Row 1: ring + interlocked tiles ──
          Fixed geometry: the ring (size 392, outer edge ≈178) is pinned 24px
          from its card's right edge, so its center sits 220px in. The tile
          stack overlaps 96px into the ring card; with the 16px grid gap the
          tiles' left edge is 140px from the ring center. The bite arcs use
          radius 204 — a circle concentric with the ring — crossing the tile
          edges at x=64 / y=140. */}
      <Card className="col-span-7 relative h-[440px] overflow-hidden py-5 pl-6">
        <div className="flex h-full flex-col justify-between py-2">
          <div>
            <CardLabel>Shape of the day</CardLabel>
            <div className="mt-1 text-[13px] text-[var(--mist)]">
              {new Date().toLocaleDateString([], {
                weekday: "long",
                month: "long",
                day: "numeric",
              })}
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            {(today?.cat_totals ?? []).slice(0, 4).map(([catId]) => {
              const cat = catById.get(catId);
              if (!cat) return null;
              return (
                <div key={catId} className="flex items-center gap-2 text-[11px] font-medium text-[var(--mist)]">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{
                      background: themedColor(cat.color, theme),
                      boxShadow: theme === "dark" ? `0 0 6px ${cat.color}66` : "none",
                    }}
                  />
                  {cat.name}
                </div>
              );
            })}
          </div>
        </div>
        <div className="absolute right-6 top-1/2 -translate-y-1/2">
          <DayRing
            sessions={today?.sessions ?? []}
            apps={apps}
            catById={catById}
            focusCatColor={focusColor}
            theme={theme}
            size={392}
          >
            <div className="font-mono-num text-[34px] font-bold leading-none tracking-tight">
              <CountUp value={snapshot.today_total_secs} render={(v) => fmtDur(v)} />
            </div>
            <div className="mt-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--mist)]">
              tracked today
            </div>
          </DayRing>
        </div>
      </Card>

      <div className="relative z-10 col-span-5 -ml-24 flex h-[440px] flex-col gap-4">
        <BiteCard corner="bl" arcRadius={204} cutX={64} cutY={140} className="min-h-0 flex-1">
          <div className="flex h-full flex-col p-5 pl-7">
            <CardLabel>Right now</CardLabel>
            {paused || snapshot.state === "paused" ? (
              <div className="mt-3 flex items-center gap-3">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--line)] text-[var(--mist)]">
                  <PauseGlyph />
                </span>
                <div>
                  <div className="text-[15px] font-bold">Tracking paused</div>
                  <div className="text-xs text-[var(--mist)]">resume from the titlebar or tray</div>
                </div>
              </div>
            ) : snapshot.state === "idle" ? (
              <div className="mt-3 flex items-center gap-3">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-[color-mix(in_oklab,var(--amber)_16%,transparent)] text-[var(--amber)]">
                  <MoonGlyph />
                </span>
                <div>
                  <div className="text-[15px] font-bold">Away from keyboard</div>
                  <div className="text-xs text-[var(--mist)]">idle time isn't counted</div>
                </div>
              </div>
            ) : snapshot.app_name ? (
              <div className="mt-3 flex items-start gap-3">
                <AppIcon icon={snapshot.app_icon} name={snapshot.app_name} size={36} />
                <div className="min-w-0">
                  <div className="truncate text-[15px] font-bold">{snapshot.app_name}</div>
                  <div className="max-w-[220px] truncate text-xs text-[var(--mist)]">
                    {snapshot.window_title || "—"}
                  </div>
                  <div className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-[var(--teal)]">
                    <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--teal)]" />
                    <span className="font-mono-num">
                      <CountUp value={sessionElapsed} render={(v) => fmtDur(v)} />
                    </span>
                    <span className="font-medium text-[var(--mist)]">this session</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-3 text-sm text-[var(--mist)]">Warming up…</div>
            )}
          </div>
        </BiteCard>

        <BiteCard corner="tl" arcRadius={204} cutX={64} cutY={140} className="min-h-0 flex-1">
          <div className="flex h-full flex-col justify-between p-5 pl-24">
            <CardLabel>Top category</CardLabel>
            {topCat?.cat ? (
              <div className="mt-2">
                <div className="flex items-center gap-2.5">
                  <span
                    className="h-3.5 w-3.5 rounded-full"
                    style={{
                      background: themedColor(topCat.cat.color, theme),
                      boxShadow: theme === "dark" ? `0 0 10px ${topCat.cat.color}88` : "none",
                    }}
                  />
                  <span className="text-[17px] font-bold">{topCat.cat.name}</span>
                </div>
                <div className="mt-1 font-mono-num text-[26px] font-bold" style={{ color: themedColor(topCat.cat.color, theme) }}>
                  <CountUp value={topCat.secs} render={(v) => fmtDur(v)} />
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--track)]">
                  <motion.div
                    className="h-full rounded-full"
                    style={{ background: themedColor(topCat.cat.color, theme) }}
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.round((100 * topCat.secs) / catTotal)}%` }}
                    transition={{ type: "spring", stiffness: 90, damping: 20 }}
                  />
                </div>
              </div>
            ) : (
              <div className="mt-2 text-sm text-[var(--mist)]">Nothing tracked yet today</div>
            )}
          </div>
        </BiteCard>
      </div>

      {/* ── Row 2: stat tiles ── */}
      <StatTile
        className="col-span-3"
        label="Productivity"
        accent="var(--teal)"
        value={
          <CountUp value={stats?.score ?? 0} render={(v) => `${Math.round(v)}`} />
        }
        suffix="%"
        sub="weighted by category"
        progress={stats?.score ?? 0}
      />
      <Card className="col-span-3 p-5">
        <div className="flex items-start justify-between">
          <CardLabel>Focus</CardLabel>
          <FocusButton />
        </div>
        <div className="mt-2 font-mono-num text-[28px] font-bold text-[var(--violet)]">
          <CountUp value={focusTotal} render={(v) => fmtDur(v)} />
        </div>
        <div className="mt-1 text-xs text-[var(--mist)]">
          {snapshot.focus_started ? (
            <>
              in session{" "}
              <span className="font-mono-num font-semibold text-[var(--violet)]">
                {fmtDur(focusElapsed)}
              </span>
            </>
          ) : today && today.longest_focus_stretch > 0 ? (
            <>
              longest stretch{" "}
              <span className="font-mono-num font-semibold">{fmtDur(today.longest_focus_stretch)}</span>
            </>
          ) : (
            "no focus session yet"
          )}
        </div>
      </Card>
      <StatTile
        className="col-span-3"
        label="Busiest time"
        accent="var(--amber)"
        value={
          stats && stats.busiest >= 0 ? (
            <span>
              {String(stats.busiest).padStart(2, "0")}
              <span className="text-[var(--mist)]">–</span>
              {String((stats.busiest + 1) % 24).padStart(2, "0")}
            </span>
          ) : (
            <span className="text-[var(--mist)]">—</span>
          )
        }
        sub={stats && stats.busiest >= 0 ? `${fmtDur(stats.busiestSecs)} active` : "not enough data"}
      />
      <StatTile
        className="col-span-3"
        label="Context switches"
        accent="#7DD3FC"
        value={<CountUp value={today?.context_switches ?? 0} />}
        sub="app-to-app hops today"
      />

      {/* ── Row 3 ── */}
      <Card className="col-span-4 p-5">
        <CardLabel>Categories</CardLabel>
        <div className="mt-3 flex flex-col gap-2.5">
          {(today?.cat_totals ?? []).length === 0 && (
            <EmptyHint>Category time appears as you use apps.</EmptyHint>
          )}
          {(today?.cat_totals ?? []).map(([catId, secs]) => {
            const cat = catById.get(catId);
            if (!cat) return null;
            const color = themedColor(cat.color, theme);
            return (
              <div key={catId} className="row-hover px-2 py-1.5">
                <div className="flex items-center justify-between text-[13px]">
                  <div className="flex items-center gap-2 font-semibold">
                    <span className="h-2.5 w-2.5 rounded-[4px]" style={{ background: color }} />
                    {cat.name}
                  </div>
                  <span className="font-mono-num text-xs text-[var(--mist)]">{fmtDur(secs)}</span>
                </div>
                <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-[var(--track)]">
                  <motion.div
                    className="h-full rounded-full"
                    style={{ background: color }}
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.max(2, Math.round((100 * secs) / catTotal))}%` }}
                    transition={{ type: "spring", stiffness: 80, damping: 20 }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <Card className="col-span-5 p-5">
        <div className="flex items-center justify-between">
          <CardLabel>Top apps</CardLabel>
          <span className="text-[11px] text-[var(--mist)]">click for details</span>
        </div>
        <div className="mt-3 flex flex-col gap-1">
          {(today?.app_totals ?? []).length === 0 && (
            <EmptyHint>Apps show up here as Orbit tracks them.</EmptyHint>
          )}
          {(today?.app_totals ?? []).slice(0, 7).map(([appId, secs]) => {
            const app = apps.get(appId);
            if (!app) return null;
            const cat = catById.get(app.category_id);
            const color = themedColor(cat?.color ?? "#94A3B8", theme);
            return (
              <button
                key={appId}
                onClick={() => onOpenApp(appId)}
                className="row-hover flex items-center gap-3 px-2 py-2 text-left"
              >
                <AppIcon icon={app.icon} name={app.name} size={26} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[13px] font-semibold">{app.name}</span>
                    <span className="font-mono-num shrink-0 text-xs text-[var(--mist)]">
                      {fmtDur(secs)}
                    </span>
                  </div>
                  <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-[var(--track)]">
                    <motion.div
                      className="h-full rounded-full"
                      style={{ background: color }}
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.max(2, Math.round((100 * secs) / maxAppSecs))}%` }}
                      transition={{ type: "spring", stiffness: 80, damping: 20 }}
                    />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </Card>

      <div className="col-span-3 flex flex-col gap-4">
        <MiniStat
          label="Day started"
          value={
            today?.first_activity ? (
              <span className="font-mono-num">{fmtClock(today.first_activity)}</span>
            ) : (
              "—"
            )
          }
          sub="first tracked activity"
        />
        <MiniStat
          label="Active vs idle"
          value={
            <span className="font-mono-num">
              <CountUp value={stats?.activePct ?? 0} render={(v) => `${Math.round(v)}%`} />
            </span>
          }
          sub="of time since day start"
        />
        <MiniStat
          label="Apps used"
          value={<CountUp value={today?.apps_used ?? 0} className="font-mono-num" />}
          sub="distinct apps today"
        />
        <MiniStat
          label="Streaks"
          value={
            streaks && (streaks.focus_days > 0 || streaks.under_target_days > 0) ? (
              <span className="font-mono-num">
                {streaks.target_minutes != null
                  ? `${streaks.under_target_days}d`
                  : `${streaks.focus_days}d`}
              </span>
            ) : (
              "—"
            )
          }
          sub={
            streaks?.target_minutes != null
              ? `under target · focus ${streaks.focus_days}d`
              : streaks && streaks.focus_days > 0
                ? "daily focus sessions"
                : "set a goal in Settings"
          }
        />
      </div>
    </motion.div>
  );
}

function StatTile({
  className = "",
  label,
  value,
  suffix,
  sub,
  accent,
  progress,
}: {
  className?: string;
  label: string;
  value: React.ReactNode;
  suffix?: string;
  sub: string;
  accent: string;
  progress?: number;
}) {
  return (
    <Card className={`p-5 ${className}`}>
      <CardLabel>{label}</CardLabel>
      <div className="mt-2 font-mono-num text-[28px] font-bold" style={{ color: accent }}>
        {value}
        {suffix && <span className="text-[18px]">{suffix}</span>}
      </div>
      {progress != null ? (
        <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[var(--track)]">
          <motion.div
            className="h-full rounded-full"
            style={{ background: `linear-gradient(90deg, ${accent}, color-mix(in oklab, ${accent} 55%, white))` }}
            initial={{ width: 0 }}
            animate={{ width: `${Math.min(100, progress)}%` }}
            transition={{ type: "spring", stiffness: 80, damping: 20 }}
          />
        </div>
      ) : null}
      <div className="mt-1.5 text-xs text-[var(--mist)]">{sub}</div>
    </Card>
  );
}

function MiniStat({
  label,
  value,
  sub,
}: {
  label: string;
  value: React.ReactNode;
  sub: string;
}) {
  return (
    <Card className="flex-1 px-5 py-4">
      <CardLabel>{label}</CardLabel>
      <div className="mt-1 text-[19px] font-bold">{value}</div>
      <div className="text-[11px] text-[var(--mist)]">{sub}</div>
    </Card>
  );
}

function EmptyHint({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-[var(--line)] px-4 py-5 text-center text-xs text-[var(--mist)]">
      {children}
    </div>
  );
}

function FocusButton() {
  const { snapshot, refreshAll } = useOrbit();
  const active = snapshot.focus_started != null;
  return (
    <button
      onClick={async () => {
        if (active) await api.stopFocus();
        else await api.startFocus();
        refreshAll();
      }}
      className="btn rounded-full px-3 py-1 text-[11px] font-bold"
      style={{
        background: active
          ? "color-mix(in oklab, var(--violet) 22%, transparent)"
          : "var(--violet)",
        color: active ? "var(--violet)" : "#0b0f19",
        border: active ? "1px solid color-mix(in oklab, var(--violet) 45%, transparent)" : "1px solid transparent",
      }}
    >
      {active ? "End focus" : "Start focus"}
    </button>
  );
}

function PauseGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14">
      <path d="M4 2.5v9M10 2.5v9" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

function MoonGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
      <path
        d="M12 8.6A5.4 5.4 0 0 1 5.4 2 5.5 5.5 0 1 0 12 8.6Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}
