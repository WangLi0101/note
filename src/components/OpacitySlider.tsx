import { Droplets } from "lucide-react";
import { clampNoteOpacity, MAX_NOTE_OPACITY, MIN_NOTE_OPACITY } from "../lib/theme";

interface OpacitySliderProps {
  value: number;
  label?: string;
  ariaLabel?: string;
  presets?: readonly number[];
  onChange: (opacity: number) => void;
  onCommit?: (opacity: number) => void;
}

/**
 * Reusable opacity range slider (20%–100%) with live percentage readout and optional quick presets.
 */
export function OpacitySlider({
  value,
  label = "透明度",
  ariaLabel,
  presets,
  onChange,
  onCommit,
}: OpacitySliderProps) {
  const clamped = clampNoteOpacity(value);
  const minPct = Math.round(MIN_NOTE_OPACITY * 100);
  const maxPct = Math.round(MAX_NOTE_OPACITY * 100);
  const pct = Math.round(clamped * 100);
  const fillPct = ((pct - minPct) / (maxPct - minPct)) * 100;

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between text-[11.5px]">
        <span className="flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
          <Droplets className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
          <span>{label}</span>
        </span>
        <span className="font-mono text-[11.5px] font-semibold text-[var(--text-primary)] tabular-nums">
          {pct}%
        </span>
      </div>

      <input
        type="range"
        min={minPct}
        max={maxPct}
        step={1}
        value={pct}
        aria-label={ariaLabel ?? label}
        onChange={(e) => {
          const next = clampNoteOpacity(Number(e.target.value) / 100);
          onChange(next);
        }}
        onPointerUp={(e) => {
          const next = clampNoteOpacity(Number(e.currentTarget.value) / 100);
          onCommit?.(next);
        }}
        onKeyUp={(e) => {
          const next = clampNoteOpacity(Number(e.currentTarget.value) / 100);
          onCommit?.(next);
        }}
        onBlur={(e) => {
          const next = clampNoteOpacity(Number(e.currentTarget.value) / 100);
          onCommit?.(next);
        }}
        style={{
          background: `linear-gradient(to right, var(--accent-primary) 0%, var(--accent-primary) ${fillPct}%, var(--border-strong) ${fillPct}%, var(--border-strong) 100%)`,
        }}
        className="opacity-slider w-full"
      />

      {presets && presets.length > 0 && (
        <div className="grid grid-cols-4 gap-1 pt-0.5">
          {presets.map((preset) => {
            const presetPct = Math.round(preset * 100);
            const active = pct === presetPct;
            return (
              <button
                key={presetPct}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  const normalized = clampNoteOpacity(preset);
                  onChange(normalized);
                  onCommit?.(normalized);
                }}
                className={`rounded-[6px] border py-0.5 text-[11px] font-medium transition tabular-nums ${
                  active
                    ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
                }`}
              >
                {presetPct}%
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
