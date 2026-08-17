import { motion } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppIcon } from "../components/AppIcon";
import { Card, CardLabel } from "../components/Card";
import { ConfirmAction } from "../components/ConfirmAction";
import { api } from "../lib/api";
import { fmtClock, fmtDur, localISO, themedColor, todayISO } from "../lib/format";
import { useOrbit } from "../lib/store";
import type { TimelineSession } from "../lib/types";

const PAGE = 200;

/** The raw log: what was I doing at 3pm last Tuesday. Dense and searchable. */
export function Timeline({
  onOpenDay,
  onOpenApp,
}: {
  onOpenDay: (date: string) => void;
  onOpenApp: (appId: number) => void;
}) {
  const { apps, catById, categories, theme, dataVersion, invalidate } = useOrbit();
  const [rows, setRows] = useState<TimelineSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [done, setDone] = useState(false);
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [appId, setAppId] = useState<number | "">("");
  const [categoryId, setCategoryId] = useState<number | "">("");
  const reqId = useRef(0);
  // Row ids chosen for deletion. The live session has id -1 and is not stored,
  // so it can never be selected.
  const [selected, setSelected] = useState<Set<number>>(new Set());

  const toggle = (id: number) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 220);
    return () => clearTimeout(t);
  }, [search]);

  const filters = useMemo(
    () => ({
      search: debounced || null,
      appId: appId === "" ? null : appId,
      categoryId: categoryId === "" ? null : categoryId,
    }),
    [debounced, appId, categoryId],
  );

  // Reload from the top whenever a filter changes.
  useEffect(() => {
    const id = ++reqId.current;
    setLoading(true);
    setDone(false);
    setSelected(new Set());
    api.getTimeline({ ...filters, limit: PAGE }).then((r) => {
      if (reqId.current !== id) return;
      setRows(r);
      setDone(r.length < PAGE);
      setLoading(false);
    });
  }, [filters, dataVersion]);

  const loadMore = async () => {
    const oldest = rows[rows.length - 1];
    if (!oldest || loading) return;
    const id = ++reqId.current;
    setLoading(true);
    const more = await api.getTimeline({ ...filters, before: oldest.start, limit: PAGE });
    if (reqId.current !== id) return;
    setRows((r) => [...r, ...more]);
    setDone(more.length < PAGE);
    setLoading(false);
  };

  // Group into day buckets in the order the rows arrive (already newest first).
  const groups = useMemo(() => {
    const out: { date: string; sessions: TimelineSession[]; secs: number }[] = [];
    for (const s of rows) {
      const date = localISO(new Date(s.start * 1000));
      const last = out[out.length - 1];
      if (last && last.date === date) {
        last.sessions.push(s);
        last.secs += s.end - s.start;
      } else {
        out.push({ date, sessions: [s], secs: s.end - s.start });
      }
    }
    return out;
  }, [rows]);

  const hasFilter = filters.search || filters.appId != null || filters.categoryId != null;
  const focusColor = categories.find((c) => c.name === "Focus")?.color ?? "#A78BFA";

  return (
    <div className="pb-8">
      <Card className="mb-4 flex flex-wrap items-center gap-2.5 p-3">
        <div className="relative min-w-[220px] flex-1">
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
            placeholder="Search apps or window titles…"
            className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel)] py-2 pl-8 pr-3 text-[13px] font-medium outline-none placeholder:text-[var(--mist)] focus:border-[var(--teal)]"
          />
        </div>
        <select
          value={appId}
          onChange={(e) => setAppId(e.target.value === "" ? "" : Number(e.target.value))}
          className="cursor-pointer rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2.5 py-2 text-[12px] font-semibold text-[var(--mist)] transition-colors hover:text-[var(--text)]"
        >
          <option value="">All apps</option>
          {[...apps.values()]
            .filter((a) => !a.hidden && a.merged_into == null)
            .map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value === "" ? "" : Number(e.target.value))}
          className="cursor-pointer rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2.5 py-2 text-[12px] font-semibold text-[var(--mist)] transition-colors hover:text-[var(--text)]"
        >
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        {hasFilter && (
          <button
            onClick={() => {
              setSearch("");
              setAppId("");
              setCategoryId("");
            }}
            className="btn rounded-lg border border-[var(--line)] px-3 py-2 text-[12px] font-bold text-[var(--mist)] hover:text-[var(--text)]"
          >
            Clear
          </button>
        )}
      </Card>

      {selected.size > 0 && (
        <Card className="mb-4 flex flex-wrap items-center gap-3 border-[color-mix(in_oklab,var(--danger)_35%,var(--line))] p-3">
          <span className="font-mono-num text-[13px] font-bold">
            {selected.size} session{selected.size === 1 ? "" : "s"} selected
          </span>
          <span className="text-[11px] text-[var(--mist)]">
            {fmtDur(
              rows.filter((r) => selected.has(r.id)).reduce((a, r) => a + (r.end - r.start), 0),
            )}{" "}
            of tracked time
          </span>
          <div className="flex-1" />
          <button
            onClick={() => setSelected(new Set())}
            className="btn rounded-lg border border-[var(--line)] px-3 py-1.5 text-[12px] font-bold text-[var(--mist)] hover:text-[var(--text)]"
          >
            Clear selection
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
        </Card>
      )}

      {loading && rows.length === 0 && (
        <div className="py-10 text-center text-sm text-[var(--mist)]">Searching…</div>
      )}

      {!loading && rows.length === 0 && (
        <div className="rounded-2xl border border-dashed border-[var(--line)] px-4 py-12 text-center text-sm text-[var(--mist)]">
          {hasFilter ? "No sessions match those filters." : "Nothing tracked yet."}
        </div>
      )}

      <div className="flex flex-col gap-4">
        {groups.map((g) => {
          const d = new Date(`${g.date}T00:00:00`);
          const isToday = g.date === todayISO();
          return (
            <Card key={g.date} className="p-4">
              <div className="mb-1 flex items-center justify-between px-1">
                <button
                  onClick={() => onOpenDay(g.date)}
                  className="btn flex items-baseline gap-2 text-left"
                  title="Open this day"
                >
                  <CardLabel>
                    {isToday
                      ? "Today"
                      : d.toLocaleDateString([], {
                          weekday: "long",
                          month: "long",
                          day: "numeric",
                          year:
                            d.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
                        })}
                  </CardLabel>
                  <span className="text-[11px] text-[var(--mist)] opacity-70">→</span>
                </button>
                <span className="font-mono-num text-[11px] text-[var(--mist)]">
                  {g.sessions.length} · {fmtDur(g.secs)}
                </span>
              </div>
              <div className="flex flex-col">
                {g.sessions.map((s) => {
                  const app = apps.get(s.app_id);
                  const cat = catById.get(app?.category_id ?? -1);
                  const color = themedColor(s.is_focus ? focusColor : (cat?.color ?? "#94A3B8"), theme);
                  const selectable = s.id >= 0;
                  return (
                    <div
                      key={`${s.id}-${s.start}`}
                      className="row-hover flex items-center gap-3 px-2 py-1.5 text-left"
                    >
                      <input
                        type="checkbox"
                        checked={selected.has(s.id)}
                        disabled={!selectable}
                        onChange={() => toggle(s.id)}
                        title={selectable ? "Select for deletion" : "In progress — not saved yet"}
                        className="h-3.5 w-3.5 shrink-0 accent-[var(--danger)] disabled:opacity-25"
                      />
                      <button
                        onClick={() => onOpenApp(s.app_id)}
                        className="btn font-mono-num w-[74px] shrink-0 text-left text-[11px] text-[var(--mist)]"
                      >
                        {fmtClock(s.start)}
                      </button>
                      <span
                        className="h-5 w-1 shrink-0 rounded-full"
                        style={{ background: color }}
                        title={s.is_focus ? "Focus" : (cat?.name ?? "Uncategorized")}
                      />
                      <AppIcon icon={app?.icon ?? null} name={app?.name ?? "?"} size={20} />
                      <span className="w-[150px] shrink-0 truncate text-[13px] font-semibold">
                        {app?.name ?? "Unknown app"}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[11px] text-[var(--mist)]">
                        {s.title || "—"}
                      </span>
                      {s.is_focus && (
                        <span className="shrink-0 rounded-full bg-[color-mix(in_oklab,var(--violet)_20%,transparent)] px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-[var(--violet)]">
                          focus
                        </span>
                      )}
                      {s.live && (
                        <span className="inline-block h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-[var(--teal)]" />
                      )}
                      <span className="font-mono-num w-[56px] shrink-0 text-right text-[12px] font-semibold">
                        {fmtDur(s.end - s.start)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </Card>
          );
        })}
      </div>

      {rows.length > 0 && (
        <div className="mt-4 flex justify-center">
          {done ? (
            <span className="text-[11px] text-[var(--mist)]">
              That's everything on record — {rows.length} session
              {rows.length === 1 ? "" : "s"}.
            </span>
          ) : (
            <motion.button
              whileTap={{ scale: 0.97 }}
              onClick={loadMore}
              disabled={loading}
              className="btn rounded-full border border-[var(--line)] bg-[var(--panel-2)] px-5 py-2 text-[12px] font-bold disabled:opacity-50"
            >
              {loading ? "Loading…" : "Load older sessions"}
            </motion.button>
          )}
        </div>
      )}
    </div>
  );
}
