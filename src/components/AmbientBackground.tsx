/**
 * Layered 3D ambient backdrop: blurred gradient blobs at different translateZ
 * depths inside a slowly swaying perspective container, giving real parallax.
 * Pauses (animation-play-state) when the window blurs or is hidden to tray.
 */
export function AmbientBackground({ paused }: { paused: boolean }) {
  return (
    <div className={`ambient ${paused ? "paused" : ""}`} aria-hidden>
      <div className="ambient-space">
        <div className="blob blob-teal" />
        <div className="blob blob-violet" />
        <div className="blob blob-amber" />
        <div className="blob blob-deep" />
      </div>
    </div>
  );
}
