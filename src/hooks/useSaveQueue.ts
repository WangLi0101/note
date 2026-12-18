import { useCallback, useEffect, useRef, useState } from "react";

export type SaveStatus = "idle" | "saving" | "saved" | "error";

interface UseSaveQueueOptions<T> {
  onSave: (payload: T) => Promise<void>;
  debounceMs?: number;
  maxIntervalMs?: number;
}

/**
 * Per-note serialized save queue implementing PRD F02 & Doc 3 4.2:
 * - Debounces 500ms after typing stops
 * - Commits at least once every 2000ms during continuous typing
 * - Serializes in-flight writes so older responses never mark newer drafts as saved
 * - Keeps failed draft in memory for retry / copy
 */
export function useSaveQueue<T>({
  onSave,
  debounceMs = 500,
  maxIntervalMs = 2000,
}: UseSaveQueueOptions<T>) {
  const [status, setStatus] = useState<SaveStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;

  const latestSeqRef = useRef(0);
  const savedSeqRef = useRef(0);
  const pendingPayloadRef = useRef<{ seq: number; payload: T } | null>(null);
  const lastFailedRef = useRef<{ seq: number; payload: T } | null>(null);
  const inFlightRef = useRef(false);
  const debounceTimerRef = useRef<number | null>(null);
  const maxTimerRef = useRef<number | null>(null);
  const flushWaitersRef = useRef<Array<(ok: boolean) => void>>([]);

  const clearTimers = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (maxTimerRef.current !== null) {
      window.clearTimeout(maxTimerRef.current);
      maxTimerRef.current = null;
    }
  }, []);

  const resolveWaiters = useCallback((ok: boolean) => {
    const waiters = flushWaitersRef.current.splice(0);
    for (const w of waiters) {
      w(ok);
    }
  }, []);

  const drain = useCallback(async () => {
    if (inFlightRef.current) return;
    const next = pendingPayloadRef.current;
    if (!next) {
      if (lastFailedRef.current === null) {
        resolveWaiters(true);
      }
      return;
    }

    pendingPayloadRef.current = null;
    clearTimers();
    inFlightRef.current = true;
    setStatus("saving");
    setErrorMessage(null);

    try {
      await onSaveRef.current(next.payload);
      savedSeqRef.current = Math.max(savedSeqRef.current, next.seq);
      lastFailedRef.current = null;
      inFlightRef.current = false;

      if (pendingPayloadRef.current) {
        void drain();
      } else if (savedSeqRef.current >= latestSeqRef.current) {
        setStatus("saved");
        resolveWaiters(true);
      }
    } catch (err) {
      inFlightRef.current = false;
      // Preserve latest payload for retry
      if (!pendingPayloadRef.current) {
        lastFailedRef.current = next;
      }
      const msg =
        err && typeof err === "object" && "message" in err
          ? String((err as { message: unknown }).message)
          : err instanceof Error
            ? err.message
            : "保存失败";
      setErrorMessage(msg);
      setStatus("error");
      resolveWaiters(false);
    }
  }, [clearTimers, resolveWaiters]);

  const schedule = useCallback(
    (payload: T) => {
      latestSeqRef.current += 1;
      const seq = latestSeqRef.current;
      pendingPayloadRef.current = { seq, payload };
      lastFailedRef.current = null;

      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        void drain();
      }, debounceMs);

      if (maxTimerRef.current === null) {
        maxTimerRef.current = window.setTimeout(() => {
          maxTimerRef.current = null;
          void drain();
        }, maxIntervalMs);
      }
    },
    [debounceMs, maxIntervalMs, drain],
  );

  const flushNow = useCallback((): Promise<boolean> => {
    clearTimers();
    if (!inFlightRef.current && !pendingPayloadRef.current) {
      return Promise.resolve(lastFailedRef.current === null && status !== "error");
    }
    return new Promise<boolean>((resolve) => {
      flushWaitersRef.current.push(resolve);
      void drain();
    });
  }, [clearTimers, drain, status]);

  const retry = useCallback((): Promise<boolean> => {
    if (lastFailedRef.current && !pendingPayloadRef.current) {
      pendingPayloadRef.current = lastFailedRef.current;
      lastFailedRef.current = null;
    }
    return flushNow();
  }, [flushNow]);

  const markClean = useCallback(() => {
    clearTimers();
    pendingPayloadRef.current = null;
    lastFailedRef.current = null;
    savedSeqRef.current = latestSeqRef.current;
    setErrorMessage(null);
    setStatus("saved");
  }, [clearTimers]);

  const setExternalError = useCallback((message: string) => {
    setErrorMessage(message);
    setStatus("error");
  }, []);

  useEffect(() => {
    return () => {
      clearTimers();
    };
  }, [clearTimers]);

  const hasUnsavedChanges =
    status === "error" ||
    inFlightRef.current ||
    pendingPayloadRef.current !== null ||
    lastFailedRef.current !== null;

  return {
    status,
    errorMessage,
    hasUnsavedChanges,
    schedule,
    flushNow,
    retry,
    markClean,
    setExternalError,
  };
}
