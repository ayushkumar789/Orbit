import { motion } from "framer-motion";
import { useEffect, useState } from "react";

/**
 * Two-step confirm, the same shape as the Settings danger zone: the first
 * click only arms the action and states plainly what it will destroy. Never a
 * native window.confirm — those are trivial to dismiss on reflex and look
 * nothing like the rest of the app.
 *
 * Arming lapses after a few seconds so a forgotten confirm can't be triggered
 * by a later stray click.
 */
export function ConfirmAction({
  label,
  question,
  confirmLabel = "Delete",
  onConfirm,
  disabled,
  className = "",
}: {
  label: string;
  /** Says exactly what disappears, in numbers where possible. */
  question: string;
  confirmLabel?: string;
  onConfirm: () => void | Promise<void>;
  disabled?: boolean;
  className?: string;
}) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 6000);
    return () => clearTimeout(t);
  }, [armed]);

  if (!armed) {
    return (
      <button
        onClick={() => setArmed(true)}
        disabled={disabled}
        className={`btn rounded-lg border border-[color-mix(in_oklab,var(--danger)_45%,transparent)] px-3 py-1.5 text-[12px] font-bold text-[var(--danger)] disabled:pointer-events-none disabled:opacity-35 ${className}`}
      >
        {label}
      </button>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, x: -6 }}
      animate={{ opacity: 1, x: 0 }}
      className="flex items-center gap-2"
    >
      <span className="text-[12px] font-semibold text-[var(--danger)]">{question}</span>
      <button
        onClick={async () => {
          setBusy(true);
          try {
            await onConfirm();
          } finally {
            setBusy(false);
            setArmed(false);
          }
        }}
        disabled={busy}
        className="btn rounded-lg bg-[var(--danger)] px-3 py-1.5 text-[12px] font-bold text-white disabled:opacity-60"
      >
        {busy ? "Deleting…" : confirmLabel}
      </button>
      <button
        onClick={() => setArmed(false)}
        className="btn rounded-lg border border-[var(--line)] px-3 py-1.5 text-[12px] font-bold text-[var(--mist)]"
      >
        Cancel
      </button>
    </motion.div>
  );
}
