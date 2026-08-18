import { motion } from "framer-motion";
import { useMemo } from "react";
import type { View } from "../lib/types";

const NAV: {
  id: View;
  label: string;
  color: string;
  icon: (c: string) => React.ReactNode;
}[] = [
  {
    id: "today",
    label: "Today",
    color: "var(--teal)",
    icon: (c) => (
      <svg width="17" height="17" viewBox="0 0 18 18" fill="none">
        <circle cx="9" cy="9" r="3.2" fill={c} />
        <circle cx="9" cy="9" r="7" stroke={c} strokeWidth="1.4" strokeDasharray="2.5 3.4" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: "week",
    label: "Week",
    color: "var(--violet)",
    icon: (c) => (
      <svg width="17" height="17" viewBox="0 0 18 18" fill="none">
        <path d="M2 13.5l4-4.5 3.4 2.6L16 4.5" stroke={c} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M2 15.5h14" stroke={c} strokeWidth="1.4" strokeLinecap="round" opacity="0.4" />
      </svg>
    ),
  },
  {
    id: "month",
    label: "Month",
    color: "var(--amber)",
    icon: (c) => (
      <svg width="17" height="17" viewBox="0 0 18 18" fill="none">
        <rect x="2" y="3.5" width="14" height="12.5" rx="3" stroke={c} strokeWidth="1.5" />
        <path d="M2 7.5h14" stroke={c} strokeWidth="1.5" />
        <path d="M6 1.8v3M12 1.8v3" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="6" cy="11" r="1.15" fill={c} />
        <circle cx="12" cy="13.5" r="1.15" fill={c} opacity="0.55" />
      </svg>
    ),
  },
  {
    id: "apps",
    label: "Apps",
    color: "#FB7185",
    icon: (c) => (
      <svg width="17" height="17" viewBox="0 0 18 18" fill="none">
        <rect x="2.4" y="2.4" width="5.6" height="5.6" rx="1.8" stroke={c} strokeWidth="1.5" />
        <rect x="10" y="2.4" width="5.6" height="5.6" rx="1.8" stroke={c} strokeWidth="1.5" opacity="0.55" />
        <rect x="2.4" y="10" width="5.6" height="5.6" rx="1.8" stroke={c} strokeWidth="1.5" opacity="0.55" />
        <rect x="10" y="10" width="5.6" height="5.6" rx="1.8" fill={c} />
      </svg>
    ),
  },
  {
    id: "insights",
    label: "Insights",
    color: "#F9A8D4",
    icon: (c) => (
      <svg width="17" height="17" viewBox="0 0 18 18" fill="none">
        <path
          d="M9 2.2a6.8 6.8 0 0 0-3.4 12.7v1.1h6.8v-1.1A6.8 6.8 0 0 0 9 2.2Z"
          stroke={c}
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path d="M6.6 16h4.8" stroke={c} strokeWidth="1.5" strokeLinecap="round" opacity="0.5" />
        <path d="M9 11.6V8.4" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="9" cy="6.4" r="1.15" fill={c} />
      </svg>
    ),
  },
  {
    id: "timeline",
    label: "Timeline",
    color: "#86EFAC",
    icon: (c) => (
      <svg width="17" height="17" viewBox="0 0 18 18" fill="none">
        <path d="M4.4 2.6v12.8" stroke={c} strokeWidth="1.5" strokeLinecap="round" opacity="0.45" />
        <circle cx="4.4" cy="5.4" r="1.7" stroke={c} strokeWidth="1.5" />
        <circle cx="4.4" cy="12.4" r="1.7" stroke={c} strokeWidth="1.5" />
        <path d="M8.2 5.4h6.4M8.2 12.4h4.2" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: "merge",
    label: "Merge",
    color: "#F5B85B",
    icon: (c) => (
      <svg width="17" height="17" viewBox="0 0 18 18" fill="none">
        <path d="M3 4h3.2c1.1 0 2 .5 2.6 1.4L11 9.4c.6.9 1.5 1.4 2.6 1.4H16" stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M3 14h3.2c1.1 0 2-.5 2.6-1.4l.5-.8" stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" opacity="0.55" />
        <path d="M13.4 8.8l2.4 2-2.4 2" stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    id: "settings",
    label: "Settings",
    color: "#7DD3FC",
    icon: (c) => (
      <svg width="17" height="17" viewBox="0 0 18 18" fill="none">
        <path d="M4 5h10M4 9h10M4 13h10" stroke={c} strokeWidth="1.5" strokeLinecap="round" opacity="0.45" />
        <circle cx="11.5" cy="5" r="1.9" fill="var(--panel)" stroke={c} strokeWidth="1.5" />
        <circle cx="6.5" cy="9" r="1.9" fill="var(--panel)" stroke={c} strokeWidth="1.5" />
        <circle cx="10" cy="13" r="1.9" fill="var(--panel)" stroke={c} strokeWidth="1.5" />
      </svg>
    ),
  },
];

interface Dot {
  left: string;
  top: string;
  size: number;
  color: string;
  dur: string;
  pulse: string;
  dx: string;
  dy: string;
  oMin: number;
  oMax: number;
}

export function Sidebar({
  view,
  onNavigate,
  animPaused,
  hidden,
  updateBadge,
}: {
  view: View;
  onNavigate: (v: View) => void;
  animPaused: boolean;
  /** Closed to tray — drop the glitter layer rather than merely pausing it. */
  hidden: boolean;
  /** An update is waiting; marks Settings without interrupting anything. */
  updateBadge?: boolean;
}) {
  const dots = useMemo<Dot[]>(() => {
    const colors = ["var(--teal)", "var(--violet)", "var(--amber)", "#7DD3FC"];
    return Array.from({ length: 22 }, (_, i) => ({
      left: `${6 + Math.random() * 82}%`,
      top: `${3 + Math.random() * 92}%`,
      size: 1.5 + Math.random() * 2.4,
      color: colors[i % colors.length],
      dur: `${18 + Math.random() * 26}s`,
      pulse: `${5 + Math.random() * 8}s`,
      dx: `${(Math.random() - 0.5) * 26}px`,
      dy: `${(Math.random() - 0.5) * 34}px`,
      oMin: 0.06 + Math.random() * 0.1,
      oMax: 0.3 + Math.random() * 0.4,
    }));
  }, []);

  return (
    <aside className="relative z-20 flex w-[196px] shrink-0 flex-col gap-1 px-3 pt-2 pb-4">
      {/* glitter layer, sidebar only */}
      <div
        className={`glitter pointer-events-none absolute inset-0 overflow-hidden ${animPaused ? "paused" : ""}`}
      >
        {(hidden ? [] : dots).map((d, i) => (
          <span
            key={i}
            className="glitter-dot"
            style={
              {
                left: d.left,
                top: d.top,
                width: d.size,
                height: d.size,
                background: d.color,
                boxShadow: `0 0 ${d.size * 3}px ${d.size * 0.8}px color-mix(in oklab, ${d.color} 45%, transparent)`,
                "--dur": d.dur,
                "--pulse": d.pulse,
                "--dx": d.dx,
                "--dy": d.dy,
                "--o-min": d.oMin,
                "--o-max": d.oMax,
              } as React.CSSProperties
            }
          />
        ))}
      </div>

      <nav className="relative mt-2 flex flex-col gap-1">
        {NAV.map((item) => {
          // The day drill-down has no nav entry of its own; it belongs to Today.
          const active = item.id === (view === "day" ? "today" : view);
          return (
            <button
              key={item.id}
              onClick={() => onNavigate(item.id)}
              className="btn relative flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] font-semibold"
              style={{ color: active ? "var(--text)" : "var(--mist)" }}
            >
              {active && (
                <motion.span
                  layoutId="nav-pill"
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                  className="absolute inset-0 rounded-xl"
                  style={{
                    background:
                      "linear-gradient(120deg, color-mix(in oklab, var(--panel-2) 88%, white 12%), var(--panel-2))",
                    border: "1px solid var(--line)",
                    boxShadow:
                      "0 6px 18px -8px rgba(2,6,16,0.6), inset 0 1px 0 var(--card-sheen)",
                  }}
                />
              )}
              <span
                className="relative grid h-6 w-6 place-items-center rounded-lg"
                style={{
                  background: `color-mix(in oklab, ${item.color} ${active ? 20 : 12}%, transparent)`,
                }}
              >
                {item.icon(item.color)}
              </span>
              <span className="relative">{item.label}</span>
              {updateBadge && item.id === "settings" && !active && (
                <span
                  className="absolute right-3 h-1.5 w-1.5 rounded-full"
                  style={{ background: "var(--teal)", boxShadow: "0 0 8px var(--teal)" }}
                  title="An update is available"
                />
              )}
              {active && (
                <motion.span
                  layoutId="nav-tick"
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                  className="absolute right-2.5 h-1.5 w-1.5 rounded-full"
                  style={{ background: item.color, boxShadow: `0 0 8px ${item.color}` }}
                />
              )}
            </button>
          );
        })}
      </nav>

      <div className="flex-1" />
      <div className="relative px-3 text-[10px] font-medium leading-relaxed text-[var(--mist)] opacity-70">
        All data stays on this device.
      </div>
    </aside>
  );
}
