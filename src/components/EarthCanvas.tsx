import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import { useEffect, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";

/**
 * The rotating Earth at the center of the day ring. Kept deliberately cheap for
 * a 24/7 tray app: one low-poly sphere, one 2048px NASA Blue Marble texture
 * (public domain), no postprocessing. `spinning=false` flips the frameloop to
 * on-demand so the canvas holds its last frame at zero GPU cost — that covers
 * both the tray/blur pause and prefers-reduced-motion's static fallback.
 *
 * This module is lazy-loaded so three.js stays out of the main bundle and is
 * never fetched at all while the orb centerpiece is selected.
 */
export default function EarthCanvas({
  size,
  spinning,
  fallback,
}: {
  size: number;
  spinning: boolean;
  fallback?: ReactNode;
}) {
  return (
    <div style={{ width: size, height: size }} className="pointer-events-none relative">
      {/* soft atmosphere halo, static CSS so it costs nothing while paused */}
      <div
        className="absolute rounded-full"
        style={{
          inset: "-7%",
          background:
            "radial-gradient(circle, color-mix(in oklab, #6FB1FF 22%, transparent) 42%, transparent 68%)",
        }}
      />
      <ResilientCanvas spinning={spinning} fallback={fallback} />
    </div>
  );
}

/**
 * If the live canvas genuinely loses its WebGL context (GPU process crash,
 * driver reset) and Chromium doesn't restore it, remount the Canvas once with
 * a fresh element; a second unrecovered loss means this GPU can't hold a
 * context, so show the orb instead of a crashed white square.
 */
function ResilientCanvas({
  spinning,
  fallback,
}: {
  spinning: boolean;
  fallback?: ReactNode;
}) {
  const [epoch, setEpoch] = useState(0);
  const [dead, setDead] = useState(false);
  const losses = useRef(0);
  const onFatal = () => {
    losses.current += 1;
    if (losses.current > 1) setDead(true);
    else setEpoch((n) => n + 1);
  };

  if (dead) return <>{fallback}</>;
  return (
    <Canvas
      key={epoch}
      // "demand" (not "never") when parked: it still draws the initial frame
      // and any invalidate(), so the static fallback is a real picture of the
      // Earth. "never" renders nothing at all, leaving an empty ring for
      // reduced-motion users and for launches that start unfocused.
      frameloop={spinning ? "always" : "demand"}
      dpr={Math.min(window.devicePixelRatio, 2)}
      gl={{ alpha: true, antialias: true }}
      camera={{ position: [0, 0, 2.9], fov: 42 }}
      fallback={fallback}
    >
      <ContextGuard onFatal={onFatal} />
      {/* Three lights, each with a job: the sun makes the terminator, the fill
          keeps the night side legible instead of pure black, and the ambient
          lifts the whole globe so surface detail reads at this small size.
          Raising the sun alone just blows out the lit half. */}
      <ambientLight intensity={0.72} />
      <directionalLight position={[-3.5, 1.4, 2.6]} intensity={5.2} />
      <directionalLight position={[3.2, -0.8, -1.6]} intensity={0.9} color="#7fa8d8" />
      <Globe spinning={spinning} />
    </Canvas>
  );
}

/**
 * Effect-scoped context-loss watcher. The listeners are removed in cleanup
 * BEFORE R3F disposes the renderer on unmount, so the deliberate
 * forceContextLoss that dispose performs (e.g. StrictMode's dev double-mount)
 * is never mistaken for a real GPU failure — only losses on the live canvas
 * reach `onFatal`, and only after Chromium declined to restore for 2.5s.
 */
function ContextGuard({ onFatal }: { onFatal: () => void }) {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    const el = gl.domElement;
    let timer: number | undefined;
    // StrictMode's dev double-mount force-loses the first context and hands
    // the second mount the same canvas element, context already dead. Revive
    // it — the restored event re-initializes the renderer.
    const raw = gl.getContext();
    if (raw && raw.isContextLost()) {
      try {
        gl.forceContextRestore();
      } catch {
        /* no WEBGL_lose_context: the loss watcher below decides the outcome */
      }
    }
    const lost = (e: Event) => {
      e.preventDefault();
      window.clearTimeout(timer);
      timer = window.setTimeout(onFatal, 2500);
    };
    const restored = () => window.clearTimeout(timer);
    el.addEventListener("webglcontextlost", lost);
    el.addEventListener("webglcontextrestored", restored);
    return () => {
      window.clearTimeout(timer);
      el.removeEventListener("webglcontextlost", lost);
      el.removeEventListener("webglcontextrestored", restored);
    };
  }, [gl, onFatal]);
  return null;
}

const AXIAL_TILT = THREE.MathUtils.degToRad(-23.4);
const SPIN_RAD_PER_SEC = 0.08; // one lap ≈ 80s — visibly turning, never distracting

function Globe({ spinning }: { spinning: boolean }) {
  const mesh = useRef<THREE.Mesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  const texture = useLoader(THREE.TextureLoader, "/earth-blue-marble.jpg");

  useEffect(() => {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    // When we mount with the frameloop already stopped (reduced motion, or
    // paused before the texture finished loading), draw the one static frame.
    invalidate();
  }, [texture, invalidate]);

  useFrame((_, dt) => {
    if (mesh.current && spinning) {
      // Clamp dt so a long-suspended tab doesn't snap the globe around.
      mesh.current.rotation.y += Math.min(dt, 0.1) * SPIN_RAD_PER_SEC;
    }
  });

  return (
    <group rotation={[0, 0, AXIAL_TILT]}>
      <mesh ref={mesh} rotation={[0, 0.2, 0]}>
        <sphereGeometry args={[1, 48, 32]} />
        <meshStandardMaterial map={texture} roughness={1} metalness={0} />
      </mesh>
      {/* thin additive back-facing shell reads as atmosphere at the limb */}
      <mesh scale={1.045}>
        <sphereGeometry args={[1, 32, 24]} />
        <meshBasicMaterial
          color="#5f9fe8"
          transparent
          opacity={0.16}
          side={THREE.BackSide}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}
