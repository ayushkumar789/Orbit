export function fmtDur(secs: number): string {
  const s = Math.max(0, Math.round(secs));
  if (s < 60) return `${s}s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h === 0) return `${m}m`;
  return `${h}h ${m}m`;
}

/**
 * Label for a duration setting stored in seconds, scaled to its magnitude:
 * seconds below a minute, whole minutes below an hour, hours above that.
 * Display only — the stored value stays in seconds.
 */
export function fmtSecondsSetting(secs: number): string {
  const s = Math.max(0, Math.round(secs));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.round(s / 60)}m`;
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function fmtDurParts(secs: number): { h: number; m: number } {
  const s = Math.max(0, Math.round(secs));
  return { h: Math.floor(s / 3600), m: Math.floor((s % 3600) / 60) };
}

export function fmtClock(ts: number): string {
  return new Date(ts * 1000).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function todayISO(): string {
  return localISO(new Date());
}

export function localISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Monday of the week containing d. */
export function mondayOf(d: Date): Date {
  const out = new Date(d);
  const dow = (out.getDay() + 6) % 7;
  out.setDate(out.getDate() - dow);
  return out;
}

export function addDays(d: Date, n: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + n);
  return out;
}

/** Darken/attune a category hex color for the light theme so it holds contrast. */
export function themedColor(hex: string, theme: "dark" | "light"): string {
  if (theme === "dark") return hex;
  return `color-mix(in oklab, ${hex} 62%, #23305a 38%)`;
}

export const WEEKDAYS_MO = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
