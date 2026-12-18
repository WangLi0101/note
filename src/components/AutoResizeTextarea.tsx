import {
  forwardRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type TextareaHTMLAttributes,
} from "react";

type AutoResizeTextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement>;

/**
 * Single-row-starting, auto-wrapping textarea that expands vertically
 * with content and window resizes without horizontal clipping.
 */
export const AutoResizeTextarea = forwardRef<HTMLTextAreaElement, AutoResizeTextareaProps>(
  function AutoResizeTextarea({ className = "", value, onChange, ...rest }, forwardedRef) {
    const innerRef = useRef<HTMLTextAreaElement | null>(null);

    const setRefs = useCallback(
      (el: HTMLTextAreaElement | null) => {
        innerRef.current = el;
        if (typeof forwardedRef === "function") {
          forwardedRef(el);
        } else if (forwardedRef) {
          forwardedRef.current = el;
        }
      },
      [forwardedRef],
    );

    const syncHeight = useCallback(() => {
      const el = innerRef.current;
      if (!el) return;
      el.style.height = "auto";
      if (el.scrollHeight > 0) {
        el.style.height = `${el.scrollHeight}px`;
      }
    }, []);

    useLayoutEffect(() => {
      syncHeight();
    }, [value, syncHeight]);

    useEffect(() => {
      const el = innerRef.current;
      if (!el) return;
      const ro =
        typeof ResizeObserver !== "undefined"
          ? new ResizeObserver(() => syncHeight())
          : null;
      ro?.observe(el);
      window.addEventListener("resize", syncHeight);
      return () => {
        ro?.disconnect();
        window.removeEventListener("resize", syncHeight);
      };
    }, [syncHeight]);

    return (
      <textarea
        ref={setRefs}
        rows={1}
        value={value}
        onChange={(e) => {
          onChange?.(e);
          syncHeight();
        }}
        className={`resize-none overflow-hidden break-words [overflow-wrap:anywhere] ${className}`}
        {...rest}
      />
    );
  },
);
