import { useRef } from "react";

/**
 * Period stepper shared by the day and month views. History is never pruned, so
 * stepping back is unbounded; only forward travel is capped at the present.
 */
export function DateNav({
  title,
  subtitle,
  onPrev,
  onNext,
  nextDisabled,
  pickerType,
  pickerValue,
  pickerMax,
  onPick,
  resetLabel,
  onReset,
  resetDisabled,
}: {
  title: string;
  subtitle?: string;
  onPrev: () => void;
  onNext: () => void;
  nextDisabled: boolean;
  pickerType: "date" | "month";
  pickerValue: string;
  pickerMax: string;
  onPick: (v: string) => void;
  resetLabel: string;
  onReset: () => void;
  resetDisabled: boolean;
}) {
  const picker = useRef<HTMLInputElement>(null);

  return (
    <div className="mb-4 mt-2 flex items-center gap-3">
      <div className="flex items-center gap-1">
        <NavArrow dir="prev" onClick={onPrev} />
        <NavArrow dir="next" onClick={onNext} disabled={nextDisabled} />
      </div>

      <div className="relative">
        <button
          onClick={() => {
            const el = picker.current;
            if (!el) return;
            // showPicker keeps the native calendar anchored to the field; the
            // focus fallback matters only if the runtime lacks it.
            if (typeof el.showPicker === "function") el.showPicker();
            else el.focus();
          }}
          className="btn flex items-baseline gap-2.5 rounded-xl px-1 text-left"
          title="Jump to a date"
        >
          <h1 className="text-[22px] font-extrabold tracking-tight">{title}</h1>
          {subtitle && (
            <span className="text-[12px] font-semibold text-[var(--mist)]">{subtitle}</span>
          )}
          <svg width="11" height="11" viewBox="0 0 12 12" fill="none" className="self-center">
            <path
              d="M2.5 4.5L6 8l3.5-3.5"
              stroke="var(--mist)"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <input
          ref={picker}
          type={pickerType}
          value={pickerValue}
          max={pickerMax}
          onChange={(e) => e.target.value && onPick(e.target.value)}
          className="pointer-events-none absolute bottom-0 left-2 h-0 w-0 opacity-0"
          tabIndex={-1}
        />
      </div>

      <div className="flex-1" />

      <button
        onClick={onReset}
        disabled={resetDisabled}
        className="btn rounded-full border border-[var(--line)] bg-[var(--panel-2)] px-3.5 py-1.5 text-[12px] font-bold text-[var(--mist)] transition-colors hover:text-[var(--text)] disabled:pointer-events-none disabled:opacity-35"
      >
        {resetLabel}
      </button>
    </div>
  );
}

function NavArrow({
  dir,
  onClick,
  disabled,
}: {
  dir: "prev" | "next";
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={dir === "prev" ? "Previous" : "Next"}
      className="btn grid h-8 w-8 place-items-center rounded-lg border border-[var(--line)] bg-[var(--panel-2)] text-[var(--mist)] transition-colors hover:text-[var(--text)] disabled:pointer-events-none disabled:opacity-30"
    >
      <svg width="13" height="13" viewBox="0 0 14 14" fill="none">
        <path
          d={dir === "prev" ? "M8.5 2.5L4 7l4.5 4.5" : "M5.5 2.5L10 7l-4.5 4.5"}
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}
