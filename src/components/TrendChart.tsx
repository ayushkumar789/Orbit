import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fmtDur } from "../lib/format";

export interface TrendPoint {
  label: string;
  /** Undefined for days that haven't happened yet — the line stops rather
   *  than diving to zero alongside a full comparison period. */
  secs?: number;
  full?: string;
  /** Same weekday one period earlier, drawn as a dashed comparison line. */
  prev?: number;
}

/** Smooth gradient-filled area chart with a glowing stroke and draw-in animation. */
export function TrendChart({
  data,
  accent,
  height = 220,
  id,
  compareLabel,
}: {
  data: TrendPoint[];
  accent: string;
  height?: number;
  id: string;
  /** Legend text for the dashed series; omit to hide the comparison entirely. */
  compareLabel?: string;
}) {
  const hasCompare = !!compareLabel && data.some((d) => d.prev != null);
  const gid = `trend-fill-${id}`;
  return (
    <div style={{ width: "100%" }}>
      {hasCompare && (
        <div className="mb-1 flex items-center justify-end gap-4 text-[10px] text-[var(--mist)]">
          <span className="flex items-center gap-1.5">
            <span className="h-[2px] w-4 rounded-full" style={{ background: accent }} />
            this week
          </span>
          <span className="flex items-center gap-1.5">
            <span
              className="h-[2px] w-4 rounded-full"
              style={{
                background:
                  "repeating-linear-gradient(90deg, var(--mist) 0 4px, transparent 4px 7px)",
              }}
            />
            {compareLabel}
          </span>
        </div>
      )}
      <div className="trend-glow" style={{ width: "100%", height }}>
      <ResponsiveContainer>
        <ComposedChart data={data} margin={{ top: 12, right: 8, left: 8, bottom: 0 }}>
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
                  {p.secs != null && (
                    <div className="font-mono-num text-sm font-semibold" style={{ color: accent }}>
                      {fmtDur(p.secs)}
                    </div>
                  )}
                  {hasCompare && p.prev != null && (
                    <div className="font-mono-num mt-0.5 text-[11px] text-[var(--mist)]">
                      {fmtDur(p.prev)} · {compareLabel}
                    </div>
                  )}
                </div>
              );
            }}
          />
          {/* drawn first so the current period's filled area sits on top */}
          {hasCompare && (
            <Line
              type="monotone"
              dataKey="prev"
              stroke="var(--mist)"
              strokeWidth={1.6}
              strokeDasharray="4 4"
              strokeOpacity={0.75}
              dot={false}
              activeDot={{ r: 3, fill: "var(--mist)", stroke: "var(--panel)", strokeWidth: 2 }}
              animationDuration={1100}
              animationEasing="ease-out"
              connectNulls
            />
          )}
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
        </ComposedChart>
      </ResponsiveContainer>
      </div>
    </div>
  );
}
