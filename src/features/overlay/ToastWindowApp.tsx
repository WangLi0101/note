import { useEffect, useState } from "react";
import { UndoToastBanner } from "../../components/UndoToastBanner";
import { useThemeSettings } from "../../hooks/useThemeSettings";
import { events, ipc, isTauriRuntime } from "../../lib/ipc/client";
import type { UndoToastPayload } from "../../types/note";

export function ToastWindowApp() {
  useThemeSettings();
  const [payload, setPayload] = useState<UndoToastPayload | null>(null);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;

    ipc.getPendingUndoToast().then((p) => {
      if (p) setPayload(p);
    });

    events.onUndoToast((p) => {
      setPayload(p);
    }).then((fn) => {
      unlisten = fn;
    });

    return () => unlisten?.();
  }, []);

  if (!payload) return null;

  return (
    <div className="flex h-full w-full items-center justify-center bg-transparent p-2">
      <UndoToastBanner
        key={payload.noteId + payload.revision}
        message={`“${payload.title}”已移至回收站`}
        actionLabel="撤销"
        actionIcon="undo"
        durationMs={payload.durationMs || 5000}
        onAction={async () => {
          await ipc.restoreNote({ noteId: payload.noteId, mode: "undo" });
          await ipc.dismissUndoToast();
        }}
        onDismiss={() => {
          void ipc.dismissUndoToast();
        }}
      />
    </div>
  );
}
