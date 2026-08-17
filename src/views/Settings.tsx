import { motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { save } from "@tauri-apps/plugin-dialog";
import { AppIcon } from "../components/AppIcon";
import { Card, CardLabel, gridStagger } from "../components/Card";
import { api } from "../lib/api";
import { fmtDur, fmtSecondsSetting, themedColor } from "../lib/format";
import { useOrbit } from "../lib/store";
import { useUpdater } from "../lib/updater";
import type { ThemeSetting } from "../lib/types";

const SWATCHES = [
  "#5EEAD4", "#7DD3FC", "#A78BFA", "#F9A8D4",
  "#FB7185", "#F5B85B", "#86EFAC", "#94A3B8",
];

export function Settings() {
  const { settings, setSetting, themeSetting, setThemeSetting, streaks, refreshMeta } =
    useOrbit();

  return (
    <motion.div
      variants={gridStagger}
      initial="hidden"
      animate="show"
      className="grid grid-cols-12 gap-4 pb-8"
    >
      {/* Tracking */}
      <Card className="col-span-6 p-5">
        <CardLabel>Tracking</CardLabel>
        <IdleThreshold
          value={Number(settings["idle_threshold_secs"] ?? 60)}
          onChange={(v) => setSetting("idle_threshold_secs", String(v))}
        />
        <AutostartRow />
        <div className="mt-4 flex items-center justify-between text-[13px]">
          <div className="pr-4">
            <div className="font-semibold">Hide system &amp; background processes</div>
            <div className="text-[11px] text-[var(--mist)]">
              tidies the app lists only — totals, the day ring, Timeline and exports always
              include everything
            </div>
          </div>
          <Toggle
            on={settings["hide_system_apps"] !== "0"}
            onChange={(v) => setSetting("hide_system_apps", v ? "1" : "0")}
          />
        </div>
      </Card>

      {/* Appearance */}
      <Card className="col-span-6 p-5">
        <CardLabel>Appearance</CardLabel>
        <div className="mt-3 text-[13px] font-semibold">Theme</div>
        <div className="relative mt-2 grid w-full grid-cols-3 rounded-xl border border-[var(--line)] bg-[color-mix(in_oklab,var(--bg)_55%,transparent)] p-1">
          {(["dark", "light", "system"] as ThemeSetting[]).map((t) => (
            <button
              key={t}
              onClick={() => setThemeSetting(t)}
              className="btn relative rounded-lg px-3 py-1.5 text-[12px] font-bold capitalize"
              style={{ color: themeSetting === t ? "var(--text)" : "var(--mist)" }}
            >
              {themeSetting === t && (
                <motion.span
                  layoutId="theme-pill"
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                  className="absolute inset-0 rounded-lg border border-[var(--line)] bg-[var(--panel-2)] shadow-md"
                />
              )}
              <span className="relative">{t}</span>
            </button>
          ))}
        </div>
        <div className="mt-2 text-[11px] text-[var(--mist)]">
          System follows your Windows setting live.
        </div>
        <div className="mt-4 flex items-center justify-between text-[13px]">
          <div>
            <div className="font-semibold">3D centerpiece</div>
            <div className="text-[11px] text-[var(--mist)]">
              rotating Earth inside the day ring — off swaps in a lighter glowing orb
            </div>
          </div>
          <Toggle
            on={settings["centerpiece_3d"] !== "0"}
            onChange={(v) => setSetting("centerpiece_3d", v ? "1" : "0")}
          />
        </div>
      </Card>

      <UpdatesCard />

      {/* Categories */}
      <Card className="col-span-7 p-5">
        <div className="flex items-center justify-between">
          <CardLabel>Categories</CardLabel>
          <span className="text-[11px] text-[var(--mist)]">
            previews show colors as they appear in context
          </span>
        </div>
        <CategoryManager />
      </Card>

      {/* Limits + goals */}
      <div className="col-span-5 flex flex-col gap-4">
        <Card className="p-5">
          <CardLabel>Daily limits</CardLabel>
          <LimitsManager />
        </Card>
        <Card className="p-5">
          <CardLabel>Goals & streaks</CardLabel>
          <div className="mt-3 flex items-center justify-between gap-3">
            <div className="text-[13px]">
              <div className="font-semibold">Daily screen-time target</div>
              <div className="text-[11px] text-[var(--mist)]">days under this build your streak</div>
            </div>
            <TargetInput
              value={settings["streak_target_minutes"] ?? ""}
              onCommit={async (v) => {
                await setSetting("streak_target_minutes", v);
                refreshMeta();
              }}
            />
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-[var(--line)] px-4 py-3">
              <div className="font-mono-num text-[22px] font-bold text-[var(--teal)]">
                {streaks?.target_minutes != null ? `${streaks.under_target_days}d` : "—"}
              </div>
              <div className="text-[11px] text-[var(--mist)]">under target</div>
            </div>
            <div className="rounded-xl border border-[var(--line)] px-4 py-3">
              <div className="font-mono-num text-[22px] font-bold text-[var(--violet)]">
                {streaks ? `${streaks.focus_days}d` : "—"}
              </div>
              <div className="text-[11px] text-[var(--mist)]">daily focus</div>
            </div>
          </div>
        </Card>
      </div>

      {/* App categorization + merging */}
      <Card className="col-span-12 p-5">
        <div className="flex items-center justify-between">
          <CardLabel>Apps</CardLabel>
          <span className="text-[11px] text-[var(--mist)]">
            merge a helper process into the app it belongs to
          </span>
        </div>
        <AppManager />
      </Card>

      {/* Data */}
      <ExportCard />

      <DangerZone />
    </motion.div>
  );
}

/* ---------- pieces ---------- */

function UpdatesCard() {
  const { stage, version, error, lastChecked, upToDate, checkNow, install, restart } = useUpdater();
  const checking = stage === "checking";

  return (
    <Card className="col-span-12 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <CardLabel>Updates</CardLabel>
          <div className="mt-1.5 text-[13px]">
            {stage === "ready" ? (
              <>
                <span className="font-semibold">Orbit {version} installed.</span>{" "}
                <span className="text-[var(--mist)]">Restart to start using it.</span>
              </>
            ) : stage === "downloading" ? (
              <span className="font-semibold">Downloading {version}…</span>
            ) : stage === "available" ? (
              <span className="font-semibold">Orbit {version} is available.</span>
            ) : stage === "error" ? (
              <span className="text-[var(--danger)]">Couldn't check for updates — {error}</span>
            ) : upToDate ? (
              <span className="text-[var(--mist)]">
                Orbit is up to date
                {lastChecked ? ` — checked ${lastChecked.toLocaleTimeString()}` : ""}.
              </span>
            ) : (
              <span className="text-[var(--mist)]">
                Orbit checks for a new version shortly after each launch.
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          {stage === "available" && (
            <button
              onClick={install}
              className="btn rounded-xl bg-[var(--teal)] px-4 py-2 text-[13px] font-bold text-[#0b0f19]"
            >
              Install update
            </button>
          )}
          {stage === "ready" && (
            <button
              onClick={restart}
              className="btn rounded-xl bg-[var(--teal)] px-4 py-2 text-[13px] font-bold text-[#0b0f19]"
            >
              Restart now
            </button>
          )}
          <button
            onClick={checkNow}
            disabled={checking || stage === "downloading"}
            className="btn rounded-xl border border-[var(--line)] bg-[var(--panel-2)] px-4 py-2 text-[13px] font-bold disabled:opacity-50"
          >
            {checking ? "Checking…" : "Check for updates"}
          </button>
        </div>
      </div>
    </Card>
  );
}

/**
 * Stops the slider lands on, in seconds. Every stop past a minute is a whole
 * number of minutes so the scaled label never rounds away from the stored value.
 */
const IDLE_STOPS = [
  15, 30, 45, 60, 120, 180, 240, 300, 420, 600, 900, 1200, 1800, 2700, 3600, 5400, 7200,
];

function IdleThreshold({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  // The slider walks the stop list by index; `local` stays in seconds.
  const [local, setLocal] = useState(value);
  // A threshold saved before these stops existed still deserves its own notch,
  // so the thumb never sits somewhere the label disagrees with.
  const [saved] = useState(value);
  const stops = useMemo(() => {
    const all = new Set(IDLE_STOPS);
    if (saved >= IDLE_STOPS[0] && saved <= IDLE_STOPS[IDLE_STOPS.length - 1]) all.add(saved);
    return [...all].sort((a, b) => a - b);
  }, [saved]);
  const index = stops.reduce(
    (best, v, i) => (Math.abs(v - local) < Math.abs(stops[best] - local) ? i : best),
    0,
  );
  useEffect(() => setLocal(value), [value]);
  return (
    <div className="mt-3">
      <div className="flex items-center justify-between text-[13px]">
        <div>
          <div className="font-semibold">Idle threshold</div>
          <div className="text-[11px] text-[var(--mist)]">
            stop counting after this much inactivity
          </div>
        </div>
        <span className="font-mono-num rounded-lg border border-[var(--line)] px-2.5 py-1 text-xs font-bold text-[var(--teal)]">
          {fmtSecondsSetting(local)}
        </span>
      </div>
      <input
        type="range"
        min={0}
        max={stops.length - 1}
        step={1}
        value={index}
        onChange={(e) => setLocal(stops[Number(e.target.value)])}
        onMouseUp={() => onChange(local)}
        onTouchEnd={() => onChange(local)}
        onKeyUp={() => onChange(local)}
        className="mt-2 w-full"
      />
      <div className="mt-1 flex justify-between font-mono-num text-[10px] text-[var(--mist)]">
        <span>{fmtSecondsSetting(stops[0])}</span>
        <span>{fmtSecondsSetting(stops[stops.length - 1])}</span>
      </div>
    </div>
  );
}

/**
 * Category assignment plus the general merge tool. Merged rows are shown
 * indented under their parent so the relationship — and how to undo it — is
 * visible rather than hidden in a dropdown.
 */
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

function AutostartRow() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    isEnabled().then(setOn).catch(() => {});
  }, []);
  return (
    <div className="mt-4 flex items-center justify-between text-[13px]">
      <div>
        <div className="font-semibold">Start with Windows</div>
        <div className="text-[11px] text-[var(--mist)]">Orbit launches to the tray at login</div>
      </div>
      <Toggle
        on={on}
        onChange={async (v) => {
          setOn(v);
          try {
            if (v) await enable();
            else await disable();
          } catch {
            setOn(!v);
          }
        }}
      />
    </div>
  );
}

function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      onClick={() => onChange(!on)}
      className="relative h-6 w-11 rounded-full transition-colors duration-200"
      style={{ background: on ? "var(--teal)" : "var(--line)" }}
      role="switch"
      aria-checked={on}
    >
      <motion.span
        className="absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-md"
        animate={{ left: on ? 22 : 2 }}
        transition={{ type: "spring", stiffness: 500, damping: 32 }}
      />
    </button>
  );
}

