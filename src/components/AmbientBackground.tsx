import { useMemo } from "react";

/**
 * Thin orbit paths scattered across the viewport, each with one glowing body
 * travelling it. Deliberately not centred on the day ring — they're ambient
 * texture across the whole app, not a halo around the centrepiece.
 *
 * The ellipse is a real elliptical box (border-radius: 50%) rather than a
 * squashed circle, and the body rides it via `offset-path`. Squashing a
 * wrapper would have been simpler but it scales the dot too, leaving it an
 * ellipse smeared along whichever way the orbit happens to be flattened.
 * Animation is one CSS property per body — no JS runs per frame.
 */
const ORBITS = [
  { x: 16, y: 24, w: 520, squash: 0.42, tilt: -22, dur: 54, delay: 0, color: "var(--teal)" },
  { x: 78, y: 16, w: 380, squash: 0.5, tilt: 16, dur: 41, delay: -12, color: "var(--violet)" },
  { x: 88, y: 68, w: 460, squash: 0.38, tilt: -12, dur: 67, delay: -30, color: "#7DD3FC" },
  { x: 30, y: 82, w: 600, squash: 0.46, tilt: 24, dur: 78, delay: -47, color: "var(--amber)" },
  { x: 56, y: 46, w: 300, squash: 0.55, tilt: -34, dur: 33, delay: -7, color: "#F9A8D4" },
  { x: 8, y: 58, w: 260, squash: 0.6, tilt: 8, dur: 47, delay: -22, color: "#86EFAC" },
] as const;

/** The orbit's own ellipse, as a closed two-arc path in its local box. */
function ellipsePath(w: number, h: number): string {
  const [rx, ry, cy] = [w / 2, h / 2, h / 2];
  return `path("M 0 ${cy} A ${rx} ${ry} 0 1 1 ${w} ${cy} A ${rx} ${ry} 0 1 1 0 ${cy}")`;
}

export function AmbientBackground({
  paused,
  hidden,
}: {
  paused: boolean;
  hidden: boolean;
}) {
  const orbits = useMemo(
    () =>
      ORBITS.map((o, i) => {
        const h = Math.round(o.w * o.squash);
        return {
          key: i,
          style: {
            left: `${o.x}%`,
            top: `${o.y}%`,
            width: o.w,
            height: h,
            transform: `translate(-50%, -50%) rotate(${o.tilt}deg)`,
            "--orbit-path": ellipsePath(o.w, h),
            "--orbit-dur": `${o.dur}s`,
            // Negative delays start every body partway around its lap, so the
            // set never reads as one synchronised mechanism.
            "--orbit-delay": `${o.delay}s`,
            // Where that delay would have put it — the resting position used
            // when motion is switched off.
            "--orbit-start": `${(((-o.delay / o.dur) % 1) * 100).toFixed(1)}%`,
            "--orbit-color": o.color,
          } as React.CSSProperties,
        };
      }),
    [],
  );

  return (
    <div className={`ambient ${paused ? "paused" : ""}`} aria-hidden>
      {/* static warm glint: the distant sun the Earth centerpiece orbits */}
      {!hidden && <div className="sun-glint" />}
      {!hidden && (
        <div className="ambient-space">
          <div className="blob blob-teal" />
          <div className="blob blob-violet" />
          <div className="blob blob-amber" />
          <div className="blob blob-deep" />
        </div>
      )}
      {!hidden && (
        <div className="orbits">
          {orbits.map(({ key, style }) => (
            <div key={key} className="orbit" style={style}>
              <div className="orbit-ring" />
              <span className="orbit-body" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
