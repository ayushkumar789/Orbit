import { motion } from "framer-motion";
import { useState } from "react";
import { AppIcon } from "../components/AppIcon";
import { Card, CardLabel, gridStagger } from "../components/Card";
import { api } from "../lib/api";
import { themedColor } from "../lib/format";
import { useOrbit } from "../lib/store";

/**
 * Process merging, hiding and categorisation — lifted out of Settings, which
 * had grown to cover tracking, appearance, categories, limits, streaks,
 * export and the danger zone. Same behaviour as before, just its own page.
 */
export function Merge() {
  return (
    <motion.div
      variants={gridStagger}
      initial="hidden"
      animate="show"
      className="grid grid-cols-12 gap-4 pb-8"
    >
      <Card className="col-span-12 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardLabel>Apps &amp; merging</CardLabel>
          <span className="text-[11px] text-[var(--mist)]">
            merge a helper process into the app it belongs to — its time then counts under the
            parent everywhere
          </span>
        </div>
        <AppManager />
      </Card>
    </motion.div>
  );
}

function AppManager() {
  const { apps, catById, categories, theme, refreshMeta, hideSystemApps, invalidate } =
    useOrbit();
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const all = [...apps.values()];
  const roots = all.filter((a) => a.merged_into == null);
  const visibleRoots = roots.filter((a) => !a.hidden);
  const hiddenApps = roots.filter((a) => a.hidden);
  const hiding = hideSystemApps && !showAll;
  const listed = hiding ? visibleRoots.filter((a) => !a.is_background) : visibleRoots;
  const hiddenCount = visibleRoots.length - listed.length;

  const childrenOf = (id: number) => all.filter((a) => a.merged_into === id);

  const merge = async (appId: number, parentId: number | null) => {
    setBusy(appId);
    setError(null);
    try {
      await api.setAppMerge(appId, parentId);
      await refreshMeta();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(null);
    }
  };

  const setHidden = async (appId: number, hidden: boolean) => {
    setBusy(appId);
    setError(null);
    try {
      await api.setAppHidden(appId, hidden);
      // Every view lists apps, so they all need to re-fetch, not just this one.
      await invalidate();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mt-3">
      {error && (
        <div className="mb-2 rounded-lg border border-[color-mix(in_oklab,var(--danger)_45%,transparent)] px-3 py-2 text-[12px] text-[var(--danger)]">
          {error}
        </div>
      )}
      <div className="grid max-h-[340px] grid-cols-2 gap-x-6 gap-y-1 overflow-y-auto pr-2">
        {listed
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((app) => {
            const cat = catById.get(app.category_id);
            const kids = childrenOf(app.id);
            return (
              <div key={app.id} className="flex flex-col">
                <div className="row-hover flex items-center gap-2.5 px-2 py-1.5">
                  <AppIcon icon={app.icon} name={app.name} size={22} />
                  <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">
                    {app.name}
                    {app.is_background && (
                      <span className="ml-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--mist)] opacity-70">
                        background
                      </span>
                    )}
                  </span>
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ background: themedColor(cat?.color ?? "#94A3B8", theme) }}
                  />
                  <select
                    value={app.category_id}
                    onChange={async (e) => {
                      await api.setAppCategory(app.id, Number(e.target.value));
                      refreshMeta();
                    }}
                    className="cursor-pointer rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2 py-1 text-xs font-semibold text-[var(--mist)] transition-colors hover:text-[var(--text)]"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value=""
                    disabled={busy === app.id}
                    onChange={(e) => e.target.value && merge(app.id, Number(e.target.value))}
                    title="Merge this app into another"
                    className="w-[86px] cursor-pointer rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2 py-1 text-xs font-semibold text-[var(--mist)] transition-colors hover:text-[var(--text)]"
                  >
                    <option value="">Merge…</option>
                    {visibleRoots
                      .filter((p) => p.id !== app.id)
                      .sort((a, b) => a.name.localeCompare(b.name))
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          into {p.name}
                        </option>
                      ))}
                  </select>
                  <button
                    onClick={() => setHidden(app.id, true)}
                    disabled={busy === app.id}
                    title="Hide this app from every list. Its time still counts toward all totals."
                    className="btn shrink-0 rounded-lg border border-[var(--line)] px-2 py-1 text-xs font-semibold text-[var(--mist)] hover:text-[var(--text)] disabled:opacity-40"
                  >
                    Hide
                  </button>
                </div>
                {kids.map((kid) => (
                  <div
                    key={kid.id}
                    className="row-hover ml-6 flex items-center gap-2 border-l border-[var(--line)] px-2 py-1 pl-3"
                  >
                    <AppIcon icon={kid.icon} name={kid.name} size={16} />
                    <span className="min-w-0 flex-1 truncate text-[11px] text-[var(--mist)]">
                      {kid.name}
                    </span>
                    <button
                      onClick={() => merge(kid.id, null)}
                      disabled={busy === kid.id}
                      className="btn rounded-full border border-[var(--line)] px-2 py-0.5 text-[10px] font-bold text-[var(--mist)] hover:text-[var(--text)] disabled:opacity-40"
                    >
                      Unmerge
                    </button>
                  </div>
                ))}
              </div>
            );
          })}
        {listed.length === 0 && (
          <div className="col-span-2 rounded-xl border border-dashed border-[var(--line)] px-4 py-5 text-center text-xs text-[var(--mist)]">
            Apps appear here once Orbit has tracked them.
          </div>
        )}
      </div>
      {hiddenCount > 0 && (
        <button
          onClick={() => setShowAll(true)}
          className="btn mt-2 text-[11px] font-semibold text-[var(--mist)] hover:text-[var(--text)]"
        >
          Show {hiddenCount} background process{hiddenCount === 1 ? "" : "es"}
        </button>
      )}
      {showAll && (
        <button
          onClick={() => setShowAll(false)}
          className="btn mt-2 text-[11px] font-semibold text-[var(--mist)] hover:text-[var(--text)]"
        >
          Hide background processes
        </button>
      )}

      {/* Listed separately so what's currently hidden is always findable. */}
      {hiddenApps.length > 0 && (
        <div className="mt-4 rounded-xl border border-[var(--line)] p-3">
          <div className="flex items-baseline justify-between">
            <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--mist)]">
              Hidden apps
            </div>
            <span className="text-[10px] text-[var(--mist)]">
              still counted in every total — just never named
            </span>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1">
            {hiddenApps
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((app) => (
                <div key={app.id} className="row-hover flex items-center gap-2.5 px-2 py-1.5">
                  <AppIcon icon={app.icon} name={app.name} size={20} className="opacity-60" />
                  <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-[var(--mist)]">
                    {app.name}
                  </span>
                  <button
                    onClick={() => setHidden(app.id, false)}
                    disabled={busy === app.id}
                    className="btn shrink-0 rounded-lg border border-[var(--line)] px-2.5 py-1 text-xs font-semibold text-[var(--mist)] hover:text-[var(--text)] disabled:opacity-40"
                  >
                    Unhide
                  </button>
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
