import type { AccentPreset, AppSettings, NoteColor, ThemeMode } from "../types/note";

export const MIN_NOTE_OPACITY = 0.2;
export const MAX_NOTE_OPACITY = 1.0;
export const DEFAULT_NOTE_OPACITY = 1.0;
export const NOTE_OPACITY_PRESETS = [0.4, 0.6, 0.8, 1.0] as const;

export function clampNoteOpacity(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_NOTE_OPACITY;
  const clamped = Math.min(MAX_NOTE_OPACITY, Math.max(MIN_NOTE_OPACITY, value));
  return Math.round(clamped * 100) / 100;
}

export interface AccentPresetMeta {
  key: Exclude<AccentPreset, "custom">;
  label: string;
  light: string;
  dark: string;
}

export const ACCENT_PRESETS: AccentPresetMeta[] = [
  { key: "indigo", label: "鸢尾紫蓝", light: "#6366F1", dark: "#818CF8" },
  { key: "blue", label: "晴空蓝", light: "#3B82F6", dark: "#60A5FA" },
  { key: "emerald", label: "翡翠绿", light: "#10B981", dark: "#34D399" },
  { key: "amber", label: "琥珀橙", light: "#F59E0B", dark: "#FBBF24" },
  { key: "rose", label: "珊瑚玫红", light: "#F43F5E", dark: "#FB7185" },
  { key: "violet", label: "丁香紫", light: "#8B5CF6", dark: "#A78BFA" },
];

export interface NoteColorMeta {
  key: NoteColor;
  label: string;
  dot: string;
  lightBg: string;
  darkBg: string;
}

export const NOTE_COLORS: NoteColorMeta[] = [
  { key: "yellow", label: "浅黄", dot: "#F5C842", lightBg: "#FEF6B8", darkBg: "#26200F" },
  { key: "blue", label: "浅蓝", dot: "#5BA4F5", lightBg: "#D4ECFF", darkBg: "#112031" },
  { key: "green", label: "浅绿", dot: "#48C78E", lightBg: "#CEF5DA", darkBg: "#10241A" },
  { key: "pink", label: "浅粉", dot: "#F279AE", lightBg: "#FAD2E5", darkBg: "#2A1522" },
  { key: "purple", label: "浅紫", dot: "#B17DF5", lightBg: "#E4CEFA", darkBg: "#1E1630" },
  { key: "gray", label: "灰白", dot: "#9CA3AF", lightBg: "#FFFFFF", darkBg: "#171A22" },
];

export const NOTE_COLOR_MAP: Record<NoteColor, NoteColorMeta> = NOTE_COLORS.reduce(
  (acc, item) => {
    acc[item.key] = item;
    return acc;
  },
  {} as Record<NoteColor, NoteColorMeta>,
);

export function resolveEffectiveTheme(mode: ThemeMode): "light" | "dark" {
  if (mode === "light" || mode === "dark") {
    return mode;
  }
  if (typeof window !== "undefined" && window.matchMedia) {
    return window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  }
  return "light";
}

function parseHexRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [r, g, b];
}

function relativeLuminance(r: number, g: number, b: number): number {
  const toLin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
}

function darkenHex(r: number, g: number, b: number, factor = 0.85): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v * factor)));
  const toHex = (v: number) => v.toString(16).padStart(2, "0");
  return `#${toHex(clamp(r))}${toHex(clamp(g))}${toHex(clamp(b))}`;
}

export function applyThemeToDocument(settings: AppSettings): void {
  const root = document.documentElement;
  const effectiveTheme = resolveEffectiveTheme(settings.themeMode);
  root.setAttribute("data-theme", effectiveTheme);

  if (settings.accentColor === "custom") {
    const rgb = parseHexRgb(settings.customAccentHex) ?? [99, 102, 241];
    const [r, g, b] = rgb;
    const lum = relativeLuminance(r, g, b);
    const whiteContrast = (1.0 + 0.05) / (lum + 0.05);
    const onPrimary = whiteContrast >= 4.5 ? "#ffffff" : "#18191f";

    root.setAttribute("data-accent", "custom");
    root.style.setProperty("--accent-primary", `#${settings.customAccentHex.replace(/^#/, "")}`);
    root.style.setProperty("--accent-hover", darkenHex(r, g, b, 0.86));
    root.style.setProperty(
      "--accent-soft",
      `rgba(${r}, ${g}, ${b}, ${effectiveTheme === "dark" ? "0.18" : "0.12"})`,
    );
    root.style.setProperty("--accent-on-primary", onPrimary);
  } else {
    root.style.removeProperty("--accent-primary");
    root.style.removeProperty("--accent-hover");
    root.style.removeProperty("--accent-soft");
    root.style.removeProperty("--accent-on-primary");
    root.setAttribute("data-accent", settings.accentColor);
  }
}