function CategoryManager() {
  const { categories, theme, refreshMeta } = useOrbit();
  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState(SWATCHES[2]);

  return (
    <div className="mt-3 flex flex-col gap-1.5">
      {categories.map((cat) => (
        <CategoryRow key={cat.id} id={cat.id} theme={theme} />
      ))}
      <div className="mt-2 flex items-center gap-2 rounded-xl border border-dashed border-[var(--line)] px-3 py-2.5">
        <ColorDots value={newColor} onChange={setNewColor} />
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="New category…"
          className="min-w-0 flex-1 bg-transparent text-[13px] font-semibold outline-none placeholder:text-[var(--mist)]"
        />
        <button
          disabled={!newName.trim()}
          onClick={async () => {
            await api.createCategory(newName.trim(), newColor);
            setNewName("");
            refreshMeta();
          }}
          className="btn rounded-full bg-[var(--teal)] px-3 py-1 text-[11px] font-bold text-[#0b0f19] disabled:opacity-35"
        >
          Add
        </button>
      </div>
    </div>
  );
}

function CategoryRow({ id, theme }: { id: number; theme: "dark" | "light" }) {
  const { catById, refreshMeta } = useOrbit();
  const cat = catById.get(id);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(cat?.name ?? "");
  if (!cat) return null;
  const color = themedColor(cat.color, theme);

  return (
    <div className="row-hover flex items-center gap-3 px-2 py-2">
      {/* live in-context preview: chip + label + sample bar, exactly as used in views */}
      <span
        className="h-3 w-3 shrink-0 rounded-[4px]"
        style={{
          background: color,
          boxShadow: theme === "dark" ? `0 0 8px ${cat.color}66` : "none",
        }}
      />
      <div className="min-w-0 flex-1">
        {editing && !cat.is_system ? (
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={async () => {
              setEditing(false);
              if (name.trim() && name !== cat.name) {
                await api.updateCategory(cat.id, name.trim(), cat.color);
                refreshMeta();
              }
            }}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            className="w-full bg-transparent text-[13px] font-semibold outline-none"
          />
        ) : (
          <button
            className="block w-full truncate text-left text-[13px] font-semibold"
            onClick={() => !cat.is_system && (setName(cat.name), setEditing(true))}
            title={cat.is_system ? "Built-in category" : "Click to rename"}
          >
            {cat.name}
            {cat.is_system && (
              <span className="ml-2 text-[10px] font-bold uppercase tracking-wider text-[var(--mist)] opacity-70">
                built-in
              </span>
            )}
          </button>
        )}
        <div className="mt-1 h-1 w-full max-w-[130px] overflow-hidden rounded-full bg-[var(--track)]">
          <div className="h-full w-[62%] rounded-full" style={{ background: color }} />
        </div>
      </div>
      <ColorDots
        value={cat.color}
        onChange={async (c) => {
          await api.updateCategory(cat.id, cat.name, c);
          refreshMeta();
        }}
      />
      {!cat.is_system && (
        <button
          onClick={async () => {
            await api.deleteCategory(cat.id);
            refreshMeta();
          }}
          className="btn grid h-6 w-6 shrink-0 place-items-center rounded-full text-[var(--mist)] hover:text-[var(--danger)]"
          title="Delete (apps move to System & Other)"
        >
          <svg width="10" height="10" viewBox="0 0 10 10">
            <path d="M1 1l8 8M9 1L1 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      )}
    </div>
  );
}

function ColorDots({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative shrink-0">
      <button
        onClick={() => setOpen(!open)}
        className="btn h-5 w-5 rounded-full border-2 border-[var(--line)]"
        style={{ background: value }}
        title="Change color"
      />
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            className="absolute right-0 top-7 z-20 grid grid-cols-4 gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-2 shadow-xl"
          >
            {SWATCHES.map((c) => (
              <button
                key={c}
                onClick={() => {
                  onChange(c);
                  setOpen(false);
                }}
                className="btn h-5 w-5 rounded-full"
                style={{
                  background: c,
                  outline: c === value ? "2px solid var(--text)" : "none",
                  outlineOffset: 1,
                }}
              />
            ))}
          </motion.div>
        </>
      )}
    </div>
  );
}

