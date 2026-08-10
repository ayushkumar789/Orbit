import { motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { AppIcon } from "../components/AppIcon";
import { BiteCard } from "../components/BiteCard";
import { Card, CardLabel, cardEnter, gridStagger } from "../components/Card";
import { Centerpiece } from "../components/Centerpiece";
import { CountUp } from "../components/CountUp";
import { DayRing } from "../components/DayRing";
import { api } from "../lib/api";
import { fmtClock, fmtDur, themedColor, todayISO } from "../lib/format";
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

/* ── Row-1 geometry ──
   The ring floats free on the page background, centered in its row. Each
   column's inner edge sits GAP_X from the ring center, and the four tiles bite
   a concave arc of radius ARC_R — a circle concentric with the ring, clearing
   its 189px hour labels. With 212px tall tiles ((ROW_H - 16) / 2) split by a
   16px gutter centered on the ring, that circle crosses each tile's inner edge
   CUT_Y from the bitten corner and its horizontal edge CUT_X along — so the
   numbers below are one consistent solution, not independent knobs. */
const RING = 392;
const ROW_H = 440;
const GAP_X = 140;
const ARC_R = 204;
const CUT_X = 64;
const CUT_Y = 140;

export function Today({
  onOpenApp,
  onOpenDay,
  animPaused,
  hidden,
}: {
  onOpenApp: (appId: number) => void;
  onOpenDay: (date: string) => void;
  /** True while the window is blurred — freezes the 3D centerpiece. */
  animPaused: boolean;
  /** True while closed to the tray — unmounts it entirely. */
  hidden: boolean;
}) {
  const {
    snapshot,
    today,
    apps,
    catById,
    categories,
    streaks,
    theme,
    paused,
    settings,
    hideSystemApps,
  } = useOrbit();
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

  // Listing-only filter: the ring, category totals and the day total above are
  // all still computed from every tracked session.
  const topApps = useMemo(
    () =>
      (today?.app_totals ?? []).filter(
        ([appId]) => !hideSystemApps || !apps.get(appId)?.is_background,
      ),
    [today, apps, hideSystemApps],
  );
  const hiddenCount = (today?.app_totals ?? []).length - topApps.length;

  const maxAppSecs = topApps[0]?.[1] ?? 1;
  const catTotal = today?.total_secs || 1;

  return (
    <motion.div
      variants={gridStagger}
      initial="hidden"
      animate="show"
      className="grid grid-cols-12 gap-4 pb-8"
    >
      {/* ── Caption: date + the legend the old ring card used to carry ── */}
      <motion.div
        variants={cardEnter}
        className="col-span-12 flex items-end justify-between px-1"
      >
        {/* the center of the ring is now the Earth, so the readout lives here */}
        <div className="flex items-baseline gap-2.5 text-[13px] font-semibold text-[var(--mist)]">
          {new Date().toLocaleDateString([], {
            weekday: "long",
            month: "long",
            day: "numeric",
          })}
          <span className="text-[var(--line)]">·</span>
          <span className="font-mono-num text-[15px] font-bold text-[var(--text)]">
            <CountUp value={snapshot.today_total_secs} render={(v) => fmtDur(v)} />
          </span>
          <span className="text-[11px] font-medium">tracked today</span>
        </div>
        <div className="flex items-center gap-3.5">
          {(today?.cat_totals ?? []).slice(0, 5).map(([catId]) => {
            const cat = catById.get(catId);
            if (!cat) return null;
            return (
              <div
                key={catId}
                className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--mist)]"
              >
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
      </motion.div>

      {/* ── Row 1: the ring floats bare on the page, flanked by four tiles
             whose inner corners are bitten by its own circle. ── */}
      <div className="relative col-span-12" style={{ height: ROW_H }}>
        <div
          className="absolute inset-y-0 left-0 flex flex-col gap-4"
          style={{ right: `calc(50% + ${GAP_X}px)` }}
        >
          <BiteCard corner="br" arcRadius={ARC_R} cutX={CUT_X} cutY={CUT_Y} className="min-h-0 flex-1">
            {/* padding on the bitten side keeps text clear of the arc */}
            <div className="flex h-full flex-col p-5 pr-9">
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
                    <div className="max-w-[240px] truncate text-xs text-[var(--mist)]">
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

          <BiteCard corner="tr" arcRadius={ARC_R} cutX={CUT_X} cutY={CUT_Y} className="min-h-0 flex-1">
            {/* bite is top-right, so this one reads from the bottom up */}
            <div className="flex h-full flex-col justify-end p-5 pt-7">
              <CardLabel>Productivity</CardLabel>
              <div className="mt-1.5 font-mono-num text-[28px] font-bold text-[var(--teal)]">
                <CountUp value={stats?.score ?? 0} render={(v) => `${Math.round(v)}`} />
                <span className="text-[18px]">%</span>
              </div>
              <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[var(--track)]">
                <motion.div
                  className="h-full rounded-full"
                  style={{
                    background:
                      "linear-gradient(90deg, var(--teal), color-mix(in oklab, var(--teal) 55%, white))",
                  }}
                  initial={{ width: 0 }}
                  animate={{ width: `${Math.min(100, stats?.score ?? 0)}%` }}
                  transition={{ type: "spring", stiffness: 80, damping: 20 }}
                />
              </div>
              <div className="mt-1.5 text-xs text-[var(--mist)]">weighted by category</div>
            </div>
          </BiteCard>
        </div>

        <motion.button
          variants={cardEnter}
          onClick={() => onOpenDay(todayISO())}
          whileHover={{ scale: 1.015 }}
          whileTap={{ scale: 0.99 }}
          title="See every session from today"
          className="btn group absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2"
          style={{ width: RING, height: RING }}
        >
          <DayRing
            sessions={today?.sessions ?? []}
            apps={apps}
            catById={catById}
            focusCatColor={focusColor}
            theme={theme}
            size={RING}
          >
            <Centerpiece
              mode={settings["centerpiece_3d"] === "0" ? "orb" : "earth"}
              paused={animPaused}
              hidden={hidden}
              size={244}
            />
          </DayRing>
        </motion.button>

        <div
          className="absolute inset-y-0 right-0 flex flex-col gap-4"
          style={{ left: `calc(50% + ${GAP_X}px)` }}
        >
          <BiteCard corner="bl" arcRadius={ARC_R} cutX={CUT_X} cutY={CUT_Y} className="min-h-0 flex-1">
            <div className="flex h-full flex-col p-5 pl-12">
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
                    <span className="font-mono-num font-semibold">
                      {fmtDur(today.longest_focus_stretch)}
                    </span>
                  </>
                ) : (
                  "no focus session yet"
                )}
              </div>
            </div>
          </BiteCard>

          <BiteCard corner="tl" arcRadius={ARC_R} cutX={CUT_X} cutY={CUT_Y} className="min-h-0 flex-1">
            {/* pl-16 clears the arc at any height (its deepest bite is ~64px),
                so a narrow window wrapping the category name can't clip it */}
            <div className="flex h-full flex-col justify-end p-5 pl-16">
              <CardLabel>Top category</CardLabel>
              {topCat?.cat ? (
                <div className="mt-1.5">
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
                  <div
                    className="mt-1 font-mono-num text-[26px] font-bold"
                    style={{ color: themedColor(topCat.cat.color, theme) }}
                  >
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
      </div>

      {/* ── Row 2: stat tiles ── */}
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
      <StatTile
        className="col-span-3"
        label="Day started"
        accent="var(--violet)"
        value={
          today?.first_activity ? (
            fmtClock(today.first_activity)
          ) : (
            <span className="text-[var(--mist)]">—</span>
          )
        }
        sub="first tracked activity"
      />
      <StatTile
        className="col-span-3"
        label="Active vs idle"
        accent="var(--teal)"
        value={<CountUp value={stats?.activePct ?? 0} render={(v) => `${Math.round(v)}`} />}
        suffix="%"
        sub="of time since day start"
        progress={stats?.activePct ?? 0}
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
          <span className="text-[11px] text-[var(--mist)]">
            {hiddenCount > 0
              ? `${hiddenCount} background hidden · click for details`
              : "click for details"}
          </span>
        </div>
        <div className="mt-3 flex flex-col gap-1">
          {topApps.length === 0 && (
            <EmptyHint>Apps show up here as Orbit tracks them.</EmptyHint>
          )}
          {topApps.slice(0, 7).map(([appId, secs]) => {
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
