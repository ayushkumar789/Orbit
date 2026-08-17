import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { listen } from "@tauri-apps/api/event";
import { api } from "./api";
import type {
  AppOut,
  CategoryOut,
  LimitOut,
  Snapshot,
  Streaks,
  ThemeSetting,
  TodayData,
} from "./types";

interface OrbitStore {
  snapshot: Snapshot;
  today: TodayData | null;
  apps: Map<number, AppOut>;
  categories: CategoryOut[];
  catById: Map<number, CategoryOut>;
  limits: LimitOut[];
  streaks: Streaks | null;
  settings: Record<string, string>;
  theme: "dark" | "light";
  themeSetting: ThemeSetting;
  paused: boolean;
  /**
   * Whether app *listings* should omit Windows shell/host processes. Never
   * affects totals, the day ring, Timeline or exports — those always show
   * everything that was tracked.
   */
  hideSystemApps: boolean;
  /**
   * Bumped whenever stored data is mutated (sessions deleted, an app hidden).
   * Views that fetch their own slice list it as an effect dependency so they
   * refetch at once instead of waiting out their polling interval.
   */
  dataVersion: number;
  /** Refresh shared state and signal every view to refetch. */
  invalidate: () => Promise<void>;
  setThemeSetting: (t: ThemeSetting) => void;
  setPaused: (p: boolean) => void;
  refreshAll: () => Promise<void>;
  refreshMeta: () => Promise<void>;
  setSetting: (key: string, value: string) => Promise<void>;
}

const Ctx = createContext<OrbitStore | null>(null);

const EMPTY_SNAPSHOT: Snapshot = {
  state: "",
  app_id: null,
  app_name: null,
  app_icon: null,
  window_title: null,
  session_start: null,
  today_total_secs: 0,
  focus_started: null,
};

export function OrbitProvider({ children }: { children: React.ReactNode }) {
  const [snapshot, setSnapshot] = useState<Snapshot>(EMPTY_SNAPSHOT);
  const [today, setToday] = useState<TodayData | null>(null);
  const [apps, setApps] = useState<Map<number, AppOut>>(new Map());
  const [categories, setCategories] = useState<CategoryOut[]>([]);
  const [limits, setLimits] = useState<LimitOut[]>([]);
  const [streaks, setStreaks] = useState<Streaks | null>(null);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [themeSetting, setThemeSettingState] = useState<ThemeSetting>("dark");
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia("(prefers-color-scheme: dark)").matches,
  );
  const [paused, setPausedState] = useState(false);
  const [dataVersion, setDataVersion] = useState(0);
  const appsRef = useRef(apps);
  appsRef.current = apps;

  const theme: "dark" | "light" =
    themeSetting === "system" ? (systemDark ? "dark" : "light") : themeSetting;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const cb = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", cb);
    return () => mq.removeEventListener("change", cb);
  }, []);

  const refreshMeta = useCallback(async () => {
    const [appList, cats, lims, strks] = await Promise.all([
      api.listApps(),
      api.listCategories(),
      api.listLimits(),
      api.getStreaks(),
    ]);
    setApps(new Map(appList.map((a) => [a.id, a])));
    setCategories(cats);
    setLimits(lims);
    setStreaks(strks);
  }, []);

  const refreshAll = useCallback(async () => {
    const [t, s] = await Promise.all([api.getToday(), api.getSnapshot()]);
    setToday(t);
    setSnapshot(s);
    if (s.state === "paused") setPausedState(true);
    await refreshMeta();
  }, [refreshMeta]);

  useEffect(() => {
    // Initial load
    api.getSettings().then((s) => {
      setSettings(s);
      const t = s["theme"];
      if (t === "light" || t === "dark" || t === "system") setThemeSettingState(t);
    });
    refreshAll();

    let tick = 0;
    const unSnap = listen<Snapshot>("orbit://snapshot", (e) => {
      setSnapshot(e.payload);
      // A new, never-seen app means metadata (icons/names) needs refreshing.
      if (e.payload.app_id != null && !appsRef.current.has(e.payload.app_id)) {
        refreshMeta();
      }
      tick++;
      if (tick % 3 === 0) {
        api.getToday().then(setToday);
      }
    });
    const unPause = listen<boolean>("orbit://paused", (e) =>
      setPausedState(e.payload),
    );
    const meta = setInterval(refreshMeta, 60_000);
    return () => {
      unSnap.then((f) => f());
      unPause.then((f) => f());
      clearInterval(meta);
    };
  }, [refreshAll, refreshMeta]);

  const invalidate = useCallback(async () => {
    await refreshAll();
    setDataVersion((v) => v + 1);
  }, [refreshAll]);

  const setThemeSetting = useCallback((t: ThemeSetting) => {
    setThemeSettingState(t);
    api.setSetting("theme", t);
    setSettings((s) => ({ ...s, theme: t }));
  }, []);

  const setPaused = useCallback((p: boolean) => {
    setPausedState(p);
    api.setPaused(p);
  }, []);

  const setSetting = useCallback(async (key: string, value: string) => {
    setSettings((s) => ({ ...s, [key]: value }));
    await api.setSetting(key, value);
  }, []);

  const catById = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  // Default on: a fresh install shouldn't lead with RuntimeBroker.
  const hideSystemApps = settings["hide_system_apps"] !== "0";

  const value: OrbitStore = {
    snapshot,
    today,
    apps,
    categories,
    catById,
    limits,
    streaks,
    settings,
    theme,
    themeSetting,
    paused,
    hideSystemApps,
    dataVersion,
    invalidate,
    setThemeSetting,
    setPaused,
    refreshAll,
    refreshMeta,
    setSetting,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useOrbit(): OrbitStore {
  const v = useContext(Ctx);
  if (!v) throw new Error("useOrbit outside provider");
  return v;
}
