import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fmtDur } from "../lib/format";

export interface TrendPoint {
  label: string;
  secs: number;
  full?: string;
}

/** Smooth gradient-filled area chart with a glowing stroke and draw-in animation. */
export function TrendChart({
  data,
  accent,
  height = 220,
  id,
}: {
  data: TrendPoint[];
  accent: string;
  height?: number;
  id: string;
}) {
  const gid = `trend-fill-${id}`;
  return (
    <div className="trend-glow" style={{ width: "100%", height }}>
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ top: 12, right: 8, left: 8, bottom: 0 }}>
          <defs>
            <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={accent} stopOpacity={0.42} />
              <stop offset="72%" stopColor={accent} stopOpacity={0.06} />
              <stop offset="100%" stopColor={accent} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid
            vertical={false}
            stroke="var(--line-soft)"
            strokeDasharray="3 6"
          />
          <XAxis
            dataKey="label"
            axisLine={false}
            tickLine={false}
            tick={{ fill: "var(--mist)", fontSize: 11, fontFamily: "Manrope" }}
            dy={6}
            interval="preserveStartEnd"
          />
          <YAxis hide domain={[0, (max: number) => Math.max(max * 1.15, 3600)]} />
          <Tooltip
            cursor={{ stroke: "var(--mist)", strokeDasharray: "3 4", strokeOpacity: 0.5 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as TrendPoint;
              return (
                <div className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-3 py-2 shadow-xl">
                  <div className="text-[11px] font-semibold text-[var(--mist)]">
                    {p.full ?? p.label}
                  </div>
                  <div className="font-mono-num text-sm font-semibold" style={{ color: accent }}>
                    {fmtDur(p.secs)}
                  </div>
                </div>
              );
            }}
          />
          <Area
            type="monotone"
            dataKey="secs"
            stroke={accent}
            strokeWidth={2.5}
            fill={`url(#${gid})`}
            dot={false}
            activeDot={{ r: 4, fill: accent, stroke: "var(--panel)", strokeWidth: 2 }}
            animationDuration={1100}
            animationEasing="ease-out"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
