import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSaveQueue } from "./useSaveQueue";

describe("useSaveQueue (PRD F02)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("debounces 500ms after typing stops and commits at most every 2000ms during continuous typing", async () => {
    const saved: string[] = [];
    const onSave = vi.fn(async (payload: string) => {
      saved.push(payload);
    });

    const { result } = renderHook(() =>
      useSaveQueue<string>({ onSave, debounceMs: 500, maxIntervalMs: 2000 }),
    );

    // Continuous typing every 400ms for 2000ms -> maxInterval triggers once at 2000ms
    for (let i = 1; i <= 5; i++) {
      act(() => {
        result.current.schedule(`draft-${i}`);
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(400);
      });
    }

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(saved[0]).toBe("draft-5");
    expect(result.current.status).toBe("saved");

    // Single edit + 500ms idle triggers debounce save
    act(() => {
      result.current.schedule("final-draft");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(onSave).toHaveBeenCalledTimes(2);
    expect(saved[1]).toBe("final-draft");
    expect(result.current.status).toBe("saved");
  });

  it("preserves error state on write failure and saves latest draft on retry (A10)", async () => {
    let shouldFail = true;
    const saved: string[] = [];
    const onSave = vi.fn(async (payload: string) => {
      if (shouldFail) {
        throw new Error("disk full");
      }
      saved.push(payload);
    });

    const { result } = renderHook(() => useSaveQueue<string>({ onSave }));

    act(() => {
      result.current.schedule("important content");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(result.current.status).toBe("error");
    expect(result.current.errorMessage).toBe("disk full");

    // Flush while still failing returns false (blocks silent close)
    let flushOk = true;
    await act(async () => {
      flushOk = await result.current.flushNow();
    });
    expect(flushOk).toBe(false);

    // Recover disk & retry
    shouldFail = false;
    let retryOk = false;
    await act(async () => {
      retryOk = await result.current.retry();
    });
    expect(retryOk).toBe(true);
    expect(result.current.status).toBe("saved");
    expect(saved).toEqual(["important content"]);
  });

  it("serializes writes so older responses never mark newer drafts as saved", async () => {
    let resolveFirst!: () => void;
    const firstPromise = new Promise<void>((res) => {
      resolveFirst = res;
    });
    const calls: string[] = [];
    const onSave = vi.fn((payload: string) => {
      calls.push(payload);
      if (calls.length === 1) return firstPromise;
      return Promise.resolve();
    });

    const { result } = renderHook(() => useSaveQueue<string>({ onSave }));

    act(() => {
      result.current.schedule("v1");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(result.current.status).toBe("saving");

    // User keeps typing while v1 is still in flight
    act(() => {
      result.current.schedule("v2");
    });

    // Finish v1 -> queue must immediately submit v2 instead of claiming v1 saved everything
    await act(async () => {
      resolveFirst();
      await Promise.resolve();
    });

    expect(calls).toEqual(["v1", "v2"]);
    expect(result.current.status).toBe("saved");
  });
});
