import { useCallback, useEffect, useState } from "react";
import { events, ipc, isTauriRuntime } from "../lib/ipc/client";
import { applyThemeToDocument, clampNoteOpacity, DEFAULT_NOTE_OPACITY } from "../lib/theme";
import type { AppSettings } from "../types/note";

const DEFAULT_SETTINGS: AppSettings = {
  themeMode: "system",
  accentColor: "rose",
  customAccentHex: "#6366F1",
  defaultNoteColor: "yellow",
  defaultNoteOpacity: DEFAULT_NOTE_OPACITY,
};

function normalizeSettings(raw: Partial<AppSettings> | AppSettings): AppSettings {
  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    defaultNoteOpacity: clampNoteOpacity(
      typeof raw.defaultNoteOpacity === "number" ? raw.defaultNoteOpacity : DEFAULT_NOTE_OPACITY,
    ),
  };
}

export function useThemeSettings() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);

  useEffect(() => {
    applyThemeToDocument(settings);
  }, [settings]);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;

    if (isTauriRuntime()) {
      ipc
        .getSettings()
        .then((s) => {
          if (active) {
            const normalized = normalizeSettings(s);
            setSettings(normalized);
            applyThemeToDocument(normalized);
          }
        })
        .catch(() => {
          applyThemeToDocument(DEFAULT_SETTINGS);
        });

      events
        .onSettingsChanged((updated) => {
          if (active) {
            const normalized = normalizeSettings(updated);
            document.documentElement.classList.add("theme-transition");
            setSettings(normalized);
            applyThemeToDocument(normalized);
            window.setTimeout(() => {
              document.documentElement.classList.remove("theme-transition");
            }, 220);
          }
        })
        .then((fn) => {
          unlisten = fn;
        });
    }

    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    const onMediaChange = () => {
      setSettings((prev) => {
        if (prev.themeMode === "system") {
          applyThemeToDocument(prev);
        }
        return prev;
      });
    };
    mq?.addEventListener?.("change", onMediaChange);

    return () => {
      active = false;
      unlisten?.();
      mq?.removeEventListener?.("change", onMediaChange);
    };
  }, []);

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      document.documentElement.classList.add("theme-transition");
      const next: AppSettings = normalizeSettings({ ...settings, ...patch });
      setSettings(next);
      applyThemeToDocument(next);
      window.setTimeout(() => {
        document.documentElement.classList.remove("theme-transition");
      }, 220);
      if (isTauriRuntime()) {
        try {
          const saved = await ipc.updateSettings(next);
          setSettings(normalizeSettings(saved));
        } catch {
          // keep local optimistic state
        }
      }
    },
    [settings],
  );

  return { settings, updateSettings };
}
