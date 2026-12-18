import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

interface FloatingPopoverProps {
  anchorRef?: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  ariaLabel: string;
  width?: number;
  align?: "left" | "right";
  role?: "dialog" | "menu";
  children: ReactNode;
}

/**
 * Viewport-clamped floating popover rendered via Portal so it never gets
 * clipped by scroll containers, stacking contexts, or small sticky note windows.
 */
export function FloatingPopover({
  anchorRef,
  onClose,
  ariaLabel,
  width = 264,
  align = "right",
  role = "dialog",
  children,
}: FloatingPopoverProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const anchorFallbackRef = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; ready: boolean }>({
    top: 8,
    left: 8,
    ready: false,
  });

  useLayoutEffect(() => {
    const compute = () => {
      const panel = panelRef.current;
      if (!panel) return;
      const anchorEl = anchorRef?.current ?? anchorFallbackRef.current?.parentElement;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const margin = 8;

      const panelRect = panel.getBoundingClientRect();
      const pw = Math.min(panelRect.width || width, vw - margin * 2);
      const ph = panelRect.height || 220;

      if (!anchorEl) {
        setPos({
          top: Math.max(margin, (vh - ph) / 2),
          left: Math.max(margin, (vw - pw) / 2),
          ready: true,
        });
        return;
      }

      const rect = anchorEl.getBoundingClientRect();

      // Prefer opening below anchor aligned right; flip above if insufficient space below
      let top = rect.bottom + 6;
      if (top + ph > vh - margin) {
        const aboveTop = rect.top - ph - 6;
        top = aboveTop >= margin ? aboveTop : Math.max(margin, vh - ph - margin);
      }

      let left = align === "left" ? rect.left : rect.right - pw;
      if (left < margin) {
        left = Math.min(rect.left, vw - pw - margin);
      }
      left = Math.max(margin, Math.min(left, vw - pw - margin));

      setPos({ top, left, ready: true });
    };

    compute();
    const ro =
      typeof ResizeObserver !== "undefined" && panelRef.current
        ? new ResizeObserver(() => compute())
        : null;
    if (ro && panelRef.current) {
      ro.observe(panelRef.current);
    }
    window.addEventListener("resize", compute);
    window.addEventListener("scroll", compute, true);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", compute);
      window.removeEventListener("scroll", compute, true);
    };
  }, [anchorRef, width, align]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target)) return;
      const anchorEl = anchorRef?.current ?? anchorFallbackRef.current?.parentElement;
      if (anchorEl?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [anchorRef, onClose]);

  return (
    <>
      <span ref={anchorFallbackRef} className="hidden" />
      {createPortal(
        <div
          ref={panelRef}
          role={role}
          aria-label={ariaLabel}
          onClick={(e) => e.stopPropagation()}
          style={{
            position: "fixed",
            top: pos.top,
            left: pos.left,
            width: `min(${width}px, calc(100vw - 16px))`,
            maxHeight: "calc(100vh - 16px)",
            opacity: pos.ready ? 1 : 0,
          }}
          className="thin-scrollbar z-[200] overflow-y-auto rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-[var(--shadow-floating)] transition-opacity duration-100 dark:border-white/15"
        >
          {children}
        </div>,
        document.body,
      )}
    </>
  );
}
