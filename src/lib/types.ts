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
export type View = "today" | "week" | "month" | "settings";
