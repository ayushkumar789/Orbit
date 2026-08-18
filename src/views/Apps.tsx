import { motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { AppIcon } from "../components/AppIcon";
import { Card, CardLabel, gridStagger } from "../components/Card";
import { api } from "../lib/api";
import { fmtDur, themedColor } from "../lib/format";
import { useOrbit } from "../lib/store";

/**
 * Every tracked app, grouped by category — the way to reach an app that never
 * makes Today's top seven. Totals are all-time and already include anything
 * merged into each app.
 */
export function Apps({ onOpenApp }: { onOpenApp: (appId: number) => void }) {
  const { apps, catById, categories, theme, hideSystemApps, setSetting, dataVersion, invalidate } =
    useOrbit();
  const [totals, setTotals] = useState<Map<number, number>>(new Map());
  const [search, setSearch] = useState("");
  const [hiding, setHiding] = useState<number | null>(null);

  // Same call the Merge page makes — hiding is presentation-only, so every
  // view has to re-read once it changes.
  const hide = async (appId: number) => {
    setHiding(appId);
    try {
      await api.setAppHidden(appId, true);
      await invalidate();
    } finally {
      setHiding(null);
    }
  };

  useEffect(() => {
    const load = () =>
      api.listAppTotals().then((t) => setTotals(new Map(t)));
    load();
    const id = setInterval(load, 30_000);
    return () => clearInterval(id);
  }, [dataVersion]);

  const { groups, hiddenCount, total } = useMemo(() => {
    const q = search.trim().toLowerCase();
    // Only root apps are listed; merged rows are represented by their parent.
    const roots = [...apps.values()].filter((a) => a.merged_into == null && !a.hidden);
    const hidden = roots.filter((a) => a.is_background).length;
    const visible = roots.filter((a) => {
      if (hideSystemApps && a.is_background) return false;
      // An app whose history has been cleared keeps its row (so its category
      // and merges survive if it's ever seen again) but has nothing to list.
      if ((totals.get(a.id) ?? 0) <= 0) return false;
      if (q && !a.name.toLowerCase().includes(q) && !a.process_name.toLowerCase().includes(q))
        return false;
      return true;
    });

    const byCat = new Map<number, { app: (typeof visible)[number]; secs: number }[]>();
    let total = 0;
    for (const app of visible) {
      const secs = totals.get(app.id) ?? 0;
      total += secs;
      const list = byCat.get(app.category_id) ?? [];
      list.push({ app, secs });
      byCat.set(app.category_id, list);
    }
    const groups = [...byCat.entries()]
      .map(([catId, list]) => ({
        cat: catById.get(catId),
        list: list.sort((a, b) => b.secs - a.secs),
        secs: list.reduce((a, b) => a + b.secs, 0),
      }))
      .filter((g) => g.cat)
      .sort((a, b) => b.secs - a.secs);

    return { groups, hiddenCount: hideSystemApps ? hidden : 0, total };
  }, [apps, catById, totals, hideSystemApps, search]);

  const maxSecs = Math.max(1, ...groups.flatMap((g) => g.list.map((i) => i.secs)));

  return (
    <motion.div variants={gridStagger} initial="hidden" animate="show" className="pb-8">
      <Card className="mb-4 flex flex-wrap items-center gap-3 p-3">
        <div className="relative min-w-[240px] flex-1">
          <svg
            width="13"
            height="13"
            viewBox="0 0 14 14"
            fill="none"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
          >
            <circle cx="6" cy="6" r="4.2" stroke="var(--mist)" strokeWidth="1.5" />
            <path d="M9.2 9.2L12.5 12.5" stroke="var(--mist)" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Find an app…"
            className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel)] py-2 pl-8 pr-3 text-[13px] font-medium outline-none placeholder:text-[var(--mist)] focus:border-[var(--teal)]"
          />
        </div>
        <div className="font-mono-num text-[12px] text-[var(--mist)]">
          {fmtDur(total)} across {groups.reduce((a, g) => a + g.list.length, 0)} app
          {groups.reduce((a, g) => a + g.list.length, 0) === 1 ? "" : "s"}
        </div>
        {hiddenCount > 0 && (
          <button
            onClick={() => setSetting("hide_system_apps", "0")}
            className="btn rounded-full border border-[var(--line)] px-3 py-1.5 text-[11px] font-bold text-[var(--mist)] hover:text-[var(--text)]"
            title="System and background processes are hidden from this list only"
          >
            Show {hiddenCount} background
          </button>
        )}
        {!hideSystemApps && (
          <button
            onClick={() => setSetting("hide_system_apps", "1")}
            className="btn rounded-full border border-[var(--line)] px-3 py-1.5 text-[11px] font-bold text-[var(--mist)] hover:text-[var(--text)]"
          >
            Hide background
          </button>
        )}
      </Card>

      {groups.length === 0 && (
        <div className="rounded-2xl border border-dashed border-[var(--line)] px-4 py-12 text-center text-sm text-[var(--mist)]">
          {search ? "No apps match that search." : "Nothing tracked yet."}
        </div>
      )}

      <div className="flex flex-col gap-4">
        {groups.map((g) => {
          const color = themedColor(g.cat!.color, theme);
          return (
            <Card key={g.cat!.id} className="p-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="h-2.5 w-2.5 rounded-[4px]" style={{ background: color }} />
                  <CardLabel>{g.cat!.name}</CardLabel>
                </div>
                <span className="font-mono-num text-[11px] text-[var(--mist)]">
                  {g.list.length} · {fmtDur(g.secs)}
                </span>
              </div>
              <div className="mt-3 flex flex-col gap-1">
                {g.list.map(({ app, secs }) => (
                  // A row, not a button: the hide control is a button of its
                  // own and can't be nested inside another one.
                  <div
                    key={app.id}
                    className="row-hover group flex items-center gap-3 px-2 py-2 text-left"
                  >
                    <button
                      onClick={() => onOpenApp(app.id)}
                      className="btn flex min-w-0 flex-1 items-center gap-3 text-left"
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
                          animate={{ width: `${Math.max(2, (100 * secs) / maxSecs)}%` }}
                          transition={{ type: "spring", stiffness: 80, damping: 20 }}
                        />
                      </div>
                    </div>
                    </button>
                    <button
                      onClick={() => hide(app.id)}
                      disabled={hiding === app.id}
                      title={`Hide ${app.name} from every list. Its time still counts toward all totals.`}
                      className="btn shrink-0 rounded-lg border border-[var(--line)] px-2.5 py-1 text-[11px] font-semibold text-[var(--mist)] opacity-0 transition-opacity hover:text-[var(--text)] focus-visible:opacity-100 group-hover:opacity-100 disabled:opacity-40"
                    >
                      {hiding === app.id ? "Hiding…" : "Hide"}
                    </button>
                  </div>
                ))}
              </div>
            </Card>
          );
        })}
      </div>

      {categories.length > 0 && hiddenCount > 0 && (
        <div className="mt-4 text-center text-[11px] text-[var(--mist)]">
          Hidden background processes are still counted in every total, the day ring, Timeline
          and exports.
        </div>
      )}
    </motion.div>
  );
}