function LimitsManager() {
  const { limits, apps, catById, categories, refreshMeta } = useOrbit();
  const [kind, setKind] = useState<"app" | "category">("app");
  const [targetId, setTargetId] = useState<number | "">("");
  const [minutes, setMinutes] = useState("");

  const nameFor = (l: { kind: string; target_id: number }) =>
    l.kind === "app"
      ? (apps.get(l.target_id)?.name ?? "Unknown app")
      : (catById.get(l.target_id)?.name ?? "Unknown category");

  return (
    <div className="mt-3 flex flex-col gap-1.5">
      {limits.length === 0 && (
        <div className="rounded-xl border border-dashed border-[var(--line)] px-3 py-3 text-center text-[11px] text-[var(--mist)]">
          No limits set — Orbit stays quiet unless you ask.
        </div>
      )}
      {limits.map((l) => (
        <div key={l.id} className="row-hover flex items-center gap-2 px-2 py-1.5 text-[13px]">
          <span className="min-w-0 flex-1 truncate font-semibold">{nameFor(l)}</span>
          <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--mist)]">
            {l.kind}
          </span>
          <span className="font-mono-num text-xs text-[var(--amber)]">{fmtDur(l.minutes * 60)}/day</span>
          <button
            onClick={async () => {
              await api.deleteLimit(l.id);
              refreshMeta();
            }}
            className="btn grid h-6 w-6 place-items-center rounded-full text-[var(--mist)] hover:text-[var(--danger)]"
          >
            <svg width="9" height="9" viewBox="0 0 10 10">
              <path d="M1 1l8 8M9 1L1 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      ))}
      <div className="mt-1 flex items-center gap-2">
        <select
          value={kind}
          onChange={(e) => {
            setKind(e.target.value as "app" | "category");
            setTargetId("");
          }}
          className="rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2 py-1.5 text-xs font-semibold"
        >
          <option value="app">App</option>
          <option value="category">Category</option>
        </select>
        <select
          value={targetId}
          onChange={(e) => setTargetId(Number(e.target.value))}
          className="min-w-0 flex-1 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2 py-1.5 text-xs font-semibold"
        >
          <option value="">Choose…</option>
          {kind === "app"
            ? [...apps.values()]
                .filter((a) => !a.hidden && a.merged_into == null)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))
            : categories
                .filter((c) => c.name !== "Focus")
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
        </select>
        <input
          value={minutes}
          onChange={(e) => setMinutes(e.target.value.replace(/\D/g, ""))}
          placeholder="min"
          className="font-mono-num w-14 rounded-lg border border-[var(--line)] bg-transparent px-2 py-1.5 text-center text-xs font-semibold outline-none"
        />
        <button
          disabled={targetId === "" || !minutes}
          onClick={async () => {
            await api.setLimit(kind, Number(targetId), Number(minutes));
            setMinutes("");
            setTargetId("");
            refreshMeta();
          }}
          className="btn rounded-full bg-[var(--amber)] px-3 py-1.5 text-[11px] font-bold text-[#241503] disabled:opacity-35"
        >
          Set
        </button>
      </div>
      <div className="text-[10px] text-[var(--mist)]">
        One notification when crossed — never nagging, never blocking.
      </div>
    </div>
  );
}

