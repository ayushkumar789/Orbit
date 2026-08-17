import { AnimatePresence, motion } from "framer-motion";
import { useUpdater } from "../lib/updater";

/**
 * A strip above the page content, never a modal — the app's rule is that it
 * doesn't interrupt. Nothing installs or restarts without an explicit click,
 * and dismissing an offer silences that version for good.
 */
export function UpdateBanner() {
  const { stage, version, progress, error, banner, install, restart, dismiss } = useUpdater();

  return (
    <AnimatePresence>
      {banner && (
        <motion.div
          initial={{ opacity: 0, y: -8, height: 0 }}
          animate={{ opacity: 1, y: 0, height: "auto" }}
          exit={{ opacity: 0, y: -8, height: 0 }}
          transition={{ type: "spring", stiffness: 260, damping: 28 }}
          className="mb-3 overflow-hidden"
        >
          <div className="card flex flex-wrap items-center gap-3 px-4 py-2.5">
            <span
              className="grid h-7 w-7 shrink-0 place-items-center rounded-lg"
              style={{ background: "color-mix(in oklab, var(--teal) 16%, transparent)" }}
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                <path
                  d="M8 11V3M8 3L4.6 6.4M8 3l3.4 3.4"
                  stroke="var(--teal)"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path d="M3 12.5h10" stroke="var(--teal)" strokeWidth="1.7" strokeLinecap="round" />
              </svg>
            </span>

            {stage === "ready" ? (
              <>
                <span className="text-[13px] font-semibold">
                  Orbit {version} is installed.
                </span>
                <span className="text-[12px] text-[var(--mist)]">
                  It takes effect the next time Orbit starts.
                </span>
                <div className="flex-1" />
                <button
                  onClick={restart}
                  className="btn rounded-full bg-[var(--teal)] px-3.5 py-1.5 text-[12px] font-bold text-[#0b0f19]"
                >
                  Restart now
                </button>
                <button
                  onClick={dismiss}
                  className="btn rounded-full border border-[var(--line)] px-3 py-1.5 text-[12px] font-bold text-[var(--mist)] hover:text-[var(--text)]"
                >
                  Later
                </button>
              </>
            ) : stage === "downloading" ? (
              <>
                <span className="text-[13px] font-semibold">Downloading {version}…</span>
                <div className="h-1.5 w-40 overflow-hidden rounded-full bg-[var(--track)]">
                  <motion.div
                    className="h-full rounded-full bg-[var(--teal)]"
                    initial={{ width: 0 }}
                    animate={{
                      // No content-length header: show an indeterminate sweep
                      // rather than a bar that pretends to know.
                      width: progress == null ? "35%" : `${progress}%`,
                      x: progress == null ? ["0%", "190%"] : 0,
                    }}
                    transition={
                      progress == null
                        ? { duration: 1.1, repeat: Infinity, ease: "easeInOut" }
                        : { type: "spring", stiffness: 90, damping: 20 }
                    }
                  />
                </div>
                {progress != null && (
                  <span className="font-mono-num text-[12px] text-[var(--mist)]">{progress}%</span>
                )}
              </>
            ) : (
              <>
                <span className="text-[13px] font-semibold">Orbit {version} is available.</span>
                {error && (
                  <span className="text-[12px] text-[var(--danger)]">{error}</span>
                )}
                <div className="flex-1" />
                <button
                  onClick={install}
                  className="btn rounded-full bg-[var(--teal)] px-3.5 py-1.5 text-[12px] font-bold text-[#0b0f19]"
                >
                  Install update
                </button>
                <button
                  onClick={dismiss}
                  className="btn rounded-full border border-[var(--line)] px-3 py-1.5 text-[12px] font-bold text-[var(--mist)] hover:text-[var(--text)]"
                >
                  Not now
                </button>
              </>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
