import { useEffect, useRef } from "react";
import { Check, Monitor, Moon, Palette, Sun } from "lucide-react";
import { ACCENT_PRESETS, NOTE_COLORS } from "../lib/theme";
import type { AppSettings, ThemeMode } from "../types/note";
import { OpacitySlider } from "./OpacitySlider";

interface AppearancePopoverProps {
  settings: AppSettings;
  onUpdate: (patch: Partial<AppSettings>) => void;
  onClose: () => void;
}

export function AppearancePopover({
  settings,
  onUpdate,
  onClose,
}: AppearancePopoverProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  const modes: { key: ThemeMode; label: string; icon: typeof Sun }[] = [
    { key: "light", label: "浅色", icon: Sun },
    { key: "dark", label: "深色", icon: Moon },
    { key: "system", label: "跟随系统", icon: Monitor },
  ];

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="外观设置"
      className="absolute right-0 top-full mt-2 z-50 w-[292px] rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5 text-[var(--text-primary)] shadow-[var(--shadow-floating)] dark:border-white/15"
    >
      <div className="mb-2.5 flex items-center gap-1.5 text-[13px] font-semibold">
        <Palette className="h-4 w-4 text-[var(--accent-primary)]" />
        <span>外观与主题</span>
      </div>

      {/* Mode preview cards */}
      <div className="mb-3.5">
        <div className="mb-1.5 text-[11.5px] font-medium text-[var(--text-secondary)]">
          外观模式
        </div>
        <div className="grid grid-cols-3 gap-2">
          {modes.map(({ key, label, icon: Icon }) => {
            const active = settings.themeMode === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => onUpdate({ themeMode: key })}
                className={`flex flex-col items-center gap-1.5 rounded-[10px] border px-1.5 py-2 text-[11.5px] transition ${
                  active
                    ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] font-semibold text-[var(--accent-primary)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
                }`}
              >
                {/* Mini interface preview card */}
                <div className="relative h-7 w-full overflow-hidden rounded-[6px] border border-black/10 dark:border-white/15">
                  {key === "light" && (
                    <div className="flex h-full w-full bg-[#F7F8FC]">
                      <div className="w-1/3 bg-white border-r border-[#ECEEF2]" />
                      <div className="flex-1 p-1">
                        <div className="h-2 w-3/4 rounded bg-[#FEF6B8]" />
                      </div>
                    </div>
                  )}
                  {key === "dark" && (
                    <div className="flex h-full w-full bg-[#0B0C10]">
                      <div className="w-1/3 bg-[#101218] border-r border-white/10" />
                      <div className="flex-1 p-1">
                        <div className="h-2 w-3/4 rounded bg-[#26200F] ring-1 ring-[#FACC15]/30" />
                      </div>
                    </div>
                  )}
                  {key === "system" && (
                    <div className="flex h-full w-full">
                      <div className="w-1/2 bg-[#F7F8FC] p-1">
                        <div className="h-2 w-full rounded bg-[#FEF6B8]" />
                      </div>
                      <div className="w-1/2 bg-[#0B0C10] p-1">
                        <div className="h-2 w-full rounded bg-[#26200F] ring-1 ring-[#FACC15]/30" />
                      </div>
                    </div>
                  )}
                </div>
                <span className="flex items-center gap-1 whitespace-nowrap">
                  <Icon className="h-3 w-3 shrink-0" />
                  <span>{label}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Accent color presets + Custom HEX */}
      <div className="mb-3.5">
        <div className="mb-1.5 text-[11.5px] font-medium text-[var(--text-secondary)]">
          主题强调色
        </div>
        <div className="flex items-center justify-between gap-1.5">
          {ACCENT_PRESETS.map((preset) => {
            const selected = settings.accentColor === preset.key;
            return (
              <button
                key={preset.key}
                type="button"
                aria-label={`主题色：${preset.label}`}
                title={preset.label}
                onClick={() => onUpdate({ accentColor: preset.key })}
                style={{ backgroundColor: preset.light }}
                className={`flex h-6 w-6 items-center justify-center rounded-full transition ${
                  selected
                    ? "ring-2 ring-offset-2 ring-[var(--accent-primary)] ring-offset-[var(--bg-elevated)] scale-105"
                    : "hover:scale-110"
                }`}
              >
                {selected && <Check className="h-3.5 w-3.5 text-white" strokeWidth={2.5} />}
              </button>
            );
          })}
        </div>

        <div className="mt-2.5 flex items-center justify-between rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5">
          <span className="text-[12px] text-[var(--text-secondary)]">自定义色值</span>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="color"
              aria-label="自定义主题色"
              value={settings.customAccentHex}
              onChange={(e) =>
                onUpdate({
                  accentColor: "custom",
                  customAccentHex: e.target.value.toUpperCase(),
                })
              }
              className="h-5 w-5 cursor-pointer rounded border-0 bg-transparent p-0"
            />
            <span className="font-mono text-[11.5px] text-[var(--text-primary)]">
              {settings.customAccentHex}
            </span>
          </label>
        </div>
      </div>

      {/* Default new note color */}
      <div className="mb-3.5">
        <div className="mb-1.5 text-[11.5px] font-medium text-[var(--text-secondary)]">
          新建便签默认颜色
        </div>
        <div className="flex items-center justify-between gap-1.5">
          {NOTE_COLORS.map((c) => {
            const selected = settings.defaultNoteColor === c.key;
            return (
              <button
                key={c.key}
                type="button"
                aria-label={`默认便签色：${c.label}`}
                title={c.label}
                onClick={() => onUpdate({ defaultNoteColor: c.key })}
                style={{ backgroundColor: c.dot }}
                className={`flex h-6 w-6 items-center justify-center rounded-full border border-black/10 transition dark:border-white/20 ${
                  selected
                    ? "ring-2 ring-offset-2 ring-[var(--accent-primary)] ring-offset-[var(--bg-elevated)] scale-105"
                    : "hover:scale-110"
                }`}
              >
                {selected && <Check className="h-3 w-3 text-white" strokeWidth={2.5} />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Default new note opacity */}
      <div className="border-t border-[var(--border-subtle)] pt-3">
        <OpacitySlider
          value={settings.defaultNoteOpacity}
          label="新建便签默认透明度"
          ariaLabel="新建便签默认透明度"
          onChange={(opacity) => onUpdate({ defaultNoteOpacity: opacity })}
        />
      </div>
    </div>
  );
}
