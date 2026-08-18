import { motion } from "framer-motion";
import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

type Gap = "accessibility" | "screen_recording";

interface Status {
  missing: Gap[];
  /** True when tracking can't see the foreground app at all. */
  blocking: boolean;
}

const COPY: Record<Gap, { title: string; why: string; button: string }> = {
  accessibility: {
    title: "Accessibility",
    why: "Lets Orbit see which app is in front. Without it there is nothing to track — this is the one Orbit actually needs.",
    button: "Open Accessibility settings",
  },
  screen_recording: {
    title: "Screen Recording",
    why: "Only used to read the title of the active window, so you can tell one document or tab from another. Optional — Orbit still tracks apps and time without it, and it never records or captures your screen.",
    button: "Open Screen Recording settings",
  },
};

/**
 * macOS-only first-run explainer. macOS will throw its own permission dialogs
 * at the user regardless; the point of this screen is that they arrive with
 * context instead of appearing cold, and that a refusal leaves the app in an
 * honest state rather than silently tracking nothing forever.
 *
 * Renders nothing at all on Windows, and nothing on macOS once the blocking
 * permission is granted.
 */
export function PermissionGate({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [dismissedOptional, setDismissedOptional] = useState(false);

  const refresh = useCallback(() => {
    invoke<Status>("get_permission_status")
      .then(setStatus)
      .catch(() => setStatus({ missing: [], blocking: false }));
  }, []);

  useEffect(() => {
    refresh();
    // Granting happens outside the app, so re-check on return rather than
    // making the user restart to be noticed.
    window.addEventListener("focus", refresh);
    const t = setInterval(refresh, 4000);
    return () => {
      window.removeEventListener("focus", refresh);
      clearInterval(t);
    };
  }, [refresh]);

  if (!status) return null;

  const showGate =
    status.blocking || (status.missing.length > 0 && !dismissedOptional);
  if (!showGate) return <>{children}</>;

  return (
    <div className="grid h-full place-items-center px-8">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 240, damping: 26 }}
        className="card w-full max-w-[560px] p-7"
      >
        <div className="text-[19px] font-extrabold tracking-tight">
          Orbit needs permission to see your active app
        </div>
        <p className="mt-2 text-[13px] leading-relaxed text-[var(--mist)]">
          macOS keeps this behind a permission, so Orbit has to ask before it can track anything.
          Everything stays on this Mac — Orbit has no network layer and no account.
        </p>

        <div className="mt-5 flex flex-col gap-3">
          {status.missing.map((gap) => (
            <div key={gap} className="rounded-2xl border border-[var(--line)] p-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-bold">{COPY[gap].title}</span>
                <span
                  className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider"
                  style={{
                    background:
                      gap === "accessibility"
                        ? "color-mix(in oklab, var(--danger) 18%, transparent)"
                        : "color-mix(in oklab, var(--mist) 18%, transparent)",
                    color: gap === "accessibility" ? "var(--danger)" : "var(--mist)",
                  }}
                >
                  {gap === "accessibility" ? "required" : "optional"}
                </span>
              </div>
              <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--mist)]">
                {COPY[gap].why}
              </p>
              <button
                onClick={() => invoke("open_permission_settings", { gap })}
                className="btn mt-3 rounded-xl bg-[var(--teal)] px-4 py-2 text-[13px] font-bold text-[#0b0f19]"
              >
                {COPY[gap].button}
              </button>
            </div>
          ))}
        </div>

        <p className="mt-4 text-[11px] leading-relaxed text-[var(--mist)]">
          After switching Orbit on in System Settings you may need to quit and reopen it. This
          screen updates on its own once permission is granted.
        </p>

        {!status.blocking && (
          <button
            onClick={() => setDismissedOptional(true)}
            className="btn mt-3 text-[12px] font-semibold text-[var(--mist)] hover:text-[var(--text)]"
          >
            Continue without window titles
          </button>
        )}
      </motion.div>
    </div>
  );
}
