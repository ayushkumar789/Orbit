import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { AppIcon } from "../components/AppIcon";
import { CardLabel } from "../components/Card";
import { ConfirmAction } from "../components/ConfirmAction";
import { api } from "../lib/api";
import { fmtClock, fmtDur, themedColor } from "../lib/format";
import { useOrbit } from "../lib/store";
import type { AppDetail } from "../lib/types";

export function AppDetailModal({
  appId,
  onClose,
}: {
  appId: number | null;
  onClose: () => void;
}) {
  const { apps, catById, categories, theme, refreshMeta, invalidate, dataVersion } = useOrbit();
  const [detail, setDetail] = useState<AppDetail | null>(null);

  useEffect(() => {
    if (appId != null) {
      setDetail(null);
      api.getAppDetail(appId).then(setDetail);
    }
  }, [appId, dataVersion]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  const app = appId != null ? apps.get(appId) : undefined;
  const cat = app ? catById.get(app.category_id) : undefined;
  const color = themedColor(cat?.color ?? "#94A3B8", theme);

  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const m0 = midnight.getTime() / 1000;

  return (
    <AnimatePresence>
      {appId != null && app && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
          className="fixed inset-0 z-40 grid place-items-center bg-[rgba(4,7,14,0.55)] p-8 backdrop-blur-[3px]"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: "spring", stiffness: 320, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className="card w-full max-w-[620px] p-6"
          >
            <div className="flex items-center gap-3.5">
              <AppIcon icon={app.icon} name={app.name} size={40} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[17px] font-bold">{app.name}</div>
                <div className="mt-0.5 flex items-center gap-2 text-xs text-[var(--mist)]">
                  <span className="h-2 w-2 rounded-full" style={{ background: color }} />
                  <select
                    value={app.category_id}
                    onChange={async (e) => {
                      await api.setAppCategory(app.id, Number(e.target.value));
                      refreshMeta();
                    }}
                    className="cursor-pointer rounded-md border border-transparent bg-transparent py-0.5 pr-1 font-semibold text-[var(--mist)] transition-colors hover:border-[var(--line)] hover:text-[var(--text)]"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id} className="bg-[var(--panel)]">
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <button
                onClick={onClose}
                className="btn grid h-8 w-8 place-items-center rounded-full border border-[var(--line)] text-[var(--mist)] hover:text-[var(--text)]"
                aria-label="Close"
              >
                <svg width="10" height="10" viewBox="0 0 10 10">
                  <path d="M1 1l8 8M9 1L1 9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
              </button>
            </div>

            <div className="mt-5 grid grid-cols-3 gap-3">
              {(
                [
                  ["Today", detail?.today_secs],
                  ["This week", detail?.week_secs],
                  ["This month", detail?.month_secs],
                ] as const
              ).map(([label, secs]) => (
                <div
                  key={label}
                  className="rounded-2xl border border-[var(--line)] bg-[color-mix(in_oklab,var(--panel-2)_60%,transparent)] px-4 py-3"
                >
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--mist)]">
                    {label}
                  </div>
                  <div className="font-mono-num mt-1 text-[19px] font-bold" style={{ color }}>
                    {secs != null ? fmtDur(secs) : "…"}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-5">
              <CardLabel>Today's timeline</CardLabel>
              <div className="relative mt-2 h-9 overflow-hidden rounded-lg border border-[var(--line-soft)] bg-[var(--track)]">
                {[6, 12, 18].map((h) => (
                  <div
                    key={h}
                    className="absolute top-0 h-full w-px bg-[var(--line)]"
                    style={{ left: `${(h / 24) * 100}%` }}
                  />
                ))}
                {(detail?.today_sessions ?? []).map(([s, e], i) => {
                  const left = ((s - m0) / 86400) * 100;
                  const width = Math.max(0.35, ((e - s) / 86400) * 100);
                  return (
                    <motion.div
                      key={i}
                      className="absolute top-1 bottom-1 rounded-[3px]"
                      style={{
                        left: `${left}%`,
                        background: color,
                        boxShadow: theme === "dark" ? `0 0 8px ${cat?.color ?? "#94A3B8"}55` : "none",
                      }}
                      initial={{ width: 0, opacity: 0 }}
                      animate={{ width: `${width}%`, opacity: 1 }}
                      transition={{ delay: Math.min(i * 0.03, 0.5), type: "spring", stiffness: 120, damping: 20 }}
                      title={`${fmtClock(s)} – ${fmtClock(e)} · ${fmtDur(e - s)}`}
                    />
                  );
                })}
              </div>
              <div className="mt-1 flex justify-between font-mono-num text-[9px] text-[var(--mist)]">
                <span>00</span>
                <span>06</span>
                <span>12</span>
                <span>18</span>
                <span>24</span>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 text-[13px]">
              <div className="flex items-center justify-between rounded-xl border border-[var(--line)] px-4 py-2.5">
                <span className="text-[var(--mist)]">Longest today</span>
                <span className="font-mono-num font-bold">
                  {detail ? fmtDur(detail.longest_today) : "…"}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-[var(--line)] px-4 py-2.5">
                <span className="text-[var(--mist)]">Longest ever</span>
                <span className="font-mono-num font-bold">
                  {detail ? fmtDur(detail.longest_ever) : "…"}
                </span>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[color-mix(in_oklab,var(--danger)_28%,var(--line))] px-4 py-3">
              <div className="text-[12px]">
                <div className="font-semibold text-[var(--danger)]">Clear history</div>
                <div className="text-[11px] text-[var(--mist)]">
                  erases every recorded session for {app.name} — totals drop permanently.
                  To keep the time but stop seeing the name, hide it in Settings instead.
                </div>
              </div>
              <ConfirmAction
                label="Clear history"
                question={`Permanently delete all ${app.name} history?`}
                confirmLabel="Delete it all"
                onConfirm={async () => {
                  await api.clearAppHistory(app.id);
                  await invalidate();
                  const fresh = await api.getAppDetail(app.id);
                  setDetail(fresh);
                }}
              />
            </div>

            {detail && detail.titles.length > 0 && (
              <div className="mt-4">
                <CardLabel>Windows · last 7 days</CardLabel>
                <div className="mt-2 flex max-h-[150px] flex-col gap-0.5 overflow-y-auto pr-1">
                  {detail.titles.map(([title, secs]) => (
                    <div
                      key={title}
                      className="row-hover flex items-center justify-between gap-4 px-2 py-1.5 text-xs"
                    >
                      <span className="truncate text-[var(--text)]">{title}</span>
                      <span className="font-mono-num shrink-0 text-[var(--mist)]">{fmtDur(secs)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
