import { useEffect, useRef, useState } from "react";

/**
 * Smoothly animates toward a changing numeric target instead of snapping.
 * `render` maps the interpolated value to display text.
 */
export function CountUp({
  value,
  render,
  className,
  duration = 700,
}: {
  value: number;
  render?: (v: number) => string;
  className?: string;
  duration?: number;
}) {
  const [display, setDisplay] = useState(value);
  const fromRef = useRef(value);
  const rafRef = useRef(0);

  useEffect(() => {
    const from = fromRef.current;
    if (from === value) return;
    const start = performance.now();
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      const v = from + (value - from) * eased;
      setDisplay(v);
      fromRef.current = v;
      if (p < 1) rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [value, duration]);

  return (
    <span className={className}>
      {render ? render(display) : Math.round(display).toLocaleString()}
    </span>
  );
}
