import { invoke } from "@tauri-apps/api/core";
import type {
  AppDetail,
  AppOut,
  CategoryOut,
  DaySummary,
  Insights,
  LimitOut,
  Snapshot,
  Streaks,
  TimelineQuery,
  TimelineSession,
  TodayData,
} from "./types";

export const api = {
  getSnapshot: () => invoke<Snapshot>("get_snapshot"),
  getToday: () => invoke<TodayData>("get_today"),
  getDay: (date: string) => invoke<TodayData>("get_day", { date }),
  getDays: (startDate: string, numDays: number) =>
    invoke<DaySummary[]>("get_days", { startDate, numDays }),
  getTimeline: (q: TimelineQuery) =>
    invoke<TimelineSession[]>("get_timeline", {
      day: q.day ?? null,
      before: q.before ?? null,
      limit: q.limit,
      appId: q.appId ?? null,
      categoryId: q.categoryId ?? null,
      search: q.search ?? null,
    }),
  getInsights: (windowDays = 30) =>
    invoke<Insights>("get_insights", { windowDays }),
  listApps: () => invoke<AppOut[]>("list_apps"),
  listAppTotals: () => invoke<[number, number][]>("list_app_totals"),
  getRangeAppTotals: (startDate: string, numDays: number) =>
    invoke<[number, number][]>("get_range_app_totals", { startDate, numDays }),
  setAppMerge: (appId: number, parentId: number | null) =>
    invoke<void>("set_app_merge", { appId, parentId }),
  setAppHidden: (appId: number, hidden: boolean) =>
    invoke<void>("set_app_hidden", { appId, hidden }),
  deleteSessions: (sessionIds: number[]) =>
    invoke<number>("delete_sessions", { sessionIds }),
  clearAppHistory: (appId: number) => invoke<number>("clear_app_history", { appId }),
  setAppCategory: (appId: number, categoryId: number) =>
    invoke<void>("set_app_category", { appId, categoryId }),
  listCategories: () => invoke<CategoryOut[]>("list_categories"),
  createCategory: (name: string, color: string) =>
    invoke<number>("create_category", { name, color }),
  updateCategory: (categoryId: number, name: string, color: string) =>
    invoke<void>("update_category", { categoryId, name, color }),
  deleteCategory: (categoryId: number) =>
    invoke<void>("delete_category", { categoryId }),
  getAppDetail: (appId: number) => invoke<AppDetail>("get_app_detail", { appId }),
  listLimits: () => invoke<LimitOut[]>("list_limits"),
  setLimit: (kind: "app" | "category", targetId: number, minutes: number) =>
    invoke<void>("set_limit", { kind, targetId, minutes }),
  deleteLimit: (limitId: number) => invoke<void>("delete_limit", { limitId }),
  getSettings: () => invoke<Record<string, string>>("get_settings"),
  setSetting: (key: string, value: string) =>
    invoke<void>("set_setting", { key, value }),
  setPaused: (paused: boolean) => invoke<void>("set_paused", { paused }),
  startFocus: () => invoke<number>("start_focus"),
  stopFocus: () => invoke<void>("stop_focus"),
  getStreaks: () => invoke<Streaks>("get_streaks"),
  exportData: (format: "csv" | "json", path: string, includeHidden = false) =>
    invoke<string>("export_data", { format, path, includeHidden }),
  clearAllData: () => invoke<void>("clear_all_data"),
};
