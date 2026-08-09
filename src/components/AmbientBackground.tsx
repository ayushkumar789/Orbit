/**
 * Layered 3D ambient backdrop: blurred gradient blobs at different translateZ
 * depths inside a slowly swaying perspective container, giving real parallax.
 *
 * `paused` (window unfocused) stops the animations but keeps the layers, so
 * refocusing is instant. `hidden` (closed to tray) tears the blobs out of the
 * DOM entirely — a paused compositor layer still costs GPU, and nobody is
 * looking at it. Rebuilding them on restore is a single cheap paint.
 */
export function AmbientBackground({
  paused,
  hidden,
}: {
  paused: boolean;
  hidden: boolean;
}) {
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
    </div>
  );
}
