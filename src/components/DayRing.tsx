import { motion } from "framer-motion";
import { useMemo } from "react";
import type { ReactNode } from "react";
import type { AppOut, CategoryOut, SessionOut } from "../lib/types";

const MIN_ANGLE = 1.6; // deg — short sessions stay legible, never dots
const MERGE_GAP = 240; // s — adjacent same-app sessions merge into one segment

interface Segment {
  key: string;
  a0: number;
  a1: number;
  color: string;
  live: boolean;
}

function angleFor(ts: number): number {
  const d = new Date(ts * 1000);
  const secs = d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
  return (secs / 86400) * 360;
}

function polar(cx: number, cy: number, r: number, deg: number): [number, number] {
  const rad = ((deg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
}

function arcPath(cx: number, cy: number, r: number, a0: number, a1: number): string {
  const [x0, y0] = polar(cx, cy, r, a0);
  const [x1, y1] = polar(cx, cy, r, a1);
  const large = a1 - a0 > 180 ? 1 : 0;
  return `M ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1}`;
}

function lighten(hex: string, amt: number): string {
  const n = parseInt(hex.replace("#", ""), 16);
  const r = Math.min(255, ((n >> 16) & 0xff) + amt);
  const g = Math.min(255, ((n >> 8) & 0xff) + amt);
  const b = Math.min(255, (n & 0xff) + amt);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

export function DayRing({
  sessions,
  apps,
  catById,
  focusCatColor,
  theme,
  size = 380,
  showNow = true,
  children,
}: {
  sessions: SessionOut[];
  apps: Map<number, AppOut>;
  catById: Map<number, CategoryOut>;
  focusCatColor: string;
  theme: "dark" | "light";
  size?: number;
  /** The live clock hand only means something on today's ring. */
  showNow?: boolean;
  children?: ReactNode;
}) {
  const c = size / 2;
  const r = c - 26;
  const stroke = 15;

  const segments = useMemo<Segment[]>(() => {
    const sorted = [...sessions].sort((a, b) => a.start - b.start);
    // Merge adjacent same-app runs first
    const merged: { app_id: number; start: number; end: number; is_focus: boolean; live: boolean }[] = [];
    for (const s of sorted) {
      const last = merged[merged.length - 1];
      if (
        last &&
        last.app_id === s.app_id &&
        last.is_focus === s.is_focus &&
        s.start - last.end <= MERGE_GAP
      ) {
        last.end = Math.max(last.end, s.end);
        last.live = last.live || s.live;
      } else {
        merged.push({ ...s });
      }
    }
    return merged.map((m) => {
      let a0 = angleFor(m.start);
      let a1 = m.end - m.start >= 86390 ? a0 + 359.9 : angleFor(m.end);
      if (a1 < a0) a1 += 360;
      if (a1 - a0 < MIN_ANGLE) {
        const mid = (a0 + a1) / 2;
        a0 = mid - MIN_ANGLE / 2;
        a1 = mid + MIN_ANGLE / 2;
      }
      const raw = m.is_focus
        ? focusCatColor
        : (catById.get(apps.get(m.app_id)?.category_id ?? -1)?.color ?? "#94A3B8");
      // Raw hex kept in both themes: SVG gradient stops need parseable colors.
      return { key: `${m.app_id}-${m.start}`, a0, a1, color: raw, live: m.live };
    });
  }, [sessions, apps, catById, focusCatColor, theme]);

  const nowAngle = angleFor(Math.floor(Date.now() / 1000));
  const [nx, ny] = polar(c, c, r, nowAngle);

  const gradients = useMemo(() => {
    const uniq = new Map<string, string>();
    for (const s of segments) {
      if (!uniq.has(s.color)) uniq.set(s.color, lighten(s.color, 46));
    }
    return [...uniq.entries()];
  }, [segments]);

  const gradId = (color: string) => `ring-${color.replace("#", "")}`;

  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="absolute inset-0">
        <defs>
          <filter id="ring-glow" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="6" />
          </filter>
          {gradients.map(([base, light]) => (
            <linearGradient key={base} id={gradId(base)} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={base} />
              <stop offset="100%" stopColor={light} />
            </linearGradient>
          ))}
        </defs>

        {/* track */}
        <circle cx={c} cy={c} r={r} fill="none" stroke="var(--track)" strokeWidth={stroke - 9} />
        {/* hour marks */}
        {[0, 6, 12, 18].map((h) => {
          const [tx, ty] = polar(c, c, r + 19, (h / 24) * 360);
          return (
            <text
              key={h}
              x={tx}
              y={ty}
              textAnchor="middle"
              dominantBaseline="central"
              className="font-mono-num"
              fill="var(--mist)"
              fontSize="10"
              opacity="0.75"
            >
              {String(h).padStart(2, "0")}
            </text>
          );
        })}

        {/* glow layer */}
        <g filter="url(#ring-glow)" opacity={theme === "dark" ? 0.55 : 0.35}>
          {segments.map((s) => (
            <motion.path
              key={`g-${s.key}`}
              d={arcPath(c, c, r, s.a0, s.a1)}
              fill="none"
              stroke={s.color}
              strokeWidth={stroke}
              strokeLinecap="round"
              initial={{ pathLength: 0, opacity: 0 }}
              animate={{ pathLength: 1, opacity: 1 }}
              transition={{ type: "spring", stiffness: 60, damping: 18 }}
            />
          ))}
        </g>

        {/* arcs */}
        {segments.map((s, i) => (
          <motion.path
            key={s.key}
            d={arcPath(c, c, r, s.a0, s.a1)}
            fill="none"
            stroke={`url(#${gradId(s.color)})`}
            strokeWidth={stroke}
            strokeLinecap="round"
            initial={{ pathLength: 0, opacity: 0 }}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={{
              type: "spring",
              stiffness: 60,
              damping: 18,
              delay: Math.min(i * 0.045, 0.9),
            }}
          />
        ))}

        {/* live "now" marker */}
        {showNow && (
          <motion.circle
            cx={nx}
            cy={ny}
            r={5}
            fill="var(--text)"
            stroke="var(--bg)"
            strokeWidth="2.5"
            animate={{ scale: [1, 1.35, 1], opacity: [1, 0.75, 1] }}
            transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
            style={{ transformOrigin: `${nx}px ${ny}px` }}
          />
        )}
      </svg>

      {/* center readout */}
      <div className="absolute inset-0 grid place-items-center">
        <div className="text-center">{children}</div>
      </div>
    </div>
  );
}
