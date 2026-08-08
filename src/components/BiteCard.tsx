import { motion } from "framer-motion";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cardEnter } from "./Card";

type Corner = "tl" | "tr" | "bl" | "br";

/**
 * A card with a concave arc bitten out of one corner so its edge hugs the day
 * ring's curvature. The arc is a true segment of the ring's circle:
 * `arcRadius` matches the ring, `cutX`/`cutY` are where that circle crosses the
 * tile's horizontal/vertical edges. The same path drives the clip and the
 * stroked outline. Cards left of the ring bite their right corners (tr/br),
 * cards right of it bite their left corners (tl/bl).
 */
export function BiteCard({
  corner,
  arcRadius,
  cutX,
  cutY,
  children,
  className = "",
}: {
  corner: Corner;
  arcRadius: number;
  cutX: number;
  cutY: number;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setSize({ w: el.offsetWidth, h: el.offsetHeight });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { w, h } = size;
  const path = w > 0 && h > 0 ? buildPath(w, h, 20, arcRadius, cutX, cutY, corner) : "";

  return (
    <motion.div variants={cardEnter} className={`relative ${className}`}>
      <div
        style={{
          filter:
            "drop-shadow(0 1px 2px rgba(2,6,16,0.4)) drop-shadow(0 14px 30px rgba(2,6,16,0.35))",
        }}
        className="h-full"
      >
        <div
          ref={ref}
          className="relative h-full overflow-hidden"
          style={{ clipPath: path ? `path('${path}')` : undefined }}
        >
          <div
            className="absolute inset-0"
            style={{
              background: "linear-gradient(180deg, var(--panel-2), var(--panel) 65%)",
            }}
          />
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              opacity: 0.038,
              backgroundImage:
                "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='140' height='140'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2'/%3E%3C/filter%3E%3Crect width='140' height='140' filter='url(%23n)'/%3E%3C/svg%3E\")",
            }}
          />
          <div className="relative h-full">{children}</div>
          {path && (
            <svg
              className="pointer-events-none absolute inset-0"
              width={w}
              height={h}
              style={{ overflow: "visible" }}
            >
              <path d={path} fill="none" stroke="var(--line)" strokeWidth="1.5" />
            </svg>
          )}
        </div>
      </div>
    </motion.div>
  );
}

function buildPath(
  w: number,
  h: number,
  r: number,
  arcR: number,
  cutX: number,
  cutY: number,
  corner: Corner,
): string {
  // Clockwise from top-left; the bitten corner swaps its rounded corner for a
  // concave (sweep 0) arc between the edge-crossing points. Every bite curves
  // away from the card because its center is the ring's, always outside.
  const tl =
    corner === "tl"
      ? `M 0 ${cutY} A ${arcR} ${arcR} 0 0 0 ${cutX} 0`
      : `M 0 ${r} A ${r} ${r} 0 0 1 ${r} 0`;
  const tr =
    corner === "tr"
      ? `L ${w - cutX} 0 A ${arcR} ${arcR} 0 0 0 ${w} ${cutY}`
      : `L ${w - r} 0 A ${r} ${r} 0 0 1 ${w} ${r}`;
  const br =
    corner === "br"
      ? `L ${w} ${h - cutY} A ${arcR} ${arcR} 0 0 0 ${w - cutX} ${h}`
      : `L ${w} ${h - r} A ${r} ${r} 0 0 1 ${w - r} ${h}`;
  const bl =
    corner === "bl"
      ? `L ${cutX} ${h} A ${arcR} ${arcR} 0 0 0 0 ${h - cutY}`
      : `L ${r} ${h} A ${r} ${r} 0 0 1 0 ${h - r}`;
  return `${tl} ${tr} ${br} ${bl} Z`;
}