function TargetInput({
  value,
  onCommit,
}: {
  value: string;
  onCommit: (v: string) => void;
}) {
  const [local, setLocal] = useState(value);
  useEffect(() => setLocal(value), [value]);
  return (
    <div className="flex items-center gap-1.5">
      <input
        value={local}
        onChange={(e) => setLocal(e.target.value.replace(/\D/g, ""))}
        onBlur={() => local !== value && onCommit(local)}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        placeholder="—"
        className="font-mono-num w-16 rounded-lg border border-[var(--line)] bg-transparent px-2 py-1.5 text-center text-sm font-bold outline-none focus:border-[var(--teal)]"
      />
      <span className="text-[11px] text-[var(--mist)]">min</span>
    </div>
  );
}

function ExportCard() {
  const { apps } = useOrbit();
  const [includeHidden, setIncludeHidden] = useState(false);
  const anyHidden = [...apps.values()].some((a) => a.hidden && a.merged_into == null);

  return (
    <Card className="col-span-6 p-5">
      <CardLabel>Export</CardLabel>
      <div className="mt-2 text-[13px] text-[var(--mist)]">
        Full session history, straight from the local database.
      </div>
      {anyHidden && (
        <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-[12px]">
          <input
            type="checkbox"
            checked={includeHidden}
            onChange={(e) => setIncludeHidden(e.target.checked)}
            className="mt-0.5 h-3.5 w-3.5 accent-[var(--teal)]"
          />
          <span>
            <span className="font-semibold">Include hidden apps</span>
            <span className="block text-[11px] text-[var(--mist)]">
              hidden apps are left out of exports unless you ask for them
            </span>
          </span>
        </label>
      )}
      <div className="mt-3 flex gap-2.5">
        <ExportButton format="csv" includeHidden={includeHidden} />
        <ExportButton format="json" includeHidden={includeHidden} />
      </div>
    </Card>
  );
}

