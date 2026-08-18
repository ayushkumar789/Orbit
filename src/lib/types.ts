export interface Snapshot {
  state: "active" | "idle" | "paused" | "";
  app_id: number | null;
  app_name: string | null;
  app_icon: string | null;
  window_title: string | null;
  session_start: number | null;
  today_total_secs: number;
  focus_started: number | null;
}

export interface SessionOut {
  app_id: number;
  start: number;
  end: number;
  is_focus: boolean;
  live: boolean;
}

export interface AppOut {
  id: number;
  name: string;
  icon: string | null;
  category_id: number;
  process_name: string;
  /** Set when this row is presented as part of another app. */
  merged_into: number | null;
  /** A Windows shell/host process rather than something deliberately used. */
  is_background: boolean;
  /** Omitted from every list in the UI; its time still counts everywhere. */
  hidden: boolean;
}

export interface CategoryOut {
  id: number;
  name: string;
  color: string;
  is_system: boolean;
}

export interface TodayData {
  date: string;
  total_secs: number;
  focus_secs: number;
  sessions: SessionOut[];
  app_totals: [number, number][];
  cat_totals: [number, number][];
  first_activity: number | null;
  context_switches: number;
  longest_focus_stretch: number;
  apps_used: number;
}

export interface DaySummary {
  date: string;
  total_secs: number;
  focus_secs: number;
  cat_totals: [number, number][];
}

/** A session as the raw log views show it — carries window title and row id. */
export interface TimelineSession {
  id: number;
  app_id: number;
  start: number;
  end: number;
  is_focus: boolean;
  title: string;
  live: boolean;
}

export interface TimelineQuery {
  day?: string | null;
  before?: number | null;
  limit: number;
  appId?: number | null;
  categoryId?: number | null;
  search?: string | null;
}

export interface Insights {
  window_days: number;
  window_secs: number;
  prev_window_secs: number;
  this_month: string;
  this_month_secs: number;
  last_month: string;
  last_month_secs: number;
  last_month_to_date_secs: number;
  longest_focus_secs: number;
  longest_focus_date: string | null;
  hour_secs: number[];
  weekday_secs: number[];
  weekday_days: number[];
  late_night_secs: number;
  top_apps: [number, number, number][];
  busiest_day: [string, number] | null;
  first_day: string | null;
  days_tracked: number;
  lifetime_secs: number;
}

export interface AppDetail {
  today_secs: number;
  week_secs: number;
  month_secs: number;
  today_sessions: [number, number][];
  longest_today: number;
  longest_ever: number;
  titles: [string, number][];
}

export interface LimitOut {
  id: number;
  kind: "app" | "category";
  target_id: number;
  minutes: number;
}

export interface Streaks {
  under_target_days: number;
  focus_days: number;
  target_minutes: number | null;
}

export type ThemeSetting = "dark" | "light" | "system";
export type View =
  | "today"
  | "day"
  | "week"
  | "month"
  | "apps"
  | "insights"
  | "timeline"
  | "merge"
  | "settings";
