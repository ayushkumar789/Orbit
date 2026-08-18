import { getCurrentWindow } from "@tauri-apps/api/window";
import { useOrbit } from "../lib/store";
import { fmtDur } from "../lib/format";
import { useEffect, useState } from "react";

const win = getCurrentWindow();

/** macOS draws real traffic lights via native decorations, so the custom
 *  Windows-style titlebar is Windows-only. */
const IS_MAC = navigator.userAgent.includes("Mac");

export function Titlebar() {
  if (IS_MAC) return null;

  const { snapshot, paused, setPaused } = useOrbit();
  const focusStarted = snapshot.focus_started;
  const [, force] = useState(0);

  // Re-render every second while focus mode runs so the elapsed chip ticks.
  useEffect(() => {
    if (focusStarted == null) return;
    const t = setInterval(() => force((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [focusStarted]);

  const statusColor =
    snapshot.state === "active"
      ? "var(--teal)"
      : snapshot.state === "idle"
        ? "var(--amber)"
        : "var(--mist)";
  const statusLabel = paused
    ? "Paused"
    : snapshot.state === "idle"
      ? "Idle"
      : snapshot.state === "active"
        ? "Tracking"
        : "…";

  return (
    <div
      data-tauri-drag-region
      className="relative z-30 flex h-11 shrink-0 items-center gap-3 px-4 select-none"
    >
      <div className="traffic-group flex items-center gap-2">
        <button
          aria-label="Close"
          onClick={() => win.close()}
          className="titlebar-btn grid h-3.5 w-3.5 place-items-center rounded-full bg-[#ff5f57]"
        >
          <svg className="traffic-icon" width="7" height="7" viewBox="0 0 8 8">
            <path d="M1 1l6 6M7 1L1 7" stroke="#7d1a12" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </button>
        <button
          aria-label="Minimize"
          onClick={() => win.minimize()}
          className="titlebar-btn grid h-3.5 w-3.5 place-items-center rounded-full bg-[#febc2e]"
        >
          <svg className="traffic-icon" width="7" height="7" viewBox="0 0 8 8">
            <path d="M1 4h6" stroke="#82581c" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
        <button
          aria-label="Maximize"
          onClick={() => win.toggleMaximize()}
          className="titlebar-btn grid h-3.5 w-3.5 place-items-center rounded-full bg-[#28c840]"
        >
          <svg className="traffic-icon" width="7" height="7" viewBox="0 0 8 8">
            <path d="M2 4.6L4 2.4l2 2.2M2 3.4L4 5.6l2-2.2" stroke="#0e5c1e" strokeWidth="1.2" fill="none" strokeLinecap="round" transform="rotate(90 4 4)" />
          </svg>
        </button>
      </div>

      <div data-tauri-drag-region className="flex items-center gap-2 pl-1">
        <OrbitMark />
        <span data-tauri-drag-region className="text-[13px] font-bold tracking-wide">
          Orbit
        </span>
      </div>

      <div data-tauri-drag-region className="flex-1" />

      {focusStarted != null && (
        <div className="flex items-center gap-1.5 rounded-full border border-[color-mix(in_oklab,var(--violet)_40%,transparent)] bg-[color-mix(in_oklab,var(--violet)_14%,transparent)] px-2.5 py-1 text-[11px] font-semibold text-[var(--violet)]">
          <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--violet)]" />
          Focus · <span className="font-mono-num">{fmtDur(Date.now() / 1000 - focusStarted)}</span>
        </div>
      )}

      <button
        onClick={() => setPaused(!paused)}
        title={paused ? "Resume tracking" : "Pause tracking"}
        className="btn flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-[color-mix(in_oklab,var(--panel)_70%,transparent)] px-2.5 py-1 text-[11px] font-semibold text-[var(--mist)] hover:text-[var(--text)]"
      >
        <span
          className="inline-block h-1.5 w-1.5 rounded-full"
          style={{
            background: statusColor,
            boxShadow: snapshot.state === "active" && !paused ? `0 0 6px ${statusColor}` : "none",
          }}
        />
        {statusLabel}
        {paused ? <PlayIcon /> : <PauseIcon />}
      </button>
    </div>
  );
}

function OrbitMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16">
      <circle cx="8" cy="8" r="3" fill="var(--teal)" />
      <ellipse
        cx="8"
        cy="8"
        rx="7"
        ry="2.8"
        fill="none"
        stroke="var(--violet)"
        strokeWidth="1.1"
        transform="rotate(-24 8 8)"
      />
      <circle cx="13.4" cy="4.6" r="1.3" fill="var(--amber)" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg width="9" height="9" viewBox="0 0 10 10">
      <path d="M2.5 1.5v7M7.5 1.5v7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function PlayIcon() {
  return (
    <svg width="9" height="9" viewBox="0 0 10 10">
      <path d="M2.5 1.5l6 3.5-6 3.5z" fill="currentColor" />
    </svg>
  );
}