function ExportButton({
  format,
  includeHidden,
}: {
  format: "csv" | "json";
  includeHidden: boolean;
}) {
  const [state, setState] = useState<"idle" | "done">("idle");
  return (
    <button
      onClick={async () => {
        const path = await save({
          defaultPath: `orbit-export.${format}`,
          filters: [{ name: format.toUpperCase(), extensions: [format] }],
        });
        if (path) {
          await api.exportData(format, path, includeHidden);
          setState("done");
          setTimeout(() => setState("idle"), 2000);
        }
      }}
      className="btn rounded-xl border border-[var(--line)] bg-[var(--panel-2)] px-4 py-2 text-[13px] font-bold"
    >
      {state === "done" ? "Saved ✓" : `Export ${format.toUpperCase()}`}
    </button>
  );
}

function DangerZone() {
  const { refreshAll } = useOrbit();
  const [arm, setArm] = useState(false);

  useEffect(() => {
    if (!arm) return;
    const t = setTimeout(() => setArm(false), 5000);
    return () => clearTimeout(t);
  }, [arm]);

  return (
    <Card className="col-span-6 border-[color-mix(in_oklab,var(--danger)_35%,var(--line))] p-5">
      <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--danger)]">
        Danger zone
      </div>
      <div className="mt-2 text-[13px] text-[var(--mist)]">
        Erases every session, app, and limit. Settings and categories stay.
      </div>
      <div className="mt-3 flex items-center gap-3">
        {!arm ? (
          <button
            onClick={() => setArm(true)}
            className="btn rounded-xl border border-[color-mix(in_oklab,var(--danger)_45%,transparent)] px-4 py-2 text-[13px] font-bold text-[var(--danger)]"
          >
            Clear all data…
          </button>
        ) : (
          <motion.div
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            className="flex items-center gap-2.5"
          >
            <span className="text-[12px] font-semibold text-[var(--danger)]">
              Really erase everything?
            </span>
            <button
              onClick={async () => {
                await api.clearAllData();
                setArm(false);
                refreshAll();
              }}
              className="btn rounded-xl bg-[var(--danger)] px-4 py-2 text-[13px] font-bold text-white"
            >
              Yes, erase
            </button>
            <button
              onClick={() => setArm(false)}
              className="btn rounded-xl border border-[var(--line)] px-4 py-2 text-[13px] font-bold text-[var(--mist)]"
            >
              Keep it
            </button>
          </motion.div>
        )}
      </div>
    </Card>
  );
}
