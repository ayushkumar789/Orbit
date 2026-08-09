import { lazy, Suspense, useEffect, useState } from "react";

// three.js only loads (as its own chunk) when the Earth is actually shown.
const EarthCanvas = lazy(() => import("./EarthCanvas"));

export type CenterpieceMode = "earth" | "orb";

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const cb = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener("change", cb);
    return () => mq.removeEventListener("change", cb);
  }, []);
  return reduced;
}

/**
 * The visual heart of the day ring: a rotating 3D Earth, or the lightweight
 * glowing orb for machines that shouldn't spend GPU on a wellbeing tracker.
 * Rendering stops whenever `paused` is set (window blurred / hidden to tray),
 * mirroring the ambient background's behavior.
 */
export function Centerpiece({
  mode,
  paused,
  hidden,
  size,
}: {
  mode: CenterpieceMode;
  paused: boolean;
  /** Closed to tray: release the GL context rather than idling it. */
  hidden: boolean;
  size: number;
}) {
  const reduced = useReducedMotion();
  const orb = <GlowOrb size={size} paused={paused} hidden={hidden} />;

  // Hidden to tray: no canvas at all. A mounted-but-idle WebGL context still
  // holds GPU resources, and there is nothing on screen to preserve.
  if (mode === "earth" && !hidden) {
    return (
      // While the three.js chunk or texture loads (and if WebGL is missing
      // entirely), the orb stands in so the center is never a hole.
      <Suspense fallback={orb}>
        <EarthCanvas size={size} spinning={!paused && !reduced} fallback={orb} />
      </Suspense>
    );
  }
  return orb;
}

/**
 * The deliberate low-cost alternative: a lit sphere built from gradients.
 * Its only animation is a compositor-cheap halo breathe, which pauses with
 * the window and disappears under prefers-reduced-motion.
 */
export function GlowOrb({
  size,
  paused,
  hidden = false,
}: {
  size: number;
  paused: boolean;
  hidden?: boolean;
}) {
  return (
    <div
      className={`orb pointer-events-none relative ${paused ? "paused" : ""}`}
      style={{ width: size * 0.78, height: size * 0.78 }}
      aria-hidden
    >
      {/* the halo is the only animated layer — drop it when nothing is visible */}
      {!hidden && <div className="orb-halo" />}
      <div className="orb-core" />
      <div className="orb-sheen" />
    </div>
  );
}
